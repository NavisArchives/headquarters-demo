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
