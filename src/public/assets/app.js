// The shell: boot, routing, header, data loading. No framework — plain
// modules, plain DOM.

import { merge, macOnline } from './lib.js';
import { el, clear, emptyState } from './dom.js';
import { apiFetch } from './api.js';
import { closeAllModals } from './leads-ui.js';
import { setIdentity, identity } from './identity.js';
import { renderHQ } from './screens/hq.js';
import { renderProjectsList, renderProjectDetail } from './screens/projects.js';
import { renderMissions } from './screens/missions.js';
import { renderLeads } from './screens/leads.js';
import { renderFinance, renderInvoicePage, invoiceFonts } from './screens/finance.js';
import { renderAdmin } from './screens/admin.js';
import { renderPipeline, renderProspect } from './screens/pipeline.js';
import { renderOnboarding } from './screens/onboarding.js';
import { safeViewId, safePath, enterSafeView, leaveSafeView, holdButton, onboardingIdIn } from './safe-view.js';

/* ---- palette: Forest (default) or Marine, remembered per browser ---- */
const THEMES = [['forest', '●', 'Forest', '#101613'], ['marine', '◆', 'Marine', '#0B1626']];
function currentTheme() { return document.documentElement.dataset.theme === 'marine' ? 'marine' : 'forest'; }
function applyTheme(name) {
  if (name === 'marine') document.documentElement.dataset.theme = 'marine';
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES.find(([id]) => id === name)?.[3]);
  try { localStorage.setItem('hq-theme', name); } catch { /* private window */ }
}

/** The initials open a small menu: who is signed in, the palette, sign out. */
function renderUserMenu() {
  const avatar = document.getElementById('avatar');
  const list = document.getElementById('usermenu-list');
  if (!avatar || !list) return;
  const paint = () => {
    list.replaceChildren();
    const who = el('div', 'umenu__who');
    who.appendChild(el('b', null, 'Headquarters'));
    who.appendChild(el('small', null, store.email || 'local'));
    list.appendChild(who);
    const current = currentTheme();
    for (const [id, glyph, label] of THEMES) {
      const b = el('button', `umenu__item${id === current ? ' is-on' : ''}`, `${glyph}  ${label}`);
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(id === current));
      b.addEventListener('click', () => { applyTheme(id); paint(); });
      list.appendChild(b);
    }
    list.appendChild(el('hr', 'umenu__rule'));
    const out = el('a', 'umenu__item', 'Sign out');
    // Behind Access the session is Access's; locally it is the password cookie.
    out.href = store.email ? '/cdn-cgi/access/logout' : '/logout';
    out.setAttribute('role', 'menuitem');
    list.appendChild(out);
  };
  const toggle = (open) => { list.hidden = !open; avatar.setAttribute('aria-expanded', String(open)); };
  avatar.addEventListener('click', (e) => { e.stopPropagation(); paint(); toggle(list.hidden); });
  document.addEventListener('click', (e) => { if (!list.contains(e.target) && e.target !== avatar) toggle(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
}
applyTheme(currentTheme());

const NAV = [
  { path: '/', label: 'Headquarters', short: 'Home', match: (r) => r.name === 'hq' },
  { path: '/projects', label: 'Projects', short: 'Projects', match: (r) => r.name === 'projects' || r.name === 'project-detail' },
  { path: '/missions', label: 'Missions', short: 'Missions', match: (r) => r.name === 'missions' },
  { path: '/leads', label: 'Leads', short: 'Leads', match: (r) => r.name === 'leads' },
  { path: '/pipeline', label: 'Pipeline', short: 'Pipeline', match: (r) => ['pipeline', 'prospect', 'onboarding'].includes(r.name) },
  { path: '/finance', label: 'Finance', short: 'Finance', match: (r) => r.name === 'finance' || r.name === 'invoice' },
  { path: '/admin', label: 'Admin', short: 'Admin', match: (r) => r.name === 'admin' },
];

/** Shared, mutable app state. Screens read it via `ctx.store`. */
const store = {
  projects: [],
  email: null,
  status: null,
  merged: [],
  projectsError: null,
};

let sessionEnded = false;
let renderVersion = 0;

function parseRoute(pathname) {
  if (pathname === '/') return { name: 'hq' };
  if (pathname === '/projects') return { name: 'projects' };
  const detail = pathname.match(/^\/p\/([^/]+)\/?$/);
  if (detail) return { name: 'project-detail', slug: decodeURIComponent(detail[1]) };
  if (pathname === '/missions') return { name: 'missions' };
  if (pathname === '/leads') return { name: 'leads' };
  if (pathname === '/pipeline') return { name: 'pipeline' };
  const prospect = pathname.match(/^\/pipeline\/(\d+)$/);
  if (prospect) return { name: 'prospect', id: Number(prospect[1]) };
  const onboarding = pathname.match(/^\/onboarding\/(\d+)$/);
  if (onboarding) return { name: 'onboarding', id: Number(onboarding[1]) };
  if (pathname === '/finance') return { name: 'finance' };
  // /finance/<id> is the printed invoice. The Worker serves the shell for
  // exactly this shape (SHELL_PREFIXES), so it survives a reload and a
  // bookmark — and the two agree on the shape, trailing slash included: a URL
  // the Worker will not serve is not a route the app pretends to have.
  const invoice = pathname.match(/^\/finance\/(\d+)$/);
  if (invoice) return { name: 'invoice', id: invoice[1] };
  if (pathname === '/admin') return { name: 'admin' };
  return { name: 'hq' };
}

function navigate(path, { replace = false } = {}) {
  if (path !== location.pathname) {
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
  }
  renderRoute();
}

/** Passed to every screen: navigation, the shared store, and a way to reload it. */
const ctx = {
  navigate,
  store,
  reloadShellData: loadShellData,
};

function initials(email) {
  if (!email) return 'HQ';
  const local = email.split('@')[0];
  const parts = local.split(/[._+-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

function renderNav(route) {
  const nav = document.getElementById('nav');
  clear(nav);
  for (const item of NAV) {
    // Two spellings: the full word on a desktop, the short one in the phone's
    // bottom bar. CSS shows one of them; both are hidden from the
    // accessibility tree so the button's name is the one label, once.
    const button = el('button');
    button.type = 'button';
    button.dataset.path = item.path;
    button.setAttribute('aria-label', item.label);
    const long = el('span', 'l', item.label);
    const short = el('span', 's', item.short);
    long.setAttribute('aria-hidden', 'true');
    short.setAttribute('aria-hidden', 'true');
    button.append(long, short);
    button.setAttribute('aria-current', String(Boolean(item.match(route))));
    button.addEventListener('click', () => navigate(item.path));
    nav.appendChild(button);
  }

  // On a phone the strip is narrower than its six sections and scrolls inside
  // itself, so the section you are actually on can start out past the right
  // edge — you land on Missions and the strip shows Headquarters. Bring the
  // current one into view. `block: 'nearest'` keeps the page itself still.
  const current = nav.querySelector('button[aria-current="true"]');
  if (current && nav.scrollWidth > nav.clientWidth + 1) {
    current.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
}

function renderHeader() {
  const macBtn = document.getElementById('macbtn');
  const online = macOnline(store.merged);
  clear(macBtn);
  macBtn.appendChild(el('i', `dot ${online ? 'd-ok' : 'd-bad'}`));
  macBtn.appendChild(document.createTextNode(online ? 'Mac online' : 'Mac not connected'));

  const emailChip = document.getElementById('email-chip');
  if (store.email) {
    emailChip.textContent = store.email;
    emailChip.hidden = false;
  } else {
    emailChip.hidden = true;
  }

  const domain = document.querySelector('.brand i');
  if (domain) domain.textContent = identity().domain;

  document.getElementById('avatar').textContent = initials(store.email);
  if (!renderUserMenu.done) { renderUserMenu(); renderUserMenu.done = true; }
  if (!renderAppSwitch.done) { renderAppSwitch(); renderAppSwitch.done = true; }
}

/**
 * HQ | Photo | Studio. Photo and Studio are Captured by Andy, the desktop app
 * on the Mac; its link (capturedbyandy://open?mode=…) brings it to the front
 * in that mode. Shown only on the Mac's own HQ — a phone has no photo app.
 */
function renderAppSwitch() {
  const bar = document.getElementById('app-switch');
  if (!bar) return;
  bar.hidden = !['localhost', '127.0.0.1'].includes(window.location.hostname);
  for (const button of bar.querySelectorAll('button[data-mode]')) {
    button.addEventListener('click', () => {
      window.location.href = `capturedbyandy://open?mode=${button.dataset.mode}`;
    });
  }
}

function showSessionEndedBanner() {
  sessionEnded = true;
  const main = document.getElementById('main');
  clear(main);
  const reload = el('button', 'btn primary', 'Reload');
  reload.type = 'button';
  reload.addEventListener('click', () => location.reload());
  main.appendChild(el('div', 'card', null));
  main.lastElementChild.appendChild(
    emptyState('Your session ended', 'Reload the page to sign in again.', reload),
  );
}

window.addEventListener('hq:session-ended', showSessionEndedBanner);
window.addEventListener('popstate', () => renderRoute());

async function loadShellData() {
  const [projectsResult, statusResult] = await Promise.allSettled([
    apiFetch('/api/projects'),
    apiFetch('/api/status'),
  ]);

  if (projectsResult.status === 'fulfilled') {
    setIdentity(projectsResult.value?.identity);
    store.projects = projectsResult.value?.projects ?? [];
    store.email = projectsResult.value?.email ?? null;
    store.projectsError = null;
  } else {
    store.projects = [];
    store.email = null;
    store.projectsError = projectsResult.reason;
  }

  // /api/status is allowed to fail: the registry (above) is enough to render
  // Projects and Headquarters, just with every project's state defaulted.
  store.status = statusResult.status === 'fulfilled' ? statusResult.value : null;
  store.merged = merge(store.projects, store.status?.projects);
}

function renderScreenError(error) {
  const card = el('section', 'card');
  card.appendChild(emptyState(
    'This screen could not load',
    error?.message || 'Something went wrong. Try reloading the page.',
  ));
  return card;
}

async function renderRoute() {
  if (sessionEnded) {
    showSessionEndedBanner();
    return;
  }

  // A popup belongs to the screen that opened it. In-app navigation replaces
  // #main but a scrim lives on <body>, so without this the leads popup's dim
  // layer outlives its screen: it covers the page that just rendered and
  // swallows every click on it. Browser back already did this (onPopState);
  // the nav pills and every in-app button did not.
  closeAllModals();

  const version = ++renderVersion;
  // Safe view: a client is looking. Every address leads back to the one
  // questionnaire, the back button included, and HQ's chrome stays empty.
  // A questionnaire page is always the client's page (Andy, 16 Oct: "the
  // save mode needs to be the basic mode"), so opening one turns this tab
  // into safe view.
  const askedFor = onboardingIdIn(location.pathname);
  if (askedFor && safeViewId() !== askedFor && !safeViewId()) enterSafeView(askedFor);
  const safeId = safeViewId();
  document.documentElement.classList.toggle('safe-view', Boolean(safeId));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', safeId ? '#ffffff' : THEMES.find(([id]) => id === currentTheme())[3]);
  if (safeId && location.pathname !== safePath(safeId)) history.replaceState(null, '', safePath(safeId));
  const route = parseRoute(location.pathname);
  if (safeId) {
    clear(document.getElementById('nav'));
  } else {
    renderNav(route);
    renderHeader();
  }

  const main = document.getElementById('main');
  clear(main);

  // The invoice's own fonts belong to the invoice: they are added when that
  // route renders and taken off again by the next route that does not.
  invoiceFonts(route.name === 'invoice');

  try {
    let content;
    switch (route.name) {
      case 'projects': content = renderProjectsList(ctx); break;
      case 'project-detail': content = await renderProjectDetail(ctx, route.slug); break;
      case 'missions': content = await renderMissions(ctx); break;
      case 'leads': content = await renderLeads(ctx); break;
      case 'finance': content = await renderFinance(ctx); break;
      case 'invoice': content = await renderInvoicePage(ctx, route.id); break;
      case 'admin': content = renderAdmin(ctx); break;
      case 'pipeline': content = await renderPipeline(ctx); break;
      case 'prospect': content = await renderProspect(ctx, route.id); break;
      case 'onboarding': content = await renderOnboarding(ctx, route.id, { safe: Boolean(safeId) }); break;
      case 'hq':
      default: content = await renderHQ(ctx); break;
    }
    if (version !== renderVersion || sessionEnded) return;
    main.appendChild(content);
  } catch (error) {
    if (version !== renderVersion || sessionEnded) return; // the banner already replaced #main
    main.appendChild(renderScreenError(error));
    // A questionnaire that cannot load must not trap HQ in safe view: the
    // one way out is drawn here too.
    if (safeId) {
      main.appendChild(holdButton({
        label: 'Leave', title: 'hold for 2 seconds', className: 'ob-leave',
        onDone: () => { leaveSafeView(); navigate('/pipeline', { replace: true }); },
      }));
    }
  }

  // The footer only speaks when the registry failed to load; otherwise the
  // page ends with its content.
  if (store.projectsError && !safeId) {
    const footer = el('footer', 'nb');
    footer.textContent = 'Some data could not load — showing what HQ has. Reload to try again.';
    main.appendChild(footer);
  }
  window.scrollTo(0, 0);
}

(async function boot() {
  await loadShellData();
  await renderRoute();
})();
