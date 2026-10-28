// Quick personalization (« culling mode »), the pure part (Andy, 27 Oct).
//
// Andy opens each coded lead's site, looks, and dictates what is wrong with it
// in the LEADS chat, naming the lead by its code (S3, B12, F7). LEADS writes
// the codes into the row's `extra.code` (letter = market: S Suisse romande,
// B Belgium, F France), once, never reused. Here they are read, sorted and
// filtered; the marks are the lead's own state, so a re-import never touches
// them:
//   ✓ noted    = stage « looked » (only from « new »: a lead already written
//                to never moves backwards)
//   ✕ skip     = stage « passed »
//   ★ priority = the star
//
// P is different (Andy, 28 Oct): his personal Travel stays list, never outreach.
// It is its own tab, never part of « All », and its decisions are his own next
// step, not marks for an email someone else writes. Nothing is ever sent from
// HQ for it; « Email myself » only prepares a text he sends from his Gmail.
//   ✉ email myself = stage « shortlist »
//   ✎ fill their form (or the portal) = stage « looked »
//   ✕ skip = stage « passed »
// Exported for the screen and the test; no DOM here.

export const CODE_RE = /^([SBFP])(\d+)$/;

export const MARKETS = [
  { v: 'S', label: 'Suisse romande' },
  { v: 'B', label: 'Belgium' },
  { v: 'F', label: 'France' },
  { v: 'P', label: 'Travel stays', personal: true },
];

/** Letters that are Andy's own lists: shown on their own tab, never in « All ». */
export const PERSONAL = new Set(MARKETS.filter((m) => m.personal).map((m) => m.v));
export const isPersonal = (letter) => PERSONAL.has(letter);

export const TRAVEL_FILTERS = [
  { v: 'all', label: 'All' },
  { v: 'todo', label: 'To do' },
  { v: 'email', label: '✉ Email myself' },
  { v: 'form', label: '✎ Their form' },
  { v: 'skip', label: '✕ Skip' },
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

const LETTER_ORDER = { S: 0, B: 1, F: 2, P: 3 };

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
  const stage = lead.stage || 'new';
  if (isPersonal(codeOf(lead)?.letter)) {
    return {
      email: stage === 'shortlist',
      form: stage === 'looked',
      skip: stage === 'passed',
      // Once he has actually written (sent, replied…), the decision is history.
      locked: !['new', 'shortlist', 'looked', 'passed'].includes(stage),
    };
  }
  return {
    noted: stage === 'looked',
    skip: stage === 'passed',
    priority: Boolean(lead.starred),
    // A lead already written to (sent, replied, talks, won…) keeps its stage:
    // only ★ can still be toggled on it.
    locked: !['new', 'looked', 'passed'].includes(stage),
  };
}

const DECISION_STAGE = { email: 'shortlist', form: 'looked', skip: 'passed' };

/**
 * The state patch that toggles `mark` on `lead`, or null when the toggle is
 * not allowed (a lead past the culling stages can only be starred).
 */
export function togglePatch(lead, mark) {
  const m = marksOf(lead);
  if (isPersonal(codeOf(lead)?.letter)) {
    if (m.locked || !DECISION_STAGE[mark]) return null;
    // One decision at a time: picking one replaces the other; picking it again clears it.
    return { stage: m[mark] ? 'new' : DECISION_STAGE[mark] };
  }
  if (mark === 'priority') return { starred: !m.priority };
  if (m.locked) return null;
  if (mark === 'noted') return { stage: m.noted ? 'new' : 'looked' };
  if (mark === 'skip') return { stage: m.skip ? 'new' : 'passed' };
  return null;
}

/** Filter by market letter ('all' = every outreach market, never a personal
 *  one; or a letter) and by mark filter. */
export function cullView(leads, { market = 'all', mark = 'all' } = {}) {
  return codedLeads(leads).filter((lead) => {
    const c = codeOf(lead);
    if (market === 'all' ? isPersonal(c.letter) : c.letter !== market) return false;
    const m = marksOf(lead);
    if (mark === 'todo') return !m.noted && !m.email && !m.form && !m.skip && !m.locked;
    if (mark === 'email') return Boolean(m.email);
    if (mark === 'form') return Boolean(m.form);
    if (mark === 'noted') return m.noted;
    if (mark === 'skip') return m.skip;
    if (mark === 'priority') return m.priority;
    return true;
  });
}

/** « 12 / 80 noted » for the current market, and the per-market counts. */
export function cullCounts(leads, market = 'all') {
  const coded = codedLeads(leads);
  const all = coded.filter((l) => !isPersonal(codeOf(l).letter));
  const inMarket = market === 'all' ? all : coded.filter((l) => codeOf(l).letter === market);
  const byMarket = Object.fromEntries(MARKETS.map((x) => [x.v, coded.filter((l) => codeOf(l).letter === x.v).length]));
  return {
    total: inMarket.length,
    noted: inMarket.filter((l) => marksOf(l).noted).length,
    skipped: inMarket.filter((l) => marksOf(l).skip).length,
    priority: inMarket.filter((l) => marksOf(l).priority).length,
    email: inMarket.filter((l) => marksOf(l).email).length,
    form: inMarket.filter((l) => marksOf(l).form).length,
    decided: inMarket.filter((l) => { const m = marksOf(l); return m.email || m.form || m.skip; }).length,
    byMarket,
    all: all.length,
  };
}

/* ------------------------------------------------- Travel stays (P) --- */

/** What the place offers, in one short line, from the list's own research. */
export function offerOf(lead, max = 140) {
  const research = String(lead.research ?? '');
  const m = /Offers:\s*([^·]+)/i.exec(research);
  const text = (m ? m[1] : (lead.evidence || research || '')).replace(/\s+/g, ' ').trim().replace(/[;,.\s]+$/, '');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const PORTALS = [[/workaway\./i, 'Workaway'], [/worldpackers\./i, 'Worldpackers'], [/volunteerworld\./i, 'Volunteer World'], [/helpx\./i, 'HelpX']];

/** How to apply: `{ kind: 'email' | 'portal' | 'site', label, address?, url? }`. */
export function applyHow(lead) {
  const email = String(lead.email || '').trim();
  if (email) return { kind: 'email', label: `Email: ${email}`, address: email };
  const url = String(lead.contact || lead.website || '').trim();
  const portal = PORTALS.find(([re]) => re.test(url));
  if (portal) return { kind: 'portal', label: `Apply on ${portal[1]}`, url };
  return { kind: 'site', label: url ? 'Contact form on their site' : 'No contact yet', url: url || null };
}

/** The ready-to-copy message for one place, in English or Spanish. Andy sends
 *  it himself from his own Gmail or the portal; HQ never sends it. */
export function travelMessage(lead, lang = 'en') {
  const place = String(lead.name || '').split(' — ')[0].trim() || 'your place';
  if (lang === 'es') {
    return [
      'Hola,',
      '',
      `Soy Andy, profesor de yoga (200 h Vinyasa y 300 h Shivayog) y fotógrafo y cineasta, de Bélgica. Estaré de viaje en Perú a partir de noviembre y vi vuestra propuesta (${place}). Me encantaría colaborar con vosotros como voluntario.`,
      '',
      'Puedo aportar: clases de yoga y meditación, fotos y vídeos para vuestras redes y vuestra web (con mi propio equipo) y ayuda en el día a día.',
      '',
      'Adjunto mi CV y mis certificados. ¿Qué fechas os vendrían bien y cuánto tiempo suelen quedarse los voluntarios?',
      '',
      'Muchas gracias,',
      'Andy',
    ].join('\n');
  }
  return [
    'Hello,',
    '',
    `I'm Andy, a yoga teacher (200h Vinyasa and 300h Shivayog) and a photographer and filmmaker from Belgium. I'm travelling in Travel from November, came across ${place}, and would love to join you as a volunteer.`,
    '',
    'What I can bring: yoga and meditation classes, photos and video for your social media and website (with my own gear), and a hand with whatever the place needs.',
    '',
    "I've attached my CV and certificates. Which dates would suit you, and how long do volunteers usually stay?",
    '',
    'Thank you,',
    'Andy',
  ].join('\n');
}

