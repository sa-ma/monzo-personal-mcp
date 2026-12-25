import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { challenge, now, seal, unseal } from '../lib/crypto.mjs';
import { authorize, callback, token } from '../lib/oauth.mjs';
import { historical, verify } from '../api/mcp.js';
import { readMonzo, transactions } from '../lib/monzo.mjs';
const c = { origin: 'https://test.example', resource: 'https://test.example/api/mcp', callback: 'https://test.example/oauth/monzo/callback', redirect: 'https://chatgpt.com/connector/oauth/test', clientId: 'client', clientSecret: 'secret', monzoClientId: 'oauth2client_test123', monzoClientSecret: 'monzo-secret', owner: 'user_test', key: randomBytes(32) };
const verifier = randomBytes(32).toString('base64url');
function authRequest(redirect = c.redirect) {
  const url = new URL(`${c.origin}/oauth/authorize`);
  url.search = new URLSearchParams({ client_id: c.clientId, redirect_uri: redirect, response_type: 'code', state: 'agent-state', code_challenge_method: 'S256', code_challenge: challenge(verifier), resource: c.resource, scope: 'monzo:read' });
  return new Request(url);
}
function tokenRequest(code, v = verifier) {
  return new Request(`${c.origin}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'authorization_code', redirect_uri: c.redirect, code, code_verifier: v }) });
}
test('OAuth callback binds state, PKCE, resource and owner; exposes only encrypted token', async () => {
  assert.equal((await authorize(authRequest('https://evil.example'), c)).status, 400);
  const start = await authorize(authRequest(), c);
  const url = new URL(start.headers.get('location'));
  assert.equal(url.origin, 'https://auth.monzo.com');
  const cb = new URL(c.callback);
  cb.search = new URLSearchParams({ code: 'monzo-once', state: url.searchParams.get('state') });
  assert.equal(callback(new Request(cb), c).status, 400);
  const cookie = start.headers.getSetCookie()[0].split(';')[0];
  const page = await callback(new Request(cb, { headers: { cookie } }), c).text();
  assert.ok(!page.includes('monzo-once'));
  const link = new URL(page.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&'));
  assert.equal(link.searchParams.get('state'), 'agent-state');
  const code = link.searchParams.get('code');
  assert.equal((await token(tokenRequest(code, 'x'.repeat(43)), c, () => assert.fail('exchange before PKCE'))).status, 400);
  const logs = [];
  const originalError = console.error;
  try {
    console.error = value => logs.push(JSON.parse(value));
    const wrong = await token(tokenRequest(code), c, async () => ({ user_id: 'other', access_token: 'raw', expires_in: 3600 }));
    assert.equal(wrong.status, 400);
  } finally { console.error = originalError; }
  assert.equal(logs[0].field, 'MONZO_USER_ID');
  assert.equal(logs[0].operation, 'oauth_owner_mismatch');
  assert.doesNotMatch(JSON.stringify(logs), /other|raw|user_test/);
  const response = await token(tokenRequest(code), c, async (_, value) => { assert.equal(value, 'monzo-once'); return { user_id: c.owner, access_token: 'upstream-secret', expires_in: 3600 }; });
  const data = await response.json();
  assert.ok(!JSON.stringify(data).includes('upstream-secret'));
  assert.equal(unseal(c.key, 'access', data.access_token).monzoToken, 'upstream-secret');
  assert.equal((await verify(new Request(c.resource), data.access_token, c)).scopes[0], 'monzo:read');
  assert.equal(await verify(new Request(c.resource), data.access_token + 'X', c), undefined);
});
test('historical call rejects an older access credential before retrieving transactions', async () => {
  const access = seal(c.key, 'access', { iss: c.origin, aud: c.resource, sub: c.owner, clientId: c.clientId, scope: 'monzo:read', monzoToken: 'fake', iat: now() - 300, exp: now() + 1000 });
  const body = { method: 'tools/call', params: { name: 'list_transactions', arguments: { since: '2020-01-01T00:00:00Z' } } };
  const request = new Request(c.resource, { method: 'POST', body: JSON.stringify(body) });
  assert.equal(await verify(request, access, c), undefined);
  assert.equal(historical(new Date().toISOString()), false);
  assert.ok(await verify(new Request(c.resource), access, c));
});
test('only supported read paths are sent; pagination deduplicates results', async () => {
  await assert.rejects(readMonzo('x', '/pots/pot_x/deposit'), /Unsupported/);
  await readMonzo('x', '/balance', { account_id: 'acc_test' }, async (url, options) => {
    assert.equal(url.origin, 'https://api.monzo.com'); assert.equal(options.method, 'GET'); assert.equal(options.cache, 'no-store'); return Response.json({ balance: 100 });
  });
  const date = '2026-01-01T00:00:00Z';
  const first = Array.from({ length: 100 }, (_, i) => ({ id: `tx_${i}`, created: date }));
  let n = 0;
  const read = async () => ({ transactions: ++n === 1 ? first : [first.at(-1), { id: 'tx_100', created: date }] });
  const page = await transactions('x', 'acc_test', date, '2026-02-01T00:00:00Z', { read });
  const next = await transactions('x', 'acc_test', date, '2026-02-01T00:00:00Z', { read, cursor: page.next });
  assert.equal(page.transactions.length, 100);
  assert.deepEqual(next.transactions.map(row => row.id), ['tx_100']);
  assert.equal(next.next, null);
});
test('MCP HTTP challenge points at discovery and authenticated tools are read-only', async () => {
  const { default: mcp } = await import('../api/mcp.js');
  Object.assign(process.env, { PUBLIC_URL: c.origin, MONZO_CLIENT_ID: c.monzoClientId, MONZO_CLIENT_SECRET: c.monzoClientSecret, MONZO_USER_ID: c.owner, MCP_CLIENT_ID: c.clientId, MCP_CLIENT_SECRET: c.clientSecret, MCP_REDIRECT_URI: c.redirect, TOKEN_KEY: c.key.toString('base64url') });
  const make = (body, bearer) => new Request(c.resource, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });
  const unauthorized = await mcp.fetch(make({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('www-authenticate'), /https:\/\/test\.example\/\.well-known\/oauth-protected-resource/);
  const access = seal(c.key, 'access', { iss: c.origin, aud: c.resource, sub: c.owner, clientId: c.clientId, scope: 'monzo:read', monzoToken: 'fake', iat: now(), exp: now() + 1000 });
  const tools = await mcp.fetch(make({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, access));
  const text = await tools.text();
  assert.equal(tools.status, 200, text);
  assert.match(text, /list_accounts/); assert.match(text, /readOnlyHint/);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => { assert.equal(url.pathname, '/balance'); assert.equal(options.method, 'GET'); assert.equal(options.headers.Authorization, 'Bearer fake'); return Response.json({ balance: 123 }); };
    const response = await mcp.fetch(make({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_balance', arguments: { account_id: 'acc_test' } } }, access));
    const content = await response.text();
    assert.equal(response.status, 200, content); assert.match(content, /123/);
  } finally { globalThis.fetch = originalFetch; }
});


test('historical approval is based on the authenticated cursor position, including older cursor formats', async () => {
  const access = seal(c.key, 'access', { iss:c.origin, aud:c.resource, sub:c.owner, clientId:c.clientId, scope:'monzo:read', monzoToken:'fake', iat:now()-300, exp:now()+1000 });
  const day=86400000, time=Date.now();
  const args={account_id:'acc_test', since:new Date(time-400*day).toISOString(), before:new Date(time).toISOString()};
  const make = cursor => new Request(c.resource, { method:'POST', body:JSON.stringify({method:'tools/call',params:{name:'list_transactions',arguments:{...args,cursor}}}) });
  const encode = position => seal(c.key,'transaction-cursor',{...args,owner:c.owner,resource:c.resource,position,exp:now()+1000});
  assert.equal(await verify(make(),access,c),undefined);
  assert.equal(await verify(make(encode({windowStart:time-100*day})),access,c),undefined);
  assert.ok(await verify(make(encode({windowStart:time-40*day})),access,c));
  assert.ok(await verify(make(encode({windowStart:time-180*day,after:'tx_recent',afterCreated:time-40*day})),access,c));
  assert.equal(await verify(make(encode({windowStart:time-180*day,after:'tx_old',afterCreated:time-100*day})),access,c),undefined);
  assert.equal(await verify(make(encode({windowStart:time-180*day,after:'tx_old'})),access,c),undefined);
});
