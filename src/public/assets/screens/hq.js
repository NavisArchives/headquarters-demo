// Headquarters — the zero-state landing screen. Real "needs attention" and
// "missions" data; "recent activity" stays an honest empty state because
// there is no activity source yet.

import { autoSyncMailbox } from '../leads-gmail.js';
import { relativeTime } from '../lib.js';
import {
  el, hero, emptyState, attentionRow, missionRow,
} from '../dom.js';
import { apiFetch } from '../api.js';
import { identity } from '../identity.js';
import { reachPills, ensureProjectStyles } from './projects.js';
import { shortMoney, daysOverdue } from '../finance-lib.js';


function heroSub(status) {
  const day = new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  if (status?.checkedAt) return `${day} · status checked ${relativeTime(status.checkedAt)}`;
  return `${day} · not yet synced`;
}

function firstNameFromEmail(email) {
  if (!email) return null;
  const local = email.split('@')[0];
  const token = local.split(/[._+-]+/)[0];
  return token ? token[0].toUpperCase() + token.slice(1) : null;
}

/**
 * Everything home needs, each source settled on its own.
 *
 * A rejected fetch is NOT an empty one. Every source that fails comes back as
 * a `failures` entry and is rendered as a row in "Needs attention" — which is
 * exactly where a broken data source belongs — instead of being folded into
 * `[]` and disappearing behind "Nothing needs you" (final review B4).
 *
 * Overdue invoices are an attention item; "part 2 not yet invoiced" is NOT —
 * nobody is late, it is the owner's own choice when to send it, so it belongs
 * in the summary card instead.
 */
export async function loadHome(store) {
  const [missions, overview, financeOverview, overdue] = await Promise.allSettled([
    apiFetch('/api/missions'),
    apiFetch('/api/overview'),
    apiFetch('/api/finance/overview'),
    apiFetch('/api/finance/invoices?status=overdue'),
  ]);

  const failures = [];
  const note = (source, result) => {
    if (result.status !== 'rejected') return true;
    failures.push({ source, message: result.reason?.message || 'the request failed' });
    return false;
  };

  const missionsOk = note('Missions', missions);
  const overviewOk = note('Leads & follow-ups', overview);
  // Finance is two fetches but one source as far as the owner is concerned:
  // one row, not two, when the whole screen is down.
  if (financeOverview.status === 'rejected' && overdue.status === 'rejected') {
    note('Finance', financeOverview);
  } else {
    note('Finance overview', financeOverview);
    note('Overdue invoices', overdue);
  }
  // Shell data, fetched at boot: null means /api/status was not reached.
  if (!store?.status) failures.push({ source: 'Project status', message: 'status was not reached' });

  return {
    missions: missionsOk ? (missions.value?.missions ?? []) : [],
    missionsOk,
    overview: overviewOk ? overview.value : {},
    overviewOk,
    financeOverview: financeOverview.status === 'fulfilled' ? financeOverview.value : null,
    overdue: overdue.status === 'fulfilled' ? (overdue.value.invoices ?? []) : [],
    failures,
  };
}

/** One honest row per source that could not be reached. */
function failureRow(failure) {
  return attentionRow({
    dot: 'd-bad',
    who: `${failure.source} could not be loaded — ${failure.message}`,
    sub: 'Reload the page to try again.',
    when: '',
  });
}

export function attentionSection(merged, missions, navigate, followups = [], overdue = [], failures = []) {
  const section = el('section', 'card');
  section.appendChild(el('p', 'eyebrow', 'Needs attention'));

  const downProjects = merged.filter((p) => p.state?.kind === 'down' || p.state?.kind === 'failed');
  const blockedMissions = missions.filter((m) => m.status === 'blocked');
  // Proposals read out of replies. They are not missions yet — the row says
  // how many are waiting on a yes or a no, and sends you to the tray.
  const proposals = missions.filter((m) => m.status === 'proposed');

  if (!failures.length && !downProjects.length && !blockedMissions.length
      && !proposals.length && !followups.length && !overdue.length) {
    section.appendChild(emptyState(
      'Nothing needs you',
      'Anything down, any mission blocked, any overdue follow-up shows up here. Empty is the good state, not a broken one.',
    ));
    return section;
  }

  const rows = el('div', 'rows');
  // Failures first: if a source is down, nothing below it can be trusted to
  // be complete.
  for (const failure of failures) rows.appendChild(failureRow(failure));
  for (const project of downProjects) {
    rows.appendChild(attentionRow({
      dot: 'd-bad',
      who: project.name,
      sub: project.state?.label || 'Down',
      when: project.state?.detail || '',
      onClick: () => navigate(`/p/${project.slug}`),
    }));
  }
  for (const mission of blockedMissions) {
    rows.appendChild(attentionRow({
      dot: 'd-bad',
      who: mission.title,
      sub: mission.blocked_on ? `Blocked: ${mission.blocked_on}` : 'Blocked',
      when: relativeTime(mission.updated_at),
      onClick: () => navigate('/missions'),
    }));
  }
  if (proposals.length) {
    rows.appendChild(attentionRow({
      dot: 'd-warn',
      who: `${proposals.length} proposal${proposals.length === 1 ? '' : 's'} from replies`,
      sub: 'Read from an email — accept or decline each one',
      when: '',
      onClick: () => navigate('/missions'),
    }));
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const invoice of overdue) {
    const days = daysOverdue(invoice.due_on, today);
    rows.appendChild(attentionRow({
      dot: 'd-bad',
      who: `${invoice.number} · ${invoice.subject || 'Invoice'}`,
      sub: `${shortMoney(invoice.due_cents)} overdue`,
      when: days === 1 ? '1 day' : `${days} days`,
      onClick: () => navigate('/finance'),
    }));
  }
  for (const lead of followups) rows.appendChild(attentionRow({ dot: 'd-warn', who: lead.name, sub: 'Lead follow-up due', when: lead.follow_up, onClick: () => navigate('/leads') }));
  section.appendChild(rows);
  return section;
}

function activitySection(activity) {
  const section = el('section', 'card');
  section.appendChild(el('p', 'eyebrow', 'Recent activity'));
  if (!activity.length) section.appendChild(emptyState('No activity yet', 'Mission updates and lead activity will appear here.'));
  for (const item of activity) section.appendChild(attentionRow({ dot: 'd-idle', who: item.title, sub: item.kind, when: relativeTime(item.at) }));
  return section;
}

const monthOf = (value) => String(value ?? '').slice(0, 7);
const SHOT_KEY = 'hq.home.site';
const OPEN = ['in_progress', 'blocked', 'pending'];

function dotFor(kind) {
  if (kind === 'up' || kind === 'running') return 'd-ok';
  if (kind === 'down' || kind === 'failed') return 'd-bad';
  return kind ? 'd-warn' : 'd-idle';
}

/** A card with an eyebrow (and an optional link in it) and a body. */
function card(title, { link, linkTo, navigate, right, extraClass = '' } = {}) {
  const c = el('section', `card tight box ${extraClass}`.trim());
  const eyebrow = el('p', 'eyebrow');
  eyebrow.appendChild(document.createTextNode(title));
  if (link) {
    const a = el('a', null, link);
    a.href = linkTo;
    a.addEventListener('click', (e) => { e.preventDefault(); navigate?.(linkTo); });
    eyebrow.appendChild(a);
  } else if (right) {
    eyebrow.appendChild(el('span', 'n', right));
  }
  c.appendChild(eyebrow);
  return c;
}

/* ---------- the big figures beside the greeting ---------- */
function counts(home, attentionCount, navigate) {
  const wrap = el('div', 'counts');
  const add = (value, label, to, warn = false) => {
    const b = el('button', `count${warn ? ' is-warn' : ''}`);
    b.type = 'button';
    b.appendChild(el('b', null, value));
    b.appendChild(el('i', null, label));
    b.addEventListener('click', () => navigate(to));
    wrap.appendChild(b);
  };
  const open = home.missions.filter((m) => OPEN.includes(m.status)).length;
  add(String(attentionCount), 'need attention', '/missions', attentionCount > 0);
  add(String(open), 'missions open', '/missions');
  add(home.overviewOk ? String(home.overview?.leads?.total ?? 0) : '—', 'leads', '/leads');
  return wrap;
}

/* ---------- the site card: one business at a time, a real screenshot ---------- */
function siteCard(store, navigate) {
  const businesses = store.merged.filter((p) => p.kind === 'business');
  const c = el('section', 'card tight sitecard');
  let current = businesses[0];
  try {
    const saved = localStorage.getItem(SHOT_KEY);
    current = businesses.find((p) => p.slug === saved) || current;
  } catch { /* private window */ }

  const frame = el('div', 'frame');
  const bar = el('div', 'frame__bar');
  const dots = el('span', 'frame__dots');
  dots.append(el('i'), el('i'), el('i'));
  bar.appendChild(dots);
  const url = el('span', 'frame__url');
  bar.appendChild(url);
  const tabs = el('div', 'frame__tabs');
  tabs.setAttribute('role', 'tablist');
  bar.appendChild(tabs);
  frame.appendChild(bar);
  const shot = el('div', 'frame__shot');
  frame.appendChild(shot);
  c.appendChild(frame);

  const row = el('div', 'site-row');
  const text = el('div');
  const h2 = el('h2');
  const desc = el('p');
  text.append(h2, desc);
  row.appendChild(text);
  const openBtn = el('button', 'btn primary', 'Open site');
  openBtn.type = 'button';
  row.appendChild(openBtn);
  c.appendChild(row);

  const facts = el('div', 'facts');
  c.appendChild(facts);

  function fact(dot, big, small, onClick) {
    const f = el(onClick ? 'button' : 'div', `fact${onClick ? ' is-link' : ''}`);
    if (onClick) { f.type = 'button'; f.addEventListener('click', onClick); }
    f.appendChild(el('i', dot));
    f.appendChild(el('b', null, big));
    f.appendChild(el('span', null, small));
    return f;
  }

  function paint() {
    if (!current) return;
    const live = current.links?.live?.url || '';
    url.textContent = live.replace(/^https?:\/\//, '').replace(/\/$/, '') || current.name;
    tabs.replaceChildren();
    for (const p of businesses) {
      const t = el('button', null, p.name);
      t.type = 'button';
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(p === current));
      t.addEventListener('click', () => { current = p; try { localStorage.setItem(SHOT_KEY, p.slug); } catch { /* */ } paint(); });
      tabs.appendChild(t);
    }
    shot.replaceChildren();
    shot.classList.remove('none');
    if (live) {
      const img = el('img');
      img.alt = `${current.name} — the live site`;
      img.src = `/assets/shots/${current.slug}.jpg`;
      img.addEventListener('error', () => { shot.classList.add('none'); shot.replaceChildren(el('span', null, 'No screenshot yet — run npm run shots')); });
      shot.appendChild(img);
    } else {
      shot.classList.add('none');
      shot.appendChild(el('span', null, 'Not live yet'));
    }
    h2.textContent = current.name;
    desc.textContent = current.description || '';
    openBtn.onclick = () => { if (live) window.open(live, '_blank', 'noopener'); };
    openBtn.disabled = !live;

    facts.replaceChildren();
    const state = current.state;
    facts.appendChild(fact(dotFor(state?.kind), state?.label || 'Unknown', state?.detail || (store.status ? 'status checked' : 'not checked'), () => navigate(`/p/${current.slug}`)));
    const admins = [current.links?.admin].flat().filter(Boolean);
    if (admins.length) {
      const a = admins[0];
      facts.appendChild(fact('d-ok', admins.length > 1 ? `${admins.length} admins` : 'Admin', a.how || a.url, () => window.open(a.url, '_blank', 'noopener')));
    } else {
      facts.appendChild(fact('d-idle', 'No admin', 'content lives in the repo'));
    }
    const local = current.links?.local;
    if (local?.url) facts.appendChild(fact('d-idle', 'Local', local.url.replace(/^https?:\/\//, ''), () => navigate(`/p/${current.slug}`)));
    else facts.appendChild(fact('d-idle', 'Hosted', current.hosted ? String(current.hosted).split(' — ')[0] : 'no local server'));
  }
  paint();
  return c;
}

/* ---------- clients: one row each, with the ways to reach them ---------- */
function clientsCard(store, navigate) {
  ensureProjectStyles();
  const clients = store.merged.filter((p) => p.kind !== 'business');
  const c = card('Clients', { right: `${clients.length}` });
  const scroll = el('div', 'scroll');
  const list = el('div', 'cl-list');
  for (const p of clients) {
    const row = el('div', 'cl-row');
    const open = el('button', 'cl-open');
    open.type = 'button';
    open.appendChild(el('i', `dot ${dotFor(p.state?.kind)}`));
    const text = el('span', 'cl-text');
    text.appendChild(el('b', null, p.name));
    text.appendChild(el('small', null, [p.kind === 'prospect' ? 'Potential client' : null, p.state?.label].filter(Boolean).join(' · ') || 'Client'));
    open.appendChild(text);
    open.addEventListener('click', () => navigate(`/p/${p.slug}`));
    row.appendChild(open);
    row.appendChild(reachPills(p, navigate));
    list.appendChild(row);
  }
  scroll.appendChild(list);
  c.appendChild(scroll);
  return c;
}

/* ---------- the missions ring ---------- */
function ringCard(missions, ok, navigate) {
  const c = card('Missions', { link: 'All →', linkTo: '/missions', navigate });
  const thisMonth = monthOf(new Date().toISOString());
  const done = missions.filter((m) => m.status === 'done' && monthOf(m.done_at) === thisMonth).length;
  const active = missions.filter((m) => m.status === 'in_progress').length;
  const blocked = missions.filter((m) => m.status === 'blocked').length;
  const ready = missions.filter((m) => m.status === 'pending').length;
  const proposed = missions.filter((m) => m.status === 'proposed').length;
  const target = done + active + blocked + ready;
  const pct = target ? Math.round((done / target) * 100) : 0;

  const ring = el('div', 'ring');
  const r = 45; const circ = 2 * Math.PI * r;
  ring.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="ring__track" cx="50" cy="50" r="${r}"></circle><circle class="ring__fill" cx="50" cy="50" r="${r}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${(circ * (1 - pct / 100)).toFixed(1)}"></circle></svg>`;
  const centre = el('div', 'ring__centre');
  centre.appendChild(el('b', null, ok ? `${pct}%` : '—'));
  centre.appendChild(el('span', null, 'done'));
  ring.appendChild(centre);
  c.appendChild(ring);

  const legend = el('div', 'ring__legend');
  const line = (cls, n, label) => { const d = el('div'); d.append(el('i', cls), el('b', null, String(n)), document.createTextNode(label)); return d; };
  legend.appendChild(line('l-in', active, 'in progress'));
  legend.appendChild(line('l-blocked', blocked, 'blocked'));
  legend.appendChild(line('l-ready', ready, 'ready to start'));
  if (proposed) legend.appendChild(line('l-proposed', proposed, 'proposals to read'));
  c.appendChild(legend);
  c.title = `${done} of ${target} done this month`;
  return c;
}

/* ---------- needs attention: rows with a badge, one button ---------- */
function attentionCard(store, home, navigate) {
  const { missions, overview } = home;
  const items = [];
  for (const f of home.failures) items.push({ t: `${f.source} could not be loaded`, s: f.message, badge: '!', cls: 'b-bad', to: '/admin' });
  for (const p of store.merged.filter((p) => p.state?.kind === 'down' || p.state?.kind === 'failed')) items.push({ t: p.name, s: p.state?.label || 'Down', badge: '!', cls: 'b-bad', to: `/p/${p.slug}` });
  const blocked = missions.filter((m) => m.status === 'blocked');
  for (const m of blocked) items.push({ t: m.title, s: m.blocked_on ? `Blocked: ${m.blocked_on}` : 'Blocked', badge: relativeTime(m.updated_at), cls: 'b-idle', to: '/missions' });
  const proposed = missions.filter((m) => m.status === 'proposed').length;
  if (proposed) items.push({ t: 'Proposals from replies', s: 'Read from an email — accept or decline each one', badge: String(proposed), cls: '', to: '/missions' });
  const today = new Date().toISOString().slice(0, 10);
  for (const inv of home.overdue) items.push({ t: `${inv.number} · ${inv.subject || 'Invoice'}`, s: `${shortMoney(inv.due_cents)} overdue`, badge: `${daysOverdue(inv.due_on, today)}d`, cls: 'b-bad', to: '/finance' });
  for (const lead of overview.followups ?? []) items.push({ t: lead.name, s: 'Lead follow-up due', badge: lead.follow_up, cls: '', to: '/leads' });

  const c = card('Needs attention', { right: items.length ? `${items.length}` : 'clear' });
  const body = el('div', 'scroll');
  if (!items.length) {
    body.appendChild(emptyState('Nothing needs you', 'Anything down, blocked or overdue shows up here.'));
  } else {
    const list = el('div', 'att-list');
    for (const it of items) {
      const row = el('button', 'att-row');
      row.type = 'button';
      row.appendChild(el('i', `dot ${it.cls === 'b-bad' ? 'd-bad' : 'd-warn'}`));
      const t = el('span', 't');
      const title = el('b', null, it.t);
      title.title = it.t;
      t.appendChild(title);
      const sub = el('small', null, it.s);
      sub.title = it.s;
      t.appendChild(sub);
      row.appendChild(t);
      row.appendChild(el('span', `badge ${it.cls}`, it.badge));
      row.addEventListener('click', () => navigate(it.to));
      list.appendChild(row);
    }
    body.appendChild(list);
  }
  c.appendChild(body);
  const cta = el('div', 'cta');
  const btn = el('button', 'btn primary', 'Open missions');
  btn.type = 'button';
  btn.addEventListener('click', () => navigate('/missions'));
  cta.appendChild(btn);
  c.appendChild(cta);
  return { card: c, count: items.length };
}

/* ---------- money: the three figures and the last six months ---------- */
function statButton(value, label, to, navigate, cls = '') {
  const b = el('button', `stat ${cls}`.trim());
  b.type = 'button';
  b.appendChild(el('b', null, value));
  b.appendChild(el('span', null, label));
  b.addEventListener('click', () => navigate(to));
  return b;
}

function moneyCard(home, navigate) {
  const c = card('Money', { link: 'Finance →', linkTo: '/finance', navigate });
  const f = home.financeOverview;
  if (!f) { c.appendChild(el('p', 'hint', 'Finance could not be loaded.')); return c; }
  const stats = el('div', 'stats');
  stats.appendChild(statButton(shortMoney(f.paid_this_year_cents || 0), 'paid this year', '/finance', navigate, 's-live'));
  stats.appendChild(statButton(shortMoney(f.outstanding_cents || 0), 'outstanding', '/finance', navigate, f.outstanding_cents > 0 ? 's-warn' : ''));
  if (f.not_yet_requested_cents > 0) stats.appendChild(statButton(shortMoney(f.not_yet_requested_cents), 'not yet invoiced', '/finance', navigate, 'wide'));
  c.appendChild(stats);

  // Six months of what came in, the current month last.
  const now = new Date();
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const byMonth = new Map((f.by_month || []).map((m) => [m.month, m.cents]));
  const max = Math.max(1, ...months.map((m) => byMonth.get(m) || 0));
  const wrap = el('div', 'bars__wrap');
  const bars = el('div', 'bars');
  months.forEach((m, i) => {
    const cents = byMonth.get(m) || 0;
    const bar = el('i', i === months.length - 1 ? 'is-now' : '');
    bar.style.height = `${Math.max(6, Math.round((cents / max) * 100))}%`;
    bar.title = `${shortMoney(cents)} · ${new Date(`${m}-01T00:00:00`).toLocaleDateString('en', { month: 'short', year: 'numeric' })}`;
    bars.appendChild(bar);
  });
  wrap.appendChild(bars);
  const labels = el('div', 'bars__labels');
  labels.append(el('span', null, new Date(`${months[0]}-01T00:00:00`).toLocaleDateString('en', { month: 'short' })), el('span', null, 'this month'));
  wrap.appendChild(labels);
  c.appendChild(wrap);
  return c;
}

/* ---------- leads: the pipeline figures and what happened last ---------- */
function leadsCard(home, navigate) {
  const c = card('Leads', { link: 'Pipeline →', linkTo: '/leads', navigate });
  const leads = home.overview?.leads;
  const stats = el('div', 'stats');
  if (home.overviewOk) {
    stats.appendChild(statButton(String(leads?.total ?? 0), 'in the pipeline', '/leads', navigate));
    stats.appendChild(statButton(String(leads?.conversations ?? 0), 'conversations', '/leads', navigate, 's-live'));
    stats.appendChild(statButton(String(leads?.won ?? 0), 'accepted', '/leads', navigate, 'wide'));
  } else {
    stats.appendChild(statButton('—', 'leads not loaded', '/leads', navigate, 'wide s-warn'));
  }
  c.appendChild(stats);
  const scroll = el('div', 'scroll');
  const activity = home.overview?.activity ?? [];
  const rows = el('div', 'rows');
  for (const item of activity.slice(0, 5)) rows.appendChild(attentionRow({ dot: 'd-idle', who: item.title, sub: item.kind, when: relativeTime(item.at) }));
  if (activity.length) scroll.appendChild(rows);
  c.appendChild(scroll);
  return c;
}

export async function renderHQ(ctx) {
  const { store } = ctx;
  const root = el('div', 'home');

  // Behind the password gate there is no email to read a name from; this
  // is a one-owner dashboard, so the owner's first name is the fallback.
  const name = firstNameFromEmail(store.email) || identity().owner;
  const home = await loadHome(store);

  const attention = attentionCard(store, home, ctx.navigate);

  const top = el('div', 'home-hero');
  top.appendChild(hero('Welcome back,', name, heroSub(store.status)));
  top.appendChild(counts(home, attention.count, ctx.navigate));
  root.appendChild(top);

  const main = el('div', 'home-main');
  const left = el('div', 'home-left');
  left.appendChild(siteCard(store, ctx.navigate));
  left.appendChild(clientsCard(store, ctx.navigate));
  main.appendChild(left);
  const right = el('div', 'home-right');
  right.appendChild(ringCard(home.missions, home.missionsOk, ctx.navigate));
  right.appendChild(attention.card);
  right.appendChild(moneyCard(home, ctx.navigate));
  right.appendChild(leadsCard(home, ctx.navigate));
  main.appendChild(right);
  root.appendChild(main);

  // The no-scroll contract needs the real distance to the top of the page
  // and whatever is drawn under the dashboard, known once the header has
  // laid out. Measured after mount and on resize; CSS has a fallback.
  const measure = () => {
    if (!root.isConnected) { window.removeEventListener('resize', measure); return; }
    const rect = root.getBoundingClientRect();
    const top = Math.round(rect.top + window.scrollY);
    const below = Math.max(0, Math.round(document.documentElement.scrollHeight - (top + rect.height)));
    root.style.setProperty('--home-top', `${top}px`);
    root.style.setProperty('--home-below', `${below}px`);
  };
  window.addEventListener('resize', measure);
  requestAnimationFrame(measure);

  // Read the mailbox in the background; if it moved anything, draw Home again
  // so "Needs attention" and the missions show who wrote last.
  autoSyncMailbox().then((result) => {
    if (result && (result.applied || result.updated) && root.isConnected) {
      ctx.navigate?.(window.location.pathname, { replace: true });
    }
  }).catch(() => {});
  return root;
}
