// The same doctor filed in two lists (NIRMATA, 14 Nov: Becker and Marin, BE and LU).
import { describe, it, expect } from 'vitest';
import { personKey, samePersonMap, isPeopleDataset } from '../src/public/assets/same-person.js';
import { freshDatabase } from './helpers/d1.js';
import { handleIntake } from '../src/worker/intake.js';

describe('personKey', () => {
  it('ignores accents, case, titles, punctuation and word order', () => {
    expect(personKey('Dr. Joé  Becker')).toBe('becker joe');
    expect(personKey('BECKER Joe')).toBe('becker joe');
    expect(personKey('Prof. dr. Ion Marin')).toBe(personKey('Marin, Ion'));
    expect(personKey('Docteur Kowalczyk Józef')).toBe('jozef kowalczyk');
    expect(personKey('')).toBe('');
    expect(personKey(null)).toBe('');
  });
});

describe('samePersonMap', () => {
  const lead = (uid, name) => ({ uid, dataset: uid.split('/')[0], name });
  it('pairs the same name across the BE and LU surgeon lists, both ways', () => {
    const map = samePersonMap([
      lead('plastic-surgeons-belgium/becker-joe-uccle', 'Dr Joe Becker'),
      lead('plastic-surgeons-luxembourg/becker-joe-dippach', 'Dr BECKER Joe'),
      lead('plastic-surgeons-belgium/other', 'Dr Ann Other'),
    ]);
    expect(map.get('plastic-surgeons-belgium/becker-joe-uccle')).toEqual([{ uid: 'plastic-surgeons-luxembourg/becker-joe-dippach', dataset: 'plastic-surgeons-luxembourg' }]);
    expect(map.get('plastic-surgeons-luxembourg/becker-joe-dippach')[0].uid).toBe('plastic-surgeons-belgium/becker-joe-uccle');
    expect(map.has('plastic-surgeons-belgium/other')).toBe(false);
  });
  it('never matches business lists, where a shared name is usually another business', () => {
    const map = samePersonMap([lead('hotels-be-lu-fr/astoria-1', 'Hotel Astoria'), lead('hotels-be-lu-fr/astoria-2', 'Astoria Hotel'),
      lead('architects-france/atelier-l', 'Atelier L'), lead('brussels-brugmann-local/atelier-l', 'Atelier L')]);
    expect(map.size).toBe(0);
    expect(isPeopleDataset('plastic-surgeons-switzerland-fr')).toBe(true);
    expect(isPeopleDataset('hotels-be-lu-fr')).toBe(false);
  });
  it('needs two words: a lone surname is too weak', () => {
    expect(samePersonMap([lead('plastic-surgeons-belgium/a', 'Dr Peeters'), lead('plastic-surgeons-luxembourg/b', 'Peeters')]).size).toBe(0);
  });
});

describe('the send list flags the same person (read only)', () => {
  it('names the twin and the one already written to, and counts them', async () => {
    const { database, dispose } = await freshDatabase();
    try {
      const run = (sql, ...args) => database.prepare(sql).bind(...args).run();
      await run("INSERT INTO datasets (key, business, title, tier_hot, tier_warm, imported_at) VALUES ('plastic-surgeons-belgium', 'Plastic surgeons', 'BE', 70, 50, 'x'), ('plastic-surgeons-luxembourg', 'Plastic surgeons', 'LU', 70, 50, 'x')");
      const add = (uid, name, country, email) => run(
        `INSERT INTO leads (uid, dataset, id, business, name, website, category, country, email, score, tier, payload, languages, imported_at)
         VALUES (?, ?, ?, 'Plastic surgeons', ?, '', 'x', ?, ?, 80, 'Hot', '{}', '["FR"]', 'x')`,
        uid, uid.split('/')[0], uid.split('/')[1], name, country, email);
      await add('plastic-surgeons-belgium/marin-ion-arlon', 'Dr Ion Marin', 'Belgium', 'arlon@x.be');
      await add('plastic-surgeons-luxembourg/marin-ion-bertrange', 'Dr MARIN Ion', 'Luxembourg', 'bertrange@x.lu');
      await add('plastic-surgeons-belgium/solo-ann', 'Dr Ann Solo', 'Belgium', 'solo@x.be');
      await run("INSERT INTO lead_events (uid, kind, detail, at) VALUES ('plastic-surgeons-luxembourg/marin-ion-bertrange', 'sent', 'batch 1', '2026-10-08T08:00:00Z')");
      const env = { DB: database, INTAKE_TOKEN_LEADS: 'l'.repeat(40) };
      const q = '?dataset=plastic-surgeons-belgium';
      const res = await handleIntake(new Request(`https://hq.example/api/intake/send-list${q}`, { headers: { Authorization: `Bearer ${'l'.repeat(40)}` } }), env, new URL(`https://hq.example/api/intake/send-list${q}`));
      expect(res.status).toBe(200);
      const body = await res.json();
      const marin = body.leads.find((l) => l.uid.endsWith('marin-ion-arlon'));
      expect(marin.same_person).toEqual(['plastic-surgeons-luxembourg/marin-ion-bertrange']);
      expect(marin.same_person_written_via).toBe('plastic-surgeons-luxembourg/marin-ion-bertrange');
      expect(body.leads.find((l) => l.uid.endsWith('solo-ann')).same_person).toEqual([]);
      expect(body.counts.same_person).toBe(1);
      expect(body.counts.same_person_already_written).toBe(1);
    } finally { await dispose(); }
  });
});
