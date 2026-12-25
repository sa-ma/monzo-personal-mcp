import { route } from '../../lib/http.mjs';
import { token } from '../../lib/oauth.mjs';
export default route('POST', token, true);
