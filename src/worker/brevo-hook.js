// Brevo's transactional webhook: since hello@ sends through Brevo's SMTP
// relay, Brevo knows when a message is opened. It POSTs each event here, and
// an open is recorded exactly where px.js records one — `opens:<uid>` in the
// OPENS KV — so the Leads screen needs no change to show it.
//
// Like the pixel, this runs before authenticate(): Brevo has no cookie and no
// Access header. The secret in the path (env.BREVO_HOOK_TOKEN) is the only
// gate, so an unset token or a wrong one answers 404 like any unknown path.

const PATH = /^\/hooks\/brevo\/([^/]+)$/;

// Real opens only. Brevo reports Apple Mail Privacy Protection fetches as
// proxy_open / unique_proxy_open — a machine loading the image, not a person.
const OPEN_EVENTS = new Set(['opened', 'unique_opened']);
const MAX_HITS = 200;

function notFound() {
  return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

/** Constant-time string compare, so the token can't be guessed byte by byte. */
function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** When the event happened, as ISO. Brevo sends ts_event / ts_epoch (seconds
 *  or ms) and a "YYYY-MM-DD HH:MM:SS" date; fall back to now. */
export function eventTime(event, now = Date.now()) {
  for (const key of ['ts_event', 'ts_epoch', 'ts']) {
    const n = Number(event?.[key]);
    if (Number.isFinite(n) && n > 0) return new Date(n > 1e12 ? n : n * 1000).toISOString();
  }
  const d = Date.parse(String(event?.date || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(event?.date || '')) ? '' : 'Z'));
  return new Date(Number.isFinite(d) ? d : now).toISOString();
}

/** Every lead uid whose stored email is this address (a shared clinic inbox
 *  can belong to several doctors). */
async function uidsFor(env, email) {
  if (!env.DB || !email) return [];
  const { results } = await env.DB
    .prepare('SELECT uid FROM leads WHERE lower(trim(email)) = ?')
    .bind(String(email).trim().toLowerCase())
    .all();
  return (results || []).map((r) => r.uid);
}

async function recordOpen(kv, uid, iso) {
  const key = `opens:${uid}`;
  const hits = (await kv.get(key, 'json')) ?? [];
  if (hits.includes(iso)) return false; // Brevo retries: never count one event twice
  hits.push(iso);
  hits.sort();
  if (hits.length > MAX_HITS) hits.splice(0, hits.length - MAX_HITS);
  await kv.put(key, JSON.stringify(hits));
  return true;
}

/** Handle `POST /hooks/brevo/<token>`. Returns null for every other path. */
export async function handleBrevoHook(request, env, url) {
  const match = PATH.exec(url.pathname);
  if (!match) return null;
  if (!env.BREVO_HOOK_TOKEN || !sameToken(match[1], env.BREVO_HOOK_TOKEN)) return notFound();
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response('Bad JSON', { status: 400 });
  }
  const events = Array.isArray(body) ? body : [body];

  let recorded = 0;
  if (env.OPENS) {
    for (const event of events) {
      if (!OPEN_EVENTS.has(String(event?.event || '').toLowerCase())) continue;
      try {
        const iso = eventTime(event);
        for (const uid of await uidsFor(env, event.email)) {
          if (await recordOpen(env.OPENS, uid, iso)) recorded += 1;
        }
      } catch (error) {
        console.error('brevo hook:', error);
      }
    }
  }
  // Always 200 for a valid token, so Brevo doesn't retry events we chose to skip.
  return new Response(JSON.stringify({ ok: true, recorded }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
