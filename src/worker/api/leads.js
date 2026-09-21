import {
  listLeads, getLead, patchLeadState, getDraft, saveDraft, clearDraft,
  getSetting, setSetting, nowIso, ValidationError,
} from '../db.js';
import { DEFAULT_PROFILE, compose, profileFor } from '../../shared/outreach.js';
import { buildDesignedEmail } from '../../shared/email-template.js';
import { runImport } from '../import-leads.js';

const COLLECTION = '/api/leads';
const PROFILE_PATH = '/api/settings/profile';
const MYINFO_PATH = '/api/settings/myinfo';

// dataset and id are validated separately against this, the same kebab-case
// rule the project registry uses — a uid that fails either half is 404, and
// no query runs.
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ITEM_RE = /^\/api\/leads\/([^/]+)\/([^/]+)(?:\/(.*))?$/;
const DRAFT_SUFFIX = /^draft\/([^/]+)$/;
const LANG = /^[a-zA-Z]+$/;

// The three languages outreach.js and email-template.js know how to write in
// (see langsFor in ../../shared/outreach.js). Used only to enumerate which
// per-language drafts to attach to a lead's detail view.
const DRAFT_LANGS = ['EN', 'NL', 'FR'];
const COMPOSE_MODES = ['email', 'dm', 'followup'];

const TEN_MINUTES_MS = 10 * 60 * 1000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function notFound() {
  return json({ error: 'no such lead' }, 404);
}

function badRequest(error) {
  return json({ error: error.message, field: error.field ?? null }, 400);
}

/** A database error can carry fragments of the query. That is for the logs. */
function serverError(error) {
  console.error('leads api:', error);
  return json({ error: 'something went wrong' }, 500);
}

async function readJsonObject(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw new ValidationError('body must be valid JSON', 'body');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('body must be a JSON object', 'body');
  }
  return body;
}

function randomToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Discards opens within ten minutes of the exact send time (lead_state's
 *  own sent_at, stamped by patchLeadState) — Gmail's own prefetch or the
 *  sender re-reading their own message, per the old app's rule. */
function discardAutoOpens(timestamps, sentAt) {
  const sentMs = sentAt ? Date.parse(sentAt) : NaN;
  if (!Number.isFinite(sentMs)) return timestamps;
  return timestamps.filter((ts) => {
    const ms = Date.parse(ts);
    return !Number.isFinite(ms) || Math.abs(ms - sentMs) >= TEN_MINUTES_MS;
  });
}

/** Reads back the opens recorded by px.js for this uid. Degrades to an empty
 *  list, never an error, when OPENS isn't bound or holds nothing usable. */
async function readOpens(env, uid, sentAt) {
  const kv = env.OPENS;
  if (!kv) return [];
  let raw;
  try {
    raw = await kv.get(`opens:${uid}`, 'json');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return discardAutoOpens(raw, sentAt);
}

/** payload is the complete original scraped row (see migrations/0002_leads.sql);
 *  it carries fields outreach.js reads (pitch, research, evidence, openingLine)
 *  that never became their own columns. Lead facts still win over anything
 *  payload duplicates. */
function buildComposeRow(lead) {
  let languages = [];
  try {
    const parsed = JSON.parse(lead.languages ?? '[]');
    if (Array.isArray(parsed)) languages = parsed;
  } catch { /* leave languages empty */ }

  let extra = {};
  try {
    const parsed = JSON.parse(lead.payload ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) extra = parsed;
  } catch { /* leave extra empty */ }

  return { ...extra, ...lead, languages };
}

async function handleList(env, url) {
  const filter = {};
  const params = url.searchParams;
  if (params.has('business')) filter.business = params.get('business');
  if (params.has('category')) filter.category = params.get('category');
  if (params.has('area')) filter.area = params.get('area');
  if (params.has('tier')) filter.tier = params.get('tier');
  if (params.has('contact')) filter.contact = params.get('contact');
  if (params.has('stage')) filter.stage = params.get('stage');
  if (params.has('starred')) filter.starred = params.get('starred') === 'true' || params.get('starred') === '1';
  if (params.has('language')) filter.language = params.get('language');
  if (params.has('q')) filter.q = params.get('q');
  if (params.has('sort')) filter.sort = params.get('sort');

  return json({ leads: await listLeads(env.DB, filter) });
}

async function handleDetail(env, uid) {
  const lead = await getLead(env.DB, uid);
  if (!lead) return notFound();

  const drafts = {};
  for (const lang of DRAFT_LANGS) {
    // eslint-disable-next-line no-await-in-loop -- three tiny lookups, sequential is fine here
    const draft = await getDraft(env.DB, uid, lang);
    if (draft) drafts[lang] = draft;
  }

  const opens = await readOpens(env, uid, lead.sent_at);

  return json({ lead, drafts, opens });
}

async function handleStatePatch(env, uid, request) {
  const patch = await readJsonObject(request);
  const state = await patchLeadState(env.DB, uid, patch, nowIso());
  return state ? json({ lead: state }) : notFound();
}

async function handleDraftPut(env, uid, lang, request) {
  const body = await readJsonObject(request);
  const draft = await saveDraft(env.DB, uid, lang, body);
  return json({ draft });
}

async function handleDraftDelete(env, uid, lang) {
  const gone = await clearDraft(env.DB, uid, lang);
  return gone
    ? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
    : notFound();
}

async function handleProfileGet(env) {
  const profile = await getSetting(env.DB, 'profile');
  return json({ profile: profile ?? null });
}

async function handleProfilePut(env, request) {
  const body = await readJsonObject(request);
  await setSetting(env.DB, 'profile', body);
  return json({ profile: body });
}

async function handleMyInfoGet(env) {
  const info = await getSetting(env.DB, 'myinfo');
  return json({ myinfo: info ?? null });
}

async function handleMyInfoPut(env, request) {
  const body = await readJsonObject(request);
  await setSetting(env.DB, 'myinfo', body);
  return json({ myinfo: body });
}

async function handleCompose(env, uid, url) {
  const lead = await getLead(env.DB, uid);
  if (!lead) return notFound();

  const mode = url.searchParams.get('mode') ?? undefined;
  if (mode !== undefined && !COMPOSE_MODES.includes(mode)) {
    throw new ValidationError(`mode must be one of ${COMPOSE_MODES.join(', ')}`, 'mode');
  }
  const lang = url.searchParams.get('lang') ?? undefined;

  const storedProfile = await getSetting(env.DB, 'profile');
  const profile = storedProfile ?? DEFAULT_PROFILE;
  const savedDraft = lang ? await getDraft(env.DB, uid, lang) : null;
  const mappedDraft = savedDraft ? { ...savedDraft, toName: savedDraft.to_name } : null;

  const row = buildComposeRow(lead);
  const composed = compose(row, { lang, mode, profile, draft: mappedDraft ?? undefined });

  const token = randomToken();
  if (env.OPENS) {
    await env.OPENS.put(`token:${token}`, JSON.stringify({ uid, sentAt: nowIso() }));
  }
  const pixelUrl = `${url.origin}/px/${token}.gif`;
  // The brand signs the email: Realis Studio for a website lead, andyssarchives
  // for UGC. Its address becomes the draft's From, whatever Gmail is connected.
  const signedAs = profileFor(row, profile);
  const designedHtml = buildDesignedEmail({ body: composed.body, profile: signedAs, pixelUrl });

  return json({
    subject: composed.subject, body: composed.body, toName: composed.toName ?? '', designedHtml,
    from: signedAs.email, brand: signedAs.studio,
  });
}

/** `runImport` lives in src/worker/import-leads.js, written by another agent
 *  in parallel with this task. Its own ImportError (a bad dataset or row) is a
 *  client mistake, so it maps to 400 like ValidationError does, not 500. */
async function handleImport(env, request) {
  const body = await readJsonObject(request);
  try {
    return json(await runImport(env.DB, body.datasets));
  } catch (error) {
    if (error?.name === 'ImportError') return badRequest(error);
    throw error;
  }
}

/**
 * Handle the leads and profile-settings routes. Returns null when the path
 * belongs to someone else, so the Worker can carry on matching.
 */
export async function handleLeads(request, env, url) {
  const { pathname } = url;

  try {
    if (pathname === COLLECTION) {
      if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
      return await handleList(env, url);
    }

    if (pathname === `${COLLECTION}/import`) {
      if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
      return await handleImport(env, request);
    }

    if (pathname === PROFILE_PATH) {
      if (request.method === 'GET') return await handleProfileGet(env);
      if (request.method === 'PUT') return await handleProfilePut(env, request);
      return json({ error: 'method not allowed' }, 405);
    }

    if (pathname === MYINFO_PATH) {
      if (request.method === 'GET') return await handleMyInfoGet(env);
      if (request.method === 'PUT') return await handleMyInfoPut(env, request);
      return json({ error: 'method not allowed' }, 405);
    }

    const match = ITEM_RE.exec(pathname);
    if (!match) return null;

    const [, dataset, id, rawSuffix] = match;
    if (!KEBAB.test(dataset) || !KEBAB.test(id)) return notFound();
    const uid = `${dataset}/${id}`;
    const suffix = rawSuffix ?? '';

    if (suffix === '') {
      if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
      return await handleDetail(env, uid);
    }

    if (suffix === 'state') {
      if (request.method !== 'PATCH') return json({ error: 'method not allowed' }, 405);
      return await handleStatePatch(env, uid, request);
    }

    if (suffix === 'compose') {
      if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
      return await handleCompose(env, uid, url);
    }

    const draftMatch = DRAFT_SUFFIX.exec(suffix);
    if (draftMatch) {
      const lang = draftMatch[1];
      if (!LANG.test(lang)) return notFound();
      if (request.method === 'PUT') return await handleDraftPut(env, uid, lang, request);
      if (request.method === 'DELETE') return await handleDraftDelete(env, uid, lang);
      return json({ error: 'method not allowed' }, 405);
    }

    return notFound();
  } catch (error) {
    if (error instanceof ValidationError) return badRequest(error);
    return serverError(error);
  }
}
