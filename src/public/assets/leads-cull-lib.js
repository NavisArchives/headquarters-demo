// Quick personalization (« culling mode »), the pure part (Andy, 27 Oct).
//
// Andy opens each coded lead's site, looks, and dictates what is wrong with it
// in the MARKETING chat, naming the lead by its code (S3, B12, F7). LEADS writes
// the codes into the row's `extra.code` (letter = market: S Suisse romande,
// B Belgium, F France), once, never reused. Here they are read, sorted and
// filtered; the marks are the lead's own state, so a re-import never touches
// them:
//   ✓ noted    = stage « looked » (only from « new »: a lead already written
//                to never moves backwards)
//   ✕ skip     = stage « passed »
//   ★ priority = the star
// Exported for the screen and the test; no DOM here.

export const CODE_RE = /^([SBF])(\d+)$/;

export const MARKETS = [
  { v: 'S', label: 'Suisse romande' },
  { v: 'B', label: 'Belgium' },
  { v: 'F', label: 'France' },
];

export const MARK_FILTERS = [
  { v: 'all', label: 'All' },
  { v: 'todo', label: 'To do' },
  { v: 'noted', label: '✓ Noted' },
  { v: 'skip', label: '✕ Skip' },
  { v: 'priority', label: '★ Priority' },
];

/** `{ letter, n, code }` for a lead with a valid code, else null. */
export function codeOf(lead) {
  const raw = String(lead?.extra?.code ?? '').trim().toUpperCase();
  const m = CODE_RE.exec(raw);
  return m ? { letter: m[1], n: Number(m[2]), code: raw } : null;
}

const LETTER_ORDER = { S: 0, B: 1, F: 2 };

/** Coded leads only, in market order (S, B, F) then by number: S2 before S10. */
export function codedLeads(leads = []) {
  return leads
    .map((lead) => ({ lead, c: codeOf(lead) }))
    .filter((x) => x.c)
    .sort((a, b) => LETTER_ORDER[a.c.letter] - LETTER_ORDER[b.c.letter] || a.c.n - b.c.n)
    .map((x) => x.lead);
}

/** What Andy has marked on a lead (several may be true; ★ combines with the others). */
export function marksOf(lead) {
  return {
    noted: lead.stage === 'looked',
    skip: lead.stage === 'passed',
    priority: Boolean(lead.starred),
    // A lead already written to (sent, replied, talks, won…) keeps its stage:
    // only ★ can still be toggled on it.
    locked: !['new', 'looked', 'passed'].includes(lead.stage || 'new'),
  };
}

/**
 * The state patch that toggles `mark` on `lead`, or null when the toggle is
 * not allowed (a lead past the culling stages can only be starred).
 */
export function togglePatch(lead, mark) {
  const m = marksOf(lead);
  if (mark === 'priority') return { starred: !m.priority };
  if (m.locked) return null;
  if (mark === 'noted') return { stage: m.noted ? 'new' : 'looked' };
  if (mark === 'skip') return { stage: m.skip ? 'new' : 'passed' };
  return null;
}

/** Filter by market letter ('all' or S/B/F) and by mark filter. */
export function cullView(leads, { market = 'all', mark = 'all' } = {}) {
  return codedLeads(leads).filter((lead) => {
    const c = codeOf(lead);
    if (market !== 'all' && c.letter !== market) return false;
    const m = marksOf(lead);
    if (mark === 'todo') return !m.noted && !m.skip && !m.locked;
    if (mark === 'noted') return m.noted;
    if (mark === 'skip') return m.skip;
    if (mark === 'priority') return m.priority;
    return true;
  });
}

/** « 12 / 80 noted » for the current market, and the per-market counts. */
export function cullCounts(leads, market = 'all') {
  const all = codedLeads(leads);
  const inMarket = market === 'all' ? all : all.filter((l) => codeOf(l).letter === market);
  const byMarket = Object.fromEntries(MARKETS.map((x) => [x.v, all.filter((l) => codeOf(l).letter === x.v).length]));
  return {
    total: inMarket.length,
    noted: inMarket.filter((l) => marksOf(l).noted).length,
    skipped: inMarket.filter((l) => marksOf(l).skip).length,
    priority: inMarket.filter((l) => marksOf(l).priority).length,
    byMarket,
    all: all.length,
  };
}
