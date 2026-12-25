import { ConfigurationError } from './errors.mjs';

export function productionOrigin(env = process.env) {
  const value = env.PUBLIC_URL || (env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (!value) throw new ConfigurationError('PUBLIC_URL', 'Missing production URL');
  let url;
  try { url = new URL(value); } catch { throw new ConfigurationError('PUBLIC_URL', 'Configure a valid HTTPS production origin'); }
  if (url.protocol !== 'https:' || url.origin !== value) throw new ConfigurationError('PUBLIC_URL', 'Configure a valid HTTPS production origin');
  return url.origin;
}

export function config(env = process.env) {
  const names = ['MONZO_CLIENT_ID', 'MONZO_CLIENT_SECRET', 'MONZO_USER_ID', 'TOKEN_KEY'];
  for (const name of names) if (!env[name]) throw new ConfigurationError(name, `Missing ${name}`);
  const origin = productionOrigin(env);
  if (!/^oauth(?:2)?client_[A-Za-z0-9]+$/.test(env.MONZO_CLIENT_ID)) throw new ConfigurationError('MONZO_CLIENT_ID', 'Invalid Monzo client ID');
  const clientId = env.MCP_CLIENT_ID || undefined;
  if (Boolean(clientId) !== Boolean(env.MCP_REDIRECT_URI) || (!clientId && env.MCP_CLIENT_SECRET)) throw new ConfigurationError('MCP_CLIENT_ID', 'Configure both static MCP client ID and redirect URI');
  let redirect;
  try { redirect = clientId ? new URL(env.MCP_REDIRECT_URI) : undefined; } catch { throw new ConfigurationError('MCP_REDIRECT_URI', 'Configure a valid HTTPS static client redirect URI'); }
  const publicClient = Boolean(clientId && !env.MCP_CLIENT_SECRET);
  if (redirect && (redirect.protocol !== 'https:' || redirect.hash || redirect.username || redirect.password)) throw new ConfigurationError('MCP_REDIRECT_URI', 'Configure a valid HTTPS static client redirect URI');
  const key = Buffer.from(env.TOKEN_KEY, 'base64url');
  if (key.length !== 32) throw new ConfigurationError('TOKEN_KEY', 'TOKEN_KEY must be 32 random bytes in base64url');
  return {
    origin, resource: `${origin}/api/mcp`, callback: `${origin}/oauth/monzo/callback`,
    monzoClientId: env.MONZO_CLIENT_ID, monzoClientSecret: env.MONZO_CLIENT_SECRET, owner: env.MONZO_USER_ID,
    clientId, clientSecret: env.MCP_CLIENT_SECRET, publicClient, redirect: redirect?.href, key,
  };
}
