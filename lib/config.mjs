export function productionOrigin(env = process.env) {
  const value = env.PUBLIC_URL || (env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (!value) throw new Error('Missing production URL');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw new Error('Configure a valid HTTPS production origin');
  return url.origin;
}

export function config(env = process.env) {
  const names = ['MONZO_CLIENT_ID', 'MONZO_CLIENT_SECRET', 'MONZO_USER_ID', 'TOKEN_KEY'];
  for (const name of names) if (!env[name]) throw new Error(`Missing ${name}`);
  const origin = productionOrigin(env);
  if (!/^oauth(?:2)?client_[A-Za-z0-9]+$/.test(env.MONZO_CLIENT_ID)) throw new Error('Invalid Monzo client ID');
  const clientId = env.MCP_CLIENT_ID || 'https://chatgpt.com/oauth/client.json';
  const redirect = new URL(env.MCP_REDIRECT_URI || 'https://chatgpt.com/connector_platform_oauth_redirect');
  const publicClient = clientId === 'https://chatgpt.com/oauth/client.json' && redirect.href === 'https://chatgpt.com/connector_platform_oauth_redirect';
  if (!publicClient && !env.MCP_CLIENT_SECRET) throw new Error('Missing MCP_CLIENT_SECRET');
  if (redirect.protocol !== 'https:' || redirect.hash || redirect.username || redirect.password) throw new Error('Configure valid HTTPS URLs');
  const key = Buffer.from(env.TOKEN_KEY, 'base64url');
  if (key.length !== 32) throw new Error('TOKEN_KEY must be 32 random bytes in base64url');
  return {
    origin, resource: `${origin}/api/mcp`, callback: `${origin}/oauth/monzo/callback`,
    monzoClientId: env.MONZO_CLIENT_ID, monzoClientSecret: env.MONZO_CLIENT_SECRET, owner: env.MONZO_USER_ID,
    clientId, clientSecret: env.MCP_CLIENT_SECRET, publicClient, redirect: redirect.href, key,
  };
}
