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

function missionsPanel(missions, ok = true) {
  const panel = el('section', 'panel');
  panel.appendChild(el('p', 'eyebrow', 'Missions'));

  // The same three statuses the Missions screen calls "open", in the same
  // order the cards are read in: what is running, what is stalled, what is
  // waiting to be started.
  const active = missions.filter((m) => m.status === 'in_progress');
  const blocked = missions.filter((m) => m.status === 'blocked');
  const pending = missions.filter((m) => m.status === 'pending');
  const shown = [...active, ...blocked, ...pending];

  if (!shown.length) {
    const empty = el('div');
    empty.style.cssText = 'padding:22px 4px;font-size:13.5px;line-height:1.55;opacity:.75';
    empty.textContent = ok
      ? 'No missions yet. Add one from the Missions tab, or accept a proposal when a reply comes in.'
      : 'Missions could not be loaded, so this panel is empty for the wrong reason. Reload the page.';
    panel.appendChild(empty);
  } else {
    for (const mission of shown) panel.appendChild(missionRow(mission));
  }
  return panel;
}

/** The money worth a line on the home screen, and only what is true today:
 *  what is owed now, what came in this year, and what is still waiting to be
 *  invoiced (part 2 — money, not a debt). */
function financeLines(overview) {
  if (!overview) return [];
  const lines = [];
  if (overview.outstanding_cents > 0) lines.push(`${shortMoney(overview.outstanding_cents)} outstanding`);
  if (overview.not_yet_requested_cents > 0) lines.push(`${shortMoney(overview.not_yet_requested_cents)} not yet invoiced`);
  if (overview.paid_this_year_cents > 0) lines.push(`${shortMoney(overview.paid_this_year_cents)} paid this year`);
  return lines;
}

export async function renderHQ(ctx) {
  const { store } = ctx;
  const fragment = document.createDocumentFragment();

  // Behind the password gate there is no email to read a name from; this
  // is a one-owner dashboard, so the owner's first name is the fallback.
  const name = firstNameFromEmail(store.email) || 'Andy';
  const heroNode = hero('Welcome back,', name, heroSub(store.status));
  fragment.appendChild(heroNode);

  const home = await loadHome(store);
  const { missions, overview } = home;

  // One outer grid holds every stacked row below the hero — the projects
  // card, then the two-column row of "Needs attention"/"Missions" — so the
  // dashboard's one `--gap` rhythm sits between them instead of the two
  // sections butting (or, once anything inside either one overflows its
  // box, overlapping) with zero space in between.
  const outer = el('div', 'grid');

  // The same project picture as the Projects tab, full width under the hero:
  // one click from home reaches any live site, admin or local server.
  outer.appendChild(projectRowsSection(store.merged, ctx.navigate));

  const grid = el('div', 'grid g-2');
  const left = el('div', 'grid');
  left.appendChild(attentionSection(store.merged, missions, ctx.navigate, overview.followups ?? [], home.overdue, home.failures));
  left.appendChild(activitySection(overview.activity ?? []));
  grid.appendChild(left);

  const right = el('div', 'grid');
  right.appendChild(missionsPanel(missions, home.missionsOk));
  const summary = el('section', 'card');
  const moneyLines = financeLines(home.financeOverview);
  summary.append(el('p', 'eyebrow', moneyLines.length ? 'Leads & money' : 'Leads'));
  if (home.overviewOk) {
    summary.append(
      el('h2', null, `${overview.leads?.total || 0} in the pipeline`),
      el('p', null, `${overview.leads?.conversations || 0} conversations · ${overview.leads?.won || 0} accepted`),
    );
  } else {
    // No figure at all beats a confident zero.
    summary.append(el('p', 'hint', 'Lead figures could not be loaded.'));
  }
  for (const line of moneyLines) summary.append(el('p', 'money-line', line));
  right.append(summary);
  grid.appendChild(right);

  outer.appendChild(grid);
  fragment.appendChild(outer);
  return fragment;
}
