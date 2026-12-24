const base = 'https://api.monzo.com';
export class MonzoError extends Error {
  constructor(status) { super(`Monzo request failed (${status})`); this.status = status; }
}
export async function readMonzo(token, path, params = {}, request = fetch) {
  if (!/^\/(ping\/whoami|accounts|balance|pots|transactions(?:\/tx_[A-Za-z0-9]+)?)$/.test(path)) throw new Error('Unsupported endpoint');
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, String(value));
  const response = await request(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new MonzoError(response.status);
  return response.json();
}
export async function exchange(config, code, request = fetch) {
  const response = await request(`${base}/oauth2/token`, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: config.monzoClientId, client_secret: config.monzoClientSecret, redirect_uri: config.callback, code }),
  });
  if (!response.ok) throw new MonzoError(response.status);
  return response.json();
}
export async function transactions(token, account, since, before, read = readMonzo) {
  const result = new Map();
  const cursors = new Set([since]);
  let cursor = since;
  while (true) {
    const page = await read(token, '/transactions', { account_id: account, since: cursor, before, limit: 100, 'expand[]': 'merchant' });
    if (!Array.isArray(page.transactions)) throw new Error('Unexpected Monzo response');
    for (const row of page.transactions) {
      if (!row.id || !Number.isFinite(Date.parse(row.created))) throw new Error('Invalid transaction response');
      if (Date.parse(row.created) >= Date.parse(since) && Date.parse(row.created) < Date.parse(before)) result.set(row.id, row);
    }
    if (page.transactions.length < 100) return [...result.values()];
    cursor = page.transactions.at(-1).id;
    if (cursors.has(cursor)) throw new Error('Pagination stalled; history is incomplete');
    cursors.add(cursor);
  }
}
