export const MISSION_STATUSES = Object.freeze(['pending', 'in_progress', 'blocked', 'done']);

const TITLE_MAX = 200;

/** The fields a caller is allowed to set. Anything else in a patch is ignored. */
const WRITABLE = Object.freeze(['title', 'detail', 'slug', 'status', 'blocked_on', 'due', 'position']);

export class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
  }
}

/** One source of timestamps. SQLite's CURRENT_TIMESTAMP has a different format
 *  and mixing the two makes ordering silently wrong. */
export function nowIso() {
  return new Date().toISOString();
}

function assertId(id) {
  if (!Number.isInteger(id) || id < 1) throw new ValidationError('id must be a positive integer', 'id');
  return id;
}

function cleanTitle(value) {
  if (typeof value !== 'string') throw new ValidationError('title is required', 'title');
  const title = value.trim();
  if (!title) throw new ValidationError('title is required', 'title');
  if (title.length > TITLE_MAX) throw new ValidationError(`title must be ${TITLE_MAX} characters or fewer`, 'title');
  return title;
}

function assertStatus(status) {
  if (!MISSION_STATUSES.includes(status)) {
    throw new ValidationError(`status must be one of ${MISSION_STATUSES.join(', ')}`, 'status');
  }
  return status;
}

/** A blocked mission must say what blocks it. "Blocked" with no reason is where
 *  task lists go to die, so it is refused here as well as by the schema. */
function assertBlockedReason(status, blockedOn) {
  if (status !== 'blocked') return null;
  const reason = typeof blockedOn === 'string' ? blockedOn.trim() : '';
  if (!reason) throw new ValidationError('a blocked mission must say what blocks it', 'blocked_on');
  return reason;
}

const COLUMNS = 'id, title, detail, slug, status, blocked_on, due, position, created_at, updated_at, done_at';

export async function listMissions(db, filter = {}) {
  const where = [];
  const args = [];

  if (filter.status !== undefined) {
    where.push('status = ?');
    args.push(assertStatus(filter.status));
  }
  if (filter.slug !== undefined) {
    where.push('slug = ?');
    args.push(filter.slug);
  }

  const sql = `SELECT ${COLUMNS} FROM missions`
    + (where.length ? ` WHERE ${where.join(' AND ')}` : '')
    + ' ORDER BY position ASC, id ASC';

  const { results } = await db.prepare(sql).bind(...args).all();
  return results ?? [];
}

export async function getMission(db, id) {
  assertId(id);
  return db.prepare(`SELECT ${COLUMNS} FROM missions WHERE id = ?`).bind(id).first();
}

export async function createMission(db, input = {}) {
  const title = cleanTitle(input.title);
  const status = input.status === undefined ? 'pending' : assertStatus(input.status);
  const blockedOn = assertBlockedReason(status, input.blocked_on);
  const at = nowIso();

  return db.prepare(
    `INSERT INTO missions (title, detail, slug, status, blocked_on, due, position, created_at, updated_at, done_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${COLUMNS}`,
  ).bind(
    title,
    typeof input.detail === 'string' ? input.detail : '',
    input.slug ?? null,
    status,
    blockedOn,
    input.due ?? null,
    Number.isInteger(input.position) ? input.position : 0,
    at,
    at,
    status === 'done' ? at : null,
  ).first();
}

export async function updateMission(db, id, patch = {}) {
  assertId(id);

  const sets = [];
  const args = [];

  for (const field of WRITABLE) {
    if (patch[field] === undefined) continue;

    if (field === 'title') { sets.push('title = ?'); args.push(cleanTitle(patch.title)); continue; }
    if (field === 'status') continue; // handled below, with done_at and blocked_on
    if (field === 'blocked_on') continue;

    sets.push(`${field} = ?`);
    args.push(patch[field]);
  }

  if (patch.status !== undefined) {
    const status = assertStatus(patch.status);
    const blockedOn = assertBlockedReason(status, patch.blocked_on);
    sets.push('status = ?');
    args.push(status);
    // Leaving blocked clears the reason; a stale "waiting on X" on a running
    // mission is worse than none.
    sets.push('blocked_on = ?');
    args.push(blockedOn);
    sets.push('done_at = ?');
    args.push(status === 'done' ? nowIso() : null);
  } else if (patch.blocked_on !== undefined) {
    sets.push('blocked_on = ?');
    args.push(patch.blocked_on);
  }

  if (!sets.length) throw new ValidationError('nothing to update', 'patch');

  sets.push('updated_at = ?');
  args.push(nowIso());
  args.push(id);

  return db.prepare(
    `UPDATE missions SET ${sets.join(', ')} WHERE id = ? RETURNING ${COLUMNS}`,
  ).bind(...args).first();
}

export async function deleteMission(db, id) {
  assertId(id);
  const result = await db.prepare('DELETE FROM missions WHERE id = ?').bind(id).run();
  return (result?.meta?.changes ?? 0) > 0;
}

/* ---------------------------------------------------------------------- *
 * Leads: absorbed from the standalone lead-pipeline app (phase 4).
 * Facts (`leads`, written only by the importer) and state (`lead_state`,
 * written only by the person) are deliberately kept in separate tables —
 * see migrations/0002_leads.sql.
 * ---------------------------------------------------------------------- */

/** The `leads` columns the importer writes, in the order every INSERT uses. */
export const LEAD_COLUMNS = Object.freeze([
  'uid', 'dataset', 'id', 'business', 'name', 'website', 'category', 'subcategory',
  'city', 'area', 'region', 'country', 'languages', 'email', 'phone', 'contact',
  'contact_type', 'score', 'tier', 'verified', 'payload', 'imported_at',
]);

/** The old app's stage vocabulary, verbatim. `won` is labelled "Accepted" in the UI. */
export const STATE_STAGES = Object.freeze([
  'new', 'looked', 'shortlist', 'sent', 'replied', 'talks', 'won', 'passed',
]);

const LEAD_TIERS = Object.freeze(['Hot', 'Warm', 'Cool']);

/** Stage -> the lead_state column stamped the first time a lead reaches it,
 *  matching the old app's DATE_FIELD map (assets/app.js). */
const STAGE_STAMP = Object.freeze({
  looked: 'looked_at',
  sent: 'sent_at',
  replied: 'replied_at',
  won: 'won_at',
  passed: 'passed_at',
});

const LEAD_STATE_WRITABLE = Object.freeze(['stage', 'starred', 'notes', 'follow_up']);

function assertStage(stage) {
  if (!STATE_STAGES.includes(stage)) {
    throw new ValidationError(`stage must be one of ${STATE_STAGES.join(', ')}`, 'stage');
  }
  return stage;
}

function assertTier(tier) {
  if (!LEAD_TIERS.includes(tier)) {
    throw new ValidationError(`tier must be one of ${LEAD_TIERS.join(', ')}`, 'tier');
  }
  return tier;
}

function requireString(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError(`${field} is required`, field);
  }
  return value;
}

function requireInt(value, field) {
  if (!Number.isInteger(value)) throw new ValidationError(`${field} must be an integer`, field);
  return value;
}

/** Escapes the characters LIKE treats specially, so a search term is matched
 *  literally rather than as a pattern. Paired with `LIKE ? ESCAPE '\'`. */
function escapeLikeTerm(term) {
  return String(term).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

/** Facts + state, LEFT JOINed and coalesced so a lead with no lead_state row
 *  reads as stage: 'new', starred: 0, notes: ''. */
const LEAD_JOIN_SELECT = [
  ...LEAD_COLUMNS.map((c) => `l.${c}`),
  "COALESCE(s.stage, 'new') AS stage",
  'COALESCE(s.starred, 0) AS starred',
  "COALESCE(s.notes, '') AS notes",
  's.follow_up AS follow_up',
  's.looked_at AS looked_at',
  's.sent_at AS sent_at',
  's.replied_at AS replied_at',
  's.won_at AS won_at',
  's.passed_at AS passed_at',
  's.updated_at AS updated_at',
].join(', ');

const LEAD_JOIN_FROM = 'FROM leads l LEFT JOIN lead_state s ON s.uid = l.uid';

/** Belt-and-braces JS-side coalesce, in case a caller (or a test double) hands
 *  back a raw, un-joined row. The SQL above already guarantees this shape. */
function normalizeLeadRow(row) {
  if (!row) return null;
  return {
    ...row,
    stage: row.stage ?? 'new',
    starred: row.starred ?? 0,
    notes: row.notes ?? '',
  };
}

const LEAD_SORTS = Object.freeze({
  score: 'l.score DESC, l.name ASC',
  name: 'l.name ASC',
  area: 'l.area ASC, l.score DESC',
  category: 'l.category ASC, l.score DESC',
  stage: 'stage DESC, l.score DESC',
  touched: 'updated_at DESC, l.score DESC',
});

export async function upsertDataset(db, meta = {}) {
  const key = requireString(meta.key, 'key');
  const business = requireString(meta.business, 'business');
  const title = requireString(meta.title, 'title');
  const tierHot = requireInt(meta.tiers?.hot, 'tiers.hot');
  const tierWarm = requireInt(meta.tiers?.warm, 'tiers.warm');
  const at = nowIso();

  await db.prepare(
    `INSERT INTO datasets (key, business, title, subtitle, collected, method, scoring, tier_hot, tier_warm, row_count, imported_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       business = excluded.business, title = excluded.title, subtitle = excluded.subtitle,
       collected = excluded.collected, method = excluded.method, scoring = excluded.scoring,
       tier_hot = excluded.tier_hot, tier_warm = excluded.tier_warm,
       row_count = excluded.row_count, imported_at = excluded.imported_at`,
  ).bind(
    key, business, title,
    meta.subtitle ?? null, meta.collected ?? null, meta.method ?? null, meta.scoring ?? null,
    tierHot, tierWarm, Number.isInteger(meta.count) ? meta.count : 0, at,
  ).run();
}

/** Facts only. Never references lead_state — the importer must not be able
 *  to touch what the person owns. */
export async function upsertLead(db, row = {}) {
  const dataset = requireString(row.dataset, 'dataset');
  const id = requireString(row.id, 'id');
  const business = requireString(row.business, 'business');
  const name = requireString(row.name, 'name');
  const website = requireString(row.website, 'website');
  const category = requireString(row.category, 'category');
  const country = requireString(row.country, 'country');
  const score = requireInt(row.score, 'score');
  const tier = assertTier(row.tier);
  if (row.payload === undefined || row.payload === null) {
    throw new ValidationError('payload is required', 'payload');
  }

  // Always derived, never trusted from the caller — the state migration
  // keys everything on this exact string.
  const uid = `${dataset}/${id}`;
  const languages = Array.isArray(row.languages) ? JSON.stringify(row.languages) : (row.languages ?? '[]');
  const payload = typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload);
  const at = nowIso();

  const values = {
    uid, dataset, id, business, name, website, category,
    subcategory: row.subcategory ?? null,
    city: row.city ?? null,
    area: row.area ?? null,
    region: row.region ?? null,
    country,
    languages,
    email: row.email ?? null,
    phone: row.phone ?? null,
    contact: row.contact ?? null,
    contact_type: row.contact_type ?? null,
    score,
    tier,
    verified: row.verified ?? null,
    payload,
    imported_at: at,
  };

  const args = LEAD_COLUMNS.map((c) => values[c]);
  const setClause = LEAD_COLUMNS.filter((c) => c !== 'uid').map((c) => `${c} = excluded.${c}`).join(', ');

  await db.prepare(
    `INSERT INTO leads (${LEAD_COLUMNS.join(', ')})
     VALUES (${LEAD_COLUMNS.map(() => '?').join(', ')})
     ON CONFLICT(uid) DO UPDATE SET ${setClause}`,
  ).bind(...args).run();
}

export async function listLeads(db, filter = {}) {
  const where = [];
  const args = [];

  if (filter.business !== undefined) { where.push('l.business = ?'); args.push(filter.business); }
  if (filter.category !== undefined) { where.push('l.category = ?'); args.push(filter.category); }
  if (filter.area !== undefined) { where.push('l.area = ?'); args.push(filter.area); }
  if (filter.tier !== undefined) { where.push('l.tier = ?'); args.push(assertTier(filter.tier)); }
  if (filter.contact !== undefined) { where.push('l.contact_type = ?'); args.push(filter.contact); }

  if (filter.stage !== undefined) {
    where.push("COALESCE(s.stage, 'new') = ?");
    args.push(assertStage(filter.stage));
  }
  if (filter.starred !== undefined) {
    where.push('COALESCE(s.starred, 0) = ?');
    args.push(filter.starred ? 1 : 0);
  }
  if (filter.language !== undefined) {
    where.push('l.languages LIKE ?');
    args.push(`%"${filter.language}"%`);
  }
  if (filter.q !== undefined && String(filter.q).trim() !== '') {
    const like = `%${escapeLikeTerm(String(filter.q).trim())}%`;
    // The fields the old app's search covered (assets/app.js `_hay` + notes).
    // pitch/research aren't their own columns — they live inside `payload`.
    where.push(
      `(l.name LIKE ? ESCAPE '\\' OR l.city LIKE ? ESCAPE '\\' OR l.category LIKE ? ESCAPE '\\'`
      + ` OR l.payload LIKE ? ESCAPE '\\' OR COALESCE(s.notes, '') LIKE ? ESCAPE '\\')`,
    );
    args.push(like, like, like, like, like);
  }

  let orderBy = LEAD_SORTS.score;
  if (filter.sort !== undefined) {
    if (!LEAD_SORTS[filter.sort]) {
      throw new ValidationError(`sort must be one of ${Object.keys(LEAD_SORTS).join(', ')}`, 'sort');
    }
    orderBy = LEAD_SORTS[filter.sort];
  }

  const sql = `SELECT ${LEAD_JOIN_SELECT} ${LEAD_JOIN_FROM}`
    + (where.length ? ` WHERE ${where.join(' AND ')}` : '')
    + ` ORDER BY ${orderBy}`;

  const { results } = await db.prepare(sql).bind(...args).all();
  return (results ?? []).map(normalizeLeadRow);
}

async function selectLeadWithState(db, uid) {
  const row = await db.prepare(
    `SELECT ${LEAD_JOIN_SELECT} ${LEAD_JOIN_FROM} WHERE l.uid = ?`,
  ).bind(uid).first();
  return normalizeLeadRow(row);
}

export async function getLead(db, uid) {
  const lead = await selectLeadWithState(db, uid);
  if (!lead) return null;

  const { results: events } = await db.prepare(
    'SELECT id, kind, detail, at FROM lead_events WHERE uid = ? ORDER BY at DESC, id DESC LIMIT 20',
  ).bind(uid).all();

  return { ...lead, events: events ?? [] };
}

/** The mailbox sync's way in: Gmail knows an address, HQ knows uids.
 *  Compared lowercased and trimmed on both sides. Returns the uid or null. */
export async function findLeadUidByEmail(db, email) {
  const address = String(email ?? '').trim().toLowerCase();
  if (!address.includes('@')) return null;

  const row = await db.prepare(
    'SELECT uid FROM leads WHERE LOWER(TRIM(email)) = ? LIMIT 1',
  ).bind(address).first();
  return row?.uid ?? null;
}

/** The sync's fallback: you often write to a named person rather than the
 *  published inbox, so the company domain identifies the lead. Deliberately
 *  refuses to guess — two leads at one domain match nothing. Free-mail
 *  domains are filtered out by the caller (see api/gmail.js). */
export async function findLeadUidByEmailDomain(db, domain) {
  const host = String(domain ?? '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host)) return null;

  const { results } = await db.prepare(
    `SELECT uid FROM leads WHERE LOWER(TRIM(email)) LIKE ? ESCAPE '\\' LIMIT 2`,
  ).bind(`%@${escapeLikeTerm(host)}`).all();
  const rows = results ?? [];
  return rows.length === 1 ? rows[0].uid : null;
}

/** Where a lead stands right now, without the detail view's event query.
 *  Null means there is no such lead; a lead with no state row reads 'new'. */
export async function getLeadStage(db, uid) {
  const row = await db.prepare(
    "SELECT COALESCE(s.stage, 'new') AS stage FROM leads l LEFT JOIN lead_state s ON s.uid = l.uid WHERE l.uid = ?",
  ).bind(uid).first();
  return row?.stage ?? null;
}

/** Writes lead_state, appends the matching lead_events rows, and stamps
 *  looked_at/sent_at/replied_at/won_at/passed_at the first time a lead
 *  reaches that stage — matching the old app's DATE_FIELD stamping. */
export async function patchLeadState(db, uid, patch = {}, at) {
  const provided = LEAD_STATE_WRITABLE.filter((f) => patch[f] !== undefined);
  if (!provided.length) throw new ValidationError('nothing to update', 'patch');

  if (patch.stage !== undefined) assertStage(patch.stage);
  if (patch.notes !== undefined && typeof patch.notes !== 'string') {
    throw new ValidationError('notes must be a string', 'notes');
  }
  if (patch.follow_up !== undefined && patch.follow_up !== null && typeof patch.follow_up !== 'string') {
    throw new ValidationError('follow_up must be a date string or null', 'follow_up');
  }

  // Validation above never touches the database — an invalid patch is
  // rejected before any query runs.
  const current = await selectLeadWithState(db, uid);
  if (!current) return null;

  const stamp = at ?? nowIso();

  const next = {
    stage: patch.stage !== undefined ? patch.stage : current.stage,
    starred: patch.starred !== undefined ? (patch.starred ? 1 : 0) : current.starred,
    notes: patch.notes !== undefined ? patch.notes : current.notes,
    follow_up: patch.follow_up !== undefined ? patch.follow_up : current.follow_up,
    looked_at: current.looked_at ?? null,
    sent_at: current.sent_at ?? null,
    replied_at: current.replied_at ?? null,
    won_at: current.won_at ?? null,
    passed_at: current.passed_at ?? null,
  };

  if (patch.stage !== undefined) {
    const field = STAGE_STAMP[patch.stage];
    if (field && !next[field]) next[field] = stamp;
  }

  await db.prepare(
    `INSERT INTO lead_state (uid, stage, starred, notes, follow_up, looked_at, sent_at, replied_at, won_at, passed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       stage = excluded.stage, starred = excluded.starred, notes = excluded.notes,
       follow_up = excluded.follow_up, looked_at = excluded.looked_at, sent_at = excluded.sent_at,
       replied_at = excluded.replied_at, won_at = excluded.won_at, passed_at = excluded.passed_at,
       updated_at = excluded.updated_at`,
  ).bind(
    uid, next.stage, next.starred, next.notes, next.follow_up,
    next.looked_at, next.sent_at, next.replied_at, next.won_at, next.passed_at, stamp,
  ).run();

  const logEvent = (kind, detail) => db.prepare(
    'INSERT INTO lead_events (uid, kind, detail, at) VALUES (?, ?, ?, ?)',
  ).bind(uid, kind, detail, stamp).run();

  if (patch.stage !== undefined) await logEvent('stage', patch.stage);
  if (patch.starred !== undefined) await logEvent('star', String(next.starred));
  if (patch.notes !== undefined) await logEvent('note', '');
  if (patch.follow_up !== undefined) await logEvent('followup', next.follow_up ?? '');

  return { ...current, ...next, updated_at: stamp };
}

export async function getDraft(db, uid, lang) {
  return db.prepare(
    'SELECT uid, lang, subject, body, to_name, updated_at FROM lead_drafts WHERE uid = ? AND lang = ?',
  ).bind(uid, lang).first();
}

export async function saveDraft(db, uid, lang, patch = {}) {
  requireString(uid, 'uid');
  requireString(lang, 'lang');
  const at = nowIso();

  return db.prepare(
    `INSERT INTO lead_drafts (uid, lang, subject, body, to_name, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid, lang) DO UPDATE SET
       subject = excluded.subject, body = excluded.body, to_name = excluded.to_name,
       updated_at = excluded.updated_at
     RETURNING uid, lang, subject, body, to_name, updated_at`,
  ).bind(
    uid, lang,
    typeof patch.subject === 'string' ? patch.subject : '',
    typeof patch.body === 'string' ? patch.body : '',
    typeof patch.to_name === 'string' ? patch.to_name : '',
    at,
  ).first();
}

export async function clearDraft(db, uid, lang) {
  const result = await db.prepare('DELETE FROM lead_drafts WHERE uid = ? AND lang = ?').bind(uid, lang).run();
  return (result?.meta?.changes ?? 0) > 0;
}

export async function getSetting(db, key) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

export async function setSetting(db, key, value) {
  const at = nowIso();
  await db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(key, JSON.stringify(value), at).run();
}

/* ---------------------------------------------------------------------- *
 * Finance (phase 6): clients, invoices, invoice_lines — migrations/0003.
 * Money is integer cents everywhere; the only fractional number that is ever
 * bound is a line's `quantity`, which the schema itself declares REAL (a
 * client can be billed for 2.5 hours). Every cents figure — unit_cents,
 * amount_cents, subtotal/vat/total_cents — is always Number.isInteger.
 *
 * Invoice numbers (`<n>.R.<INITIALS>.<YY>`) are allocated at issue, inside
 * the single UPDATE that flips a draft to issued, via a correlated subquery
 * over invoices for that year — so two concurrent issues cannot collide and
 * the sequence is never computed in JS from a prior read.
 * ---------------------------------------------------------------------- */

/** Treatment -> rate and the mention it requires on the printed invoice.
 *  Not a rate on its own: which treatment applies is a legal question for
 *  the accountant, not something this module decides. */
export const VAT_TREATMENTS = Object.freeze({
  standard: Object.freeze({ rate: 21, mention: null }),
  reverse_charge: Object.freeze({
    rate: 0,
    mention: 'BTW verlegd — intracommunautaire dienst',
    requires_vat_number: true,
  }),
  exempt_small: Object.freeze({ rate: 0, mention: null }),
  export: Object.freeze({ rate: 0, mention: 'Export outside the EU' }),
});

/** Seeded into settings.issuer on first read. From invoice 14-R.S.I.002 —
 *  see design addendum 2. Editable later from the Admin screen; not here. */
const ISSUER_DEFAULTS = Object.freeze({
  name: "ANDY's ARCHIVES",
  // Three printed lines; the invoice layout renders it with white-space: pre-line.
  address: 'Demo Street 1,\nBuilding 1\nDemo District, Testville',
  tax_id_label: 'Tax ID',
  vat_number: '0000000000',
  company_reg: '0000000000',
  phone: '+32 400 00 00 00',
  email: 'owner@example.com',
  payment_name: 'Huizenga Andy',
  iban: 'BE00 0000 0000 0001',
  bic: 'TRWIBEB1XXX',
  payment_terms_days: 30,
});

/** Reads settings.issuer, seeding it with the values from invoice 5.R.A.L.01 (addendum 4) the first
 *  time anything asks. Every later read returns whatever is stored, so an
 *  edit from the Admin screen (a later task) sticks. */
export async function getIssuer(db) {
  const existing = await getSetting(db, 'issuer');
  if (existing) return existing;
  await setSetting(db, 'issuer', ISSUER_DEFAULTS);
  return ISSUER_DEFAULTS;
}

function assertVatTreatment(value) {
  if (!Object.prototype.hasOwnProperty.call(VAT_TREATMENTS, value)) {
    throw new ValidationError(`vat_treatment must be one of ${Object.keys(VAT_TREATMENTS).join(', ')}`, 'vat_treatment');
  }
  return value;
}

/** €100,000,000.00. Far above any invoice this agency will ever write, far
 *  below 2^53, so every cents figure stays exactly representable through the
 *  arithmetic below. */
const CENTS_MAX = 10_000_000_000;
const QTY_MAX = 1_000_000;
/** A quantity is hours, days or units — four decimal places is already more
 *  precision than any of those are ever billed in. */
const QTY_MAX_DECIMALS = 4;

/** Every cents figure this module binds or computes. Integer, non-negative,
 *  and inside CENTS_MAX — a float in a money column is a corrupt invoice. */
function assertCents(value, field) {
  if (!Number.isInteger(value)) throw new ValidationError(`${field} must be a whole number of cents`, field);
  if (value < 0) throw new ValidationError(`${field} must not be negative`, field);
  if (value > CENTS_MAX) throw new ValidationError(`${field} must be at most ${CENTS_MAX} cents`, field);
  return value;
}

/** A TEXT column takes text or nothing. Anything else (an object, a number, a
 *  boolean) binds without complaint and is read back as something the screen
 *  never expected, so it is refused by name here. */
function requireTextOrNull(value, field) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text or null`, field);
  return value;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Dates are stored and compared as text: '2026-9-5' binds happily and then
 *  sorts before '2026-10-01' and after '2026-12-01' forever, so due dates and
 *  the overdue total silently go wrong. The shape is checked, and then that it
 *  is a real calendar day — 2026-02-30 matches the regex but does not exist. */
function requireDate(value, field) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new ValidationError(`${field} must be a date in YYYY-MM-DD form`, field);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ValidationError(`${field} is not a real date`, field);
  }
  return value;
}

/** One source of "today", matching nowIso()'s clock so financeOverview and
 *  issueInvoice never disagree about what day it is. */
function todayDate() {
  return nowIso().slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* --- Clients ------------------------------------------------------------ */

const CLIENT_COLUMNS = 'id, name, initials, slug, email, address, country, vat_number, company_reg, created_at';
const CLIENT_WRITABLE = Object.freeze(['name', 'initials', 'slug', 'email', 'address', 'country', 'vat_number', 'company_reg']);

export async function listClients(db) {
  const { results } = await db.prepare(`SELECT ${CLIENT_COLUMNS} FROM clients ORDER BY name ASC`).bind().all();
  return results ?? [];
}

export async function createClient(db, input = {}) {
  const name = requireString(input.name, 'name');
  const at = nowIso();

  return db.prepare(
    `INSERT INTO clients (name, initials, slug, email, address, country, vat_number, company_reg, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${CLIENT_COLUMNS}`,
  ).bind(
    name,
    requireTextOrNull(input.initials, 'initials'),
    requireTextOrNull(input.slug, 'slug'),
    requireTextOrNull(input.email, 'email'),
    requireTextOrNull(input.address, 'address'),
    typeof input.country === 'string' && input.country ? input.country : 'BE',
    requireTextOrNull(input.vat_number, 'vat_number'),
    requireTextOrNull(input.company_reg, 'company_reg'),
    at,
  ).first();
}

export async function updateClient(db, id, patch = {}) {
  assertId(id);

  const sets = [];
  const args = [];

  for (const field of CLIENT_WRITABLE) {
    if (patch[field] === undefined) continue;
    if (field === 'name') { sets.push('name = ?'); args.push(requireString(patch.name, 'name')); continue; }
    sets.push(`${field} = ?`);
    args.push(requireTextOrNull(patch[field], field));
  }

  if (!sets.length) throw new ValidationError('nothing to update', 'patch');
  args.push(id);

  return db.prepare(
    `UPDATE clients SET ${sets.join(', ')} WHERE id = ? RETURNING ${CLIENT_COLUMNS}`,
  ).bind(...args).first();
}

/* --- Invoices ------------------------------------------------------------ */

const INVOICE_COLUMNS = [
  'id', 'number', 'seq', 'year', 'client_id', 'slug', 'subject', 'po_number', 'status',
  'issued_on', 'due_on', 'sent_on', 'paid_on', 'currency', 'vat_treatment',
  'subtotal_cents', 'vat_cents', 'total_cents', 'notes', 'created_at', 'updated_at',
].join(', ');

const INVOICE_WRITABLE = Object.freeze(['client_id', 'slug', 'subject', 'po_number', 'vat_treatment', 'currency', 'notes']);

const LINE_COLUMNS = 'id, invoice_id, description, quantity, unit_cents, amount_cents, no_charge, position';

/** draft (no number) -> issued -> sent (has sent_on) -> paid (has paid_on);
 *  void overrides all of it. Never stored — computed here, at read time,
 *  every time, so it can never go stale. */
function withComputedStatus(row, day) {
  let computedStatus = 'void';
  if (row.status !== 'void') {
    if (!row.number) computedStatus = 'draft';
    else if (row.paid_on) computedStatus = 'paid';
    else if (row.sent_on) computedStatus = 'sent';
    else computedStatus = 'issued';
  }

  const overdue = row.status !== 'void'
    && !!row.due_on && row.due_on < day && !row.paid_on;

  return { ...row, computed_status: computedStatus, overdue };
}

const INVOICE_STATUS_FILTERS = Object.freeze({
  draft: 'number IS NULL',
  issued: "number IS NOT NULL AND sent_on IS NULL AND status != 'void'",
  sent: "sent_on IS NOT NULL AND paid_on IS NULL AND status != 'void'",
  paid: "paid_on IS NOT NULL AND status != 'void'",
  void: "status = 'void'",
});

export async function listInvoices(db, filter = {}) {
  const where = [];
  const args = [];

  if (filter.client_id !== undefined) { where.push('client_id = ?'); args.push(requireInt(filter.client_id, 'client_id')); }
  if (filter.year !== undefined) { where.push('year = ?'); args.push(requireInt(filter.year, 'year')); }

  const day = todayDate();
  if (filter.status !== undefined) {
    if (filter.status === 'overdue') {
      where.push('due_on IS NOT NULL AND due_on < ? AND paid_on IS NULL AND status != \'void\'');
      args.push(day);
    } else if (INVOICE_STATUS_FILTERS[filter.status]) {
      where.push(INVOICE_STATUS_FILTERS[filter.status]);
    } else {
      const allowed = [...Object.keys(INVOICE_STATUS_FILTERS), 'overdue'].join(', ');
      throw new ValidationError(`status must be one of ${allowed}`, 'status');
    }
  }

  const sql = `SELECT ${INVOICE_COLUMNS} FROM invoices`
    + (where.length ? ` WHERE ${where.join(' AND ')}` : '')
    + ' ORDER BY id DESC';

  const { results } = await db.prepare(sql).bind(...args).all();
  return (results ?? []).map((row) => withComputedStatus(row, day));
}

export async function getInvoice(db, id) {
  assertId(id);

  const invoice = await db.prepare(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE id = ?`).bind(id).first();
  if (!invoice) return null;

  const client = await db.prepare(`SELECT ${CLIENT_COLUMNS} FROM clients WHERE id = ?`).bind(invoice.client_id).first();
  const { results: lines } = await db.prepare(
    `SELECT ${LINE_COLUMNS} FROM invoice_lines WHERE invoice_id = ? ORDER BY position ASC, id ASC`,
  ).bind(id).all();

  return { ...withComputedStatus(invoice, todayDate()), client: client ?? null, lines: lines ?? [] };
}

export async function createInvoice(db, input = {}) {
  const clientId = requireInt(input.client_id, 'client_id');
  const vatTreatment = assertVatTreatment(input.vat_treatment ?? 'reverse_charge');
  const at = nowIso();

  return db.prepare(
    `INSERT INTO invoices (
       number, seq, year, client_id, slug, subject, po_number, status,
       issued_on, due_on, sent_on, paid_on, currency, vat_treatment,
       subtotal_cents, vat_cents, total_cents, notes, created_at, updated_at
     )
     VALUES (NULL, NULL, NULL, ?, ?, ?, ?, 'draft', NULL, NULL, NULL, NULL, ?, ?, 0, 0, 0, ?, ?, ?)
     RETURNING ${INVOICE_COLUMNS}`,
  ).bind(
    clientId,
    requireTextOrNull(input.slug, 'slug'),
    typeof input.subject === 'string' ? input.subject : '',
    requireTextOrNull(input.po_number, 'po_number'),
    typeof input.currency === 'string' && input.currency ? input.currency : 'EUR',
    vatTreatment,
    typeof input.notes === 'string' ? input.notes : '',
    at,
    at,
  ).first();
}

/** Drafts only — a number means it was issued, and an issued invoice's terms
 *  do not change retroactively.
 *
 *  Changing `vat_treatment` changes the money: the stored vat_cents and
 *  total_cents were derived by setInvoiceLines from the *previous* treatment.
 *  Left alone they go stale, and a draft flipped from reverse_charge to
 *  standard would be issued printing "VAT 21%" against €0,00 and a total
 *  short by the whole VAT. So whenever the treatment is in the patch the
 *  totals are recomputed here, from the lines already stored, by the same
 *  helper setInvoiceLines uses. */
export async function updateInvoice(db, id, patch = {}) {
  assertId(id);

  const current = await db.prepare('SELECT id, number FROM invoices WHERE id = ?').bind(id).first();
  if (!current) return null;
  if (current.number !== null) throw new ValidationError('only a draft invoice can be edited', 'status');

  const sets = [];
  const args = [];

  for (const field of INVOICE_WRITABLE) {
    if (patch[field] === undefined) continue;
    if (field === 'client_id') { sets.push('client_id = ?'); args.push(requireInt(patch.client_id, 'client_id')); continue; }
    if (field === 'vat_treatment') { sets.push('vat_treatment = ?'); args.push(assertVatTreatment(patch.vat_treatment)); continue; }
    sets.push(`${field} = ?`);
    args.push(requireTextOrNull(patch[field], field));
  }

  if (!sets.length) throw new ValidationError('nothing to update', 'patch');

  if (patch.vat_treatment !== undefined) {
    const { results: storedLines } = await db.prepare(
      'SELECT amount_cents FROM invoice_lines WHERE invoice_id = ?',
    ).bind(id).all();
    const totals = invoiceTotals((storedLines ?? []).map((l) => l.amount_cents), patch.vat_treatment);
    sets.push('subtotal_cents = ?', 'vat_cents = ?', 'total_cents = ?');
    args.push(totals.subtotal_cents, totals.vat_cents, totals.total_cents);
  }

  sets.push('updated_at = ?');
  args.push(nowIso());
  args.push(id);

  return db.prepare(
    `UPDATE invoices SET ${sets.join(', ')} WHERE id = ? RETURNING ${INVOICE_COLUMNS}`,
  ).bind(...args).first();
}

/** Exact half-up division of non-negative integers, in BigInt.
 *  floor((2n + d) / 2d) is half-up for n >= 0: a remainder of exactly half
 *  goes up. BigInt because qty-scaled x unit_cents can exceed 2^53 before the
 *  divide brings it back inside it, and money may not be approximate. */
function divideHalfUp(numerator, denominator) {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

/** How many decimal places `qty` actually has. Refuses more than
 *  QTY_MAX_DECIMALS (and any exponential form, which is always finer than
 *  that) rather than silently rounding a quantity the caller meant. */
function quantityDecimals(qty, index) {
  const text = String(qty);
  if (/e/i.test(text)) {
    throw new ValidationError(
      `lines[${index}].quantity must have at most ${QTY_MAX_DECIMALS} decimal places`,
      'quantity',
    );
  }
  const dot = text.indexOf('.');
  const decimals = dot === -1 ? 0 : text.length - dot - 1;
  if (decimals > QTY_MAX_DECIMALS) {
    throw new ValidationError(
      `lines[${index}].quantity must have at most ${QTY_MAX_DECIMALS} decimal places`,
      'quantity',
    );
  }
  return decimals;
}

/** ROUNDING POLICY: half-up on the *exact decimal value* of qty x unit_cents.
 *
 *  `Math.round(qty * unitCents)` rounds the binary float, not the number the
 *  client agreed to: 0.29 x 50 is 14.499999999999998 in IEEE-754, so it gives
 *  14 where the exact decimal 14.5 rounds up to 15. A cent is a cent on a
 *  legal document, so the arithmetic is done in integers instead: qty is
 *  scaled to a whole number by its own decimal places (at most four), the
 *  multiplication happens in BigInt, and the quotient is rounded half up —
 *  ties always away from zero, which for these always-non-negative amounts
 *  means up. Half-up (not banker's rounding) because it is what the printed
 *  invoices and the accountant already assume.
 *
 *  qty is the only non-integer ever legitimately bound in this module — the
 *  schema declares `quantity REAL`. Every cents figure is always an integer. */
function lineAmountCents(qty, unitCents, index) {
  const decimals = quantityDecimals(qty, index);
  const scale = 10 ** decimals;
  // Exact: qty has `decimals` places, so qty * scale is a whole number and the
  // float is within half an ULP of it well below 2^53.
  const scaledQty = Math.round(qty * scale);
  const amount = Number(divideHalfUp(BigInt(scaledQty) * BigInt(unitCents), BigInt(scale)));
  return assertCents(amount, `lines[${index}].amount_cents`);
}

/** The one place subtotal / VAT / total are derived from a set of line
 *  amounts. setInvoiceLines calls it with the lines it is about to write;
 *  updateInvoice calls it with the lines already stored. Anything that can
 *  change the treatment goes through here, so vat_cents can never be left
 *  behind by the treatment it was computed from. */
function invoiceTotals(amountsCents, vatTreatment) {
  const subtotalCents = amountsCents.reduce((sum, cents) => sum + cents, 0);
  assertCents(subtotalCents, 'subtotal_cents');
  const rate = VAT_TREATMENTS[vatTreatment]?.rate ?? 0;
  // Same half-up-on-the-exact-value policy as a line amount.
  const vatCents = Number(divideHalfUp(BigInt(subtotalCents) * BigInt(rate), 100n));
  const totalCents = subtotalCents + vatCents;
  assertCents(vatCents, 'vat_cents');
  assertCents(totalCents, 'total_cents');
  return { subtotal_cents: subtotalCents, vat_cents: vatCents, total_cents: totalCents };
}

function assertInvoiceLine(line, index) {
  const description = requireString(line?.description, `lines[${index}].description`);
  if (typeof line.qty !== 'number' || !Number.isFinite(line.qty) || line.qty <= 0) {
    throw new ValidationError(`lines[${index}].qty must be a positive number`, `lines[${index}].qty`);
  }
  if (line.qty > QTY_MAX) {
    throw new ValidationError(`lines[${index}].qty must be at most ${QTY_MAX}`, `lines[${index}].qty`);
  }
  assertCents(line.unit_cents, `lines[${index}].unit_cents`);
  // Checked even for a no-charge line: the quantity is still stored and still
  // printed, so an unrepresentable one is refused rather than quietly kept.
  quantityDecimals(line.qty, index);

  const noCharge = line.no_charge ? 1 : 0;
  // A no-charge line prints "NO CHARGE" rather than €0,00 — it still costs
  // the client nothing, so it never contributes to the subtotal.
  const amountCents = noCharge ? 0 : lineAmountCents(line.qty, line.unit_cents, index);

  return { description, qty: line.qty, unit_cents: line.unit_cents, amount_cents: amountCents, no_charge: noCharge };
}

/** Drafts only. Replaces every line and recomputes subtotal/vat/total in
 *  cents from the invoice's current vat_treatment. */
export async function setInvoiceLines(db, id, lines = []) {
  assertId(id);
  if (!Array.isArray(lines) || !lines.length) throw new ValidationError('at least one line is required', 'lines');

  const current = await db.prepare('SELECT id, number, vat_treatment FROM invoices WHERE id = ?').bind(id).first();
  if (!current) return null;
  if (current.number !== null) throw new ValidationError('only a draft invoice can have its lines set', 'status');

  const clean = lines.map((line, index) => assertInvoiceLine(line, index));

  await db.prepare('DELETE FROM invoice_lines WHERE invoice_id = ?').bind(id).run();

  for (let i = 0; i < clean.length; i += 1) {
    const line = clean[i];
    // eslint-disable-next-line no-await-in-loop -- lines are few and order (position) matters
    await db.prepare(
      `INSERT INTO invoice_lines (invoice_id, description, quantity, unit_cents, amount_cents, no_charge, position)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, line.description, line.qty, line.unit_cents, line.amount_cents, line.no_charge, i).run();
  }

  const totals = invoiceTotals(clean.map((l) => l.amount_cents), current.vat_treatment);
  const at = nowIso();

  const updated = await db.prepare(
    `UPDATE invoices SET subtotal_cents = ?, vat_cents = ?, total_cents = ?, updated_at = ?
     WHERE id = ? RETURNING ${INVOICE_COLUMNS}`,
  ).bind(totals.subtotal_cents, totals.vat_cents, totals.total_cents, at, id).first();

  return { ...updated, lines: clean.map((l, i) => ({ ...l, invoice_id: id, position: i })) };
}

/** Allocates `<n>.R.<INITIALS>.<YY>` and flips a draft to issued, all inside
 *  one UPDATE: `seq` and `number` are both computed by a correlated subquery
 *  over invoices for that year (COALESCE(MAX(seq), 0) + 1), guarded by
 *  `WHERE number IS NULL` so two concurrent issues cannot collide and a
 *  second issue attempt affects no row instead of reissuing. */
export async function issueInvoice(db, id, on) {
  assertId(id);
  if (on !== undefined && on !== null) requireDate(on, 'on');

  const current = await db.prepare(
    `SELECT i.id, i.vat_treatment, c.initials, c.vat_number
     FROM invoices i JOIN clients c ON c.id = i.client_id
     WHERE i.id = ?`,
  ).bind(id).first();
  if (!current) return null;

  if (current.vat_treatment === 'reverse_charge' && !current.vat_number) {
    throw new ValidationError("reverse_charge requires the client's VAT number", 'vat_number');
  }

  const initials = typeof current.initials === 'string' ? current.initials.trim() : '';
  if (!initials) throw new ValidationError('the client needs initials before an invoice can be issued', 'initials');

  const issuedOn = on ?? todayDate();
  const year = Number(issuedOn.slice(0, 4));
  const yy = String(year % 100).padStart(2, '0');
  const dueOn = addDays(issuedOn, 30);
  const at = nowIso();

  // Bound twice: once for `seq`, once inside the `number` it is stitched into.
  // Both read the same WHERE year = ? snapshot within this one statement.
  const nextSeq = '(SELECT COALESCE(MAX(seq), 0) + 1 FROM invoices WHERE year = ?)';

  const updated = await db.prepare(
    `UPDATE invoices
     SET seq = ${nextSeq},
         year = ?,
         number = ${nextSeq} || '.R.' || ? || '.' || ?,
         status = 'issued',
         issued_on = ?,
         due_on = ?,
         updated_at = ?
     WHERE id = ? AND number IS NULL
     RETURNING ${INVOICE_COLUMNS}`,
  ).bind(
    year, year, year, initials, yy, issuedOn, dueOn, at, id,
  ).first();

  if (!updated) throw new ValidationError('invoice is already issued', 'status');
  return updated;
}

/** Reads the row the three transitions below all guard on. `null` means no
 *  such invoice — the only case any of them is allowed to answer with null,
 *  so a refusal is never mistaken for a missing invoice. */
async function invoiceGuardRow(db, id) {
  return db.prepare('SELECT id, number, status FROM invoices WHERE id = ?').bind(id).first();
}

/** A draft has no number to send, and a void invoice is not owed — both were
 *  silent no-ops returning null, indistinguishable from "no such invoice".
 *  They are refusals, and say so. */
export async function markSent(db, id, on) {
  assertId(id);
  if (on !== undefined && on !== null) requireDate(on, 'on');

  const current = await invoiceGuardRow(db, id);
  if (!current) return null;
  if (current.number === null) throw new ValidationError('only an issued invoice can be marked sent', 'status');
  if (current.status === 'void') throw new ValidationError('a void invoice cannot be marked sent', 'status');

  const at = nowIso();
  const sentOn = on ?? todayDate();

  return db.prepare(
    `UPDATE invoices SET sent_on = ?, updated_at = ?
     WHERE id = ? AND number IS NOT NULL AND status != 'void'
     RETURNING ${INVOICE_COLUMNS}`,
  ).bind(sentOn, at, id).first();
}

export async function markPaid(db, id, on) {
  assertId(id);
  if (on !== undefined && on !== null) requireDate(on, 'on');

  const current = await invoiceGuardRow(db, id);
  if (!current) return null;
  if (current.number === null) throw new ValidationError('only an issued invoice can be marked paid', 'status');
  if (current.status === 'void') throw new ValidationError('a void invoice cannot be marked paid', 'status');

  const at = nowIso();
  const paidOn = on ?? todayDate();

  return db.prepare(
    `UPDATE invoices SET paid_on = ?, updated_at = ?
     WHERE id = ? AND number IS NOT NULL AND status != 'void'
     RETURNING ${INVOICE_COLUMNS}`,
  ).bind(paidOn, at, id).first();
}

/** Never deletes, never clears `number` — a cancelled invoice is voided,
 *  the number stays (a legal requirement, not tidiness). Only an issued
 *  (non-draft) invoice can be voided; a draft is deleted instead, and asking
 *  to void one is refused rather than silently doing nothing. */
export async function voidInvoice(db, id, reason) {
  assertId(id);
  const reasonText = typeof reason === 'string' ? reason.trim() : '';
  if (!reasonText) throw new ValidationError('a reason is required to void an invoice', 'reason');

  const current = await invoiceGuardRow(db, id);
  if (!current) return null;
  if (current.number === null) {
    throw new ValidationError('only an issued invoice can be voided; delete a draft instead', 'status');
  }

  const at = nowIso();

  return db.prepare(
    `UPDATE invoices
     SET status = 'void', notes = TRIM(notes || CHAR(10) || 'Voided: ' || ?), updated_at = ?
     WHERE id = ? AND number IS NOT NULL
     RETURNING ${INVOICE_COLUMNS}`,
  ).bind(reasonText, at, id).first();
}

/** Drafts only — an issued invoice's number must never disappear. */
export async function deleteDraft(db, id) {
  assertId(id);

  const current = await db.prepare('SELECT id, number FROM invoices WHERE id = ?').bind(id).first();
  if (!current) return false;
  if (current.number !== null) throw new ValidationError('only a draft invoice can be deleted', 'status');

  const result = await db.prepare('DELETE FROM invoices WHERE id = ?').bind(id).run();
  return (result?.meta?.changes ?? 0) > 0;
}

/** `{ outstanding_cents, overdue_cents, paid_this_year_cents, by_month[], by_client[] }`.
 *  `overdue_cents` is computed from `due_on` against `today` every time —
 *  there is no stored overdue column to go stale. */
export async function financeOverview(db, today) {
  if (today !== undefined && today !== null) requireDate(today, 'today');
  const day = today ?? todayDate();
  const year = day.slice(0, 4);

  const outstanding = await db.prepare(
    `SELECT COALESCE(SUM(total_cents), 0) AS cents FROM invoices
     WHERE number IS NOT NULL AND paid_on IS NULL AND status != 'void'`,
  ).bind().first();

  const overdue = await db.prepare(
    `SELECT COALESCE(SUM(total_cents), 0) AS cents FROM invoices
     WHERE number IS NOT NULL AND paid_on IS NULL AND status != 'void'
       AND due_on IS NOT NULL AND due_on < ?`,
  ).bind(day).first();

  const paidThisYear = await db.prepare(
    `SELECT COALESCE(SUM(total_cents), 0) AS cents FROM invoices
     WHERE paid_on IS NOT NULL AND status != 'void' AND substr(paid_on, 1, 4) = ?`,
  ).bind(year).first();

  const { results: byMonth } = await db.prepare(
    `SELECT substr(issued_on, 1, 7) AS month, COALESCE(SUM(total_cents), 0) AS cents
     FROM invoices
     WHERE issued_on IS NOT NULL AND status != 'void' AND substr(issued_on, 1, 4) = ?
     GROUP BY month ORDER BY month ASC`,
  ).bind(year).all();

  const { results: byClient } = await db.prepare(
    `SELECT c.id AS client_id, c.name AS name, COALESCE(SUM(i.total_cents), 0) AS outstanding_cents
     FROM clients c JOIN invoices i ON i.client_id = c.id
     WHERE i.number IS NOT NULL AND i.paid_on IS NULL AND i.status != 'void'
     GROUP BY c.id, c.name ORDER BY outstanding_cents DESC`,
  ).bind().all();

  return {
    outstanding_cents: outstanding?.cents ?? 0,
    overdue_cents: overdue?.cents ?? 0,
    paid_this_year_cents: paidThisYear?.cents ?? 0,
    by_month: byMonth ?? [],
    by_client: byClient ?? [],
  };
}

export async function getProjectMeta(db, slug) {
  return await db.prepare('SELECT * FROM project_meta WHERE slug = ?').bind(slug).first()
    ?? { slug, notes: '', pinned: 0, updated_at: null };
}
export async function saveProjectMeta(db, slug, input) {
  if (!input || typeof input.notes !== 'string') throw new ValidationError('Notes must be text', 'notes');
  return db.prepare(`INSERT INTO project_meta (slug, notes, pinned, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET notes = excluded.notes, pinned = excluded.pinned, updated_at = excluded.updated_at
    RETURNING *`).bind(slug, input.notes, input.pinned ? 1 : 0, nowIso()).first();
}
export async function getOverview(db) {
  const today = nowIso().slice(0, 10);
  const [summary, due, events] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN s.stage = 'won' THEN 1 ELSE 0 END) AS won,
      SUM(CASE WHEN s.stage IN ('replied', 'talks') THEN 1 ELSE 0 END) AS conversations
      FROM leads l LEFT JOIN lead_state s ON s.uid = l.uid`).bind().first(),
    db.prepare(`SELECT l.uid, l.name, s.follow_up FROM lead_state s JOIN leads l ON l.uid = s.uid
      WHERE s.follow_up <= ? AND s.stage NOT IN ('won', 'passed') ORDER BY s.follow_up LIMIT 20`).bind(today).all(),
    db.prepare(`SELECT title, kind, at FROM (
      SELECT l.name AS title, e.kind || CASE WHEN e.detail != '' THEN ': ' || e.detail ELSE '' END AS kind, e.at AS at
      FROM lead_events e JOIN leads l ON l.uid = e.uid
      UNION ALL SELECT title, 'mission: ' || status AS kind, updated_at AS at FROM missions
    ) ORDER BY at DESC LIMIT 10`).bind().all(),
  ]);
  return { leads: summary, followups: due.results ?? [], activity: events.results ?? [] };
}

export async function getLeadsWorkspace(db) {
  const [leads, datasets, contexts, drafts, profile] = await Promise.all([
    listLeads(db), db.prepare('SELECT * FROM datasets ORDER BY key').bind().all(),
    db.prepare('SELECT uid, value FROM lead_context').bind().all(),
    db.prepare('SELECT * FROM lead_drafts').bind().all(), getSetting(db, 'profile'),
  ]);
  const context = Object.fromEntries(contexts.results.map(r => [r.uid, JSON.parse(r.value)]));
  const progress = { version: 2, migrated: { web: true, ugc: true }, leads: {} };
  for (const lead of leads) {
    progress.leads[lead.uid] = { ...context[lead.uid], status: lead.stage, star: !!lead.starred, notes: lead.notes || '', followUp: lead.follow_up || '', updatedAt: lead.updated_at || '', lookedAt: lead.looked_at, sentAt: lead.sent_at, repliedAt: lead.replied_at, wonAt: lead.won_at, passedAt: lead.passed_at };
  }
  const draftMap = {};
  for (const draft of drafts.results) {
    draftMap[draft.uid] ??= {};
    if (draft.lang === '__name') draftMap[draft.uid].__name = draft.to_name;
    else draftMap[draft.uid][draft.lang] = { subject: draft.subject, body: draft.body };
  }
  return { progress, profile: profile || {}, drafts: draftMap, datasets: datasets.results.map(dataset => ({
    meta: { ...dataset, tiers: { hot: dataset.tier_hot, warm: dataset.tier_warm } },
    rows: leads.filter(l => l.dataset === dataset.key).map(l => ({ ...JSON.parse(l.payload), uid: l.uid, id: l.id, tier: l.tier, contactType: l.contact_type, languages: JSON.parse(l.languages) })),
  })) };
}
export async function mergeLeadProgress(db, input) {
  if (!input?.leads || typeof input.leads !== 'object' || Array.isArray(input.leads)) throw new ValidationError('Invalid leads backup');
  const current = new Map((await listLeads(db)).map(l => [l.uid, l]));
  const pending = [];
  for (const [uid, state] of Object.entries(input.leads)) {
    const lead = current.get(uid);
    if (!lead) continue;
    if (!state || !STATE_STAGES.includes(state.status) || typeof state.notes !== 'string' || !Number.isFinite(Date.parse(state.updatedAt))) throw new ValidationError(`Invalid state for ${uid}`);
    if (state.updatedAt <= (lead.updated_at || '')) continue;
    pending.push([uid, state]);
  }
  for (const [uid, state] of pending) {
    await patchLeadState(db, uid, { stage: state.status, starred: !!state.star, notes: state.notes, follow_up: state.followUp || null }, state.updatedAt);
    await db.prepare(`INSERT INTO lead_context(uid,value,updated_at) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).bind(uid, JSON.stringify(state), state.updatedAt).run();
  }
  return { saved: pending.length };
}
