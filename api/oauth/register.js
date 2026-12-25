import { route } from '../../lib/http.mjs';
import { register } from '../../lib/oauth.mjs';
export default route('POST', register, true);
