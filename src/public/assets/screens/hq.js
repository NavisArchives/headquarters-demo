// Headquarters — the zero-state landing screen. Real "needs attention" and
// "missions" data; "recent activity" stays an honest empty state because
// there is no activity source yet.

import { relativeTime } from '../lib.js';
import {
  el, hero, emptyState, attentionRow, missionRow,
} from '../dom.js';
import { apiFetch } from '../api.js';
import { shortMoney, daysOverdue } from '../finance-lib.js';
import { projectRowsSection } from './projects.js';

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

function missionsPanel(missions, ok = true, navigate) {
  const panel = el('section', 'panel home-panel');
  const eyebrow = el('p', 'eyebrow');
  eyebrow.appendChild(document.createTextNode('Missions'));

  // The same three statuses the Missions screen calls "open", in the same
  // order the cards are read in: what is running, what is stalled, what is
  // waiting to be started.
  const active = missions.filter((m) => m.status === 'in_progress');
  const blocked = missions.filter((m) => m.status === 'blocked');
  const pending = missions.filter((m) => m.status === 'pending');
  const shown = [...active, ...blocked, ...pending];
  const link = el('a', null, `${shown.length} open →`);
  link.href = '/missions';
  link.addEventListener('click', (e) => { e.preventDefault(); navigate?.('/missions'); });
  eyebrow.appendChild(link);
  panel.appendChild(eyebrow);

  const scroll = el('div', 'home-scroll');
  if (!shown.length) {
    const empty = el('div');
    empty.style.cssText = 'padding:22px 4px;font-size:13.5px;line-height:1.55;opacity:.75';
    empty.textContent = ok
      ? 'No missions yet. Add one from the Missions tab, or accept a proposal when a reply comes in.'
      : 'Missions could not be loaded, so this panel is empty for the wrong reason. Reload the page.';
    scroll.appendChild(empty);
  } else {
    for (const mission of shown) scroll.appendChild(missionRow(mission));
  }
  panel.appendChild(scroll);
  return panel;
}

/** One of the four tiles beside the hero: a label, a figure, a line under it. */
function statTile({ label, value, small, sub, meter, onClick }) {
  const tile = el('button', 'hs-tile');
  tile.type = 'button';
  tile.appendChild(el('span', 'hs-k', label));
  const v = el('span', 'hs-v', value);
  if (small) v.appendChild(el('small', null, small));
  tile.appendChild(v);
  if (meter != null) {
    const m = el('span', 'hs-meter');
    const i = el('i');
    i.style.width = `${Math.round(Math.max(0, Math.min(1, meter)) * 100)}%`;
    m.appendChild(i);
    tile.appendChild(m);
  }
  if (sub) tile.appendChild(el('span', 'hs-s', sub));
  if (onClick) tile.addEventListener('click', onClick);
  return tile;
}

const monthOf = (value) => String(value ?? '').slice(0, 7);

function statsRow(store, home, navigate) {
  const { missions, overview, financeOverview } = home;
  const wrap = el('div', 'home-stats');

  const live = store.merged.filter((p) => p.state?.kind === 'up' || p.state?.kind === 'running').length;
  const down = store.merged.filter((p) => p.state?.kind === 'down' || p.state?.kind === 'failed').length;
  wrap.appendChild(statTile({
    label: 'Projects', value: String(store.merged.length), small: `${live} live`,
    sub: down ? `${down} down` : (store.status ? 'everything answering' : 'status not checked'),
    onClick: () => navigate('/projects'),
  }));

  const thisMonth = monthOf(new Date().toISOString());
  const doneThisMonth = missions.filter((m) => m.status === 'done' && monthOf(m.done_at) === thisMonth).length;
  const open = missions.filter((m) => ['in_progress', 'blocked', 'pending'].includes(m.status)).length;
  const proposed = missions.filter((m) => m.status === 'proposed').length;
  const target = doneThisMonth + open;
  wrap.appendChild(statTile({
    label: 'Missions', value: `${doneThisMonth} of ${target}`, small: 'done this month',
    meter: target ? doneThisMonth / target : 0,
    sub: proposed ? `${proposed} proposal${proposed === 1 ? '' : 's'} waiting` : `${open} open`,
    onClick: () => navigate('/missions'),
  }));

  const leads = overview?.leads;
  wrap.appendChild(statTile({
    label: 'Leads', value: home.overviewOk ? String(leads?.total ?? 0) : '—', small: home.overviewOk ? 'in the pipeline' : '',
    sub: home.overviewOk ? `${leads?.conversations ?? 0} conversations · ${leads?.won ?? 0} accepted` : 'could not be loaded',
    onClick: () => navigate('/leads'),
  }));

  const f = financeOverview;
  const owed = f?.outstanding_cents > 0;
  wrap.appendChild(statTile({
    label: 'Money',
    value: f ? shortMoney(owed ? f.outstanding_cents : (f.paid_this_year_cents || 0)) : '—',
    small: f ? (owed ? 'outstanding' : 'paid this year') : '',
    sub: f ? (f.not_yet_requested_cents > 0 ? `${shortMoney(f.not_yet_requested_cents)} not yet invoiced` : (owed ? `${shortMoney(f.paid_this_year_cents || 0)} paid this year` : 'nothing waiting')) : 'could not be loaded',
    onClick: () => navigate('/finance'),
  }));
  return wrap;
}

export async function renderHQ(ctx) {
  const { store } = ctx;
  const root = el('div', 'home');

  // Behind the password gate there is no email to read a name from; this
  // is a one-owner dashboard, so the owner's first name is the fallback.
  const name = firstNameFromEmail(store.email) || 'Andy';
  const home = await loadHome(store);
  const { missions, overview } = home;

  const top = el('div', 'home-top');
  top.appendChild(hero('Welcome back,', name, heroSub(store.status)));
  top.appendChild(statsRow(store, home, ctx.navigate));
  root.appendChild(top);

  const main = el('div', 'home-main');

  // The same project picture as the Projects tab: one click from home
  // reaches any live site, admin or local server.
  const projects = projectRowsSection(store.merged, ctx.navigate);
  projects.classList.add('home-panel', 'home-projects');
  const pbody = el('div', 'home-scroll');
  while (projects.children.length > 1) pbody.appendChild(projects.children[1]);
  projects.appendChild(pbody);
  main.appendChild(projects);

  main.appendChild(missionsPanel(missions, home.missionsOk, ctx.navigate));

  const col = el('div', 'home-col');
  const attention = attentionSection(store.merged, missions, ctx.navigate, overview.followups ?? [], home.overdue, home.failures);
  attention.classList.add('home-panel');
  const abody = el('div', 'home-scroll');
  while (attention.children.length > 1) abody.appendChild(attention.children[1]);
  attention.appendChild(abody);
  col.appendChild(attention);

  const activity = activitySection(overview.activity ?? []);
  activity.classList.add('home-panel');
  const vbody = el('div', 'home-scroll');
  while (activity.children.length > 1) vbody.appendChild(activity.children[1]);
  activity.appendChild(vbody);
  col.appendChild(activity);
  main.appendChild(col);

  root.appendChild(main);

  // The no-scroll contract needs the real distance to the top of the page,
  // which is only known once the header has laid out. Measured after mount
  // and again on resize; the CSS falls back to a sane number until then.
  const measure = () => {
    if (!root.isConnected) { window.removeEventListener('resize', measure); return; }
    const rect = root.getBoundingClientRect();
    const top = Math.round(rect.top + window.scrollY);
    // Whatever the page draws under the dashboard (the footer line and its
    // spacing) is measured too, so the contract holds to the last pixel.
    const below = Math.max(0, Math.round(document.documentElement.scrollHeight - (top + rect.height)));
    root.style.setProperty('--home-top', `${top}px`);
    root.style.setProperty('--home-below', `${below}px`);
  };
  window.addEventListener('resize', measure);
  requestAnimationFrame(measure);
  return root;
}
