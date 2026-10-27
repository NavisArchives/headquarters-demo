// Quick personalization: the culling view over the Leads screen (Andy, 27 Oct).
//
// One line per coded lead (S1…, B1…, F1…): the code, big enough to read
// aloud; the name, town and sector; one « Open site » button; and the three
// marks. Andy opens a site, looks, and says « S3: … » in the MARKETING chat;
// MARKETING writes the email from his words. Nothing is written here except
// the marks, which are the lead's own state (see leads-cull-lib.js).
//
// Keys: ↑/↓ or j/k move · Enter or o opens the site · 1 ✓ noted · 2 ✕ skip ·
// 3 ★ priority · Esc closes. Only the list scrolls; feedback is a toast.

import { el } from '../dom.js';
import { apiFetch, ApiError } from '../api.js';
import { toast } from '../leads-ui.js';
import { normalizeLead } from '../leads-lib.js';
import {
  MARKETS, MARK_FILTERS, codeOf, marksOf, togglePatch, cullView, cullCounts,
} from '../leads-cull-lib.js';

const VIEW_KEY = 'hq.leads.cull';

export function ensureCullCss() {
  if (typeof document === 'undefined' || document.getElementById('cull-css')) return;
  const link = document.createElement('link');
  link.id = 'cull-css';
  link.rel = 'stylesheet';
  link.href = '/assets/cull.css';
  document.head.appendChild(link);
}

function recallView() {
  try { return { market: 'all', mark: 'todo', ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return { market: 'all', mark: 'todo' }; }
}
function rememberView(view) {
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch { /* not remembered */ }
}

const MARK_BUTTONS = [
  { mark: 'noted', key: '1', glyph: '✓', label: 'Noted' },
  { mark: 'skip', key: '2', glyph: '✕', label: 'Skip' },
  { mark: 'priority', key: '3', glyph: '★', label: 'Priority' },
];

/**
 * Opens the culling view. `leads` is the Leads screen's own (normalised)
 * array; a changed lead is written back into it and `onChanged(lead)` is
 * called, so the screen underneath stays true.
 */
let current = null;

/** Closes the culling view if it is open (the Leads screen calls this on leave). */
export function closeCulling() { current?.close(); }

export function openCulling(leads, { onChanged } = {}) {
  ensureCullCss();
  closeCulling();
  const view = recallView();
  let rows = [];
  let at = 0;

  const root = el('div', 'cull');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Quick personalization');

  const head = el('div', 'cull-head');
  const titleBox = el('div', 'cull-title');
  titleBox.append(el('h2', null, 'Quick personalization'), el('p', 'cull-sub', 'Open a site, look, then say its code and what you see in the MARKETING chat.'));
  const counter = el('p', 'cull-counter');
  const close = el('button', 'chip-btn', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => shut());
  const headEnd = el('div', 'cull-head-end');
  headEnd.append(counter, close);
  head.append(titleBox, headEnd);

  const filters = el('div', 'cull-filters');
  const marketRow = el('div', 'cull-seg');
  marketRow.setAttribute('aria-label', 'Market');
  const markRow = el('div', 'cull-seg');
  markRow.setAttribute('aria-label', 'Mark');
  filters.append(marketRow, markRow);

  const list = el('div', 'cull-list');
  list.setAttribute('role', 'listbox');
  const keys = el('p', 'cull-keys', '↑ ↓ move · Enter open site · 1 ✓ noted · 2 ✕ skip · 3 ★ priority · Esc close');

  root.append(head, filters, list, keys);
  document.body.appendChild(root);
  // The page behind must not scroll while the layer is up (phones especially).
  const html = document.documentElement;
  const before = [html.style.overflow, document.body.style.overflow];
  html.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';

  function segButton(label, on, pick) {
    const b = el('button', `cull-chip${on ? ' is-on' : ''}`, label);
    b.type = 'button';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.addEventListener('click', pick);
    return b;
  }

  function paintFilters() {
    const counts = cullCounts(leads, 'all');
    marketRow.replaceChildren(
      segButton(`All · ${counts.all}`, view.market === 'all', () => setView({ market: 'all' })),
      ...MARKETS.map((m) => segButton(`${m.v} · ${m.label} · ${counts.byMarket[m.v]}`, view.market === m.v, () => setView({ market: m.v }))),
    );
    markRow.replaceChildren(...MARK_FILTERS.map((f) => segButton(f.label, view.mark === f.v, () => setView({ mark: f.v }))));
    const c = cullCounts(leads, view.market);
    counter.textContent = `${c.noted} / ${c.total} noted · ${c.skipped} skipped · ${c.priority} ★`;
  }

  function setView(next) {
    Object.assign(view, next);
    rememberView(view);
    at = 0;
    paint();
  }

  function rowFor(lead, i) {
    const c = codeOf(lead);
    const m = marksOf(lead);
    const row = el('div', `cull-row${i === at ? ' is-at' : ''}${m.skip ? ' is-skip' : ''}`);
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', i === at ? 'true' : 'false');
    row.addEventListener('click', (e) => { if (!e.target.closest('button')) { at = i; paintRows(); } });

    row.append(el('b', 'cull-code', c.code));
    const who = el('div', 'cull-who');
    who.append(el('b', null, lead.name || lead.business));
    who.append(el('small', null, [lead.city, lead.subcategory || lead.category].filter(Boolean).join(' · ') || '—'));
    row.append(who);

    const open = el('button', 'btn cull-open', 'Open site');
    open.type = 'button';
    open.disabled = !lead.website;
    open.addEventListener('click', () => { at = i; openSite(); });
    row.append(open);

    const marks = el('div', 'cull-marks');
    for (const b of MARK_BUTTONS) {
      const on = m[b.mark];
      const btn = el('button', `cull-mark${on ? ' is-on' : ''}`, b.glyph);
      btn.type = 'button';
      btn.title = `${b.label} (${b.key})`;
      btn.setAttribute('aria-label', b.label);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.disabled = b.mark !== 'priority' && m.locked;
      btn.addEventListener('click', () => { at = i; toggle(b.mark); });
      marks.append(btn);
    }
    row.append(marks);
    return row;
  }

  function paintRows() {
    list.replaceChildren(...rows.map(rowFor));
    if (!rows.length) {
      list.append(el('p', 'cull-empty', cullCounts(leads, 'all').all
        ? 'Nothing in this view. Try another market or mark.'
        : 'No coded leads yet. LEADS adds the codes (S1…, B1…, F1…) to each list.'));
    }
    list.children[at]?.scrollIntoView?.({ block: 'nearest' });
  }

  function paint() {
    rows = cullView(leads, view);
    if (at >= rows.length) at = Math.max(rows.length - 1, 0);
    paintFilters();
    paintRows();
  }

  function openSite() {
    const lead = rows[at];
    if (!lead?.website) { toast('No site on this lead'); return; }
    window.open(lead.website, '_blank', 'noopener');
  }

  let busy = false;
  async function toggle(mark) {
    const lead = rows[at];
    if (!lead || busy) return;
    const patch = togglePatch(lead, mark);
    if (!patch) { toast(`${codeOf(lead).code} is already ${lead.stage}: only ★ can change`); return; }
    busy = true;
    try {
      const body = await apiFetch(`/api/leads/${lead.uid}/state`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const fresh = body?.lead ? normalizeLead({ ...lead, ...body.lead, payload: lead.payload }) : lead;
      // The list's own copy keeps its facts (payload, extra); only state changes.
      const updated = { ...lead, stage: fresh.stage, starred: fresh.starred };
      const idx = leads.indexOf(lead);
      if (idx >= 0) leads[idx] = updated;
      onChanged?.(updated);
      const on = marksOf(updated)[mark];
      toast(`${codeOf(updated).code} · ${MARK_BUTTONS.find((b) => b.mark === mark).label}${on ? '' : ' removed'}`);
      // A noted or skipped lead leaves the « To do » view; stay on the same place.
      paint();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Could not save the mark');
    } finally {
      busy = false;
    }
  }

  function onKey(e) {
    if (!root.isConnected) { shut(); return; }
    if (e.target.closest?.('input, textarea, select')) return;
    const k = e.key;
    if (k === 'Escape') { shut(); return; }
    if (k === 'ArrowDown' || k === 'j') { e.preventDefault(); at = Math.min(at + 1, rows.length - 1); paintRows(); return; }
    if (k === 'ArrowUp' || k === 'k') { e.preventDefault(); at = Math.max(at - 1, 0); paintRows(); return; }
    if (k === 'Enter' || k === 'o') { e.preventDefault(); openSite(); return; }
    const b = MARK_BUTTONS.find((x) => x.key === k);
    if (b) { e.preventDefault(); toggle(b.mark); }
  }
  document.addEventListener('keydown', onKey);

  function shut() {
    document.removeEventListener('keydown', onKey);
    root.remove();
    [html.style.overflow, document.body.style.overflow] = before;
    if (current?.close === shut) current = null;
  }

  paint();
  current = { close: shut };
  return current;
}
