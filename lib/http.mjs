import { config } from './config.mjs';
import { logError } from './errors.mjs';

export function route(method, handler, cors = false) {
  return { async fetch(req) {
    if (cors && req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': `${method}, OPTIONS`,
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Cache-Control': 'no-store',
      } });
    }
    if (req.method !== method) return new Response('Method not allowed', { status: 405, headers: { Allow: method } });
    let response;
    try { response = await handler(req, config()); }
    catch (error) { logError('oauth_route', error); response = Response.json({ error: 'server_error' }, { status: 500, headers: { 'Cache-Control': 'no-store' } }); }
    if (cors) response.headers.set('Access-Control-Allow-Origin', '*');
    return response;
  } };
}
