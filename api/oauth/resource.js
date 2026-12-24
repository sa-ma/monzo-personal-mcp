import { route } from '../../lib/http.mjs';
import { protectedResourceHandler, metadataCorsOptionsRequestHandler } from 'mcp-handler';
const get = route('GET', (req, c) => protectedResourceHandler({ authServerUrls: [c.origin], resourceUrl: c.resource })(req));
export default { fetch(req) { return req.method === 'OPTIONS' ? metadataCorsOptionsRequestHandler()(req) : get.fetch(req); } };
