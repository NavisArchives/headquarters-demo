// An « Agencies » tab, split out of « Web design » (Andy, 13 Nov).
import { describe, it, expect } from 'vitest';
import { freshDatabase } from './helpers/d1.js';
import * as db from '../src/worker/db.js';
import { receiveBatch, approveBatch, sha256Hex } from '../src/worker/lead-batches.js';
import { handleLeads } from '../src/worker/api/leads.js';
import { outreachRefusal } from '../src/public/assets/personal-lists.js';

async function withLeads(fn) {
  const { database, dispose } = await freshDatabase();
  try {
    await database.prepare("INSERT INTO datasets (key, business, title, tier_hot, tier_warm, imported_at) VALUES ('uk-leads', 'Web design', 'UK', 70, 50, '2026-11-01T00:00:00Z')").run();
    for (const [id, name] of [['studio-a', 'Pixel Agency'], ['firm-b', 'Smith Architects'], ['estate-c', 'Agence immobilière C']]) {
      // eslint-disable-next-line no-await-in-loop
      await db.upsertLead(database, {
        dataset: 'uk-leads', id, business: 'Web design', name, website: `https://${id}.example`, category: 'x', country: 'GB', score: 70, tier: 'Hot', payload: { id },
      });
    }
    await fn(database);
  } finally { await dispose(); }
}
const reclass = (rows) => JSON.stringify({ reclass: { business: 'Agencies', rows } });
async function move(database, rows) {
  const raw = reclass(rows);
  await receiveBatch(database, 'leads', 'agencies-reclass-test', raw);
  return approveBatch(database, 'nirmata', { key: 'agencies-reclass-test', sha256: await sha256Hex(raw), rows: rows.length });
}

describe('the Agencies tab', () => {
  it('moves a lead to Agencies without touching its row, state or notes', async () => {
    await withLeads(async (d) => {
      await db.patchLeadState(d, 'uk-leads/studio-a', { stage: 'looked', notes: 'keep me' });
      const before = await d.prepare("SELECT * FROM leads WHERE uid = 'uk-leads/studio-a'").first();
      const { imported } = await move(d, [{ uid: 'uk-leads/studio-a', reason: 'web agency' }]);
      expect(imported[0].result).toBe('imported');
      expect(await d.prepare("SELECT * FROM leads WHERE uid = 'uk-leads/studio-a'").first()).toEqual(before);
      const lead = await db.getLead(d, 'uk-leads/studio-a');
      expect(lead).toMatchObject({ business: 'Agencies', stage: 'looked', notes: 'keep me' });
      const list = await db.listLeads(d);
      expect(list.filter((l) => l.business === 'Agencies').map((l) => l.uid)).toEqual(['uk-leads/studio-a']);
      expect(await db.listLeads(d, { business: 'Web design' })).toHaveLength(2);
    });
  }, 30000);

  it('survives a re-import of its list', async () => {
    await withLeads(async (d) => {
      await move(d, [{ uid: 'uk-leads/studio-a', reason: 'web agency' }]);
      await db.upsertLead(d, { dataset: 'uk-leads', id: 'studio-a', business: 'Web design', name: 'Pixel Agency', website: 'https://studio-a.example', category: 'x', country: 'GB', score: 71, tier: 'Hot', payload: {} });
      expect((await db.getLead(d, 'uk-leads/studio-a')).business).toBe('Agencies');
    });
  }, 30000);

  it('refuses the whole move if one uid is not a lead', async () => {
    await withLeads(async (d) => {
      const { imported } = await move(d, [{ uid: 'uk-leads/studio-a' }, { uid: 'uk-leads/nobody' }]);
      expect(imported[0]).toMatchObject({ result: 'failed' });
      expect((await db.getLead(d, 'uk-leads/studio-a')).business).toBe('Web design');
    });
  }, 30000);

  it('never writes the client pitch for an agency', async () => {
    await withLeads(async (d) => {
      await move(d, [{ uid: 'uk-leads/studio-a', reason: 'web agency' }]);
      const ask = (uid) => handleLeads(new Request(`http://hq.test/api/leads/${uid}/compose?lang=EN`), { DB: d }, new URL(`http://hq.test/api/leads/${uid}/compose?lang=EN`));
      expect((await ask('uk-leads/studio-a')).status).toBe(403);
      expect((await ask('uk-leads/firm-b')).status).toBe(200);
      expect(outreachRefusal({ business: 'Agencies' })).toMatch(/white-label/);
      expect(outreachRefusal({ business: 'Web design', dataset: 'travel-volunteer-stays' })).toMatch(/Travel/);
      expect(outreachRefusal({ business: 'Web design', dataset: 'uk-leads' })).toBeNull();
    });
  }, 30000);
});
