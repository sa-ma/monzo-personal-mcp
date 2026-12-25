import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { config, productionOrigin } from '../lib/config.mjs';
import { setupPage } from '../api/setup.js';

const env = { VERCEL_PROJECT_PRODUCTION_URL: 'personal.example', MONZO_CLIENT_ID: 'oauth2client_123', MONZO_CLIENT_SECRET: 'never-disclose-client-secret', MONZO_USER_ID: 'user_private', TOKEN_KEY: randomBytes(32).toString('base64url') };

test('the production domain is detected and explicit override takes priority', () => {
  assert.equal(productionOrigin(env), 'https://personal.example');
  assert.equal(config(env).callback, 'https://personal.example/oauth/monzo/callback');
  assert.equal(config(env).clientId, undefined);
  assert.equal(config({ ...env, MCP_CLIENT_ID: 'known-client', MCP_REDIRECT_URI: 'https://client.example/callback' }).publicClient, true);
  assert.equal(config({ ...env, PUBLIC_URL: 'https://override.example' }).resource, 'https://override.example/api/mcp');
  assert.throws(() => config({ ...env, MONZO_CLIENT_ID: `${env.MONZO_CLIENT_ID}${env.MONZO_CLIENT_ID}` }), /Invalid Monzo client ID/);
});

test('setup page is available before configuration and never reveals credentials', async () => {
  const pending = await setupPage({ VERCEL_PROJECT_PRODUCTION_URL: 'personal.example' }).text();
  assert.doesNotMatch(pending, /class="status"/);
  assert.match(pending, /https:\/\/personal\.example\/oauth\/monzo\/callback/);
  const response = setupPage(env);
  const body = await response.text();
  assert.doesNotMatch(body, /class="status"/);
  assert.match(body, /<div class="github-ribbon"><a href="https:\/\/github\.com\/sa-ma\/monzo-personal-mcp"[^>]+>View on GitHub<\/a><\/div>/);
  assert.doesNotMatch(body, /Source code and setup instructions/);
  assert.match(body, /https:\/\/personal\.example\/api\/mcp/);
  for (const key of ['MONZO_CLIENT_ID', 'MONZO_CLIENT_SECRET', 'MONZO_USER_ID', 'TOKEN_KEY']) assert.ok(!body.includes(env[key]));
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
});


test('malformed URL configuration identifies the field without exposing its value', () => {
  for (const [field, values] of [['PUBLIC_URL', { PUBLIC_URL: 'private invalid URL' }], ['MCP_REDIRECT_URI', { MCP_CLIENT_ID:'client', MCP_REDIRECT_URI:'private invalid callback' }]]) {
    assert.throws(() => config({...env,...values}), error => error.name === 'ConfigurationError' && error.field === field && !error.message.includes('private'));
  }
});
