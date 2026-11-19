import { describe, expect, it } from 'vitest';
import { freshDatabase } from './helpers/d1.js';
import { buildDailyDraft, editDraft, readDraft } from '../src/worker/outreach-drafts.js';
import { saveSender } from '../src/worker/outreach.js';
import { setHqTimeZone } from '../src/worker/db.js';
import { composeLead } from '../src/worker/lead-compose.js';

const now = new Date('2026-11-18T15:00:00Z');
async function fixture(fn) {
  const { database: db, dispose } = await freshDatabase();
  try {
    setHqTimeZone('America/Lima');
    await db.prepare(`
      INSERT INTO datasets (key, business, title, tier_hot, tier_warm, imported_at)
      VALUES ('plastic-surgeons-demo', 'Plastic surgeons', 'Fictional demo', 70, 50, 'x')
    `).run();
    for (const id of ['a', 'b', 'c', 'd']) {
      await db.prepare(`
        INSERT INTO leads (uid, dataset, id, business, name, website, category, country,
          languages, email, score, tier, payload, imported_at)
        VALUES (?, 'plastic-surgeons-demo', ?, 'Plastic surgeons', 'Robin Example', '', 'No site',
          'Belgium', '["EN"]', ?, 80, 'Hot', '{}', 'x')
      `).bind(`plastic-surgeons-demo/${id}`, id, `${id}@example.com`).run();
    }
    await saveSender(db, { email: 'demo@example.com', daily_limit: 2, paused: true });
    await fn(db);
  } finally { await dispose(); }
}
const build = (db) => buildDailyDraft(db, { sender: 'demo@example.com', day: '2026-11-18' }, now);

describe('persisted daily drafts', () => {
  it('stores verbatim compose copy and survives sender settings, reload, editing and removing', () => fixture(async (db) => {
    const batch = await build(db);
    expect(batch.items).toHaveLength(2);
    const lead = await db.prepare('SELECT * FROM leads WHERE uid = ?').bind(batch.items[0].uid).first();
    const composed = await composeLead(db, lead, { mode: 'email', lang: 'EN' }, now);
    expect(batch.items[0].body).toBe(composed.body);
    await saveSender(db, { email: 'demo@example.com', daily_limit: 10, paused: true });
    expect((await readDraft(db, batch.id)).items).toEqual(batch.items);
    const edited = await editDraft(db, batch.id, { uid: batch.items[0].uid, content_hash: batch.content_hash,
      subject: 'Explicitly edited subject', body: 'Explicitly edited body.\n' });
    expect(edited.items[0].body).toBe('Explicitly edited body.\n');
    expect(edited.content_hash).not.toBe(batch.content_hash);
    expect((await readDraft(db, batch.id)).items[0].subject).toBe('Explicitly edited subject');
    const removed = await editDraft(db, batch.id, { uid: edited.items[0].uid, content_hash: edited.content_hash, remove: true });
    expect(removed.items).toHaveLength(1);
    await expect(editDraft(db, batch.id, { uid: removed.items[0].uid, content_hash: batch.content_hash, remove: true })).rejects.toThrow(/changed/);
  }));

  it('does not rebuild leads already held in an open batch', () => fixture(async (db) => {
    const first = await build(db);
    const second = await build(db);
    expect(second.items.map((row) => row.uid).some((uid) => first.items.some((row) => row.uid === uid))).toBe(false);
    expect(second.skipped.filter((row) => row.reasons.includes('already_in_open_batch'))).toHaveLength(2);
  }));
});
