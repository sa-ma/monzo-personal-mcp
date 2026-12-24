import { config } from './config.mjs';
export function route(method, handler) {
  return { async fetch(req) {
    if (req.method !== method) return new Response('Method not allowed', { status: 405, headers: { Allow: method } });
    try { return await handler(req, config()); }
    catch { return Response.json({ error: 'server_error' }, { status: 500, headers: { 'Cache-Control': 'no-store' } }); }
  } };
}
