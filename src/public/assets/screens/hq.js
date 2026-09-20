// Headquarters — the zero-state landing screen. Real "needs attention" and
// "missions" data; "recent activity" stays an honest empty state because
// there is no activity source yet.

import { relativeTime } from '../lib.js';
import {
  el, hero, emptyState, attentionRow, missionRow,
} from '../dom.js';
import { apiFetch } from '../api.js';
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

function attentionSection(merged, missions, navigate, followups = []) {
  const section = el('section', 'card');
  section.appendChild(el('p', 'eyebrow', 'Needs attention'));

  const downProjects = merged.filter((p) => p.state?.kind === 'down' || p.state?.kind === 'failed');
  const blockedMissions = missions.filter((m) => m.status === 'blocked');

  if (!downProjects.length && !blockedMissions.length && !followups.length) {
    section.appendChild(emptyState(
      'Nothing needs you',
      'Anything down, any mission blocked, any overdue follow-up shows up here. Empty is the good state, not a broken one.',
    ));
    return section;
  }

  const rows = el('div', 'rows');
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

function missionsPanel(missions) {
  const panel = el('section', 'panel');
  panel.appendChild(el('p', 'eyebrow', 'Missions'));

  const active = missions.filter((m) => m.status === 'in_progress');
  const pending = missions.filter((m) => m.status === 'pending');
  const shown = [...active, ...pending];

  if (!shown.length) {
    const empty = el('div');
    empty.style.cssText = 'padding:22px 4px;font-size:13.5px;line-height:1.55;opacity:.75';
    empty.textContent = 'No missions yet. Add one from the Missions tab, or accept a proposal when a reply comes in.';
    panel.appendChild(empty);
  } else {
    for (const mission of shown) panel.appendChild(missionRow(mission));
  }
  return panel;
}

export async function renderHQ(ctx) {
  const { store } = ctx;
  const fragment = document.createDocumentFragment();

  const name = firstNameFromEmail(store.email);
  const heroNode = name
    ? hero('Welcome back,', name, heroSub(store.status))
    : hero('Welcome', 'back', heroSub(store.status));
  fragment.appendChild(heroNode);

  const [{ missions }, overview] = await Promise.all([apiFetch('/api/missions'), apiFetch('/api/overview')]);

  // The same project picture as the Projects tab, full width under the hero:
  // one click from home reaches any live site, admin or local server.
  fragment.appendChild(projectRowsSection(store.merged, ctx.navigate));

  const grid = el('div', 'grid g-2');
  const left = el('div', 'grid');
  left.appendChild(attentionSection(store.merged, missions, ctx.navigate, overview.followups));
  left.appendChild(activitySection(overview.activity));
  grid.appendChild(left);

  const right = el('div', 'grid');
  right.appendChild(missionsPanel(missions));
  const summary = el('section', 'card');
  summary.append(el('p', 'eyebrow', 'Leads'), el('h2', null, `${overview.leads?.total || 0} in the pipeline`), el('p', null, `${overview.leads?.conversations || 0} conversations · ${overview.leads?.won || 0} accepted`));
  right.append(summary);
  grid.appendChild(right);

  fragment.appendChild(grid);
  return fragment;
}
