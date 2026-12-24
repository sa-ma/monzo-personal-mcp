import { randomBytes } from 'node:crypto';
import { challenge, equal, now, seal, unseal } from './crypto.mjs';
import { exchange } from './monzo.mjs';

const scope = 'monzo:read';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const json = (data, status = 200) => Response.json(data, { status, headers });
const redirect = url => new Response(null, { status: 302, headers: { ...headers, Location: url.toString() } });
const error = (name, status = 400) => json({ error: name }, status);

export function metadata(c) {
  return json({ issuer: c.origin, authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: Boolean(c.publicClient), authorization_endpoint: `${c.origin}/oauth/authorize`, token_endpoint: `${c.origin}/oauth/token`, response_types_supported: ['code'], grant_types_supported: ['authorization_code'], token_endpoint_auth_methods_supported: c.publicClient ? ['none'] : ['client_secret_basic', 'client_secret_post'], code_challenge_methods_supported: ['S256'], scopes_supported: [scope] });
}
export function authorize(req, c) {
  const p = new URL(req.url).searchParams;
  if (!equal(p.get('client_id'), c.clientId) || p.get('redirect_uri') !== c.redirect) return error('invalid_client');
  if (p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(p.get('code_challenge') ?? '') || !p.get('state') || p.get('state').length > 1024) return error('invalid_request');
  if (p.has('resource') && p.get('resource') !== c.resource) return error('invalid_target');
  if (p.has('scope') && p.get('scope') !== scope) return error('invalid_scope');
  const state = seal(c.key, 'state', { clientId: c.clientId, redirect: c.redirect, resource: c.resource, challenge: p.get('code_challenge'), state: p.get('state'), nonce: randomBytes(16).toString('hex'), exp: now() + 600 });
  const url = new URL('https://auth.monzo.com/');
  url.search = new URLSearchParams({ client_id: c.monzoClientId, redirect_uri: c.callback, response_type: 'code', state });
  return redirect(url);
}
export function callback(req, c) {
  const p = new URL(req.url).searchParams;
  let state;
  try { state = unseal(c.key, 'state', p.get('state')); } catch { return error('invalid_request'); }
  if (state.clientId !== c.clientId || state.redirect !== c.redirect || state.resource !== c.resource) return error('invalid_request');
  const url = new URL(c.redirect);
  url.searchParams.set('state', state.state);
  url.searchParams.set('iss', c.origin);
  if (!p.get('code')) { url.searchParams.set('error', 'access_denied'); return redirect(url); }
  const code = seal(c.key, 'code', { ...state, monzoCode: p.get('code'), exp: Math.min(state.exp, now() + 300) });
  url.searchParams.set('code', code);
  const escaped = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Approve Monzo access</title><main><h1>Approve Monzo access</h1><p>Approve the connection in the Monzo app, then return to your AI assistant.</p><p><a href="${escaped}">I have approved — continue</a></p></main></html>`, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'" } });
}
function clientCredentials(req, form) {
  const auth = req.headers.get('authorization');
  if (auth?.startsWith('Basic ')) {
    const value = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const colon = value.indexOf(':');
    if (colon < 0) return [];
    try { return [decodeURIComponent(value.slice(0, colon)), decodeURIComponent(value.slice(colon + 1))]; } catch { return []; }
  }
  return [form.get('client_id'), form.get('client_secret')];
}
export async function token(req, c, exchangeCode = exchange) {
  if (!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return error('invalid_request');
  const form = new URLSearchParams(await req.text());
  const [id, secret] = clientCredentials(req, form);
  if (!equal(id, c.clientId) || (c.publicClient ? Boolean(secret || req.headers.has('authorization')) : !equal(secret, c.clientSecret))) return error('invalid_client', 401);
  if (form.get('grant_type') !== 'authorization_code') return error('unsupported_grant_type');
  if (form.has('resource') && form.get('resource') !== c.resource) return error('invalid_target');
  let code;
  try { code = unseal(c.key, 'code', form.get('code')); } catch { return error('invalid_grant'); }
  const verifier = form.get('code_verifier') ?? '';
  if (form.get('redirect_uri') !== c.redirect || code.redirect !== c.redirect || code.clientId !== c.clientId || code.resource !== c.resource || !/^[A-Za-z0-9_.~-]{43,128}$/.test(verifier) || !equal(challenge(verifier), code.challenge)) return error('invalid_grant');
  // Monzo's single-use authorization code is exchanged only here, after PKCE verification.
  let upstream;
  try { upstream = await exchangeCode(c, code.monzoCode); } catch { return error('invalid_grant'); }
  if (upstream.user_id !== c.owner || typeof upstream.access_token !== 'string' || !Number.isFinite(upstream.expires_in) || upstream.expires_in <= 0) return error('access_denied');
  const issued = now();
  const expires = Math.floor(Math.min(upstream.expires_in, 21600));
  return json({ access_token: seal(c.key, 'access', { iss: c.origin, aud: c.resource, sub: c.owner, clientId: c.clientId, scope, monzoToken: upstream.access_token, iat: issued, exp: issued + expires }), token_type: 'Bearer', expires_in: expires, scope });
}
