import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

async function check(value) {
  const origin = new URL(value).origin;
  if (!value.startsWith('https://') || !origin.startsWith('https://')) throw new Error('Supply the production HTTPS origin');
  const resource = `${origin}/api/mcp`;
  const options = { redirect: 'error', signal: AbortSignal.timeout(15_000), cache: 'no-store' };
  const [metadata, protectedResource, unauthorized] = await Promise.all([
    fetch(`${origin}/.well-known/oauth-authorization-server`, options),
    fetch(`${origin}/.well-known/oauth-protected-resource`, options),
    fetch(resource, { ...options, method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }),
  ]);
  assert.equal(metadata.status, 200, 'OAuth metadata must be available');
  assert.equal(protectedResource.status, 200, 'Protected resource metadata must be available');
  assert.equal(unauthorized.status, 401, 'Unauthenticated MCP requests must be rejected');
  const auth = await metadata.json();
  const protectedData = await protectedResource.json();
  assert.equal(auth.issuer, origin);
  assert.equal(protectedData.resource, resource);
  assert.ok(protectedData.authorization_servers.includes(origin));
  assert.equal(auth.authorization_endpoint, `${origin}/oauth/authorize`);
  assert.equal(auth.registration_endpoint, `${origin}/oauth/register`);
  assert.ok(auth.client_id_metadata_document_supported, 'CIMD must be enabled');
  assert.ok(auth.code_challenge_methods_supported.includes('S256'));
  const callback = 'http://127.0.0.1:53682/diagnostic-callback';
  const registration = await fetch(auth.registration_endpoint,{...options,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'Monzo setup diagnostic',redirect_uris:[callback],token_endpoint_auth_method:'none',grant_types:['authorization_code'],response_types:['code']})});
  assert.equal(registration.status,201,'Dynamic registration must succeed');
  const client = await registration.json();
  assert.equal(client.redirect_uris[0],callback);
  const authorize = new URL(auth.authorization_endpoint);
  authorize.search = new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:'code',state:randomBytes(16).toString('hex'),code_challenge_method:'S256',code_challenge:randomBytes(32).toString('base64url'),resource,scope:'monzo:read'});
  const consent = await fetch(authorize,options);
  assert.equal(consent.status,200,'New client must receive a consent page');
  const html = await consent.text();
  const pending = html.match(/name="request" value="([^"]+)"/)?.[1];
  const cookie = consent.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(pending && cookie,'Consent must be browser-bound');
  const redirect = await fetch(auth.authorization_endpoint,{...options,method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded',Origin:origin,Cookie:cookie},body:new URLSearchParams({request:pending,decision:'approve'})});
  assert.equal(redirect.status,302,'Approved OAuth must redirect to Monzo');
  const destination = new URL(redirect.headers.get('location'));
  assert.equal(destination.origin,'https://auth.monzo.com');
  assert.equal(destination.searchParams.get('redirect_uri'),`${origin}/oauth/monzo/callback`);
  assert.ok(/^oauth(?:2)?client_[A-Za-z0-9]+$/.test(destination.searchParams.get('client_id') ?? ''),'Monzo client ID has an invalid format');
  console.log('PASS: OAuth discovery, unauthenticated MCP challenge, dynamic client registration, consent and Monzo redirect. Complete live authentication from your preferred MCP client to verify account access.');
}

check(process.argv[2] ?? '').catch(error => {
  console.error(error instanceof assert.AssertionError ? `FAIL: ${error.message.split('\n')[0]}` : 'FAIL: Could not reach or validate the deployment. Check the production URL and environment configuration.');
  process.exitCode=1;
});
