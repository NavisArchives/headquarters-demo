import { describe, it, expect } from 'vitest';
import { Miniflare } from 'miniflare';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sqlStatements } from '../scripts/sql-statements.mjs';
import { cleanBriefing, readBriefing, handleBriefing, TRAVEL_DATASET } from '../src/worker/briefing.js';

/** The morning briefing (22 Oct): the pushed JSON is checked, leads and Travel are counted live. */
const MIGRATIONS = new URL('../migrations/', import.meta.url);

async function withDatabase(fn) {
  const mf = new Miniflare({
    workers: [{ config: { name: 'hq-briefing-test', type: 'worker', compatibilityDate: '2025-07-18',
      manifest: { mainModule: 'index.mjs', modules: { 'index.mjs': { type: 'esm', contents: 'export default { fetch() { return new Response("ok") } }' } } },
      env: { DB: { type: 'd1', id: 'DB' } } } }],
  });
  try {
    const db = await mf.getD1Database('DB');
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
      // eslint-disable-next-line no-await-in-loop
      for (const statement of sqlStatements(readFileSync(new URL(file, MIGRATIONS), 'utf8'))) await db.prepare(statement).run();
    }
    await fn(db);
  } finally {
    await mf.dispose();
  }
}

const GOOD = {
  date: '2026-10-23',
  findings: [
    { id: 'mail', type: 'emails', title: 'Important emails', summary: 'Two replies.', items: [{ label: 'Dr X · Re: devis', detail: 'Says yes', href: 'https://mail.google.com/mail/u/0/#inbox/abc' }] },
    { id: 'victor', type: 'commits', title: 'Victor-Louis', items: [{ label: 'a1b2c3d · Projects page', href: 'http://localhost:4323/' }, { label: 'Report', href: '/missions' }] },
  ],
};

const lead = (db, uid, dataset, tier, score, importedAt) => db.prepare(
  `INSERT INTO leads (uid, dataset, id, business, name, website, category, country, score, tier, payload, imported_at)
   VALUES (?, ?, ?, 'B', ?, 'https://example.com', 'C', 'BE', ?, ?, '{}', ?)`,
).bind(uid, dataset, uid.split('/')[1], `Name ${uid}`, score, tier, importedAt).run();
const dataset = (db, key, title) => db.prepare(
  `INSERT INTO datasets (key, business, title, tier_hot, tier_warm, imported_at) VALUES (?, ?, ?, 75, 55, '2026-10-01T00:00:00Z')`,
).bind(key, key === TRAVEL_DATASET ? 'Travel list' : 'Web design', title).run();

describe('the morning briefing', () => {
  it('takes a well-formed briefing and refuses what is not', () => {
    expect(cleanBriefing(GOOD).findings.map((f) => f.type)).toEqual(['emails', 'commits']);
    expect(() => cleanBriefing({ ...GOOD, date: 'tomorrow' })).toThrow(/date/);
    expect(() => cleanBriefing({ ...GOOD, findings: [{ ...GOOD.findings[0], type: 'gossip' }] })).toThrow(/type/);
    expect(() => cleanBriefing({ ...GOOD, findings: [GOOD.findings[0], GOOD.findings[0]] })).toThrow(/unique/);
    expect(() => cleanBriefing({ ...GOOD, findings: [{ ...GOOD.findings[0], items: [{ label: 'x', href: 'javascript:alert(1)' }] }] })).toThrow(/href/);
    expect(() => cleanBriefing({ ...GOOD, findings: [{ ...GOOD.findings[0], items: [{ label: 'x', href: 'http://evil.example/' }] }] })).toThrow(/href/);
  });

  it('counts the leads and the Travel list live, new since yesterday first, and keeps Travel apart', async () => {
    await withDatabase(async (db) => {
      const now = Date.parse('2026-10-23T06:00:00Z');
      const fresh = '2026-10-23T01:00:00Z';
      const old = '2026-10-01T00:00:00Z';
      await dataset(db, 'clinics', 'Aesthetic clinics');
      await dataset(db, TRAVEL_DATASET, 'Travel');
      await lead(db, 'clinics/a', 'clinics', 'Hot', 80, fresh);
      await lead(db, 'clinics/b', 'clinics', 'Hot', 95, old);
      await lead(db, 'clinics/c', 'clinics', 'Warm', 60, fresh);
      await lead(db, `${TRAVEL_DATASET}/p1`, TRAVEL_DATASET, 'Hot', 90, fresh);
      await lead(db, `${TRAVEL_DATASET}/p2`, TRAVEL_DATASET, 'Warm', 60, old);
      await db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('morning_briefing', ?, ?)`).bind(JSON.stringify(cleanBriefing(GOOD)), fresh).run();
      const out = await readBriefing(db, now);
      expect(out.findings.map((f) => f.type)).toEqual(['leads', 'travel', 'emails', 'commits']);
      const leads = out.findings[0];
      expect(leads.counts).toEqual({ new: 2, hot: 2, warm: 1, total: 3 });
      expect(leads.items[0].label).toBe('Name clinics/a'); // new since yesterday first
      expect(leads.items[0].href).toBe('/leads?lead=clinics%2Fa');
      expect(leads.items.some((i) => i.label.includes(TRAVEL_DATASET))).toBe(false);
      const travel = out.findings[1];
      expect(travel.counts).toEqual({ new: 1, hot: 1, total: 2 });
      expect(travel.href).toBe('/leads?business=Travel%20trip');
    });
  });

  it('stores a checked briefing through the API and refuses a bad one without writing', async () => {
    await withDatabase(async (db) => {
      const call = (method, body) => {
        const url = new URL('http://localhost:8790/api/briefing');
        return handleBriefing(new Request(url, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) }), { DB: db }, url);
      };
      expect((await call('POST', { ...GOOD, date: 'x' })).status).toBe(400);
      expect(await db.prepare("SELECT 1 FROM settings WHERE key = 'morning_briefing'").first()).toBeNull();
      expect((await call('POST', GOOD)).status).toBe(201);
      const got = await (await call('GET')).json();
      expect(got.briefing.findings.map((f) => f.id)).toEqual(['mail', 'victor']);
      expect(await handleBriefing(new Request('http://x/api/other'), { DB: db }, new URL('http://x/api/other'))).toBeNull();
    });
  });

  it('checks a file without sending anything (--check)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brf-'));
    const good = join(dir, 'good.json');
    const bad = join(dir, 'bad.json');
    writeFileSync(good, JSON.stringify(GOOD));
    writeFileSync(bad, JSON.stringify({ ...GOOD, date: 'nope' }));
    const ok = execFileSync('node', ['scripts/briefing-push.mjs', good, '--check'], { encoding: 'utf8' });
    expect(ok).toMatch(/valid: 2026-10-23, 2 findings/);
    expect(() => execFileSync('node', ['scripts/briefing-push.mjs', bad, '--check'], { encoding: 'utf8', stdio: 'pipe' })).toThrow(/NOT VALID/);
  });
});
