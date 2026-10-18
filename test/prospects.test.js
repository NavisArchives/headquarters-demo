import { describe, it, expect } from 'vitest';
import { Miniflare } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
import { sqlStatements } from '../scripts/sql-statements.mjs';
import * as pdb from '../src/worker/prospects-db.js';
import { handleProspects } from '../src/worker/api/prospects.js';
import { handleLive, liveModel } from '../src/worker/live.js';

/**
 * Prospects and the onboarding questionnaire (migration 0016), on the engine
 * production uses — workerd's SQLite through Miniflare — so the CHECKs and
 * json_patch are the real ones.
 */
const MIGRATIONS = new URL('../migrations/', import.meta.url);

async function withDatabase(fn) {
  const mf = new Miniflare({
    workers: [{
      config: {
        name: 'hq-prospects-test',
        type: 'worker',
        compatibilityDate: '2025-07-18',
        manifest: {
          mainModule: 'index.mjs',
          modules: { 'index.mjs': { type: 'esm', contents: 'export default { fetch() { return new Response("ok") } }' } },
        },
        env: { DB: { type: 'd1', id: 'DB' } },
      },
    }],
  });
  try {
    const database = await mf.getD1Database('DB');
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = readFileSync(new URL(file, MIGRATIONS), 'utf8');
      // eslint-disable-next-line no-await-in-loop -- migrations are ordered
      for (const statement of sqlStatements(sql)) await database.prepare(statement).run();
    }
    await database.prepare(
      `INSERT INTO datasets (key, business, title, tier_hot, tier_warm, imported_at)
       VALUES ('surgeons-demo', 'Web design', 'Surgeons', 70, 50, '2026-10-14T00:00:00Z')`,
    ).run();
    await database.prepare(
      `INSERT INTO leads (uid, dataset, id, business, name, website, category, country, email, score, tier, payload, imported_at)
       VALUES ('surgeons-demo/marchal', 'surgeons-demo', 'marchal', 'Web design', 'Dr Hélène Marchal', 'https://example.com',
               'Surgeon', 'BE', 'helene@example.com', 80, 'Hot', '{}', '2026-10-14T00:00:00Z')`,
    ).run();
    await database.prepare(
      `INSERT INTO missions (title, status, lead_uid, created_at, updated_at, done_at)
       VALUES ('Warm lead: Dr Hélène Marchal — reply and book a call', 'done', 'surgeons-demo/marchal',
               '2026-10-10T00:00:00Z', '2026-10-12T00:00:00Z', '2026-10-12T00:00:00Z')`,
    ).run();
    await fn(database);
  } finally {
    await mf.dispose();
  }
}

const MARCHAL = {
  name: 'Dr Hélène Marchal',
  organisation: 'Clinique des Tilleuls',
  email: 'helene@example.com',
  address: '1 Rue des Tilleuls, 1000 Bruxelles',
  stage: 'meeting',
  next_step: 'Meeting at the clinic',
  next_at: '2026-10-16T18:30',
  lead_uid: 'surgeons-demo/marchal',
  gmail_thread: '1a116b914055d29d',
  notes: 'Internal: price anchor at €7k',
  entities: [
    { name: 'Dr Marchal', kind: 'Personal brand' },
    { name: 'Clinique des Tilleuls', kind: 'Clinic' },
    { name: 'Académie Tilleuls', kind: 'Training' },
  ],
};

const call = (database, method, path, body) => {
  const url = new URL(`http://localhost:8790${path}`);
  const init = { method };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { 'Content-Type': 'application/json' }; }
  return handleProspects(new Request(url, init), { DB: database }, url);
};

describe('a prospect', () => {
  it('is made with its businesses, its next step, the lead it came from and that lead’s missions', async () => {
    await withDatabase(async (database) => {
      const p = await pdb.createProspect(database, MARCHAL);
      expect(p).toMatchObject({
        name: 'Dr Hélène Marchal', stage: 'meeting', brand: 'realis', next_at: '2026-10-16T18:30',
        lead_name: 'Dr Hélène Marchal', gmail_thread: '1a116b914055d29d',
      });
      expect(p.entities.map((e) => e.id)).toEqual(['dr-marchal', 'clinique-des-tilleuls', 'academie-tilleuls']);
      expect(p.missions).toHaveLength(1);
      expect(p.missions[0].title).toContain('Marchal');
      expect(p.onboarding).toEqual({});
    });
  });

  it('refuses a stage, a brand, a date or a lead that does not exist', async () => {
    await withDatabase(async (database) => {
      await expect(pdb.createProspect(database, { name: 'x', stage: 'maybe' })).rejects.toThrow('stage must be one of');
      await expect(pdb.createProspect(database, { name: 'x', brand: 'acme' })).rejects.toThrow('brand must be');
      await expect(pdb.createProspect(database, { name: 'x', next_at: '2026-02-30' })).rejects.toThrow('next_at');
      await expect(pdb.createProspect(database, { name: 'x', next_at: '2026-10-16T25:00' })).rejects.toThrow('time that does not exist');
      await expect(pdb.createProspect(database, { name: 'x', lead_uid: 'nobody/none' })).rejects.toThrow('no such lead');
      await expect(pdb.createProspect(database, { name: '  ' })).rejects.toThrow('name is required');
      await expect(pdb.createProspect(database, { name: 'x', email: 'not-an-address' })).rejects.toThrow('email');
      expect(await pdb.listProspects(database)).toEqual([]);
    });
  });

  it('keeps a business’s id when businesses are added or renamed, so its answers stay filed', async () => {
    await withDatabase(async (database) => {
      const p = await pdb.createProspect(database, MARCHAL);
      const renamed = p.entities.map((e) => (e.id === 'clinique-des-tilleuls' ? { ...e, name: 'Clinique Les Tilleuls' } : e));
      const next = await pdb.updateProspect(database, p.id, { entities: [...renamed, { name: 'Dr Marchal' }] });
      expect(next.entities.map((e) => e.id)).toEqual(['dr-marchal', 'clinique-des-tilleuls', 'academie-tilleuls', 'dr-marchal-4']);
      expect(next.entities[1].name).toBe('Clinique Les Tilleuls');
    });
  });

  it('moves through the stages and lists the soonest next step first', async () => {
    await withDatabase(async (database) => {
      const a = await pdb.createProspect(database, { name: 'Later', next_at: '2026-10-30' });
      const b = await pdb.createProspect(database, { name: 'Sooner', next_at: '2026-10-16T18:30' });
      await pdb.createProspect(database, { name: 'Undated' });
      expect((await pdb.listProspects(database)).map((p) => p.name)).toEqual(['Sooner', 'Later', 'Undated']);
      expect((await pdb.updateProspect(database, a.id, { stage: 'won' })).stage).toBe('won');
      expect(await pdb.updateProspect(database, 999, { stage: 'won' })).toBeNull();
      expect(await pdb.deleteProspect(database, b.id)).toBe(true);
    });
  });
});

describe('a business’s links', () => {
  it('keeps its web addresses and refuses anything that is not one', async () => {
    await withDatabase(async (database) => {
      const p = await pdb.createProspect(database, { name: 'x', entities: [{ name: 'Clinic', links: ['https://clinic.example/', 'https://www.instagram.com/clinic/'] }] });
      expect(p.entities[0].links).toEqual(['https://clinic.example/', 'https://www.instagram.com/clinic/']);
      await expect(pdb.createProspect(database, { name: 'x', entities: [{ name: 'C', links: ['javascript:alert(1)'] }] })).rejects.toThrow('http');
    });
  });
});

describe('the onboarding answers', () => {
  it('are merged key by key: a list replaces the old list, null clears one answer', async () => {
    await withDatabase(async (database) => {
      const p = await pdb.createProspect(database, MARCHAL);
      await pdb.saveOnboarding(database, p.id, { 'web.state': 'refresh', 'web.languages': ['fr', 'nl'] });
      await pdb.saveOnboarding(database, p.id, { 'video.per_month': '3-4' });
      await pdb.saveOnboarding(database, p.id, { 'web.languages': ['fr'], 'web.state': null });
      const { answers } = await pdb.getOnboarding(database, p.id);
      expect(answers).toEqual({ 'web.languages': ['fr'], 'video.per_month': '3-4' });
    });
  });

  it('refuses keys that are not questions, values that cannot be stored, and an empty save', async () => {
    await withDatabase(async (database) => {
      const p = await pdb.createProspect(database, MARCHAL);
      await expect(pdb.saveOnboarding(database, p.id, { 'Web State!': 'x' })).rejects.toThrow('not a question');
      await expect(pdb.saveOnboarding(database, p.id, { notes: { nested: true } })).rejects.toThrow('cannot be saved');
      await expect(pdb.saveOnboarding(database, p.id, { notes: 'x'.repeat(4001) })).rejects.toThrow('too long');
      await expect(pdb.saveOnboarding(database, p.id, { list: [1, 2] })).rejects.toThrow('list of choices');
      await expect(pdb.saveOnboarding(database, p.id, {})).rejects.toThrow('nothing to save');
      expect(await pdb.saveOnboarding(database, 999, { notes: 'x' })).toBeNull();
    });
  });

  it('stop growing past 64 KB', async () => {
    await withDatabase(async (database) => {
      const p = await pdb.createProspect(database, MARCHAL);
      const big = {};
      for (let i = 0; i < 17; i += 1) big[`notes.part${i}`] = 'x'.repeat(4000);
      await expect(pdb.saveOnboarding(database, p.id, big)).rejects.toThrow('questionnaire is full');
    });
  });
});

describe('/api/prospects', () => {
  it('makes, reads, changes and deletes a prospect', async () => {
    await withDatabase(async (database) => {
      const made = await call(database, 'POST', '/api/prospects', MARCHAL);
      expect(made.status).toBe(201);
      const { prospect } = await made.json();
      const changed = await (await call(database, 'PATCH', `/api/prospects/${prospect.id}`, { stage: 'onboarding' })).json();
      expect(changed.prospect.stage).toBe('onboarding');
      const list = await (await call(database, 'GET', '/api/prospects')).json();
      expect(list.prospects.map((p) => p.name)).toEqual(['Dr Hélène Marchal']);
      expect((await call(database, 'DELETE', `/api/prospects/${prospect.id}`)).status).toBe(204);
      expect((await call(database, 'GET', `/api/prospects/${prospect.id}`)).status).toBe(404);
    });
  });

  it('gives the questionnaire screen the questionnaire and nothing internal', async () => {
    await withDatabase(async (database) => {
      const { prospect } = await (await call(database, 'POST', '/api/prospects', MARCHAL)).json();
      await call(database, 'PATCH', `/api/prospects/${prospect.id}/onboarding`, { answers: { 'team.size': '6-10' } });
      const res = await call(database, 'GET', `/api/prospects/${prospect.id}/onboarding`);
      const body = await res.json();
      expect(Object.keys(body.onboarding).sort()).toEqual(['answers', 'brand', 'config', 'entities', 'id', 'name', 'organisation', 'template', 'updated_at']);
      const text = JSON.stringify(body);
      for (const secret of ['helene@example.com', 'price anchor', 'meeting', 'surgeons-demo/marchal', '1a116b914055d29d', 'Rue des Tilleuls']) {
        expect(text).not.toContain(secret);
      }
      expect(body.onboarding.answers).toEqual({ 'team.size': '6-10' });
    });
  });

  it('answers a bad request with the field, and leaves other paths alone', async () => {
    await withDatabase(async (database) => {
      const bad = await call(database, 'POST', '/api/prospects', { name: 'x', stage: 'maybe' });
      expect(bad.status).toBe(400);
      expect(await bad.json()).toMatchObject({ field: 'stage' });
      const badAnswers = await call(database, 'PATCH', '/api/prospects/1/onboarding', { answers: 'nope' });
      expect(badAnswers.status).toBe(400);
      expect((await call(database, 'GET', '/api/prospects/abc')).status).toBe(404);
      expect(await call(database, 'GET', '/api/todos')).toBeNull();
    });
  });
});

const live = (database, path, method = 'GET') => {
  const url = new URL(`https://hq.example.com${path}`);
  return handleLive(new Request(url, { method }), { DB: database }, url);
};

describe('the light questionnaire and the live mirror (migration 0017)', () => {
  it('takes the light template and refuses one that does not exist', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, { ...MARCHAL, template: 'light' });
      expect(made.template).toBe('light');
      expect((await pdb.createProspect(database, { name: 'Dr X' })).template).toBe('light');
      await expect(pdb.updateProspect(database, made.id, { template: 'short' })).rejects.toThrow(/template/);
      expect((await pdb.getOnboarding(database, made.id)).template).toBe('light');
    });
  });

  it('gives one public link per prospect, the same one twice, for 7 days, and stops it on revoke', async () => {
    await withDatabase(async (database) => {
      const { prospect } = await (await call(database, 'POST', '/api/prospects', { ...MARCHAL, template: 'light' })).json();
      const first = await (await call(database, 'POST', `/api/prospects/${prospect.id}/live`)).json();
      expect(first.live.url).toMatch(/^https:\/\/onboarding\.realisstudio\.com\/marchal-[a-z2-7]{6}$/);
      const again = await (await call(database, 'POST', `/api/prospects/${prospect.id}/live`)).json();
      expect(again.live.url).toBe(first.live.url);
      const days = (Date.parse(first.live.expires_at) - Date.now()) / 86400000;
      expect(days).toBeGreaterThan(6.99);
      expect(days).toBeLessThanOrEqual(7);

      const path = `/live${new URL(first.live.url).pathname}`;
      const page = await live(database, path);
      expect(page.status).toBe(200);
      expect(page.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
      expect(page.headers.get('X-Robots-Tag')).toContain('noindex');
      const html = await page.text();
      expect(html).toContain('Dr Hélène Marchal');
      expect(html).toContain('Quels sont vos besoins\u00a0?');
      expect(html).not.toMatch(/€|Budget|à chiffrer/);

      await call(database, 'PATCH', `/api/prospects/${prospect.id}/onboarding`, { answers: { 'light.langs': ['fr', 'nl', 'en'], 'light.start.date': 'Janvier' } });
      const model = await (await live(database, `${path}.json`)).json();
      expect(model.html).toContain('<span class="opt on">Néerlandais</span>');
      expect(model.html).toContain('Janvier');
      expect(model.updated_at).toBeTruthy();

      // Nothing internal, ever: notes, contact details, stage, lead, thread.
      const everything = html + JSON.stringify(model);
      for (const secret of ['helene@example.com', 'price anchor', 'Meeting at the clinic', 'surgeons-demo/marchal', '1a116b914055d29d', 'Rue des Tilleuls']) {
        expect(everything).not.toContain(secret);
      }

      expect((await call(database, 'DELETE', `/api/prospects/${prospect.id}/live`)).status).toBe(204);
      expect((await live(database, path)).status).toBe(404);
      expect((await live(database, `${path}.json`)).status).toBe(404);
      const fresh = await (await call(database, 'POST', `/api/prospects/${prospect.id}/live`)).json();
      expect(fresh.live.url).not.toBe(first.live.url);
    });
  });

  it('answers 404 for an expired link, a wrong token, a malformed path or a write', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, MARCHAL);
      const old = await pdb.ensureLiveLink(database, made.id, Date.now() - 8 * 86400000);
      expect((await live(database, `/live/${old.token}`)).status).toBe(404);
      const now = await pdb.ensureLiveLink(database, made.id);
      expect(now.token).not.toBe(old.token);
      expect((await live(database, `/live/${now.token}`)).status).toBe(200);
      expect((await live(database, `/live/${'0'.repeat(64)}`)).status).toBe(404);
      expect((await live(database, '/live/abc')).status).toBe(404);
      expect((await live(database, `/live/${now.token}`, 'POST')).status).toBe(404);
      expect(await live(database, '/pipeline')).toBeNull();
    });
  });

  it('escapes what a client or Andy typed', () => {
    const model = liveModel({ name: '<script>x</script>', brand: 'realis', template: 'light', entities: [], answers: { 'light.timing': '"><img src=x>' } });
    expect(model.brand).toBe('REALIS STUDIO');
    return import('../src/worker/live.js').then(({ livePage }) => {
      const html = livePage(model, 'n');
      expect(html).not.toContain('<script>x');
      expect(html).not.toContain('<img src=x>');
      expect(html).toContain('&lt;script&gt;');
    });
  });
});

const post = (database, path, body, ip = '203.0.113.7') => {
  const url = new URL(`https://hq.example.com${path}`);
  return handleLive(new Request(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip } }), { DB: database }, url);
};

describe('F31: tailored questionnaires, templates, the client typing, short links (migration 0018)', () => {
  it('tailors one prospect: sections, hidden questions, own questions, videos; refuses junk', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, { name: 'Dr Y' });
      expect(made.config.sections[0]).toBe('format');
      const config = { ...made.config, off: ['light.langs'], custom: [{ key: 'custom.a1', section: 'pages', label: 'Une page sur la recherche ?' }],
        media: [{ url: 'https://cdn.example.com/reel.mp4', poster: 'https://cdn.example.com/reel.jpg', title: 'Interview' }] };
      const saved = await pdb.updateProspect(database, made.id, { form_config: config });
      expect(saved.config.custom[0].label).toBe('Une page sur la recherche ?');
      const form = await pdb.getOnboarding(database, made.id);
      expect(form.config.off).toEqual(['light.langs']);
      await expect(pdb.updateProspect(database, made.id, { form_config: { sections: ['nope'] } })).rejects.toThrow(/unknown section/);
      await expect(pdb.updateProspect(database, made.id, { form_config: { ...config, media: [{ url: 'javascript:alert(1)' }] } })).rejects.toThrow(/https/);
      // Back to the built-in setup.
      expect((await pdb.updateProspect(database, made.id, { form_config: null })).config.sections).toContain('domain');
    });
  });

  it('lists the two built-in templates and saves Andy’s under a name, replacing the same name', async () => {
    await withDatabase(async (database) => {
      const list = await (await call(database, 'GET', '/api/onboarding-templates')).json();
      expect(list.templates.map((x) => x.name)).toEqual(['Base (site)', 'Complet (Dr Renard)']);
      const config = { sections: ['format', 'domain'], off: [], custom: [], media: [] };
      expect((await call(database, 'POST', '/api/onboarding-templates', { name: 'Court', config })).status).toBe(201);
      await call(database, 'POST', '/api/onboarding-templates', { name: 'Court', config: { ...config, sections: ['format'] } });
      const again = await (await call(database, 'GET', '/api/onboarding-templates')).json();
      expect(again.templates.filter((x) => x.name === 'Court').map((x) => x.config.sections)).toEqual([['format']]);
      expect((await call(database, 'POST', '/api/onboarding-templates', { name: 'Base (site)', config })).status).toBe(400);
    });
  });

  it('lets the client type an open answer, and nothing else', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, { ...MARCHAL, template: 'light' });
      const { token } = await pdb.ensureLiveLink(database, made.id);
      expect(token).toMatch(/^marchal-[a-z2-7]{6}$/);
      await pdb.saveOnboarding(database, made.id, { 'light.domain': 'yes' });
      const ok = await post(database, `/live/${token}/answer`, { key: 'light.domain.name', value: 'drmarchal.be' });
      expect(ok.status).toBe(200);
      expect((await pdb.getOnboarding(database, made.id)).answers['light.domain.name']).toBe('drmarchal.be');
      // A choice stays Andy's; a hidden question is not open; too long is refused.
      expect((await post(database, `/live/${token}/answer`, { key: 'light.langs', value: 'fr' })).status).toBe(400);
      expect((await post(database, `/live/${token}/answer`, { key: 'light.practice.name', value: 'X' })).status).toBe(400);
      expect((await post(database, `/live/${token}/answer`, { key: 'light.domain.name', value: 'x'.repeat(301) })).status).toBe(400);
      expect((await post(database, `/live/${token}/answer`, { key: 'light.domain.name', value: { a: 1 } })).status).toBe(400);
      // At most 30 a minute.
      let last;
      for (let i = 0; i < 31; i += 1) last = await post(database, `/live/${token}/answer`, { key: 'light.start.date', value: `mars ${i}` });
      expect(last.status).toBe(429);
      // A revoked link writes nothing.
      await pdb.revokeLiveLink(database, made.id);
      expect((await post(database, `/live/${token}/answer`, { key: 'light.start.date', value: 'avril' })).status).toBe(404);
    });
  });

  it('keeps the first 64-character links working until they expire', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, MARCHAL);
      const old = 'a'.repeat(64);
      await database.prepare('UPDATE prospects SET live_token = ?, live_expires_at = ? WHERE id = ?')
        .bind(old, new Date(Date.now() + 86400000).toISOString(), made.id).run();
      expect((await live(database, `/live/${old}`)).status).toBe(200);
      // Copying again gives the same one while it works.
      expect((await pdb.ensureLiveLink(database, made.id)).token).toBe(old);
    });
  });

  it('stops answering an address after 20 wrong links in a minute', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, MARCHAL);
      const { token } = await pdb.ensureLiveLink(database, made.id);
      const get = (path) => {
        const url = new URL(`https://hq.example.com${path}`);
        return handleLive(new Request(url, { headers: { 'CF-Connecting-IP': '198.51.100.9' } }), { DB: database }, url);
      };
      for (let i = 0; i < 20; i += 1) expect((await get(`/live/marchal-aaaa${String.fromCharCode(97 + (i % 26))}${i % 2 ? 'b' : 'c'}`)).status).toBe(404);
      expect((await get(`/live/${token}`)).status).toBe(429);
      // Another address is not affected.
      expect((await live(database, `/live/${token}`)).status).toBe(200);
    });
  });
});

const { default: worker } = await import('../src/worker/index.js');

describe('onboarding.example.com: a Realis client’s page on Realis Studio’s own domain', () => {
  const at = (database, href, init = {}) => worker.fetch(new Request(href, init), { DB: database, ASSETS: { fetch: () => new Response('asset') } }, {});

  it('serves the live page, its updates and the client’s answers, and nothing else', async () => {
    await withDatabase(async (database) => {
      const made = await pdb.createProspect(database, { ...MARCHAL, template: 'light' });
      const { token } = await pdb.ensureLiveLink(database, made.id);
      const page = await at(database, `https://onboarding.example.com/${token}`);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain('<title>REALIS STUDIO · Questionnaire de démarrage</title>');
      expect(html).not.toMatch(/andyssarchives|Headquarters|\bHQ\b/i);
      expect((await at(database, `https://onboarding.example.com/live/${token}`)).status).toBe(200);
      expect((await at(database, `https://onboarding.example.com/${token}.json`)).status).toBe(200);
      await pdb.saveOnboarding(database, made.id, { 'light.domain': 'yes' });
      const wrote = await at(database, `https://onboarding.example.com/${token}/answer`, {
        method: 'POST', body: JSON.stringify({ key: 'light.domain.name', value: 'drmarchal.be' }), headers: { 'Content-Type': 'application/json' },
      });
      expect(wrote.status).toBe(200);
      // Never HQ on this host: not the app, not the login, not the API, not the pixel.
      for (const path of ['/', '/login', '/pipeline', '/api/prospects', '/px/abc.gif', '/cal/abc.ics', '/favicon.ico', '/assets/app.js']) {
        const res = await at(database, `https://onboarding.example.com${path}`);
        expect(res.status, path).toBe(404);
        expect(await res.text()).not.toMatch(/andyssarchives|Headquarters|Sign in/i);
      }
      // The retired live. host answers nothing, never HQ.
      expect((await at(database, `https://live.example.com/${token}`)).status).toBe(404);
      expect((await at(database, 'https://live.example.com/login')).status).toBe(404);
      // The same token still works on the HQ host until it expires (Fontaine's first link).
      expect((await at(database, `https://hq.example.com/live/${token}`)).status).toBe(200);
      // A revoked link: a plain French page, no brand.
      await pdb.revokeLiveLink(database, made.id);
      const gone = await at(database, `https://onboarding.example.com/${token}`);
      expect(gone.status).toBe(404);
      expect(await gone.text()).toContain('Ce lien n’existe pas ou n’est plus actif.');
    });
  });

  it('gives an andyssarchives prospect the HQ host, a Realis one Realis Studio’s', async () => {
    const { liveUrl } = await import('../src/worker/live.js');
    expect(liveUrl('realis', 'fontaine-k7q2mx')).toBe('https://onboarding.example.com/fontaine-k7q2mx');
    expect(liveUrl('archive', 'lumen-k7q2mx')).toBe('https://hq.example.com/live/lumen-k7q2mx');
    expect(liveUrl('realis', 'x-aaaaaa', { demoOrigin: 'http://localhost:8790' })).toBe('http://localhost:8790/live/x-aaaaaa');
  });
});
