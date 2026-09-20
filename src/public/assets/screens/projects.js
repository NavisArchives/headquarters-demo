import { apiFetch } from '../api.js';
import { input, button, send, notice } from '../forms.js';
// Projects — the registry, grouped, with real status pills; and the project
// detail screen at /p/<slug>.

import {
  groupOrder, relativeTime, isRunnable,
} from '../lib.js';
import {
  el, hero, emptyState, tag,
} from '../dom.js';

const TAG_CLASS_FOR_KIND = {
  up: 't-live',
  running: 't-run',
  starting: 't-warn',
  stopping: 't-warn',
  stopped: 't-idle',
  failed: 't-bad',
  down: 't-bad',
  none: 't-none',
  unknown: 't-idle',
};

function tagFor(state) {
  const cls = TAG_CLASS_FOR_KIND[state?.kind] || TAG_CLASS_FOR_KIND.unknown;
  return [cls, state?.label || 'Unknown'];
}

function plural(n, singular, pluralWord = `${singular}s`) {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

function projectsSub(projects) {
  const counts = { business: 0, client: 0, tool: 0 };
  for (const p of projects) if (counts[p.group] !== undefined) counts[p.group] += 1;
  return [
    plural(projects.length, 'project'),
    plural(counts.business, 'business', 'businesses'),
    plural(counts.client, 'client'),
    plural(counts.tool, 'tool'),
  ].join(' · ');
}

function metaLine(project) {
  const bits = [project.stack];
  if (project.state?.deployed) {
    bits.push(`deployed ${relativeTime(project.state.deployed)}`);
  } else if (project.local?.services?.length) {
    bits.push(project.local.services.map((s) => `${s.label.toLowerCase()} ${s.port}`).join(' · '));
  }
  return bits.filter(Boolean).join(' · ') || '—';
}

const LINK_LABELS = { live: 'Live site', admin: 'Admin', reference: 'Reference', repo: 'Repo' };

function linkLabel(key) {
  return LINK_LABELS[key] || (key.charAt(0).toUpperCase() + key.slice(1));
}

function linksRow(links) {
  const wrap = el('div', 'links');
  const entries = Object.entries(links || {});
  if (!entries.length) {
    wrap.appendChild(el('span', 'lk ghost', 'Nothing to open yet'));
    return wrap;
  }
  for (const [key, href] of entries) {
    const a = el('a', 'lk', linkLabel(key));
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    // The card itself is a big click target that navigates to the detail
    // screen; a real link inside it must not also trigger that navigation.
    a.addEventListener('click', (e) => e.stopPropagation());
    wrap.appendChild(a);
  }
  return wrap;
}

function projectCard(project, navigate) {
  const card = el('div', `pcard${project.state?.kind === 'none' ? ' empty' : ''}`);
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Open ${project.name}`);

  const top = el('div', 'top');
  top.appendChild(el('h3', null, project.name));
  top.appendChild(tag(tagFor(project.state)));
  card.appendChild(top);

  card.appendChild(el('p', null, project.description));
  card.appendChild(el('div', 'meta', metaLine(project)));
  card.appendChild(linksRow(project.links));

  const go = () => navigate(`/p/${project.slug}`);
  card.addEventListener('click', go);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
  });

  return card;
}

export function renderProjectsList(ctx) {
  const { store, navigate } = ctx;
  const fragment = document.createDocumentFragment();
  fragment.appendChild(hero('Every', 'project', projectsSub(store.projects)));

  for (const group of groupOrder()) {
    const inGroup = store.merged.filter((p) => p.group === group.key);
    if (!inGroup.length) continue;
    fragment.appendChild(el('h2', 'section', group.title));
    const grid = el('div', 'grid g-cards');
    for (const project of inGroup) grid.appendChild(projectCard(project, navigate));
    fragment.appendChild(grid);
  }

  return fragment;
}

function copyableCommand(service, project) {
  const cmd = `cd "${project.local.path}" && ${service.run.join(' ')}`;

  const block = el('div', 'service-block');
  const head = el('div', 'service-head');
  head.appendChild(el('h4', null, `${service.label} · localhost:${service.port}`));
  const copyBtn = el('button', 'btn quiet small', 'Copy');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      copyBtn.textContent = 'Copied';
    } catch {
      copyBtn.textContent = 'Select & copy manually';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1400);
  });
  head.appendChild(copyBtn);
  block.appendChild(head);

  block.appendChild(el('div', 'box mono', cmd));
  return block;
}

function fieldBlock(labelText, node) {
  const field = el('div', 'field');
  field.appendChild(el('p', 'label', labelText));
  field.appendChild(node);
  return field;
}

export async function renderProjectDetail(ctx, slug) {
  const { store, navigate } = ctx;
  const fragment = document.createDocumentFragment();

  const back = el('button', 'back-link', '← All projects');
  back.type = 'button';
  back.addEventListener('click', () => navigate('/projects'));
  fragment.appendChild(back);

  const project = store.merged.find((p) => p.slug === slug);
  if (!project) {
    const card = el('section', 'card');
    card.style.marginTop = '18px';
    card.appendChild(emptyState('No such project', `There is no project with the slug "${slug}" in the registry.`));
    fragment.appendChild(card);
    return fragment;
  }

  fragment.appendChild(hero(project.name, '', project.description));

  const grid = el('div', 'grid g-2');
  const left = el('div', 'grid');

  const statusCard = el('section', 'card');
  statusCard.appendChild(el('p', 'eyebrow', 'Status'));
  statusCard.appendChild(fieldBlock('State', tag(tagFor(project.state))));
  if (project.state?.detail) {
    statusCard.appendChild(fieldBlock('Detail', el('p', 'value', project.state.detail)));
  }
  if (store.status?.checkedAt) {
    statusCard.appendChild(fieldBlock('Checked', el('p', 'value', relativeTime(store.status.checkedAt))));
  }
  if (project.state?.deployed) {
    statusCard.appendChild(fieldBlock('Deployed', el('p', 'value', relativeTime(project.state.deployed))));
  }
  left.appendChild(statusCard);

  const linksCard = el('section', 'card');
  linksCard.appendChild(el('p', 'eyebrow', 'Links'));
  linksCard.appendChild(linksRow(project.links));
  left.appendChild(linksCard);

  grid.appendChild(left);

  const right = el('div', 'grid');

  if (project.local) {
    const localCard = el('section', 'card');
    const eyebrow = el('p', 'eyebrow');
    eyebrow.appendChild(document.createTextNode('Local'));
    if (isRunnable(project)) eyebrow.appendChild(el('span', 'tag t-idle', 'Runnable now'));
    localCard.appendChild(eyebrow);
    localCard.appendChild(el('p', null, `Run/Stop aren't wired up yet — copy the command below and run it yourself.`));
    for (const service of project.local.services) {
      localCard.appendChild(copyableCommand(service, project));
    }
    if (project.local.note) {
      localCard.appendChild(fieldBlock('Note', el('p', 'value', project.local.note)));
    }
    right.appendChild(localCard);
  }

  if (project.note) {
    const noteCard = el('section', 'card soft');
    noteCard.appendChild(el('p', 'eyebrow', 'Note'));
    noteCard.appendChild(el('p', null, project.note));
    right.appendChild(noteCard);
  }

  const [{ meta }, { missions }] = await Promise.all([
    apiFetch(`/api/projects/${slug}/meta`), apiFetch(`/api/missions?slug=${encodeURIComponent(slug)}`),
  ]);
  const notesCard = el('section', 'card');
  notesCard.append(el('h3', null, 'Project notes'));
  const notes = input('Notes', meta.notes, 'textarea');
  notesCard.append(notes.wrap, button('Save notes', async () => {
    await send(`/api/projects/${slug}/meta`, 'PUT', { notes: notes.control.value, pinned: meta.pinned });
    notice(notesCard, 'Saved');
  }, 'btn primary'));
  right.append(notesCard);
  const missionCard = el('section', 'card');
  missionCard.append(el('h3', null, 'Project missions'));
  for (const mission of missions) missionCard.append(el('p', null, `${mission.title} · ${mission.status.replaceAll('_', ' ')}`));
  if (!missions.length) missionCard.append(el('p', 'hint', 'No missions linked to this project yet.'));
  missionCard.append(button('Manage missions', () => navigate('/missions')));
  right.append(missionCard);
  grid.appendChild(right);
  fragment.appendChild(grid);

  return fragment;
}
