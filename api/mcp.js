import { createMcpHandler, withMcpAuth } from 'mcp-handler';
import { z } from 'zod';
import { config } from '../lib/config.mjs';
import { now, seal, unseal } from '../lib/crypto.mjs';
import { readMonzo, summarizeTransaction, transactions } from '../lib/monzo.mjs';

import { CursorError, logError, toolErrorMessage } from '../lib/errors.mjs';

const account = z.string().regex(/^acc_[A-Za-z0-9]+$/);
const dates = z.iso.datetime({ offset: true });
export const historical = (since, time = Date.now()) => Date.parse(since) < time - 90 * 86400000;
function transactionQuery(args, c) {
  const query = { account_id: args.account_id, since: new Date(args.since).toISOString(), before: new Date(args.before).toISOString() };
  if (!args.cursor) return { query };
  try {
    const claims = unseal(c.key, 'transaction-cursor', args.cursor);
    if (claims.owner !== c.owner || claims.resource !== c.resource || claims.account_id !== query.account_id || claims.since !== query.since || claims.before !== query.before) throw new Error('Cursor mismatch');
    const cursor = claims.position;
    if (!cursor || typeof cursor !== 'object' || !Number.isFinite(cursor.windowStart) || cursor.windowStart < Date.parse(query.since) || cursor.windowStart >= Date.parse(query.before)) throw new Error('Invalid cursor');
    return { query, cursor };
  } catch { throw new CursorError(); }
}

function needsHistoricalApproval(args, c, time = Date.now()) {
  // A cursor is trusted only after verifying its authenticity and original query.
  // Older cursors without a last-transaction timestamp fall back to the window start.
  if (!args?.cursor) return historical(args?.since, time) && Date.parse(args.since) < Math.min(time, Date.parse(args.before) || time);
  try {
    const { cursor } = transactionQuery(args, c);
    const position = cursor.after && Number.isFinite(cursor.afterCreated) ? Math.max(cursor.windowStart, cursor.afterCreated) : cursor.windowStart;
    return position < time - 90 * 86400000 && position < Math.min(cursor.end ?? time, time);
  } catch { return false; } // Invalid cursors are reported by the tool itself.
}

const result = value => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] });
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const handler = createMcpHandler(server => {
  const tool = (name, description, inputSchema, run) => server.registerTool(name, { description, inputSchema, annotations }, async (args, ctx) => {
    const credential = ctx.http?.authInfo?.extra?.monzoToken;
    if (typeof credential !== 'string') return { isError: true, content: [{ type: 'text', text: 'Authentication required.' }] };
    try {
      const value = await run(credential, args);
      return name === 'list_transactions' ? { content: [{ type: 'text', text: JSON.stringify(value) }] } : result(value);
    } catch (error) {
      logError(name, error);
      return { isError: true, content: [{ type: 'text', text: toolErrorMessage(error) }] };
    }
  });
  tool('list_accounts', 'List Monzo accounts and IDs.', z.object({}), token => readMonzo(token, '/accounts'));
  tool('get_balance', 'Get account balance in minor units, including total balance with pots.', z.object({ account_id: account }), (token, args) => readMonzo(token, '/balance', args));
  tool('list_pots', 'List account savings pots and their balances.', z.object({ account_id: account }), (token, args) => readMonzo(token, '/pots', { current_account_id: args.account_id }));
  tool('get_transaction', 'Get a transaction by ID with merchant details.', z.object({ transaction_id: z.string().regex(/^tx_[A-Za-z0-9]+$/) }), (token, args) => readMonzo(token, `/transactions/${args.transaction_id}`, { 'expand[]': 'merchant' }));
  tool('list_transactions', 'List transactions in an RFC3339 date range (100 by default, up to 300). Amounts are minor currency units. Follow next_cursor with the same account and dates until it is null for a complete result. Queries older than 90 days require recent Monzo approval.', z.object({ account_id: account, since: dates, before: dates, cursor: z.string().max(16000).optional(), limit: z.union([z.literal(100), z.literal(200), z.literal(300)]).optional() }).refine(args => Date.parse(args.since) < Date.parse(args.before), { message: 'since must precede before' }), async (token, args) => {
    const c = config();
    const { query, cursor } = transactionQuery(args, c);
    const page = await transactions(token, query.account_id, query.since, query.before, { cursor, limit: args.limit });
    const next_cursor = page.next ? seal(c.key, 'transaction-cursor', { ...query, owner: c.owner, resource: c.resource, position: page.next, exp: now() + 86400 }) : null;
    return { ...query, transactions: page.transactions.map(summarizeTransaction), next_cursor };
  });
}, { serverInfo: { name: 'monzo-personal-mcp', version: '0.1.0' }, verboseLogs: false });

export async function verify(req, bearer, c = config()) {
  try {
    const claims = unseal(c.key, 'access', bearer);
    if (claims.iss !== c.origin || claims.aud !== c.resource || claims.sub !== c.owner || typeof claims.clientId !== 'string' || !claims.clientId || claims.scope !== 'monzo:read' || typeof claims.monzoToken !== 'string') return undefined;
    if (req.method === 'POST' && now() - claims.iat >= 240) {
      const body = await req.clone().json().catch(() => null);
      const calls = Array.isArray(body) ? body : [body];
      if (calls.some(call => call?.method === 'tools/call' && call.params?.name === 'list_transactions' && needsHistoricalApproval(call.params.arguments, c))) return undefined;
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
  } catch (error) { logError('mcp_route', error); return Response.json({ error: 'server_error' }, { status: 500, headers: { 'Cache-Control': 'no-store' } }); }
} };
