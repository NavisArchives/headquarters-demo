// Headquarters — the zero-state landing screen. Real "needs attention" and
// "missions" data; "recent activity" stays an honest empty state because
// there is no activity source yet.

import { relativeTime } from '../lib.js';
import {
  el, hero, emptyState, attentionRow, missionRow,
} from '../dom.js';
import { apiFetch } from '../api.js';
import { shortMoney, daysOverdue } from '../finance-lib.js';
import { projectRowsSection, reachPills } from './projects.js';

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

const STATUS_CHIP = { in_progress: 'In progress', blocked: 'Blocked', pending: 'Ready', proposed: 'Proposed' };
const monthOf = (value) => String(value ?? '').slice(0, 7);

/** A widget: a card with an eyebrow and a scrolling body. */
function widget(title, span, { link, linkTo, navigate, tone } = {}) {
  const w = el('section', `card widget w-${span}${tone ? ` ${tone}` : ''}`);
  const eyebrow = el('p', 'eyebrow');
  eyebrow.appendChild(document.createTextNode(title));
  if (link) {
    const a = el('a', null, link);
    a.href = linkTo;
    a.addEventListener('click', (e) => { e.preventDefault(); navigate?.(linkTo); });
    eyebrow.appendChild(a);
  }
  w.appendChild(eyebrow);
  const body = el('div', 'wscroll');
  w.appendChild(body);
  return { w, body, eyebrow };
}

/** One business, one strong tile: the name opens the project, the pills
 *  reach its live site, admin and local server directly. */
function businessTile(project, navigate) {
  const tile = el('div', 'biz-tile');
  const open = el('button', 'biz-open');
  open.type = 'button';
  open.appendChild(el('b', null, project.name));
  open.appendChild(el('span', 'arr', '→'));
  open.addEventListener('click', () => navigate(`/p/${project.slug}`));
  tile.appendChild(open);
  const kind = project.state?.kind;
  const dot = kind === 'up' || kind === 'running' ? 'd-ok' : (kind === 'down' || kind === 'failed' ? 'd-bad' : (kind ? 'd-warn' : 'd-idle'));
  const state = el('div', 'biz-state');
  state.appendChild(el('i', `dot ${dot}`));
  const label = [project.state?.label, ...(project.state?.extra ?? []).map((x) => x.label)].filter(Boolean).join(' · ') || 'Unknown';
  state.appendChild(document.createTextNode(label));
  tile.appendChild(state);
  tile.appendChild(reachPills(project, navigate));
  return tile;
}

function missionsWidget(missions, ok, navigate) {
  const thisMonth = monthOf(new Date().toISOString());
  const doneThisMonth = missions.filter((m) => m.status === 'done' && monthOf(m.done_at) === thisMonth).length;
  const active = missions.filter((m) => m.status === 'in_progress');
  const blocked = missions.filter((m) => m.status === 'blocked');
  const pending = missions.filter((m) => m.status === 'pending');
  const proposed = missions.filter((m) => m.status === 'proposed');
  const shown = [...active, ...blocked, ...pending];
  const target = doneThisMonth + shown.length;

  const { w, body } = widget('Missions', 5, { link: 'All missions →', linkTo: '/missions', navigate });
  const head = el('div', 'mi-head');
  const big = el('div', 'big', `${doneThisMonth} of ${target}`);
  big.appendChild(el('small', null, proposed.length ? `done this month · ${proposed.length} proposal${proposed.length === 1 ? '' : 's'} waiting` : 'done this month'));
  head.appendChild(big);
  const bar = el('div', 'mi-bar');
  const fill = el('i');
  fill.style.width = `${target ? Math.round((doneThisMonth / target) * 100) : 0}%`;
  bar.appendChild(fill);
  head.appendChild(bar);
  w.insertBefore(head, body);

  if (!shown.length) {
    body.appendChild(emptyState(ok ? 'No open missions' : 'Missions could not be loaded', ok ? 'Add one from the Missions tab, or accept a proposal when a reply comes in.' : 'Reload the page.'));
    return w;
  }
  const list = el('div', 'ml');
  for (const m of shown) {
    const row = el('button', 'ml-row');
    row.type = 'button';
    row.appendChild(el('span', 't', m.title));
    row.appendChild(el('span', `chip s-${m.status}`, STATUS_CHIP[m.status] || m.status));
    row.title = m.status === 'blocked' && m.blocked_on ? `Blocked: ${m.blocked_on}` : m.title;
    row.addEventListener('click', () => navigate('/missions'));
    list.appendChild(row);
  }
  body.appendChild(list);
  return w;
}

function fig(value, label) {
  const f = el('div', 'fig');
  f.appendChild(el('b', null, value));
  f.appendChild(el('span', null, label));
  return f;
}

function leadsWidget(home, navigate) {
  const { w, body } = widget('Leads', 3, { link: 'Pipeline →', linkTo: '/leads', navigate });
  const leads = home.overview?.leads;
  if (!home.overviewOk) { body.appendChild(el('p', 'hint', 'Lead figures could not be loaded.')); return w; }
  const figs = el('div', 'figs');
  figs.appendChild(fig(String(leads?.total ?? 0), 'in the pipeline'));
  const row = el('div', 'fig-row');
  row.appendChild(fig(String(leads?.conversations ?? 0), 'conversations'));
  row.appendChild(fig(String(leads?.won ?? 0), 'accepted'));
  figs.appendChild(row);
  body.appendChild(figs);
  return w;
}

function moneyWidget(home, navigate) {
  const { w, body } = widget('Money', 3, { link: 'Finance →', linkTo: '/finance', navigate });
  const f = home.financeOverview;
  if (!f) { body.appendChild(el('p', 'hint', 'Finance could not be loaded.')); return w; }
  const figs = el('div', 'figs');
  figs.appendChild(fig(shortMoney(f.paid_this_year_cents || 0), 'paid this year'));
  const row = el('div', 'fig-row');
  row.appendChild(fig(shortMoney(f.outstanding_cents || 0), 'outstanding'));
  row.appendChild(fig(shortMoney(f.not_yet_requested_cents || 0), 'not yet invoiced'));
  figs.appendChild(row);
  body.appendChild(figs);
  return w;
}

/** Move every child but the eyebrow into a scrolling body. */
function widgetise(section, span) {
  section.classList.add('widget', `w-${span}`);
  const body = el('div', 'wscroll');
  while (section.children.length > 1) body.appendChild(section.children[1]);
  section.appendChild(body);
  return section;
}

export async function renderHQ(ctx) {
  const { store } = ctx;
  const root = el('div', 'home');

  // Behind the password gate there is no email to read a name from; this
  // is a one-owner dashboard, so the owner's first name is the fallback.
  const name = firstNameFromEmail(store.email) || 'Andy';
  root.appendChild(hero('Welcome back,', name, heroSub(store.status)));

  const home = await loadHome(store);
  const { missions, overview } = home;

  // Upper row: the businesses as three strong tiles, the clients beside them.
  const upper = el('div', 'home-grid upper');
  const businesses = store.merged.filter((p) => p.kind === 'business');
  const biz = el('div', 'biz w-9');
  for (const project of businesses) biz.appendChild(businessTile(project, ctx.navigate));
  upper.appendChild(biz);

  const others = store.merged.filter((p) => p.kind !== 'business');
  const clients = projectRowsSection(others, ctx.navigate);
  clients.querySelector('.eyebrow').textContent = 'Clients';
  widgetise(clients, 3).classList.add('clients');
  upper.appendChild(clients);
  root.appendChild(upper);

  // Lower rows: missions, attention, leads and money, activity.
  const lower = el('div', 'home-grid lower');
  const mw = missionsWidget(missions, home.missionsOk, ctx.navigate);
  mw.classList.add('w-missions');
  lower.appendChild(mw);

  const attention = attentionSection(store.merged, missions, ctx.navigate, overview.followups ?? [], home.overdue, home.failures);
  widgetise(attention, 4).classList.add('w-attention');
  lower.appendChild(attention);

  const lw = leadsWidget(home, ctx.navigate); lw.classList.add('w-leads'); lower.appendChild(lw);
  const activity = activitySection(overview.activity ?? []);
  widgetise(activity, 4).classList.add('w-activity');
  lower.appendChild(activity);
  const yw = moneyWidget(home, ctx.navigate); yw.classList.add('w-money'); lower.appendChild(yw);
  root.appendChild(lower);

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
  return root;
}
