// Missions — every mission, grouped by status, with inline create/advance/
// block/reopen/delete. No modal: every interaction happens in place.

import { el, hero, emptyState } from '../dom.js';
import { apiFetch, ApiError } from '../api.js';
import { reviewCard, fetchReviews, scanReplies, ensureRepliesCss } from '../replies-ui.js';

const STATUS_GROUPS = [
  { key: 'in_progress', title: 'In progress' },
  { key: 'pending', title: 'Pending' },
  { key: 'blocked', title: 'Blocked' },
  { key: 'done', title: 'Done' },
];

const NEXT_STATUS = { pending: 'in_progress', in_progress: 'done', done: 'pending' };
const TICK_CLASS = { done: 'done', in_progress: 'doing', blocked: 'blocked' };

function errorMessage(error) {
  return error instanceof ApiError ? error.message : 'something went wrong';
}

function newMissionForm(refresh, close) {
  const wrap = el('div', 'inline-form');
  const input = el('input', 'text-input');
  input.type = 'text';
  input.placeholder = 'Mission title…';
  input.setAttribute('aria-label', 'New mission title');

  const errLine = el('p', 'err-line');
  errLine.hidden = true;

  async function submit() {
    const title = input.value.trim();
    if (!title) {
      errLine.textContent = 'title is required';
      errLine.hidden = false;
      return;
    }
    input.disabled = true;
    try {
      await apiFetch('/api/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      close();
      await refresh();
    } catch (error) {
      input.disabled = false;
      errLine.textContent = errorMessage(error);
      errLine.hidden = false;
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
  });

  wrap.appendChild(input);
  wrap.appendChild(errLine);
  queueMicrotask(() => input.focus());
  return wrap;
}

function blockForm(mission, refresh, closeMenu) {
  const wrap = el('div', 'inline-form');
  wrap.style.flexDirection = 'column';
  wrap.style.alignItems = 'stretch';

  const input = el('input', 'text-input');
  input.type = 'text';
  input.placeholder = 'What blocks it?';
  input.value = mission.blocked_on || '';
  input.setAttribute('aria-label', 'What blocks this mission');

  const errLine = el('p', 'err-line');
  errLine.hidden = true;

  const buttonsRow = el('div', 'inline-form');
  const saveBtn = el('button', 'btn primary small', 'Block');
  saveBtn.type = 'button';
  const cancelBtn = el('button', 'btn quiet small', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeMenu);
  buttonsRow.appendChild(saveBtn);
  buttonsRow.appendChild(cancelBtn);

  async function submit() {
    const reason = input.value.trim();
    if (!reason) {
      errLine.textContent = 'a blocked mission must say what blocks it';
      errLine.hidden = false;
      return;
    }
    saveBtn.disabled = true;
    try {
      await apiFetch(`/api/missions/${mission.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'blocked', blocked_on: reason }),
      });
      closeMenu();
      await refresh();
    } catch (error) {
      saveBtn.disabled = false;
      errLine.textContent = errorMessage(error);
      errLine.hidden = false;
    }
  }

  saveBtn.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });

  wrap.appendChild(input);
  wrap.appendChild(errLine);
  wrap.appendChild(buttonsRow);
  queueMicrotask(() => input.focus());
  return wrap;
}

function deleteConfirm(mission, refresh, closeMenu) {
  const wrap = el('div');
  wrap.style.display = 'grid';
  wrap.style.gap = '6px';
  wrap.appendChild(el('p', null, 'Delete this mission? This cannot be undone.'));

  const errLine = el('p', 'err-line');
  errLine.hidden = true;

  const row = el('div', 'inline-form');
  const confirmBtn = el('button', 'btn primary small', 'Delete');
  confirmBtn.type = 'button';
  const cancelBtn = el('button', 'btn quiet small', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeMenu);
  row.appendChild(confirmBtn);
  row.appendChild(cancelBtn);

  confirmBtn.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    try {
      await apiFetch(`/api/missions/${mission.id}`, { method: 'DELETE' });
      closeMenu();
      await refresh();
    } catch (error) {
      confirmBtn.disabled = false;
      errLine.textContent = errorMessage(error);
      errLine.hidden = false;
    }
  });

  wrap.appendChild(row);
  wrap.appendChild(errLine);
  return wrap;
}

function actionsMenu(mission, refresh, closeMenu) {
  const menu = el('div', 'menu');
  const errLine = el('p', 'err-line');
  errLine.hidden = true;

  if (mission.status !== 'blocked') {
    const blockBtn = el('button', null, 'Block…');
    blockBtn.type = 'button';
    blockBtn.addEventListener('click', () => menu.replaceChildren(blockForm(mission, refresh, closeMenu)));
    menu.appendChild(blockBtn);
  }

  if (mission.status === 'blocked' || mission.status === 'done') {
    const reopenBtn = el('button', null, 'Reopen');
    reopenBtn.type = 'button';
    reopenBtn.addEventListener('click', async () => {
      reopenBtn.disabled = true;
      try {
        await apiFetch(`/api/missions/${mission.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'pending' }),
        });
        closeMenu();
        await refresh();
      } catch (error) {
        reopenBtn.disabled = false;
        errLine.textContent = errorMessage(error);
        errLine.hidden = false;
      }
    });
    menu.appendChild(reopenBtn);
  }

  const deleteBtn = el('button', 'danger', 'Delete');
  deleteBtn.type = 'button';
  deleteBtn.addEventListener('click', () => menu.replaceChildren(deleteConfirm(mission, refresh, closeMenu)));
  menu.appendChild(deleteBtn);

  menu.appendChild(errLine);
  return menu;
}

let closeOpenMenu = null;

function missionRow(mission, refresh) {
  const wrap = el('div', `mission${mission.status === 'done' ? ' is-done' : ''}`);

  const errLine = el('p', 'err-line');
  errLine.hidden = true;

  const blocked = mission.status === 'blocked';
  const tick = el('button', `tick${TICK_CLASS[mission.status] ? ` ${TICK_CLASS[mission.status]}` : ''}`);
  tick.type = 'button';
  tick.textContent = mission.status === 'done' ? '✓' : '';
  tick.disabled = blocked;
  tick.setAttribute('aria-label', blocked ? 'Blocked — use the menu to reopen it' : 'Advance this mission');
  tick.addEventListener('click', async () => {
    const next = NEXT_STATUS[mission.status];
    if (!next) return;
    tick.disabled = true;
    try {
      await apiFetch(`/api/missions/${mission.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next }),
      });
      await refresh();
    } catch (error) {
      tick.disabled = blocked;
      errLine.textContent = errorMessage(error);
      errLine.hidden = false;
    }
  });
  wrap.appendChild(tick);

  const body = el('div', 'body');
  body.appendChild(document.createTextNode(mission.title));
  const subtitle = blocked && mission.blocked_on ? `Blocked: ${mission.blocked_on}` : (mission.detail || '');
  if (subtitle) body.appendChild(el('small', null, subtitle));
  body.appendChild(errLine);
  wrap.appendChild(body);

  const actions = el('div', 'mission-actions');
  const menuBtn = el('button', 'icon-btn', '⋯');
  menuBtn.type = 'button';
  menuBtn.setAttribute('aria-label', `Actions for "${mission.title}"`);
  const menuHost = el('div');
  menuBtn.addEventListener('click', () => {
    if (menuHost.firstChild) { menuHost.replaceChildren(); closeOpenMenu = null; return; }
    if (closeOpenMenu) closeOpenMenu();
    const close = () => menuHost.replaceChildren();
    menuHost.appendChild(actionsMenu(mission, refresh, close));
    closeOpenMenu = close;
  });
  actions.appendChild(menuBtn);
  actions.appendChild(menuHost);
  wrap.appendChild(actions);

  return wrap;
}

function missionsPanel(missions, loadError, refresh) {
  const panel = el('section', 'panel');
  const eyebrow = el('p', 'eyebrow');
  eyebrow.appendChild(document.createTextNode('All missions'));

  const addHost = el('div');
  const addBtn = el('button', 'btn primary small', 'New mission');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => {
    if (addHost.firstChild) return;
    addHost.appendChild(newMissionForm(refresh, () => addHost.replaceChildren()));
  });
  eyebrow.appendChild(addBtn);
  panel.appendChild(eyebrow);
  panel.appendChild(addHost);

  if (loadError) {
    panel.appendChild(el('p', 'err-line', errorMessage(loadError)));
    return panel;
  }

  if (!missions.length) {
    const empty = el('div');
    empty.style.cssText = 'padding:26px 4px;font-size:13.5px;line-height:1.6;opacity:.75';
    empty.textContent = 'No missions yet. A mission needs only a title — everything else is optional. '
      + 'One that is blocked has to say what blocks it.';
    panel.appendChild(empty);
    return panel;
  }

  for (const group of STATUS_GROUPS) {
    const inGroup = missions.filter((m) => m.status === group.key);
    if (!inGroup.length) continue;
    const groupLabel = el('p', 'eyebrow', group.title);
    groupLabel.style.marginTop = '18px';
    panel.appendChild(groupLabel);
    for (const mission of inGroup) panel.appendChild(missionRow(mission, refresh));
  }

  return panel;
}

export async function renderMissions() {
  const fragment = document.createDocumentFragment();
  fragment.appendChild(hero('What needs', 'doing', 'Missions live here, linked to a project where it makes sense'));

  const grid = el('div', 'grid g-2');
  const col = el('div', 'grid');
  const panelHost = el('div');
  col.appendChild(panelHost);
  grid.appendChild(col);

  const side = el('div', 'grid');
  const proposalHost = el('div');
  side.appendChild(proposalHost);
  grid.appendChild(side);

  fragment.appendChild(grid);

  /**
   * "Proposed from a reply". Each card is one reply: who it was from, how it
   * was read, what they asked, their own words on expand, and the proposals
   * with Accept / Decline. Nothing here has happened yet.
   */
  async function proposalsCard() {
    ensureRepliesCss();
    const card = el('section', 'card');
    const eyebrow = el('p', 'eyebrow');
    eyebrow.appendChild(document.createTextNode('Proposed from a reply'));

    const note = el('p', 'rp-note');
    const scanBtn = el('button', 'btn quiet small', 'Scan replies');
    scanBtn.type = 'button';
    eyebrow.appendChild(scanBtn);
    card.appendChild(eyebrow);

    const { reviews, canRead, error } = await fetchReviews('open');

    if (!canRead) {
      scanBtn.disabled = true;
      scanBtn.title = 'Reading replies needs an API key';
      note.textContent = 'needs an API key';
    } else {
      scanBtn.addEventListener('click', async () => {
        scanBtn.disabled = true;
        note.textContent = 'Reading your replies…';
        note.hidden = false;
        const result = await scanReplies();
        note.className = result.ok ? 'rp-note' : 'rp-note rp-err';
        note.textContent = result.note;
        scanBtn.disabled = false;
        if (result.ok) await refresh();
      });
    }
    note.hidden = !note.textContent;
    card.appendChild(note);

    if (error) {
      card.appendChild(el('p', 'rp-note rp-err', error));
      return card;
    }

    if (!reviews.length) {
      card.appendChild(emptyState(
        'Nothing proposed',
        'When a reply arrives it gets read and turned into a suggested mission here, with the original message attached.',
      ));
    } else {
      for (const review of reviews) card.appendChild(reviewCard(review, refresh));
    }

    card.appendChild(el(
      'p',
      'hint',
      'A proposal is never a mission until you accept it. It is read from an email, and an email is data — '
        + 'nothing it says is ever acted on by itself.',
    ));
    return card;
  }

  async function refresh() {
    closeOpenMenu = null;
    let missions = [];
    let loadError = null;
    try {
      const body = await apiFetch('/api/missions');
      missions = body?.missions ?? [];
    } catch (error) {
      loadError = error;
    }
    // A proposal is not a mission, so it is not in the list. It lives in its
    // own tray until it is accepted, and then it simply appears under Pending.
    panelHost.replaceChildren(missionsPanel(missions.filter((m) => m.status !== 'proposed'), loadError, refresh));
    proposalHost.replaceChildren(await proposalsCard());
  }

  await refresh();
  return fragment;
}
