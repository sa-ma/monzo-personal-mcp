import { randomBytes } from 'node:crypto';
import { productionOrigin } from '../lib/config.mjs';

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function setupPage(env = process.env) {
  let origin = '';
  try { origin = productionOrigin(env); } catch { /* Show setup guidance if the domain is not configured. */ }
  const callback = origin ? `${origin}/oauth/monzo/callback` : 'https://YOUR-VERCEL-DOMAIN/oauth/monzo/callback';
  const mcp = origin ? `${origin}/api/mcp` : 'https://YOUR-VERCEL-DOMAIN/api/mcp';
  const nonce = randomBytes(16).toString('base64');
  const copy = (id, value) => `<div class="copy"><code id="${id}">${escape(value)}</code><button type="button" data-copy="${id}">Copy</button></div>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Set up Monzo Personal MCP</title><style nonce="${nonce}">
  :root {
    color-scheme: light;
    --ink: #202124;
    --muted: #5f6368;
    --border: #dadce0;
    --accent: #1a73e8;
    --canvas: #f1f3f4;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--canvas);
    color: var(--ink);
    font: 15px/1.65 Arial, Helvetica, sans-serif;
  }
  main {
    width: min(816px, calc(100% - 48px));
    min-height: 1056px;
    margin: 32px auto 48px;
    padding: 76px 88px 64px;
    background: #fff;
    border: 1px solid var(--border);
    box-shadow: 0 1px 4px #2021240d;
  }
  header { margin-bottom: 32px; }
  h1 {
    margin: 0 0 12px;
    font-size: 32px;
    font-weight: 500;
    letter-spacing: -.6px;
    line-height: 1.25;
  }
  h2 {
    margin: 0 0 12px;
    font-size: 21px;
    line-height: 1.35;
    font-weight: 600;
  }
  p { margin: 0 0 14px; }
  header > p { color: var(--muted); font-size: 15px; }
  a { color: #1967d2; text-decoration: underline; text-underline-offset: 2px; }
  a:hover { color: #174ea6; }
  .external-arrow { display: inline-block; font-size: 10px; line-height: 1; text-decoration: none; vertical-align: 1px; margin-left: 2px; }
  section { margin: 34px 0 0; }
  ol, ul { margin: 12px 0 16px; padding-left: 26px; }
  li { margin: 4px 0; padding-left: 3px; }
  .copy {
    display: flex;
    align-items: center;
    gap: 14px;
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 8px 10px 8px 12px;
    background: #f8f9fa;
    margin: 12px 0 16px;
    min-height: 44px;
  }
  code { font: 13px/1.6 ui-monospace, SFMono-Regular, Consolas, monospace; overflow-wrap: anywhere; color: var(--ink); }
  .copy code { flex: 1; min-width: 0; }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: #fff;
    color: #1967d2;
    padding: 6px 11px;
    font: 500 13px/1.4 Arial, Helvetica, sans-serif;
    cursor: pointer;
    white-space: nowrap;
  }
  button:hover { background: #f1f3f4; }
  button.primary { border: 1px solid #a8c7fa; background: #e8f0fe; color: #174ea6; }
  button.primary:hover { background: #d2e3fc; }
  button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .vars {
    list-style: none;
    margin: 14px 0 18px;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .vars li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: baseline;
    gap: 14px;
    margin: 0;
    padding: 9px 4px;
    border-bottom: 1px solid var(--border);
  }
  .vars code { font-weight: 600; }
  .vars span { color: var(--muted); font-size: 14px; }
  .generate { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 14px 0 6px; }
  .generate + .copy { margin-top: 8px; }
  #feedback { color: #137333; font-size: 13px; margin: 10px 0 0; }
  #feedback:empty { display: none; }
  footer { margin-top: 34px; padding-top: 16px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; line-height: 1.6; }
  @media (max-width: 680px) {
    main { width: calc(100% - 24px); margin: 12px auto 24px; padding: 44px 30px; min-height: auto; }
    h1 { font-size: 28px; }
    h2 { font-size: 20px; }
  }
  @media (max-width: 420px) {
    main { padding: 32px 22px; }
    .vars li { grid-template-columns: 1fr; gap: 2px; }
    .copy { align-items: flex-start; }
  }
  @media print {
    body { background: #fff; }
    main { width: 100%; margin: 0; padding: 0; border: 0; box-shadow: none; }
    button { display: none; }
  }
  </style></head><body><main><header><h1>Connect your Monzo account</h1><p>Unofficial, read-only MCP server for personal use. Set up your own instance, then connect it to your AI assistant.</p></header>
  <section><h2>1. Create your Monzo OAuth client</h2><p>Sign in to the Monzo Developer Portal and approve the access request in your Monzo mobile app.</p><a class="action" href="https://developers.monzo.com/" target="_blank" rel="noopener noreferrer">Open Monzo Developer Portal <span class="external-arrow" aria-hidden="true">↗</span></a><ol><li>Open Clients → New OAuth Client.</li><li>Choose a name, such as Personal MCP, and select Confidential.</li><li>Paste this exact redirect URL.</li></ol>${copy('callback',callback)}<p>After submission, open the registered client and copy its client ID, client secret and owner ID. If the list is empty, check mobile approval and reload before creating another client.</p></section>
  <section><h2>2. Configure your Vercel deployment</h2><p>Open your project's Environment Variables settings and add these four production secrets.</p><ul class="vars"><li><code>MONZO_CLIENT_ID</code><span>OAuth client ID</span></li><li><code>MONZO_CLIENT_SECRET</code><span>OAuth client secret</span></li><li><code>MONZO_USER_ID</code><span>OAuth client owner ID</span></li><li><code>TOKEN_KEY</code><span>Random encryption key</span></li></ul><div class="generate"><button type="button" class="primary" id="generate">Generate encryption key</button><button type="button" data-copy="key">Copy key</button></div><div class="copy"><code id="key">Generate a key when configuring a new instance.</code></div><p>The encryption key is generated in your browser. For an existing working setup, keep your current key; replacing it invalidates active connections. Save the key with the other secrets in Vercel. Redeploy your project after saving, then reload this page.</p><a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">Open Vercel dashboard <span class="external-arrow" aria-hidden="true">↗</span></a></section>
  <section><h2>3. Connect your AI assistant</h2><p>Add a custom MCP server with this URL. For ChatGPT, choose OAuth and Client ID Metadata Document (CIMD).</p>${copy('mcp',mcp)}<p>Use the newly generated Monzo email link, approve access in the mobile app, and return to the assistant. Try asking for your current balance.</p><a href="https://developers.openai.com/plugins/deploy/connect-chatgpt" target="_blank" rel="noopener noreferrer">ChatGPT connection guide <span class="external-arrow" aria-hidden="true">↗</span></a></section><div id="feedback" role="status"></div><footer><a href="https://github.com/sa-ma/monzo-personal-mcp">Source code and setup instructions</a> · Independent of Monzo. The server retrieves financial data live and does not persist records.</footer></main>
  <script nonce="${nonce}">const status=document.getElementById('feedback');document.getElementById('generate').addEventListener('click',()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));const value=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');document.getElementById('key').textContent=value;status.textContent='Generated a new key. Copy it into TOKEN_KEY.'});document.querySelectorAll('[data-copy]').forEach(button=>button.addEventListener('click',async()=>{const target=document.getElementById(button.dataset.copy);if(button.dataset.copy==='key'&&!/^[A-Za-z0-9_-]{43}$/.test(target.textContent)){status.textContent='Generate a key first.';return}try{await navigator.clipboard.writeText(target.textContent);button.textContent='Copied';setTimeout(()=>button.textContent=button.dataset.copy==='key'?'Copy key':'Copy',1500)}catch{status.textContent='Select and copy the value manually.'}}));</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` } });
}

export default { fetch(req) { return req.method === 'GET' ? setupPage() : new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } }); } };
