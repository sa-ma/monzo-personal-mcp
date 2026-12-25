import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { authorize, approve, callback, metadata, register, token } from '../lib/oauth.mjs';
import { metadataUrl, publicAddress, resolveClient } from '../lib/clients.mjs';
import { challenge } from '../lib/crypto.mjs';
import { verify } from '../api/mcp.js';

const c = { origin: 'https://server.example', resource: 'https://server.example/api/mcp', callback: 'https://server.example/oauth/monzo/callback', clientId: 'https://chatgpt.com/oauth/client.json', redirect: 'https://chatgpt.com/connector_platform_oauth_redirect', publicClient: true, monzoClientId: 'oauth2client_test', monzoClientSecret: 'secret', owner: 'user_owner', key: randomBytes(32) };
const verifier = randomBytes(32).toString('base64url');
const registerRequest = body => new Request(`${c.origin}/oauth/register`, { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(body) });
const authRequest = (clientId, uri) => new Request(`${c.origin}/oauth/authorize?${new URLSearchParams({client_id:clientId,redirect_uri:uri,response_type:'code',state:'client-state',code_challenge_method:'S256',code_challenge:challenge(verifier),resource:c.resource,scope:'monzo:read'})}`);
const formRequest = (path, form, headers={}) => new Request(c.origin+path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(form)});
const tokenRequest = (id, uri, code, secret, v=verifier) => formRequest('/oauth/token',{grant_type:'authorization_code',client_id:id,redirect_uri:uri,code,code_verifier:v,...(secret?{client_secret:secret}:{})});
const newProcess = () => ({...c,key:Buffer.from(c.key)});
const cookieValue = response => response.headers.getSetCookie()[0].split(';')[0];

async function finishAuthorization(client, redirect, resolve) {
  const start=await authorize(authRequest(client,redirect),newProcess(),resolve);
  assert.equal(start.status,200);
  const page=await start.text();
  assert.ok(page.includes('Continue to Monzo'));
  assert.ok(page.includes('Client-provided name'));
  const pending=page.match(/name="request" value="([^"]+)"/)[1];
  const consentForm={request:pending,decision:'approve'};
  assert.equal((await approve(formRequest('/oauth/authorize',consentForm,{origin:c.origin}),newProcess())).status,400);
  const cookies={origin:c.origin,cookie:cookieValue(start)};
  const denied=await approve(formRequest('/oauth/authorize',{...consentForm,decision:'deny'},cookies),newProcess());
  assert.equal(new URL(denied.headers.get('location')).searchParams.get('error'),'access_denied');
  const accepted=await approve(formRequest('/oauth/authorize',consentForm,cookies),newProcess());
  assert.equal(accepted.status,303);
  const upstream=new URL(accepted.headers.get('location'));
  assert.equal(upstream.origin,'https://auth.monzo.com');
  const callbackUrl=new URL(c.callback); callbackUrl.search=new URLSearchParams({state:upstream.searchParams.get('state'),code:'monzo-single-use-code'});
  assert.equal(callback(new Request(callbackUrl),newProcess()).status,400);
  const returned=callback(new Request(callbackUrl,{headers:{cookie:cookieValue(accepted)}}),newProcess());
  assert.ok(returned.headers.getSetCookie()[0].includes('Max-Age=0'));
  const response=await returned.text();
  const link=new URL(response.match(/href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(link.origin,new URL(redirect).origin);
  assert.equal(link.pathname,new URL(redirect).pathname);
  assert.equal(link.searchParams.get('state'),'client-state');
  assert.equal(link.searchParams.get('iss'),c.origin);
  return link.searchParams.get('code');
}

test('DCR creates stateless public and confidential clients with exact redirects', async () => {
  const uri='http://127.0.0.1:41234/callback';
  const discovery=await metadata(c).json();
  assert.equal(discovery.registration_endpoint,`${c.origin}/oauth/register`);
  assert.equal(discovery.client_id_metadata_document_supported,true);
  assert.equal((await register(registerRequest({redirect_uris:['http://evil.example/callback']}),c)).status,400);
  const reg=await register(registerRequest({redirect_uris:['http://127.0.0.1/callback'],token_endpoint_auth_method:'none',client_name:'Local agent',grant_types:['authorization_code','refresh_token']}),c);
  assert.equal(reg.status,201);
  const client=await reg.json();
  assert.deepEqual(client.grant_types,['authorization_code']); assert.equal(client.client_secret,undefined);
  assert.equal(client.redirect_uris[0], 'http://127.0.0.1/callback');
  assert.equal((await authorize(authRequest(client.client_id,'http://127.0.0.1:41235/different-path'),newProcess())).status,400);
  assert.equal((await authorize(authRequest(client.client_id,'http://127.0.0.1:41235/callback'),newProcess())).status,200);
  const authCode=await finishAuthorization(client.client_id,uri);
  const another=await (await register(registerRequest({redirect_uris:[uri],token_endpoint_auth_method:'none'}),c)).json();
  assert.equal((await token(tokenRequest(another.client_id,uri,authCode),newProcess(),()=>assert.fail('swapped client'))).status,400);
  assert.equal((await token(tokenRequest(client.client_id,uri,authCode,undefined,'x'.repeat(43)),newProcess(),()=>assert.fail('bad PKCE'))).status,400);
  assert.equal((await token(tokenRequest(client.client_id,'http://127.0.0.1:41235/callback',authCode),newProcess(),()=>assert.fail('changed port at token exchange'))).status,400);
  const result=await token(tokenRequest(client.client_id,uri,authCode),newProcess(),async(_,code)=>{assert.equal(code,'monzo-single-use-code');return {user_id:c.owner,access_token:'mock-token',expires_in:300};});
  assert.equal(result.status,200);
  const session=await result.json();
  assert.equal((await verify(new Request(c.resource),session.access_token,newProcess())).clientId,client.client_id);
  assert.equal(await verify(new Request(c.resource),session.access_token,{...c,owner:'other'}),undefined);
  const conf=await (await register(registerRequest({redirect_uris:['https://agent.example/callback'],token_endpoint_auth_method:'client_secret_post'}),c)).json();
  assert.equal(conf.client_secret.length,43);
  const confCode=await finishAuthorization(conf.client_id,'https://agent.example/callback');
  assert.equal((await token(tokenRequest(conf.client_id,'https://agent.example/callback',confCode,'wrong'),newProcess(),()=>assert.fail('bad secret'))).status,401);
  assert.equal((await token(tokenRequest(conf.client_id,'https://agent.example/callback',confCode,conf.client_secret),newProcess(),async()=>({user_id:c.owner,access_token:'mock-token',expires_in:300}))).status,200);
});

test('CIMD matches metadata ID and redirects and blocks private network addresses', async()=>{
  const id='https://agent.example/oauth/client.json', uri='https://agent.example/callback';
  const load = (config,clientId)=>resolveClient(config,clientId,async ()=>({client_id:id,redirect_uris:[uri],client_name:'Other assistant',token_endpoint_auth_methods_supported:['none','private_key_jwt']}));
  await assert.rejects(resolveClient(c,id,async()=>({client_id:'https://different.example/client.json',redirect_uris:[uri]})),/mismatch/);
  assert.equal((await authorize(authRequest(id,'https://elsewhere.example/callback'),c,load)).status,400);
  const code=await finishAuthorization(id,uri,load);
  const receipt=await token(tokenRequest(id,uri,code),newProcess(),async()=>({user_id:c.owner,access_token:'mock-token',expires_in:300}),load);
  assert.equal(receipt.status,200);
  for(const invalid of ['http://example.com/client.json','https://127.0.0.1/client.json','https://[::1]/client.json','https://username:password@example.com/client.json','https://example.com:8443/client.json']) assert.throws(()=>metadataUrl(invalid));
  for(const address of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','100.64.0.1']) assert.equal(publicAddress(address,4),false);
  for(const address of ['::1','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1']) assert.equal(publicAddress(address,6),false);
  assert.equal(publicAddress('8.8.8.8',4),true);
  assert.equal(publicAddress('2606:4700::1111',6),true);
});

test('the existing pre-registered public client remains compatible', async () => {
  const start = await authorize(authRequest(c.clientId,c.redirect),c);
  assert.equal(start.status,302);
  const upstream = new URL(start.headers.get('location'));
  const cb = new URL(c.callback);
  cb.search = new URLSearchParams({ state: upstream.searchParams.get('state'), code:'existing-client-code' });
  assert.equal(callback(new Request(cb), c).status, 400);
  const page = await callback(new Request(cb, {headers:{cookie:cookieValue(start)}}),c).text();
  const link = new URL(page.match(/href="([^"]+)"/)[1].replaceAll('&amp;','&'));
  const result = await token(tokenRequest(c.clientId,c.redirect,link.searchParams.get('code')),c,async()=>({user_id:c.owner,access_token:'mock-token',expires_in:300}));
  assert.equal(result.status,200);
});

test('public registration endpoint permits browser preflight', async () => {
  const { default: endpoint } = await import('../api/oauth/register.js');
  const preflight = await endpoint.fetch(new Request(c.origin+'/oauth/register',{method:'OPTIONS'}));
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),'*');
  assert.match(preflight.headers.get('access-control-allow-methods'),/POST/);
});


test('DCR accepts the supported subset of mixed Cursor callbacks', async () => {
  const supported = ['https://cursor.example/callback', 'http://localhost/callback'];
  const unsupported = 'cursor://anysphere.cursor-mcp/oauth2/callback';
  const reg = await register(registerRequest({redirect_uris:[unsupported, ...supported], token_endpoint_auth_method:'none'}),c);
  assert.equal(reg.status,201);
  const client = await reg.json();
  assert.deepEqual(client.redirect_uris, supported);
  assert.equal((await authorize(authRequest(client.client_id,unsupported),c)).status,400);
  assert.equal((await authorize(authRequest(client.client_id,'http://localhost:54321/callback'),c)).status,200);
  assert.equal((await register(registerRequest({redirect_uris:[unsupported], token_endpoint_auth_method:'none'}),c)).status,400);
});
