export function config(env = process.env) {
  const names = ['PUBLIC_URL', 'MONZO_CLIENT_ID', 'MONZO_CLIENT_SECRET', 'MONZO_USER_ID', 'MCP_CLIENT_ID', 'MCP_CLIENT_SECRET', 'MCP_REDIRECT_URI', 'TOKEN_KEY'];
  for (const name of names) if (!env[name]) throw new Error(`Missing ${name}`);
  const origin = new URL(env.PUBLIC_URL);
  const redirect = new URL(env.MCP_REDIRECT_URI);
  if (origin.protocol !== 'https:' || origin.origin !== env.PUBLIC_URL || redirect.protocol !== 'https:' || redirect.hash || redirect.username || redirect.password) throw new Error('Configure valid HTTPS URLs');
  const key = Buffer.from(env.TOKEN_KEY, 'base64url');
  if (key.length !== 32) throw new Error('TOKEN_KEY must be 32 random bytes in base64url');
  return {
    origin: origin.origin, resource: `${origin.origin}/api/mcp`, callback: `${origin.origin}/oauth/monzo/callback`,
    monzoClientId: env.MONZO_CLIENT_ID, monzoClientSecret: env.MONZO_CLIENT_SECRET, owner: env.MONZO_USER_ID,
    clientId: env.MCP_CLIENT_ID, clientSecret: env.MCP_CLIENT_SECRET, redirect: redirect.href, key,
  };
}
