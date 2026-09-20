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
