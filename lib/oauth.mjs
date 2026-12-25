import { randomBytes } from 'node:crypto';
import { challenge, equal, now, seal, unseal } from './crypto.mjs';
import {
  authMethods,
  authenticates,
  registerClient,
  resolveClient,
  scope,
  validRedirect,
  matchesRedirect,
  loopbackRedirect,
} from './clients.mjs';
import { exchange } from './monzo.mjs';
import { ConfigurationError, logError } from './errors.mjs';

const headers = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'Referrer-Policy': 'no-referrer',
};
const json = (data, status = 200) => Response.json(data, { status, headers });
const redirect = (url, cookies = [], status = 302) => {
  const response = new Response(null, {
    status,
    headers: { ...headers, Location: url.toString() },
  });
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
  return response;
};
const error = (name, status = 400) => json({ error: name }, status);
const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const cookie = (name, value, maxAge = 600) =>
  `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
const readCookie = (req, name) =>
  req.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`__Host-${name}=`))
    ?.split('=')
    .slice(1)
    .join('=');
const consentName = (nonce) => `monzo-consent-${nonce}`;
const stateName = (nonce) => `monzo-state-${nonce}`;
function html(body, cookies = [], consentRedirect, refresh) {
  // IPv6 literals cannot be expressed reliably in Chromium form-action sources.
  const redirectSource =
    consentRedirect && new URL(consentRedirect).hostname !== '[::1]'
      ? ` ${new URL(consentRedirect).origin}`
      : '';
  const policy = consentRedirect
    ? `default-src 'none'; form-action 'self' https://auth.monzo.com${redirectSource}; frame-ancestors 'none'; base-uri 'none'`
    : "default-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";
  const response = new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Monzo Personal MCP</title>${refresh ? `<meta http-equiv="refresh" content="0;url=${escape(refresh)}">` : ''}<main>${body}</main></html>`,
    {
      headers: {
        ...headers,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': policy,
        ...(consentRedirect ? { 'Referrer-Policy': 'same-origin' } : {}),
      },
    },
  );
  for (const value of cookies) response.headers.append('Set-Cookie', value);
  return response;
}

export function metadata(c) {
  return json({
    issuer: c.origin,
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
    registration_endpoint: `${c.origin}/oauth/register`,
    authorization_endpoint: `${c.origin}/oauth/authorize`,
    token_endpoint: `${c.origin}/oauth/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    token_endpoint_auth_methods_supported: authMethods,
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [scope],
  });
}

export async function register(req, c) {
  if (!req.headers.get('content-type')?.startsWith('application/json'))
    return error('invalid_client_metadata');
  try {
    const body = await req.text();
    if (body.length > 16384) return error('invalid_client_metadata');
    return json(registerClient(JSON.parse(body), c), 201);
  } catch {
    return error('invalid_client_metadata');
  }
}

function startMonzo(c, claims, pendingCookie) {
  const state = seal(c.key, 'state', { ...claims, exp: now() + 600 });
  const url = new URL('https://auth.monzo.com/');
  url.search = new URLSearchParams({
    client_id: c.monzoClientId,
    redirect_uri: c.callback,
    response_type: 'code',
    state,
  });
  const cookies = [cookie(stateName(claims.nonce), challenge(state))];
  if (pendingCookie) cookies.push(cookie(pendingCookie, '', 0));
  return redirect(url, cookies, pendingCookie ? 303 : 302);
}

export async function authorize(req, c, loadClient = resolveClient) {
  const p = new URL(req.url).searchParams;
  let client;
  try {
    client = await loadClient(c, p.get('client_id'));
  } catch {
    return error('invalid_client');
  }
  const callback = p.get('redirect_uri');
  if (!matchesRedirect(client.redirectUris, callback)) return error('invalid_request');
  if (
    p.get('response_type') !== 'code' ||
    p.get('code_challenge_method') !== 'S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(p.get('code_challenge') ?? '') ||
    !p.get('state') ||
    p.get('state').length > 1024
  )
    return error('invalid_request');
  if (p.has('resource') && p.get('resource') !== c.resource) return error('invalid_target');
  if (p.has('scope') && p.get('scope') !== scope) return error('invalid_scope');
  const claims = {
    clientHash: challenge(client.id),
    redirect: callback,
    resource: c.resource,
    challenge: p.get('code_challenge'),
    state: p.get('state'),
    nonce: randomBytes(16).toString('hex'),
  };
  if (client.trusted) return startMonzo(c, claims);
  const pending = seal(c.key, 'consent', { ...claims, exp: now() + 600 });
  return html(
    `<h1>Connect an AI assistant</h1><p>Client-provided name: ${escape(client.name)}</p><p>After Monzo approval, read-only financial access will be granted to the client at:</p><p><code>${escape(callback)}</code></p><p>Continue only if you recognise this destination and initiated this connection.</p>${loopbackRedirect(callback) ? '<p>A local application will receive this redirect. Make sure you trust the application you started.</p>' : ''}<form method="post" action="/oauth/authorize"><input type="hidden" name="request" value="${escape(pending)}"><button name="decision" value="approve">Continue to Monzo</button> <button name="decision" value="deny">Cancel</button></form>`,
    [cookie(consentName(claims.nonce), challenge(pending))],
    callback,
  );
}

export async function approve(req, c) {
  if (
    req.headers.get('origin') !== c.origin ||
    !req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')
  )
    return error('invalid_request');
  const form = new URLSearchParams(await req.text());
  const pending = form.get('request');
  let claims;
  try {
    claims = unseal(c.key, 'consent', pending);
  } catch {
    return error('invalid_request');
  }
  const name = consentName(claims.nonce);
  if (
    claims.resource !== c.resource ||
    !validRedirect(claims.redirect) ||
    !equal(readCookie(req, name), challenge(pending))
  )
    return error('invalid_request');
  if (form.get('decision') === 'deny') {
    const url = new URL(claims.redirect);
    url.searchParams.set('state', claims.state);
    url.searchParams.set('iss', c.origin);
    url.searchParams.set('error', 'access_denied');
    const cookies = [cookie(name, '', 0)];
    if (url.hostname === '[::1]') {
      return html(
        `<h1>Connection cancelled</h1><p><a href="${escape(url.href)}">Return to your AI assistant</a></p>`,
        cookies,
        undefined,
        url.href,
      );
    }
    return redirect(url, cookies, 303);
  }
  if (form.get('decision') !== 'approve') return error('invalid_request');
  return startMonzo(c, claims, name);
}

export function callback(req, c) {
  const p = new URL(req.url).searchParams;
  let state;
  try {
    state = unseal(c.key, 'state', p.get('state'));
  } catch {
    return error('invalid_request');
  }
  if (state.resource !== c.resource || !validRedirect(state.redirect))
    return error('invalid_request');
  const name = stateName(state.nonce);
  if (!equal(readCookie(req, name), challenge(p.get('state')))) return error('invalid_request');
  const cookies = [cookie(name, '', 0)];
  const url = new URL(state.redirect);
  url.searchParams.set('state', state.state);
  url.searchParams.set('iss', c.origin);
  if (!p.get('code')) {
    url.searchParams.set('error', 'access_denied');
    return redirect(url, cookies);
  }
  const code = seal(c.key, 'code', {
    ...state,
    monzoCode: p.get('code'),
    exp: Math.min(state.exp, now() + 300),
  });
  url.searchParams.set('code', code);
  return html(
    `<h1>Approve Monzo access</h1><p>Approve the connection in the Monzo app, then return to your AI assistant.</p><p><a href="${escape(url.href)}">I have approved — continue</a></p>`,
    cookies,
  );
}
function clientCredentials(req, form) {
  const auth = req.headers.get('authorization');
  if (auth) {
    if (!/^Basic /i.test(auth) || form.has('client_secret')) return [];
    const value = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const colon = value.indexOf(':');
    if (colon < 0) return [];
    try {
      const id = decodeURIComponent(value.slice(0, colon));
      if (form.has('client_id') && !equal(form.get('client_id'), id)) return [];
      return [id, decodeURIComponent(value.slice(colon + 1)), 'client_secret_basic'];
    } catch {
      return [];
    }
  }
  return [
    form.get('client_id'),
    form.get('client_secret'),
    form.has('client_secret') ? 'client_secret_post' : 'none',
  ];
}
export async function token(req, c, exchangeCode = exchange, loadClient = resolveClient) {
  if (!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))
    return error('invalid_request');
  const form = new URLSearchParams(await req.text());
  if (form.get('grant_type') !== 'authorization_code') return error('unsupported_grant_type');
  if (form.has('resource') && form.get('resource') !== c.resource) return error('invalid_target');
  const [id, secret, method] = clientCredentials(req, form);
  let code;
  try {
    code = unseal(c.key, 'code', form.get('code'));
  } catch {
    return error('invalid_grant');
  }
  const verifier = form.get('code_verifier') ?? '';
  if (
    typeof id !== 'string' ||
    (code.clientHash !== challenge(id) && code.clientId !== id) ||
    form.get('redirect_uri') !== code.redirect ||
    code.resource !== c.resource ||
    !/^[A-Za-z0-9_.~-]{43,128}$/.test(verifier) ||
    !equal(challenge(verifier), code.challenge)
  )
    return error('invalid_grant');
  let client;
  try {
    client = await loadClient(c, id);
  } catch {
    return error('invalid_client', 401);
  }
  if (!authenticates(client, method, secret)) return error('invalid_client', 401);
  if (!matchesRedirect(client.redirectUris, code.redirect)) return error('invalid_grant');
  let upstream;
  try {
    upstream = await exchangeCode(c, code.monzoCode);
  } catch (failure) {
    logError('oauth_token_exchange', failure);
    return error('invalid_grant');
  }
  if (upstream.user_id !== c.owner) {
    logError(
      'oauth_owner_mismatch',
      new ConfigurationError('MONZO_USER_ID', 'Monzo account does not match configured owner'),
    );
    return error('access_denied');
  }
  if (
    typeof upstream.access_token !== 'string' ||
    !Number.isFinite(upstream.expires_in) ||
    upstream.expires_in <= 0
  )
    return error('access_denied');
  const issued = now();
  const expires = Math.floor(Math.min(upstream.expires_in, 21600));
  return json({
    access_token: seal(c.key, 'access', {
      iss: c.origin,
      aud: c.resource,
      sub: c.owner,
      clientId: id,
      scope,
      monzoToken: upstream.access_token,
      iat: issued,
      exp: issued + expires,
    }),
    token_type: 'Bearer',
    expires_in: expires,
    scope,
  });
}
