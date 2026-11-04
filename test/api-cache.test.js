// A revisit answers at once; a write forgets everything (Andy in Lima, 3 Nov).
import { describe, it, expect, beforeEach } from 'vitest';
import { apiFetch, enableApiCache, clearApiCache } from '../src/public/assets/api.js';

globalThis.window ??= { dispatchEvent() {} };
globalThis.CustomEvent ??= class {};
let answer; let calls;
const tick = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => {
  enableApiCache(); clearApiCache(); calls = 0; answer = 1;
  globalThis.fetch = async () => { calls += 1; return new Response(JSON.stringify({ n: answer }), { status: 200 }); };
});

describe('the read cache', () => {
  it('returns the last answer at once and refreshes behind it', async () => {
    expect(await apiFetch('/api/missions')).toEqual({ n: 1 });
    answer = 2;
    expect(await apiFetch('/api/missions')).toEqual({ n: 1 }); // instantly, the last one
    await tick(); await tick();
    expect(calls).toBe(2);
    expect(await apiFetch('/api/missions')).toEqual({ n: 2 }); // the next visit has the fresh one
  });

  it('gives each caller its own copy', async () => {
    (await apiFetch('/api/missions')).n = 99;
    expect((await apiFetch('/api/missions')).n).toBe(1);
  });

  it('forgets everything after a write', async () => {
    await apiFetch('/api/missions');
    answer = 3;
    await apiFetch('/api/missions/1', { method: 'PATCH', body: '{}' });
    expect(await apiFetch('/api/missions')).toEqual({ n: 3 });
  });

  it('a read still running when a write lands does not fill the cache with old data', async () => {
    const old = apiFetch('/api/missions');
    await apiFetch('/api/missions/1', { method: 'PATCH', body: '{}' });
    await old;
    answer = 4;
    expect(await apiFetch('/api/missions')).toEqual({ n: 4 });
  });

  it.each(['/api/status', '/api/finance/invoices/159', '/api/projects/x/meta', '/api/prospects/1/onboarding', '/api/leads/a/compose?lang=FR', '/api/finance/orders/3'])('always reads %s fresh', async (url) => {
    await apiFetch(url); answer = 5;
    expect(await apiFetch(url)).toEqual({ n: 5 });
  });

  it.each(['/api/missions?slug=x', '/api/finance/invoices?status=overdue', '/api/finance/projects/louis', '/api/leads'])('keeps the list %s', async (url) => {
    await apiFetch(url); answer = 5;
    expect(await apiFetch(url)).toEqual({ n: 1 });
  });
});
