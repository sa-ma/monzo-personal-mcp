import { randomBytes } from 'node:crypto';
import { productionOrigin } from '../lib/config.mjs';

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function setupPage(env = process.env, { publicGuide = false } = {}) {
  let origin = '';
  if (!publicGuide) {
    try { origin = productionOrigin(env); } catch { /* Show setup guidance if the domain is not configured. */ }
  }
  const callback = origin ? `${origin}/oauth/monzo/callback` : 'https://YOUR-VERCEL-DOMAIN/oauth/monzo/callback';
  const mcp = origin ? `${origin}/api/mcp` : 'https://YOUR-VERCEL-DOMAIN/api/mcp';
  const nonce = randomBytes(16).toString('base64');
  const copy = (id, value, copyable = true) => `<div class="copy"><code id="${id}">${escape(value)}</code>${copyable ? `<button type="button" data-copy="${id}">Copy</button>` : ''}</div>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Monzo Personal MCP</title><style nonce="${nonce}">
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
    position: relative;
    width: min(816px, calc(100% - 48px));
    min-height: 1056px;
    margin: 32px auto 48px;
    padding: 76px 88px 64px;
    background: #fff;
    border: 1px solid var(--border);
    box-shadow: 0 1px 4px #2021240d;
  }
  .github-ribbon {
    position: absolute;
    top: 0;
    right: 0;
    width: 156px;
    height: 156px;
    overflow: hidden;
    pointer-events: none;
  }
  .github-ribbon a {
    position: absolute;
    top: 36px;
    right: -45px;
    width: 204px;
    padding: 7px 0;
    transform: rotate(45deg);
    background: #24292f;
    color: #fff;
    font-size: 12px;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
    pointer-events: auto;
  }
  .github-ribbon a:hover { background: #444b53; color: #fff; }
  .github-ribbon a:focus-visible { outline-offset: -3px; outline-color: #a8c7fa; }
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
    main { width: calc(100% - 24px); margin: 12px auto 24px; padding: 64px 30px 44px; min-height: auto; }
    .github-ribbon { width: auto; height: auto; overflow: visible; top: 12px; right: 0; }
    .github-ribbon a { position: relative; top: auto; right: auto; width: auto; transform: none; display: block; padding: 6px 14px; }
    h1 { font-size: 28px; }
    h2 { font-size: 20px; }
  }
  @media (max-width: 420px) {
    main { padding: 60px 22px 32px; }
    .vars li { grid-template-columns: 1fr; gap: 2px; }
    .copy { align-items: flex-start; }
  }
  @media print {
    body { background: #fff; }
    main { width: 100%; margin: 0; padding: 0; border: 0; box-shadow: none; }
    button, .github-ribbon { display: none; }
  }
  </style></head><body><main><div class="github-ribbon"><a href="https://github.com/sa-ma/monzo-personal-mcp" target="_blank" rel="noopener noreferrer">View on GitHub</a></div><header><h1>Monzo Personal MCP</h1><p>Connect your Monzo account to AI assistants that support remote MCP and OAuth.</p></header>
  <section><h2>What you can do</h2><p>Ask questions about your balance, see how much is in your savings pots, and explore spending and income across your transaction history.</p><ul><li>“How much did I spend on groceries last month?”</li><li>“What are my recurring payments?”</li><li>“How much have I saved in my pots?”</li></ul><p>This is an unofficial, read-only integration for personal use. Your own server retrieves data directly from Monzo without storing financial records. Older transaction history requires fresh approval in the Monzo app.</p></section>
  <section><h2>Set up with an AI assistant</h2><p>Copy this prompt into your assistant of choice to get help deploying your server, configuring Monzo and connecting the MCP.</p>${copy('setup-prompt','Help me set up my own Monzo Personal MCP using https://github.com/sa-ma/monzo-personal-mcp. Guide me through deploying to my Vercel account, registering a Monzo OAuth client, setting my credentials directly in Vercel, and connecting my MCP server to my preferred AI assistant. Check its OAuth requirements and walk me through one step at a time using my own deployment URL.')}<p>Complete the Monzo login and enter your credentials directly in Vercel when prompted.</p></section>
  <section><h2>1. Deploy your own server</h2><p>Each person needs their own Vercel deployment and Monzo OAuth client. If you already have your own deployment open, continue to step 2.</p><p><a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsa-ma%2Fmonzo-personal-mcp&amp;project-name=monzo-personal-mcp&amp;repository-name=monzo-personal-mcp" target="_blank" rel="noopener noreferrer">Deploy to Vercel <span class="external-arrow" aria-hidden="true">↗</span></a></p><p>After deployment, click <strong>Visit</strong> in Vercel to open your own setup guide. Use the callback and MCP URLs displayed on that deployment to complete the remaining steps.</p></section>
  <section><h2>2. Create your Monzo OAuth client</h2><p>Sign in to the Monzo Developer Portal and approve the access request in your Monzo mobile app.</p><a class="action" href="https://developers.monzo.com/" target="_blank" rel="noopener noreferrer">Open Monzo Developer Portal <span class="external-arrow" aria-hidden="true">↗</span></a><ol><li>Open Clients → New OAuth Client.</li><li>Choose a name, such as Personal MCP, and select Confidential.</li><li>${publicGuide ? 'Copy the exact redirect URL from your own deployment’s setup page. It will look like this.' : 'Paste this exact redirect URL.'}</li></ol>${copy('callback', callback, !publicGuide)}<p>After submission, open the registered client and copy its client ID, client secret and owner ID. If the list is empty, check mobile approval and reload before creating another client.</p></section>
  <section><h2>3. Configure your Vercel deployment</h2><p>Open your project's Environment Variables settings and add these four production secrets.</p><ul class="vars"><li><code>MONZO_CLIENT_ID</code><span>OAuth client ID</span></li><li><code>MONZO_CLIENT_SECRET</code><span>OAuth client secret</span></li><li><code>MONZO_USER_ID</code><span>OAuth client owner ID</span></li><li><code>TOKEN_KEY</code><span>Random encryption key</span></li></ul><div class="generate"><button type="button" class="primary" id="generate">Generate encryption key</button><button type="button" data-copy="key">Copy key</button></div><div class="copy"><code id="key">Generate a key when configuring a new instance.</code></div><p>The encryption key is generated in your browser. For an existing working setup, keep your current key; replacing it invalidates active connections. Save the key with the other secrets in Vercel. Redeploy your project after saving, then reload your deployment’s setup page.</p><a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">Open Vercel dashboard <span class="external-arrow" aria-hidden="true">↗</span></a></section>
  <section><h2>4. Connect your AI assistant</h2><p>${publicGuide ? 'Copy the MCP URL from your own deployment’s setup page, add it to your AI assistant and enable OAuth. It will look like this.' : 'Add a remote MCP server with this URL and enable OAuth.'}</p>${copy('mcp', mcp, !publicGuide)}<p>Your assistant can register automatically using OAuth client metadata (CIMD) or dynamic client registration. Review the connection destination and approve Monzo access when prompted.</p><p>Open the newest Monzo email link in the same browser, approve access in the mobile app, and return to your assistant. Try asking for your current balance.</p><a href="https://github.com/sa-ma/monzo-personal-mcp#manual-configuration-and-other-mcp-clients" target="_blank" rel="noopener noreferrer">OAuth client configuration guide <span class="external-arrow" aria-hidden="true">↗</span></a></section>
<div id="feedback" role="status"></div><footer>Independent of Monzo. The server retrieves financial data live and does not persist records.</footer></main>
  <script nonce="${nonce}">const status=document.getElementById('feedback');document.getElementById('generate').addEventListener('click',()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));const value=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');document.getElementById('key').textContent=value;status.textContent='Generated a new key. Copy it into TOKEN_KEY.'});document.querySelectorAll('[data-copy]').forEach(button=>button.addEventListener('click',async()=>{const target=document.getElementById(button.dataset.copy);if(button.dataset.copy==='key'&&!/^[A-Za-z0-9_-]{43}$/.test(target.textContent)){status.textContent='Generate a key first.';return}try{await navigator.clipboard.writeText(target.textContent);button.textContent='Copied';setTimeout(()=>button.textContent=button.dataset.copy==='key'?'Copy key':'Copy',1500)}catch{status.textContent='Select and copy the value manually.'}}));</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` } });
}

export default { fetch(req) {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
  const publicGuide = new URL(req.url).hostname === 'monzo-mcp.gidalabs.com';
  return setupPage(process.env, { publicGuide });
} };
