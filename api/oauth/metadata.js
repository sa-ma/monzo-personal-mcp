import { route } from '../../lib/http.mjs';
import { metadata } from '../../lib/oauth.mjs';
export default route('GET', (_, c) => metadata(c), true);
