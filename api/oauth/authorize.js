import { route } from '../../lib/http.mjs';
import { authorize, approve } from '../../lib/oauth.mjs';
const get = route('GET', authorize);
const post = route('POST', approve);
export default { fetch(req) { return req.method === 'POST' ? post.fetch(req) : get.fetch(req); } };
