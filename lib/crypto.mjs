import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const now = () => Math.floor(Date.now() / 1000);
export function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
export const challenge = verifier => createHash('sha256').update(verifier).digest('base64url');
export function seal(key, purpose, claims) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(claims)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}
export function unseal(key, purpose, value) {
  if (typeof value !== 'string' || value.length > 16000) throw new Error('Invalid credential');
  const data = Buffer.from(value, 'base64url');
  if (data.toString('base64url') !== value || data.length < 29) throw new Error('Invalid credential');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(data.subarray(12, 28));
  const claims = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]));
  if (!Number.isFinite(claims.exp) || claims.exp <= now()) throw new Error('Expired credential');
  return claims;
}
