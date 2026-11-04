// The leads list carries only what the screen reads (NIRMATA, 3 Nov: 11.6 MB).
import { describe, it, expect } from 'vitest';
import { freshDatabase } from './helpers/d1.js';
import * as db from '../src/worker/db.js';
import { normalizeLead } from '../src/public/assets/leads-lib.js';

const FULL = {
  name: 'Copy of name', email: 'copy@example.com', website: 'https://copy.example', id: 'copy',
  pitch: 'A pitch', research: 'Berlin HQ', evidence: 'Seen', evidenceUrl: 'https://proof.example', openingLine: 'Hello', contactAlt: 'alt@example.com', scoreLabel: '90+',
  extra: { code: 'S1', Listing: 'https://list.example', sendable: 'no' },
};

async function withLead(payload, fn) {
  const { database, dispose } = await freshDatabase();
  try {
    await database.prepare("INSERT INTO datasets (key, business, title, tier_hot, tier_warm, imported_at) VALUES ('d', 'Web design', 'D', 70, 50, '2026-10-01T00:00:00Z')").run();
    await database.prepare(`INSERT INTO leads (uid, dataset, id, business, name, website, category, country, email, score, tier, payload, imported_at)
      VALUES ('d/a', 'd', 'a', 'Web design', 'A', 'https://example.com', 'Studio', 'BE', 'a@example.com', 80, 'Hot', ?, '2026-10-01T00:00:00Z')`).bind(payload).run();
    await fn(database);
  } finally { await dispose(); }
}

describe('the leads list payload', () => {
  it('drops the copies of the columns and gives the screen exactly the same lead', async () => {
    await withLead(JSON.stringify(FULL), async (database) => {
      const [row] = await db.listLeads(database);
      const sent = JSON.parse(row.payload);
      for (const k of ['name', 'email', 'website', 'id']) expect(sent).not.toHaveProperty(k);
      const whole = await db.getLead(database, 'd/a');
      const { haystack: h1, ...a } = normalizeLead(row);
      const { haystack: h2, ...b } = normalizeLead(whole);
      expect(a).toEqual(b);
      expect(h1).toBe(h2);
      expect(JSON.parse(whole.payload)).toEqual(FULL); // one lead keeps it all
    });
  }, 30000);

  it('still finds a word that only the full payload holds', async () => {
    await withLead(JSON.stringify(FULL), async (database) => {
      expect(await db.listLeads(database, { q: 'Berlin' })).toHaveLength(1);
    });
  }, 30000);

  it('copes with no extra, and with a payload that is not JSON', async () => {
    await withLead(JSON.stringify({ pitch: 'x' }), async (database) => {
      expect(normalizeLead((await db.listLeads(database))[0]).extra).toEqual({});
    });
    await withLead('not json', async (database) => {
      expect(normalizeLead((await db.listLeads(database))[0]).pitch).toBe('');
    });
  }, 30000);
});
