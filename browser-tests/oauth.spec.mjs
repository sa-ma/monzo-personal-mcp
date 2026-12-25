import { test, expect, chromium } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authorize, approve, callback, register } from '../lib/oauth.mjs';
import { challenge } from '../lib/crypto.mjs';

let server, loopbackServer, ipv6Server, browser, dir, config, context, page;
const clientRedirect = 'https://assistant.example/callback';
let loopbackRedirect, ipv6Redirect;
const verifier = randomBytes(32).toString('base64url');

async function handle(incoming, outgoing) {
  try {
    const host = incoming.headers.host;
    if (host === 'auth.monzo.com') {
      const target = new URL(incoming.url,'https://auth.monzo.com');
      const callbackUrl = new URL(target.searchParams.get('redirect_uri'));
      callbackUrl.search = new URLSearchParams({code:'mock-monzo-code',state:target.searchParams.get('state')});
      outgoing.writeHead(200,{'Content-Type':'text/html'}).end(`<h1>Monzo stand-in</h1><a href="${callbackUrl.href.replaceAll('&','&amp;')}">Return from Monzo</a>`);
      return;
    }
    if (host === 'assistant.example') {
      outgoing.writeHead(200,{'Content-Type':'text/html'}).end('<h1>Client callback</h1>');
      return;
    }
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const url = new URL(incoming.url, config.origin);
    const request = new Request(url, {
      method: incoming.method,
      headers: incoming.headers,
      ...(!['GET', 'HEAD'].includes(incoming.method) ? { body: Buffer.concat(chunks) } : {}),
    });
    let response;
    if (url.pathname === '/oauth/register') response = await register(request, config);
    else if (url.pathname === '/oauth/authorize') response = await (request.method === 'POST' ? approve(request, config) : authorize(request, config));
    else if (url.pathname === '/oauth/monzo/callback') response = callback(request, config);
    else response = new Response('Not found', { status: 404 });
    outgoing.statusCode = response.status;
    for (const [key, value] of response.headers) if (key !== 'set-cookie') outgoing.setHeader(key, value);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500).end('Test server error');
  }
}

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'monzo-oauth-browser-'));
  const keyPath = join(dir, 'key.pem');
  const certPath = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  server = createServer({ key: await readFile(keyPath), cert: await readFile(certPath) }, handle);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  loopbackServer = createHttpServer((req,res) => res.writeHead(200,{'Content-Type':'text/html'}).end('<h1>Client callback</h1>'));
  await new Promise((resolve,reject) => { loopbackServer.once('error',reject); loopbackServer.listen(0,'127.0.0.1',resolve); });
  loopbackRedirect = `http://localhost:${loopbackServer.address().port}/callback`;
  ipv6Server = createHttpServer((req,res) => res.writeHead(200,{'Content-Type':'text/html'}).end('<h1>Client callback</h1>'));
  await new Promise((resolve,reject) => { ipv6Server.once('error',reject); ipv6Server.listen(0,'::1',resolve); });
  ipv6Redirect = `http://[::1]:${ipv6Server.address().port}/callback`;
  const port = server.address().port;
  // Real browser networking and redirects, with every external hostname mapped
  // to a local test server or denied. No third-party credentials or calls.
  browser = await chromium.launch({ args: ['--no-proxy-server','--disable-quic', `--host-resolver-rules=MAP auth.monzo.com 127.0.0.1:${port}, MAP assistant.example 127.0.0.1:${port}, MAP localhost 127.0.0.1, EXCLUDE 127.0.0.1, EXCLUDE [::1], EXCLUDE ::1, MAP * ~NOTFOUND`] });
  const origin = `https://127.0.0.1:${port}`;
  config = { origin, resource: `${origin}/api/mcp`, callback: `${origin}/oauth/monzo/callback`, clientId: 'preconfigured', redirect: clientRedirect, publicClient: true, monzoClientId: 'oauthclient_test', monzoClientSecret: 'mock-secret', owner: 'user_test', key: randomBytes(32) };
});

test.beforeEach(async () => { context = await browser.newContext({ ignoreHTTPSErrors: true }); page = await context.newPage(); });
test.afterEach(async () => { await context?.close(); });
test.afterAll(async () => {
  await browser?.close();
  for (const instance of [server,loopbackServer,ipv6Server]) {
    if (instance) { const closed = new Promise(resolve=>instance.close(resolve)); instance.closeAllConnections(); await closed; }
  }
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function registerClient(request, uri) {
  const response = await request.post(`${config.origin}/oauth/register`, { data: { client_name: 'Test assistant', redirect_uris: [uri], token_endpoint_auth_method: 'none' } });
  expect(response.status()).toBe(201);
  return (await response.json()).client_id;
}

function authorizationUrl(id, redirect) {
  const url = new URL(`${config.origin}/oauth/authorize`);
  url.search = new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', state: 'assistant-state', code_challenge_method: 'S256', code_challenge: challenge(verifier), resource: config.resource, scope: 'monzo:read' });
  return url.href;
}

test('real Chromium submits consent, follows the Monzo redirect, and returns to an ephemeral loopback port', async ({ request }) => {
  const id = await registerClient(request, 'http://localhost/callback');
  await page.goto(authorizationUrl(id, loopbackRedirect));
  await expect(page.getByText('A local application will receive this redirect.')).toBeVisible();
  const approval = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/oauth/authorize'));
  await page.getByRole('button', { name: 'Continue to Monzo' }).click();
  expect((await approval).headers().origin).toBe(config.origin);
  await expect(page.getByRole('heading', { name: 'Monzo stand-in' })).toBeVisible();
  await page.getByRole('link', { name: 'Return from Monzo' }).click();
  await page.getByRole('link', { name: 'I have approved — continue' }).click();
  await expect(page.getByRole('heading', { name: 'Client callback' })).toBeVisible();
  const destination = new URL(page.url());
  expect(destination.origin + destination.pathname).toBe(loopbackRedirect);
  expect(destination.searchParams.get('state')).toBe('assistant-state');
  expect(destination.searchParams.has('code')).toBe(true);
});

test('real Chromium can cancel consent to the registered HTTPS callback', async ({ request }) => {
  const id = await registerClient(request, clientRedirect);
  await page.goto(authorizationUrl(id, clientRedirect));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Client callback' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('error')).toBe('access_denied');
});

test('a preconfigured client must complete Monzo callback in the originating browser', async () => {
  await page.goto(authorizationUrl(config.clientId, clientRedirect));
  await expect(page.getByRole('heading', { name: 'Monzo stand-in' })).toBeVisible();
  const callbackUrl = await page.getByRole('link', { name: 'Return from Monzo' }).getAttribute('href');
  const otherContext = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const other = await otherContext.newPage();
    const result = await other.goto(callbackUrl);
    expect(result.status()).toBe(400);
  } finally { await otherContext.close(); }
  await page.getByRole('link', { name: 'Return from Monzo' }).click();
  await expect(page.getByRole('link', { name: 'I have approved — continue' })).toBeVisible();
});


test('real Chromium cancels consent to an IPv6 loopback callback', async ({ request }) => {
  const id = await registerClient(request, 'http://[::1]/callback');
  await page.goto(authorizationUrl(id, ipv6Redirect));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Client callback' })).toBeVisible();
  const destination = new URL(page.url());
  expect(destination.origin + destination.pathname).toBe(ipv6Redirect);
  expect(destination.searchParams.get('state')).toBe('assistant-state');
  expect(destination.searchParams.get('error')).toBe('access_denied');
  expect(destination.searchParams.has('code')).toBe(false);
});
