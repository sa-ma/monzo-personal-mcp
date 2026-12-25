import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { z } from 'zod';
import { config } from '../lib/config.mjs';
import { now, unseal } from '../lib/crypto.mjs';
import { readMonzo, transactions } from '../lib/monzo.mjs';

const account = z.string().regex(/^acc_[A-Za-z0-9]+$/);
const dates = z.iso.datetime({ offset: true });
export const historical = (since, time = Date.now()) => Date.parse(since) < time - 90 * 86400000;
const result = value => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] });
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const handler = createMcpHandler(server => {
  const tool = (name, description, inputSchema, run) => server.registerTool(name, { description, inputSchema, annotations }, async (args, ctx) => {
    const credential = ctx.http?.authInfo?.extra?.monzoToken;
    if (typeof credential !== 'string') return { isError: true, content: [{ type: 'text', text: 'Authentication required.' }] };
    try { return result(await run(credential, args)); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: error.status === 403 || error.status === 401 ? 'Monzo approval is required. Reconnect the MCP plugin and retry immediately.' : 'Monzo read failed; results are incomplete. Retry the request.' }] }; }
  });
  tool('list_accounts', 'List Monzo accounts and IDs.', z.object({}), token => readMonzo(token, '/accounts'));
  tool('get_balance', 'Get account balance in minor units, including total balance with pots.', z.object({ account_id: account }), (token, args) => readMonzo(token, '/balance', args));
  tool('list_pots', 'List account savings pots and their balances.', z.object({ account_id: account }), (token, args) => readMonzo(token, '/pots', { current_account_id: args.account_id }));
  tool('get_transaction', 'Get a transaction by ID with merchant details.', z.object({ transaction_id: z.string().regex(/^tx_[A-Za-z0-9]+$/) }), (token, args) => readMonzo(token, `/transactions/${args.transaction_id}`, { 'expand[]': 'merchant' }));
  tool('list_transactions', 'List all transaction pages in an RFC3339 date range. Amounts are minor currency units. Queries older than 90 days require recent Monzo approval.', z.object({ account_id: account, since: dates, before: dates }).refine(args => Date.parse(args.since) < Date.parse(args.before), { message: 'since must precede before' }), async (token, args) => ({ ...args, transactions: await transactions(token, args.account_id, args.since, args.before) }));
}, { serverInfo: { name: 'monzo-personal-mcp', version: '0.1.0' }, verboseLogs: false });

export async function verify(req, bearer, c = config()) {
  try {
    const claims = unseal(c.key, 'access', bearer);
    if (claims.iss !== c.origin || claims.aud !== c.resource || claims.sub !== c.owner || typeof claims.clientId !== 'string' || !claims.clientId || claims.scope !== 'monzo:read' || typeof claims.monzoToken !== 'string') return undefined;
    if (req.method === 'POST' && now() - claims.iat >= 240) {
      const body = await req.clone().json().catch(() => null);
      const calls = Array.isArray(body) ? body : [body];
      if (calls.some(call => call?.method === 'tools/call' && call.params?.name === 'list_transactions' && historical(call.params.arguments?.since))) return undefined;
    }
    return { token: bearer, clientId: claims.clientId, scopes: ['monzo:read'], expiresAt: claims.exp, resource: new URL(c.resource), extra: { monzoToken: claims.monzoToken } };
  } catch { return undefined; }
}
export default { async fetch(req) {
  try {
    const c = config();
    const auth = withMcpAuth(handler, (req, bearer) => verify(req, bearer, c), { required: true, requiredScopes: ['monzo:read'], resourceUrl: c.origin, resourceMetadataPath: '/.well-known/oauth-protected-resource' });
    const response = await auth(req);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch { return Response.json({ error: 'server_error' }, { status: 500, headers: { 'Cache-Control': 'no-store' } }); }
} };
