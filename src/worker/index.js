import registry from '../../projects.json';
import demoRegistry from '../../demo/registry.json';
import { identityFrom, demoStatus } from '../shared/identity.js';
import { createKeyCache } from '../shared/access-jwt.js';
import { authenticate, handleLoginRoutes } from './auth.js';
import { getStatus } from './status.js';
import { handleMissions } from './api/missions.js';
import { handleLeads } from './api/leads.js';
import { handleGmail } from './api/gmail.js';
import { handleServices } from './api/services.js';
import { handleReplies } from './api/replies.js';
import { handleWorkspace } from './api/workspace.js';
import { handleFinance } from './api/finance.js';
import { handleProjects } from './api/projects.js';
import { handlePixel } from './px.js';

const keyCache = createKeyCache();
const SLUGS = new Set(registry.map((p) => p.slug));

// Every top-level route the single-page app answers to. Each one gets the
// same shell (index.html) — the app's own router takes it from there.
const INSTALL_PATHS = new Set(['/manifest.webmanifest', '/assets/icons/hq-192.png', '/assets/icons/hq-512.png', '/assets/icons/apple-touch-icon.png']);
const SHELL_PATHS = new Set(['/', '/projects', '/missions', '/leads', '/finance', '/admin']);
// One shell route is not a fixed path: /finance/<id> is a printed invoice, and
// the app's router reads the id out of the URL. Only digits — /finance/new is
// not a route, and an id is never anything else.
const SHELL_PREFIXES = [/^\/finance\/\d+$/];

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

    // The one route that runs before authentication, by necessity: a
    // recipient's mail client fetches this pixel with no cookie and no
    // Access header at all.
    const pixel = await handlePixel(request, env, url);
    if (pixel) return pixel;

    // The install manifest and its icons are public by design: Chrome fetches
    // them without cookies when it offers "Install Headquarters". They carry
    // a name and two pictures, nothing else. GET/HEAD only.
    if (INSTALL_PATHS.has(url.pathname) && (request.method === 'GET' || request.method === 'HEAD')) {
      return env.ASSETS.fetch(request);
    }

    // /login and /logout, only when the deployment is in password mode.
    const loginResponse = await handleLoginRoutes(request, env, url);
    if (loginResponse) return loginResponse;

    // Nothing else is served before this succeeds. Cloudflare Access (or the
    // password-cookie fallback while Access isn't configured yet) protects
    // the hostname; this protects the Worker.
    const auth = await authenticate(request, env, keyCache);
    if (!auth.ok) return auth.response;
    const { identity } = auth;

    // The throwaway used for portfolio screenshots serves a fictional
    // registry and a status nobody had to probe. Production never sets DEMO.
    const demo = env.DEMO === 'on';
    const reg = demo ? demoRegistry : registry;

    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ error: 'Origin not allowed' }, 403);
    }
    const workspace = await handleWorkspace(request, env, url);
    if (workspace) return workspace;
    // The registry goes in so finance can say which project an invoice is
    // for — the project page and the invoice are the same job in two places.
    const finance = await handleFinance(request, env, url, reg);
    if (finance) return finance;
    const projects = await handleProjects(request, env, url, demo ? new Set(reg.map((p) => p.slug)) : SLUGS);
    if (projects) return projects;

    const missions = await handleMissions(request, env, url);
    if (missions) return missions;

    const leads = await handleLeads(request, env, url);
    if (leads) return leads;

    // The reply funnel. It sits before the Gmail proxy because it uses it:
    // /api/replies/scan reads through handleGmail and nowhere else.
    const replies = await handleReplies(request, env, url);
    if (replies) return replies;

    // Gmail, forwarded to the local server on the Mac (GMAIL_BRIDGE). Behind
    // authenticate() like everything else: the bridge trusts whatever reaches
    // it, so nothing may reach it unauthenticated.
    const gmail = await handleGmail(request, env, url);
    if (gmail) return gmail;

    // Starting and stopping the dev servers on the Mac, through the same
    // bridge. The registry goes in because an unknown slug/service pair is
    // refused here, before anything is forwarded.
    const services = await handleServices(request, env, url, reg, { ctx });
    if (services) return services;

    if (url.pathname === '/api/status') {
      return json(demo ? demoStatus(reg) : await getStatus(reg, env, ctx));
    }

    if (url.pathname === '/api/projects') {
      return json({ email: identity.email ?? null, projects: reg, identity: identityFrom(env) });
    }

    if (url.pathname.startsWith('/p/')) {
      const slug = url.pathname.slice(3);
      if (!(demo ? new Set(reg.map((p) => p.slug)) : SLUGS).has(slug)) return text('No such project', 404);
      return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }

    if (SHELL_PATHS.has(url.pathname) || SHELL_PREFIXES.some((re) => re.test(url.pathname))) {
      return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }

    if (url.pathname.startsWith('/assets/')) {
      return env.ASSETS.fetch(request);
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return Response.redirect(new URL('/', url).toString(), 302);
  },
};
