// Potential clients (migrations/0016): the pipeline and the onboarding
// questionnaire. Kept apart from db.js the way db-replies.js and orders-db.js
// are: one subject per module.

import { ValidationError, nowIso, cleanDay } from './db.js';

/** The pipeline, in order. Won and lost are where a deal ends. */
export const PROSPECT_STAGES = Object.freeze(['lead', 'meeting', 'onboarding', 'proposal', 'contract', 'won', 'lost']);
export const PROSPECT_BRANDS = Object.freeze(['realis', 'archive']);
/** The questionnaires (onboarding-form.js TEMPLATES): the full one, and "Site web (léger)". */
export const PROSPECT_TEMPLATES = Object.freeze(['full', 'light']);
/** How long a live mirror link works. */
export const LIVE_DAYS = 7;

const TEXT_MAX = 200;
const NOTES_MAX = 20000;
const ENTITIES_MAX = 12;
const ANSWER_KEYS_PER_CALL = 200;
const ANSWER_TEXT_MAX = 4000;
const ANSWER_LIST_MAX = 40;
const ANSWERS_BYTES_MAX = 65536;
const ANSWER_KEY = /^[a-z0-9_.-]{1,80}$/;
const ENTITY_ID = /^[a-z0-9-]{1,40}$/;

const LIST_COLUMNS = `p.id, p.name, p.organisation, p.email, p.phone, p.address, p.brand, p.stage, p.next_step, p.next_at,
  p.lead_uid, p.gmail_thread, p.entities, p.notes, p.template, p.live_token, p.live_expires_at, p.onboarding_updated_at, p.lost_reason, p.position, p.created_at, p.updated_at,
  (SELECT COUNT(*) FROM json_each(p.onboarding)) AS onboarding_answers,
  l.name AS lead_name`;

function assertId(id) {
  if (!Number.isInteger(id) || id < 1) throw new ValidationError('id must be a positive integer', 'id');
  return id;
}

function cleanText(value, field, { required = false, max = TEXT_MAX } = {}) {
  if (value === null || value === undefined) {
    if (required) throw new ValidationError(`${field} is required`, field);
    return null;
  }
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`, field);
  const text = value.trim();
  if (required && !text) throw new ValidationError(`${field} is required`, field);
  if (text.length > max) throw new ValidationError(`${field} must be ${max} characters or fewer`, field);
  return text;
}

function cleanEmail(value) {
  const email = cleanText(value, 'email');
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('email does not look like an address', 'email');
  return email;
}

function cleanStage(value) {
  if (!PROSPECT_STAGES.includes(value)) throw new ValidationError(`stage must be one of ${PROSPECT_STAGES.join(', ')}`, 'stage');
  return value;
}

function cleanBrand(value) {
  if (!PROSPECT_BRANDS.includes(value)) throw new ValidationError('brand must be realis or archive', 'brand');
  return value;
}

/** A day (2026-10-16), or a day and a time (2026-10-16T18:30). */
export function cleanWhen(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError('next_at must be a date', 'next_at');
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value.trim());
  if (!match) throw new ValidationError('next_at must be a date like 2026-10-16 or 2026-10-16T18:30', 'next_at');
  cleanDay(match[1], 'next_at');
  if (match[2] !== undefined && (Number(match[2]) > 23 || Number(match[3]) > 59)) {
    throw new ValidationError('next_at has a time that does not exist', 'next_at');
  }
  return value.trim();
}

const slug = (text) => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'entity';

/**
 * The businesses one prospect brings. Each keeps its id once it has one: the
 * questionnaire's answers about it are filed under that id.
 */
export function cleanEntities(value) {
  if (!Array.isArray(value)) throw new ValidationError('entities must be a list', 'entities');
  if (value.length > ENTITIES_MAX) throw new ValidationError(`at most ${ENTITIES_MAX} entities`, 'entities');
  const seen = new Set();
  return value.map((item, index) => {
    const raw = typeof item === 'string' ? { name: item } : item;
    if (!raw || typeof raw !== 'object') throw new ValidationError('each entity needs a name', 'entities');
    const name = cleanText(raw.name, 'entities', { required: true, max: 120 });
    const kind = cleanText(raw.kind ?? '', 'entities', { max: 80 }) ?? '';
    let id = typeof raw.id === 'string' && ENTITY_ID.test(raw.id) ? raw.id : slug(name);
    if (seen.has(id)) id = `${id.slice(0, 36)}-${index + 1}`;
    seen.add(id);
    // Its own web addresses: the site, then Instagram, Facebook… (http/https only).
    const links = Array.isArray(raw.links) ? raw.links : (raw.url ? [raw.url] : []);
    if (links.length > 6) throw new ValidationError('at most 6 links per business', 'entities');
    const clean = links.map((u) => {
      const text = cleanText(u, 'entities', { required: true, max: 300 });
      if (!/^https?:\/\/[^\s]+$/i.test(text)) throw new ValidationError('a business link must start with http:// or https://', 'entities');
      return text;
    });
    return clean.length ? { id, name, kind, links: clean } : { id, name, kind };
  });
}

async function cleanLead(db, value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError('lead_uid must be a lead', 'lead_uid');
  if (!await db.prepare('SELECT uid FROM leads WHERE uid = ?').bind(value).first()) {
    throw new ValidationError('no such lead', 'lead_uid');
  }
  return value;
}

function parseJson(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

function shape(row) {
  if (!row) return row;
  const { onboarding, ...rest } = row;
  return {
    ...rest,
    entities: parseJson(row.entities, []),
    ...(onboarding !== undefined ? { onboarding: parseJson(onboarding, {}) } : {}),
  };
}

/** Every prospect, in the order the board shows them. */
export async function listProspects(db) {
  const { results } = await db.prepare(
    `SELECT ${LIST_COLUMNS} FROM prospects p LEFT JOIN leads l ON l.uid = p.lead_uid
     ORDER BY p.next_at IS NULL, p.next_at, p.position, p.id`,
  ).all();
  return (results ?? []).map(shape);
}

/** One prospect, whole: the answers, and the missions of the lead it came from. */
export async function getProspect(db, id) {
  assertId(id);
  const row = await db.prepare(
    `SELECT ${LIST_COLUMNS}, p.onboarding FROM prospects p LEFT JOIN leads l ON l.uid = p.lead_uid WHERE p.id = ?`,
  ).bind(id).first();
  if (!row) return null;
  const prospect = shape(row);
  const { results } = prospect.lead_uid
    ? await db.prepare('SELECT id, title, status, due, done_at FROM missions WHERE lead_uid = ? ORDER BY id DESC').bind(prospect.lead_uid).all()
    : { results: [] };
  prospect.missions = results ?? [];
  return prospect;
}

const WRITABLE = ['name', 'organisation', 'email', 'phone', 'address', 'brand', 'stage', 'next_step', 'next_at',
  'lead_uid', 'gmail_thread', 'entities', 'notes', 'template', 'lost_reason', 'position'];

async function cleanField(db, field, value) {
  switch (field) {
    case 'name': return cleanText(value, 'name', { required: true });
    case 'organisation': return cleanText(value ?? '', 'organisation') ?? '';
    case 'email': return cleanEmail(value);
    case 'phone': return cleanText(value, 'phone', { max: 60 });
    case 'address': return cleanText(value, 'address', { max: 300 });
    case 'brand': return cleanBrand(value);
    case 'stage': return cleanStage(value);
    case 'next_step': return cleanText(value ?? '', 'next_step') ?? '';
    case 'next_at': return cleanWhen(value);
    case 'lead_uid': return cleanLead(db, value);
    case 'gmail_thread': {
      const thread = cleanText(value, 'gmail_thread', { max: 40 });
      if (thread && !/^[0-9a-f]{8,40}$/i.test(thread)) throw new ValidationError('gmail_thread must be a Gmail thread id', 'gmail_thread');
      return thread || null;
    }
    case 'entities': return JSON.stringify(cleanEntities(value));
    case 'notes': return cleanText(value ?? '', 'notes', { max: NOTES_MAX }) ?? '';
    case 'template':
      if (!PROSPECT_TEMPLATES.includes(value)) throw new ValidationError('template must be full or light', 'template');
      return value;
    case 'lost_reason': return cleanText(value, 'lost_reason', { max: 500 });
    case 'position':
      if (!Number.isInteger(value)) throw new ValidationError('position must be a whole number', 'position');
      return value;
    default: throw new ValidationError(`unknown field ${field}`, field);
  }
}

export async function createProspect(db, input = {}) {
  const fields = { name: input.name, stage: input.stage ?? 'lead', brand: input.brand ?? 'realis' };
  for (const field of WRITABLE) if (input[field] !== undefined && !(field in fields)) fields[field] = input[field];
  const columns = [];
  const values = [];
  for (const [field, value] of Object.entries(fields)) {
    columns.push(field);
    values.push(await cleanField(db, field, value));
  }
  const at = nowIso();
  columns.push('created_at', 'updated_at');
  values.push(at, at);
  const row = await db.prepare(
    `INSERT INTO prospects (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) RETURNING id`,
  ).bind(...values).first();
  return getProspect(db, row.id);
}

export async function updateProspect(db, id, patch = {}) {
  assertId(id);
  const sets = [];
  const args = [];
  for (const field of WRITABLE) {
    if (patch[field] === undefined) continue;
    sets.push(`${field} = ?`);
    args.push(await cleanField(db, field, patch[field]));
  }
  if (!sets.length) throw new ValidationError('nothing to update', 'patch');
  sets.push('updated_at = ?');
  args.push(nowIso(), id);
  const row = await db.prepare(`UPDATE prospects SET ${sets.join(', ')} WHERE id = ? RETURNING id`).bind(...args).first();
  return row ? getProspect(db, row.id) : null;
}

export async function deleteProspect(db, id) {
  assertId(id);
  const result = await db.prepare('DELETE FROM prospects WHERE id = ?').bind(id).run();
  return (result?.meta?.changes ?? 0) > 0;
}

/* ---- the onboarding questionnaire ---- */

/**
 * What the client-facing questionnaire may read, and nothing else: no email,
 * no notes, no stage, no lead. This is all the safe view ever fetches.
 */
export async function getOnboarding(db, id) {
  assertId(id);
  const row = await db.prepare(
    `SELECT ${SAFE_COLUMNS} FROM prospects WHERE id = ?`,
  ).bind(id).first();
  return row ? safeForm(row) : null;
}

const SAFE_COLUMNS = 'id, name, organisation, brand, template, entities, onboarding, onboarding_updated_at';

function safeForm(row) {
  return {
    id: row.id,
    name: row.name,
    organisation: row.organisation,
    brand: row.brand,
    template: row.template ?? 'full',
    entities: parseJson(row.entities, []),
    answers: parseJson(row.onboarding, {}),
    updated_at: row.onboarding_updated_at,
  };
}

/* ---- the live mirror (/live/<token>) ---- */

export const LIVE_TOKEN = /^[0-9a-f]{64}$/;

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The live link of a prospect's questionnaire: the one that works now, or a
 * new one valid LIVE_DAYS days. Copying twice gives the same link, so the one
 * already sent keeps working. Null when there is no such prospect.
 */
export async function ensureLiveLink(db, id, now = Date.now()) {
  assertId(id);
  const row = await db.prepare('SELECT live_token, live_expires_at FROM prospects WHERE id = ?').bind(id).first();
  if (!row) return null;
  const at = new Date(now).toISOString();
  if (row.live_token && row.live_expires_at && row.live_expires_at > at) {
    return { token: row.live_token, expires_at: row.live_expires_at };
  }
  const token = newToken();
  const expires = new Date(now + LIVE_DAYS * 86400000).toISOString();
  await db.prepare('UPDATE prospects SET live_token = ?, live_expires_at = ?, updated_at = ? WHERE id = ?')
    .bind(token, expires, at, id).run();
  return { token, expires_at: expires };
}

/** Stop the live link at once. False when there is no such prospect. */
export async function revokeLiveLink(db, id) {
  assertId(id);
  const result = await db.prepare('UPDATE prospects SET live_token = NULL, live_expires_at = NULL, updated_at = ? WHERE id = ?')
    .bind(nowIso(), id).run();
  return (result?.meta?.changes ?? 0) > 0;
}

/**
 * What the live mirror shows for a token: the safe fields only, and only
 * while the link has not expired or been revoked. Null otherwise.
 */
export async function getLiveView(db, token, now = Date.now()) {
  if (typeof token !== 'string' || !LIVE_TOKEN.test(token)) return null;
  const row = await db.prepare(
    `SELECT ${SAFE_COLUMNS}, live_token, live_expires_at FROM prospects WHERE live_token = ?`,
  ).bind(token).first();
  if (!row || row.live_token !== token) return null;
  if (!row.live_expires_at || row.live_expires_at <= new Date(now).toISOString()) return null;
  return { ...safeForm(row), expires_at: row.live_expires_at };
}

/** One answer: a choice, a list of choices, a number, yes/no, or text. Null clears it. */
export function cleanAnswers(changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    throw new ValidationError('answers must be an object', 'answers');
  }
  const keys = Object.keys(changes);
  if (!keys.length) throw new ValidationError('nothing to save', 'answers');
  if (keys.length > ANSWER_KEYS_PER_CALL) throw new ValidationError('too many answers at once', 'answers');
  const clean = {};
  for (const key of keys) {
    if (!ANSWER_KEY.test(key)) throw new ValidationError(`not a question: ${key.slice(0, 40)}`, 'answers');
    const value = changes[key];
    if (value === null || typeof value === 'boolean') clean[key] = value;
    else if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new ValidationError(`${key} must be a number`, key);
      clean[key] = value;
    } else if (typeof value === 'string') {
      if (value.length > ANSWER_TEXT_MAX) throw new ValidationError(`${key} is too long`, key);
      clean[key] = value;
    } else if (Array.isArray(value)) {
      if (value.length > ANSWER_LIST_MAX) throw new ValidationError(`${key} has too many choices`, key);
      if (!value.every((v) => typeof v === 'string' && v.length <= TEXT_MAX)) throw new ValidationError(`${key} must be a list of choices`, key);
      clean[key] = [...new Set(value)];
    } else {
      throw new ValidationError(`${key} cannot be saved`, key);
    }
  }
  return clean;
}

/**
 * Merge answers into the stored ones (RFC 7396, in SQL: a list replaces the
 * old list, null removes the answer). Fields typed on two screens at once
 * never overwrite each other.
 */
export async function saveOnboarding(db, id, changes) {
  assertId(id);
  const clean = cleanAnswers(changes);
  const at = nowIso();
  const row = await db.prepare(
    `UPDATE prospects SET onboarding = json_patch(onboarding, ?), onboarding_updated_at = ?, updated_at = ?
     WHERE id = ? AND length(json_patch(onboarding, ?)) <= ? RETURNING onboarding, onboarding_updated_at`,
  ).bind(JSON.stringify(clean), at, at, id, JSON.stringify(clean), ANSWERS_BYTES_MAX).first();
  if (!row) {
    if (await db.prepare('SELECT id FROM prospects WHERE id = ?').bind(id).first()) {
      throw new ValidationError('the questionnaire is full: shorten a long answer', 'answers');
    }
    return null;
  }
  return { answers: parseJson(row.onboarding, {}), updated_at: row.onboarding_updated_at };
}
