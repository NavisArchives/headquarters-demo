import { describe, it, expect } from 'vitest';
import { handleBrevoHook, eventTime } from '../src/worker/brevo-hook.js';

function fakeKv(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key, type) {
      if (!store.has(key)) return null;
      const value = store.get(key);
      return type === 'json' ? JSON.parse(value) : value;
    },
    async put(key, value) { store.set(key, value); },
  };
}

/** A fake D1 that answers the one query the hook makes. */
function fakeDb(rows) {
  return {
    prepare(sql) {
      expect(sql).toMatch(/FROM leads WHERE lower\(trim\(email\)\) = \?/);
      return {
        bind(email) {
          return { async all() { return { results: rows.filter((r) => r.email.trim().toLowerCase() === email).map((r) => ({ uid: r.uid })) }; } };
        },
      };
    },
  };
}

const TOKEN = 'secret-token-123';
const LEADS = [
  { uid: 'plastic-surgeons-netherlands/a', email: 'info@clinic.nl' },
  { uid: 'plastic-surgeons-netherlands/b', email: 'Info@Clinic.nl ' },
  { uid: 'belgium-web-redesign/kinea', email: 'info@kinea.example' },
];

function call(path, env, body, method = 'POST') {
  const url = new URL(`https://hq.example.com${path}`);
  const init = { method, headers: { 'content-type': 'application/json' } };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return handleBrevoHook(new Request(url, init), env, url);
}

describe('routing and the secret', () => {
  it('ignores other paths', async () => {
    expect(await call('/api/leads', {}, {})).toBeNull();
    expect(await call('/hooks/brevo', {}, {})).toBeNull();
  });

  it('answers 404 when the token is wrong or not configured', async () => {
    expect((await call(`/hooks/brevo/${TOKEN}`, {}, {})).status).toBe(404);
    expect((await call('/hooks/brevo/nope', { BREVO_HOOK_TOKEN: TOKEN }, {})).status).toBe(404);
  });

  it('only accepts POST, and rejects bad JSON', async () => {
    const env = { BREVO_HOOK_TOKEN: TOKEN };
    expect((await call(`/hooks/brevo/${TOKEN}`, env, undefined, 'GET')).status).toBe(405);
    expect((await call(`/hooks/brevo/${TOKEN}`, env, '{not json')).status).toBe(400);
  });
});

describe('recording opens', () => {
  it('records an opened event on every lead sharing that address', async () => {
    const kv = fakeKv();
    const env = { BREVO_HOOK_TOKEN: TOKEN, OPENS: kv, DB: fakeDb(LEADS) };
    const res = await call(`/hooks/brevo/${TOKEN}`, env, { event: 'opened', email: 'INFO@clinic.nl', ts_event: 1791450000 });
    expect(res.status).toBe(200);
    expect((await res.json()).recorded).toBe(2);
    const iso = new Date(1791450000 * 1000).toISOString();
    expect(JSON.parse(kv.store.get('opens:plastic-surgeons-netherlands/a'))).toEqual([iso]);
    expect(JSON.parse(kv.store.get('opens:plastic-surgeons-netherlands/b'))).toEqual([iso]);
  });

  it('accepts a batch, skips proxy opens and other events, and never double-counts a retry', async () => {
    const kv = fakeKv({ 'opens:belgium-web-redesign/kinea': JSON.stringify(['2026-10-01T10:00:00.000Z']) });
    const env = { BREVO_HOOK_TOKEN: TOKEN, OPENS: kv, DB: fakeDb(LEADS) };
    const batch = [
      { event: 'unique_opened', email: 'info@kinea.example', ts_event: 1791450000 },
      { event: 'opened', email: 'info@kinea.example', ts_event: 1791450000 },
      { event: 'proxy_open', email: 'info@kinea.example', ts_event: 1791450100 },
      { event: 'delivered', email: 'info@kinea.example', ts_event: 1791450200 },
      { event: 'opened', email: 'stranger@nowhere.com', ts_event: 1791450300 },
    ];
    const res = await call(`/hooks/brevo/${TOKEN}`, env, batch);
    expect((await res.json()).recorded).toBe(1);
    expect(JSON.parse(kv.store.get('opens:belgium-web-redesign/kinea'))).toEqual([
      '2026-10-01T10:00:00.000Z',
      new Date(1791450000 * 1000).toISOString(),
    ]);
    expect(kv.store.has('opens:undefined')).toBe(false);
  });

  it('still answers 200 when OPENS is not bound', async () => {
    const res = await call(`/hooks/brevo/${TOKEN}`, { BREVO_HOOK_TOKEN: TOKEN }, { event: 'opened', email: 'info@kinea.example' });
    expect(res.status).toBe(200);
  });
});

describe('eventTime', () => {
  it('reads seconds, milliseconds, and a plain date string', () => {
    expect(eventTime({ ts_event: 1791450000 })).toBe(new Date(1791450000000).toISOString());
    expect(eventTime({ ts_epoch: 1791450000123 })).toBe(new Date(1791450000123).toISOString());
    expect(eventTime({ date: '2026-10-08 17:00:00' })).toBe('2026-10-08T17:00:00.000Z');
    expect(eventTime({}, 0)).toBe(new Date(0).toISOString());
  });
});
