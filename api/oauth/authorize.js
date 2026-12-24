import { route } from '../../lib/http.mjs';
import { authorize } from '../../lib/oauth.mjs';
export default route('GET', authorize);
