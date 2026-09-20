import { describe, it, expect, vi, beforeEach } from 'vitest';

const verifyAccessJwt = vi.fn();
vi.mock('../src/shared/access-jwt.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, verifyAccessJwt: (...args) => verifyAccessJwt(...args) };
});

const { default: worker } = await import('../src/worker/index.js');
const { AccessError } = await import('../src/shared/access-jwt.js');

const ctx = { waitUntil: () => {} };

function makeEnv() {
  return {
    ACCESS_TEAM: 'example.cloudflareaccess.com',
    ACCESS_AUD: 'aud-abc123',
    STATUS: {
      get: async () => ({ checkedAt: '2026-09-20T00:00:00Z', projects: {}, leads: null }),
      put: async () => {},
    },
    ASSETS: { fetch: async () => new Response('<h1>HQ</h1>', { headers: { 'Content-Type': 'text/html' } }) },
  };
}

const get = (path, headers = { 'Cf-Access-Jwt-Assertion': 'token' }) =>
  new Request(`https://hq.example.com${path}`, { headers });

beforeEach(() => {
  verifyAccessJwt.mockReset();
  verifyAccessJwt.mockResolvedValue({ email: 'owner@example.com' });
});

describe('worker', () => {
  it('serves the page to a verified request', async () => {
    const response = await worker.fetch(get('/'), makeEnv(), ctx);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('HQ');
  });

  it('refuses a request with no Access token', async () => {
    verifyAccessJwt.mockRejectedValue(new AccessError('no token', 'missing'));
    const response = await worker.fetch(get('/', {}), makeEnv(), ctx);
    expect(response.status).toBe(403);
  });

  it('refuses a request with a forged token', async () => {
    verifyAccessJwt.mockRejectedValue(new AccessError('bad signature', 'signature'));
    const response = await worker.fetch(get('/api/status'), makeEnv(), ctx);
    expect(response.status).toBe(403);
  });

  it('never leaks the reason a token was rejected', async () => {
    verifyAccessJwt.mockRejectedValue(new AccessError('token was issued for a different application', 'aud'));
    const response = await worker.fetch(get('/'), makeEnv(), ctx);
    expect(await response.text()).toBe('Forbidden');
  });

  it('returns the status payload as JSON', async () => {
    const response = await worker.fetch(get('/api/status'), makeEnv(), ctx);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(await response.json()).toMatchObject({ checkedAt: '2026-09-20T00:00:00Z' });
  });

  it('returns the registry and the signed-in email', async () => {
    const response = await worker.fetch(get('/api/projects'), makeEnv(), ctx);
    const body = await response.json();
    expect(body.email).toBe('owner@example.com');
    expect(body.projects.length).toBe(7);
  });

  it('serves the page shell for a project detail route', async () => {
    const response = await worker.fetch(get('/p/realis-studio'), makeEnv(), ctx);
    expect(response.status).toBe(200);
  });

  it('404s an unknown project slug', async () => {
    const response = await worker.fetch(get('/p/nope'), makeEnv(), ctx);
    expect(response.status).toBe(404);
  });

  it('redirects an unknown path to the overview', async () => {
    const response = await worker.fetch(get('/whatever'), makeEnv(), ctx);
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://hq.example.com/');
  });

  it('never caches an authenticated response', async () => {
    const response = await worker.fetch(get('/api/status'), makeEnv(), ctx);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
