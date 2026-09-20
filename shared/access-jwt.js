const KEY_TTL_MS = 60 * 60 * 1000;
const CLOCK_SKEW_SEC = 60;

export class AccessError extends Error {
  /** @param {string} message @param {string} code */
  constructor(message, code) {
    super(message);
    this.name = 'AccessError';
    this.code = code;
  }
}

export function createKeyCache() {
  return { keys: null, fetchedAt: 0 };
}

function b64urlToBytes(value) {
  const padding = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4));
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function b64urlToJson(value) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(value)));
}

async function getKeys(teamDomain, cache, fetchImpl, now) {
  if (cache.keys && now - cache.fetchedAt < KEY_TTL_MS) return cache.keys;

  let response;
  try {
    response = await fetchImpl(`https://${teamDomain}/cdn-cgi/access/certs`);
  } catch (cause) {
    throw new AccessError(`could not reach the Access key endpoint: ${cause.message}`, 'jwks_unavailable');
  }
  if (!response.ok) {
    throw new AccessError(`Access key endpoint returned ${response.status}`, 'jwks_unavailable');
  }

  const body = await response.json();
  cache.keys = body.keys ?? [];
  cache.fetchedAt = now;
  return cache.keys;
}

/**
 * Verify a Cloudflare Access JWT.
 * @param {string|null|undefined} token the Cf-Access-Jwt-Assertion header
 * @param {{teamDomain: string, aud: string, now?: number, fetchImpl?: typeof fetch, keyCache: object}} options
 * @returns {Promise<Record<string, unknown>>} the decoded payload
 * @throws {AccessError}
 */
export async function verifyAccessJwt(token, options) {
  const { teamDomain, aud, now = Date.now(), fetchImpl = fetch, keyCache } = options;

  if (typeof token !== 'string' || token.length === 0) {
    throw new AccessError('no Access token on the request', 'missing');
  }

  const parts = token.split('.');
  if (parts.length !== 3) throw new AccessError('token is not a JWT', 'malformed');

  let header;
  let payload;
  try {
    header = b64urlToJson(parts[0]);
    payload = b64urlToJson(parts[1]);
  } catch {
    throw new AccessError('token header or payload is not valid JSON', 'malformed');
  }

  if (header.alg !== 'RS256') {
    throw new AccessError(`unsupported signing algorithm ${header.alg}`, 'alg');
  }

  const keys = await getKeys(teamDomain, keyCache, fetchImpl, now);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new AccessError('token was signed with an unknown key', 'kid');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) throw new AccessError('token signature does not verify', 'signature');

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(aud)) {
    throw new AccessError('token was issued for a different application', 'aud');
  }
  if (payload.iss !== `https://${teamDomain}`) {
    throw new AccessError('token was issued by a different team', 'iss');
  }

  const nowSec = Math.floor(now / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new AccessError('token has expired', 'expired');
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + CLOCK_SKEW_SEC) {
    throw new AccessError('token is not valid yet', 'nbf');
  }

  return payload;
}
