import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { challenge, equal, now, seal, unseal } from './crypto.mjs';

export const scope = 'monzo:read';
export const authMethods = ['none', 'client_secret_basic', 'client_secret_post'];
const clientPrefix = 'mcp_';
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];

export function validRedirect(value) {
  if (typeof value !== 'string' || value.length > 1024 || /[\u0000-\u0020]/.test(value))
    return false;
  try {
    const url = new URL(value);
    if (url.hash || url.username || url.password) return false;
    return (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && loopbackHosts.includes(url.hostname))
    );
  } catch {
    return false;
  }
}

export function loopbackRedirect(value) {
  if (!validRedirect(value)) return false;
  const url = new URL(value);
  return url.protocol === 'http:' && loopbackHosts.includes(url.hostname);
}

export function matchesRedirect(registered, requested) {
  if (!validRedirect(requested)) return false;
  return registered.some((uri) => {
    if (uri === requested) return true;
    if (!loopbackRedirect(uri) || !loopbackRedirect(requested)) return false;
    // RFC 8252 allows an ephemeral port only for loopback redirects. Preserve
    // exact matching for the scheme, hostname, path and query string.
    const withoutPort = (value) =>
      value.replace(/^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d+)?(?=\/|\?|$)/, '$1');
    return withoutPort(uri) === withoutPort(requested);
  });
}

function redirects(values, allowUnsupported = false) {
  if (
    !Array.isArray(values) ||
    values.length < 1 ||
    values.length > 5 ||
    !values.every((value) => typeof value === 'string' && value.length <= 1024) ||
    (!allowUnsupported && !values.every(validRedirect))
  )
    throw new Error('Invalid redirect URIs');
  const supported = values.filter(validRedirect);
  if (!supported.length) throw new Error('Invalid redirect URIs');
  return [...new Set(supported)];
}

function clientName(value) {
  return typeof value === 'string' ? value.slice(0, 100) : 'MCP client';
}

export function registerClient(body, c) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new Error('Invalid client metadata');
  const redirectUris = redirects(body.redirect_uris, true);
  const method = body.token_endpoint_auth_method ?? 'client_secret_basic';
  if (!authMethods.includes(method)) throw new Error('Unsupported client authentication method');
  if (
    body.grant_types &&
    (!Array.isArray(body.grant_types) || !body.grant_types.includes('authorization_code'))
  )
    throw new Error('Authorization code grant required');
  if (
    body.response_types &&
    (!Array.isArray(body.response_types) || !body.response_types.includes('code'))
  )
    throw new Error('Code response type required');
  const secret = method === 'none' ? undefined : randomBytes(32).toString('base64url');
  const issuedAt = now();
  const client = {
    issuer: c.origin,
    redirectUris,
    method,
    name: clientName(body.client_name),
    secretHash: secret ? challenge(secret) : undefined,
    exp: Number.MAX_SAFE_INTEGER,
  };
  const id = clientPrefix + seal(c.key, 'registration', client);
  return {
    client_id: id,
    client_id_issued_at: issuedAt,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    redirect_uris: redirectUris,
    token_endpoint_auth_method: method,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    scope,
    client_name: client.name,
  };
}

// Limit CIMD requests to globally routable addresses. Resolve once and connect
// to that exact address with TLS verification for the original hostname.
const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
])
  blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
])
  blocked.addSubnet(address, prefix, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
export function publicAddress(address, family) {
  return family === 4
    ? !blocked.check(address, 'ipv4')
    : family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

export function metadataUrl(id) {
  if (typeof id !== 'string' || id.length > 1024) throw new Error('Invalid client ID');
  const url = new URL(id);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    url.port ||
    url.pathname === '/' ||
    isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
    !url.hostname.includes('.')
  )
    throw new Error('Invalid metadata URL');
  return url;
}

export async function fetchClientMetadata(id) {
  const url = metadataUrl(id);
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address, family }) => !publicAddress(address, family)))
    throw new Error('Untrusted metadata address');
  const { address, family } = addresses[0];
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: 'GET',
        agent: false,
        headers: { Accept: 'application/json' },
        lookup: (_, options, callback) =>
          options.all ? callback(null, [{ address, family }]) : callback(null, address, family),
      },
      (res) => {
        if (
          res.statusCode !== 200 ||
          !/^application\/(?:[a-z0-9.+-]+\+)?json(?:;|$)/i.test(res.headers['content-type'] ?? '')
        ) {
          res.resume();
          reject(new Error('Invalid metadata response'));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 16384) req.destroy(new Error('Metadata too large'));
          else chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    const timeout = setTimeout(() => req.destroy(new Error('Metadata timeout')), 5000);
    req.on('close', () => clearTimeout(timeout));
    req.on('error', reject);
    req.end();
  });
}

export async function resolveClient(c, id, load = fetchClientMetadata) {
  if (equal(id, c.clientId)) {
    return {
      id,
      redirectUris: [c.redirect],
      method: c.publicClient ? 'none' : 'legacy',
      secret: c.clientSecret,
      name: 'Configured MCP client',
      trusted: true,
    };
  }
  if (typeof id !== 'string') throw new Error('Invalid client ID');
  if (id.startsWith(clientPrefix)) {
    const data = unseal(c.key, 'registration', id.slice(clientPrefix.length));
    if (data.issuer !== c.origin || !authMethods.includes(data.method))
      throw new Error('Invalid client registration');
    return {
      id,
      redirectUris: redirects(data.redirectUris),
      method: data.method,
      secretHash: data.secretHash,
      name: data.name,
      trusted: false,
    };
  }
  metadataUrl(id);
  const body = await load(id);
  if (body?.client_id !== id) throw new Error('Client metadata ID mismatch');
  const methods = body.token_endpoint_auth_methods_supported ?? [
    body.token_endpoint_auth_method ?? 'none',
  ];
  if (!Array.isArray(methods) || !methods.includes('none'))
    throw new Error('Unsupported metadata client authentication');
  return {
    id,
    redirectUris: redirects(body.redirect_uris),
    method: 'none',
    name: clientName(body.client_name),
    trusted: false,
  };
}

export function authenticates(client, method, secret) {
  if (client.method === 'none') return method === 'none' && !secret;
  if (client.method === 'legacy')
    return (
      ['client_secret_basic', 'client_secret_post'].includes(method) && equal(secret, client.secret)
    );
  return (
    method === client.method &&
    typeof secret === 'string' &&
    equal(challenge(secret), client.secretHash)
  );
}
