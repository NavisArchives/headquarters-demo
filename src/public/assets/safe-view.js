// Safe view: HQ shown to a client. One prospect's onboarding questionnaire,
// in the studio's own colours, and nothing else — no navigation, no other
// clients, no money, no notes, no to-dos. It is remembered on this device
// (so a reload stays in it) and the router sends every other address back
// to the questionnaire (app.js). Leaving takes a deliberate hold.

const KEY = 'hq.safeView';
let memory = null; // when the browser keeps no storage (a private window)

/** The prospect being shown, or null when HQ is itself. */
export function safeViewId() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (Number.isInteger(stored?.prospect) && stored.prospect > 0) return stored.prospect;
    return null;
  } catch {
    return memory;
  }
}

export function enterSafeView(id) {
  memory = id;
  try { localStorage.setItem(KEY, JSON.stringify({ prospect: id })); } catch { /* memory only */ }
  document.documentElement.classList.add('safe-view');
}

export function leaveSafeView() {
  memory = null;
  try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
  document.documentElement.classList.remove('safe-view');
}

/** The only address safe view allows. */
export const safePath = (id) => `/onboarding/${id}`;

/**
 * A button that does its job only when held: the ring fills over `ms`, and
 * letting go before the end cancels. Pointer and keyboard (Space or Enter
 * held down) both work; a tap does nothing.
 */
export function holdButton({ label, title, ms = 2000, onDone, className = '' }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `hold ${className}`.trim();
  button.title = title || label;
  button.setAttribute('aria-label', `${label} (${title || 'hold'})`);
  const fill = document.createElement('i');
  fill.className = 'hold__fill';
  const text = document.createElement('span');
  text.textContent = label;
  button.append(fill, text);

  let timer = null;
  const start = () => {
    if (timer) return;
    button.classList.add('is-holding');
    fill.style.transitionDuration = `${ms}ms`;
    timer = setTimeout(() => { timer = null; button.classList.remove('is-holding'); onDone(); }, ms);
  };
  const stop = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    button.classList.remove('is-holding');
  };
  button.addEventListener('pointerdown', (event) => { event.preventDefault(); start(); });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) button.addEventListener(type, stop);
  button.addEventListener('keydown', (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); start(); }
  });
  button.addEventListener('keyup', (event) => { if (event.key === ' ' || event.key === 'Enter') stop(); });
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  return button;
}
