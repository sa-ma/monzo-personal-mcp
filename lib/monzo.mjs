const base = 'https://api.monzo.com';
const windowMs = 180 * 24 * 60 * 60 * 1000;
const pageLimit = 100;
const maxRequestsPerPage = 6;

export class MonzoError extends Error {
  constructor(status, retryAfterHeader) {
    super(`Monzo request failed (${status})`);
    this.name = 'MonzoError';
    this.status = status;
    if (retryAfterHeader != null) {
      const seconds = /^\d+$/.test(retryAfterHeader) ? Number(retryAfterHeader) : Math.ceil((Date.parse(retryAfterHeader) - Date.now()) / 1000);
      if (Number.isFinite(seconds)) this.retryAfter = Math.max(0, seconds);
    }
  }
}

export async function readMonzo(token, path, params = {}, request = fetch) {
  if (!/^\/(ping\/whoami|accounts|balance|pots|transactions(?:\/tx_[A-Za-z0-9]+)?)$/.test(path)) throw new Error('Unsupported endpoint');
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, String(value));
  const response = await request(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new MonzoError(response.status, response.headers.get('retry-after'));
  return response.json();
}

export async function exchange(config, code, request = fetch) {
  const response = await request(`${base}/oauth2/token`, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: config.monzoClientId, client_secret: config.monzoClientSecret, redirect_uri: config.callback, code }),
  });
  if (!response.ok) throw new MonzoError(response.status, response.headers.get('retry-after'));
  return response.json();
}

export async function transactions(token, account, since, before, { cursor, limit = pageLimit, read = readMonzo, time = Date.now() } = {}) {
  const start = Date.parse(since);
  const requestedEnd = Date.parse(before);
  const end = Math.min(cursor?.end ?? time, requestedEnd, time);
  let windowStart = cursor?.windowStart ?? start;
  let after = cursor?.after;
  let afterCreated = cursor?.afterCreated;
  const seen = new Set(cursor?.seen ?? []);
  if (!Number.isFinite(start) || !Number.isFinite(requestedEnd) || start >= requestedEnd || !Number.isFinite(windowStart) || windowStart < start || (after !== undefined && !/^tx_[A-Za-z0-9]+$/.test(after))) throw new MonzoError(400);
  if (windowStart >= end) return { transactions: [], next: null };

  const result = new Map();
  const position = () => ({ windowStart, after, afterCreated, seen: [...seen].slice(-32), end });
  for (let scanned = 0; scanned < maxRequestsPerPage; scanned++) {
    const windowEnd = Math.min(windowStart + windowMs, end);
    const page = await read(token, '/transactions', {
      account_id: account, since: after ?? new Date(windowStart - 1).toISOString(), before: new Date(windowEnd).toISOString(), limit: pageLimit, 'expand[]': 'merchant',
    });
    if (!Array.isArray(page.transactions) || page.transactions.length > pageLimit) throw new Error('Unexpected Monzo response');
    for (const row of page.transactions) {
      const created = Date.parse(row.created);
      if (!/^tx_[A-Za-z0-9]+$/.test(row.id) || !Number.isFinite(created)) throw new Error('Invalid transaction response');
      if (row.id !== after && created >= windowStart && created < windowEnd) result.set(row.id, row);
    }
    if (page.transactions.length === pageLimit && Date.parse(page.transactions.at(-1).created) < windowEnd) {
      const last = page.transactions.at(-1);
      if (last.id === after || seen.has(last.id)) throw new Error('Pagination stalled');
      seen.add(last.id);
      after = last.id;
      afterCreated = Date.parse(last.created);
    } else {
      windowStart = windowEnd;
      after = undefined;
      afterCreated = undefined;
      seen.clear();
    }
    if (windowStart >= end) return { transactions: [...result.values()], next: null };
    // Only fetch another full upstream page when it fits in the response budget.
    if (result.size > limit - pageLimit) break;
  }
  return { transactions: [...result.values()], next: position() };
}

// The individual-transaction tool provides full details when they are needed.
const compactText = (value, limit = 512) => typeof value === 'string' ? value.slice(0, limit) : undefined;
export function summarizeTransaction(row) {
  const merchant = row.merchant && typeof row.merchant === 'object' ? { id: row.merchant.id, name: compactText(row.merchant.name, 256), category: row.merchant.category } : row.merchant;
  return {
    id: row.id, created: row.created, settled: row.settled, amount: row.amount, currency: row.currency,
    local_amount: row.local_amount, local_currency: row.local_currency, category: row.category,
    description: compactText(row.description), notes: compactText(row.notes), merchant, is_load: row.is_load, decline_reason: row.decline_reason,
    counterparty: typeof row.counterparty?.name === 'string' ? { name: compactText(row.counterparty.name, 256) } : undefined,
    scheme: row.scheme, include_in_spending: row.include_in_spending,
  };
}
