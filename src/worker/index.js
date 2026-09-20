import registry from '../../projects.json' with { type: 'json' };
import { verifyAccessJwt, createKeyCache } from '../shared/access-jwt.js';
import { getStatus } from './status.js';
import { handleMissions } from './api/missions.js';

const keyCache = createKeyCache();
const SLUGS = new Set(registry.map((p) => p.slug));

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function text(body, status) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Nothing is served before this succeeds. Cloudflare Access protects the
    // hostname; this protects the Worker.
    let identity;
    try {
      identity = await verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'), {
        teamDomain: env.ACCESS_TEAM,
        aud: env.ACCESS_AUD,
        keyCache,
      });
    } catch {
      // Deliberately uninformative: the reason is for the logs, not the caller.
      return text('Forbidden', 403);
    }

    const missions = await handleMissions(request, env, url);
    if (missions) return missions;

    if (url.pathname === '/api/status') {
      return json(await getStatus(registry, env, ctx));
    }

    if (url.pathname === '/api/projects') {
      return json({ email: identity.email ?? null, projects: registry });
    }

    if (url.pathname.startsWith('/p/')) {
      const slug = url.pathname.slice(3);
      if (!SLUGS.has(slug)) return text('No such project', 404);
      return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }

    if (url.pathname === '/' || url.pathname.startsWith('/assets/')) {
      return env.ASSETS.fetch(request);
    }

    return Response.redirect(new URL('/', url).toString(), 302);
  },
};
