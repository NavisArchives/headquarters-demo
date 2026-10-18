// The live mirror of an onboarding questionnaire: a read-only page the client
// follows on his own screen during a video call, while Andy fills it in HQ.
//
// NIRMATA, 18 Oct (Fontaine call, 20 Oct): "/live/<random token>, one per
// onboarding, expiring after 7 days, revocable … updates within ~2 seconds …
// text and CSS only; no money, notes or other clients."
//
// Like the calendar feed this runs before authenticate(): the client has no
// HQ session. The 256-bit token in the path is its only gate; an unknown,
// expired or revoked token answers 404 like any unknown path. It reads only
// what the safe view reads (getLiveView: name, organisation, brand, entities,
// answers), and the page polls /live/<token>.json every 2 seconds.
//
// HQ is in password mode (ACCESS_TEAM is empty), so nothing stands in front of
// the Worker. If Cloudflare Access is ever put in front of
// hq.example.com, /live/* needs a bypass rule there, like /cal/*.

import { getLiveView } from './prospects-db.js';
import { identityFrom } from '../shared/identity.js';
import { TEMPLATES, SOCIAL, SEP, t, socialKeys, sectionAnswered, summarise, fieldShown } from '../public/assets/onboarding-form.js';

const PATH = /^\/live\/([0-9a-f]{64})(\.json)?$/;
export const POLL_MS = 2000;

const filled = (value) => (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== '');

function field(fieldDef, answers, entities) {
  const label = t(fieldDef, 'fr');
  const value = answers[fieldDef.key];
  const hint = fieldDef.hint ? t(fieldDef.hint, 'fr') : '';
  const choose = (options, multi) => ({
    label,
    hint,
    options: options.map((opt) => ({
      label: t(opt, 'fr'),
      desc: opt.desc ? t(opt.desc, 'fr') : '',
      on: multi ? Array.isArray(value) && value.includes(opt.id) : value === opt.id,
    })),
  });
  switch (fieldDef.type) {
    case 'choice': return choose(fieldDef.options, false);
    case 'chips': return choose(fieldDef.options, true);
    case 'entities': return choose(entities.map((e) => ({ id: e.id, fr: e.name })), true);
    case 'entity': {
      const chosen = entities.filter((e) => (answers.activities ?? []).includes(e.id));
      return choose(chosen.map((e) => ({ id: e.id, fr: e.name })), false);
    }
    case 'social': {
      const lines = entities.map((entity) => {
        const keys = socialKeys(entity.id);
        const nets = (answers[keys.networks] ?? []).map((id) => t(SOCIAL.networks.find((n) => n.id === id), 'fr') || id);
        const state = answers[keys.state] ? t(SOCIAL.state.find((s) => s.id === answers[keys.state]), 'fr') : '';
        const per = answers[keys.perWeek] ? `${t(SOCIAL.perWeek.find((p) => p.id === answers[keys.perWeek]), 'fr')} par semaine` : '';
        return { label: entity.name, value: [nets.join(', '), state, per].filter(Boolean).join(SEP) };
      });
      return { label, lines };
    }
    default: return { label, hint, text: filled(value) ? String(value) : '' };
  }
}

/**
 * What the mirror shows, built from the safe fields only. The same shape goes
 * into the first HTML and into every poll.
 */
export function liveModel(form, env = {}) {
  const who = identityFrom(env);
  const sections = TEMPLATES[form.template] ?? TEMPLATES.full;
  const answers = form.answers ?? {};
  const entities = form.entities ?? [];
  return {
    brand: (form.brand === 'archive' ? who.brandUgc : who.brandWeb).toUpperCase(),
    name: form.name,
    organisation: form.organisation ?? '',
    updated_at: form.updated_at ?? null,
    expires_at: form.expires_at,
    sections: sections.map((section) => ({
      title: t(section, 'fr'),
      done: sectionAnswered(section, answers),
      fields: section.fields.filter((f) => fieldShown(f, answers))
        .map((f) => field(f, answers, entities)).filter((f) => f.label || f.lines?.length),
    })),
    summary: summarise(answers, entities, 'fr', sections),
  };
}

/* ---- the page. Only the Worker renders: the first paint, and every poll
   (which answers with the sections as HTML). The page swaps them in. ---- */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function renderSections(model) {
  const two = (n) => (n < 10 ? `0${n}` : String(n));
  const body = (f) => {
    if (f.options) {
      return `<div class="opts">${f.options.map((o) => (o.desc
        ? `<span class="opt card${o.on ? ' on' : ''}"><b>${esc(o.label)}</b><small>${esc(o.desc)}</small></span>`
        : `<span class="opt${o.on ? ' on' : ''}">${esc(o.label)}</span>`)).join('')}</div>`;
    }
    if (f.lines) {
      return f.lines.length
        ? `<dl class="lines">${f.lines.map((l) => `<dt>${esc(l.label)}</dt><dd>${l.value ? esc(l.value) : '<span class="none">—</span>'}</dd>`).join('')}</dl>`
        : '<p class="none">—</p>';
    }
    return f.text ? `<p class="text">${esc(f.text)}</p>` : '<p class="none">—</p>';
  };
  return model.sections.map((s, i) => `<section class="sec${s.done ? ' done' : ''}">
<h2><span class="num">${two(i + 1)}</span>${esc(s.title)}</h2>
${s.fields.map((f) => `<div class="field">${f.label ? `<p class="q">${esc(f.label)}</p>` : ''}${f.hint ? `<p class="hint">${esc(f.hint)}</p>` : ''}${body(f)}</div>`).join('\n')}
</section>`).join('\n');
}

const CSS = `
:root { color-scheme: light; --ink: #111; --muted: #6b7280; --soft: #9ca3af; --line: #e5e7eb; --band: #f3f4f6;
  --mono: ui-monospace, SFMono-Regular, Menlo, monospace; --sans: Geist, 'Instrument Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: var(--ink); font: 15px/1.5 var(--sans); }
.top { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 16px max(16px, calc((100% - 828px) / 2)); background: #fff; border-bottom: 1px solid var(--line); }
.brand { display: grid; gap: 2px; min-width: 0; }
.brand b { font: 700 13px var(--mono); letter-spacing: .14em; }
.brand small { font-size: 13px; color: var(--muted); }
.live { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); white-space: nowrap; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: #16a34a; animation: pulse 2s ease-in-out infinite; }
.live.off .dot { background: var(--soft); animation: none; }
@keyframes pulse { 50% { opacity: .35; } }
main { max-width: 860px; margin: 0 auto; padding: 0 16px 80px; }
.title { padding: 40px 0 8px; }
.title h1 { margin: 0; font-weight: 300; font-size: clamp(30px, 6vw, 48px); letter-spacing: -.035em; line-height: 1.05; overflow-wrap: anywhere; }
.title p { margin: 8px 0 0; font-size: 17px; color: var(--muted); }
.sec { padding: 28px 0; border-bottom: 1px solid var(--line); }
.sec h2 { margin: 0 0 14px; font-weight: 400; font-size: 22px; letter-spacing: -.015em; }
.sec.done h2::after { content: ' ✓'; color: #16a34a; font-size: 18px; }
.num { font: 12px var(--mono); color: var(--soft); margin-right: 12px; vertical-align: 3px; }
.field { margin: 0 0 16px; }
.q { margin: 0 0 8px; font-size: 14px; color: var(--muted); }
.opts { display: flex; flex-wrap: wrap; gap: 8px; }
.opt { display: inline-block; padding: 7px 12px; border: 1px solid var(--line); color: var(--muted); font-size: 14.5px; transition: background .3s, color .3s, border-color .3s; }
.opt.on { background: var(--ink); border-color: var(--ink); color: #fff; }
.opt.card { display: grid; gap: 3px; max-width: 340px; padding: 10px 14px; }
.opt.card b { font-weight: 500; } .opt.card small { font-size: 13px; line-height: 1.4; color: var(--muted); }
.opt.card.on small { color: #d1d5db; }
.hint { margin: -4px 0 8px; font-size: 13.5px; color: var(--soft); }
.text { margin: 0; font-size: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
.none { margin: 0; color: var(--soft); }
.lines { display: grid; grid-template-columns: minmax(0, 12em) minmax(0, 1fr); gap: 6px 16px; margin: 0; }
.lines dt { color: var(--muted); } .lines dd { margin: 0; }
.gone { padding: 64px 0; font-size: 18px; color: var(--muted); }
@media (max-width: 560px) { .brand small { display: none; } .lines { grid-template-columns: 1fr; } .lines dd { margin-bottom: 8px; } }
`;

/** The page's script: poll, re-render when the answers changed, stop when the link dies. */
function clientScript(model) {
  return `
(function () {
  var last = ${JSON.stringify(model.updated_at)};
  var main = document.getElementById('sections');
  var live = document.getElementById('live');
  var label = document.getElementById('live-label');
  var stopped = false;
  function stop(text) {
    stopped = true; live.className = 'live off'; label.textContent = 'Lien inactif';
    main.replaceChildren();
    var p = document.createElement('p'); p.className = 'gone'; p.textContent = text; main.appendChild(p);
  }
  function tick() {
    if (stopped) return;
    fetch(location.pathname + '.json', { cache: 'no-store', credentials: 'omit' }).then(function (r) {
      if (r.status === 404) { stop('Ce lien n’est plus actif. Merci de l’avoir suivi.'); return null; }
      return r.ok ? r.json() : null;
    }).then(function (model) {
      live.className = 'live';
      if (model && model.updated_at !== last) { last = model.updated_at; main.innerHTML = model.html; }
    }).catch(function () { live.className = 'live off'; })
      .then(function () { if (!stopped) setTimeout(tick, ${POLL_MS}); });
  }
  setTimeout(tick, ${POLL_MS});
})();
`;
}

export function livePage(model, nonce) {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(model.brand)} · Questionnaire de démarrage</title>
<style nonce="${nonce}">${CSS}</style>
</head>
<body>
<header class="top">
  <div class="brand"><b>${esc(model.brand)}</b><small>Questionnaire de démarrage</small></div>
  <span class="live" id="live"><span class="dot"></span><span id="live-label">En direct</span></span>
</header>
<main>
  <div class="title"><h1>${esc(model.name)}</h1>${model.organisation ? `<p>${esc(model.organisation)}</p>` : ''}</div>
  <div id="sections">${renderSections(model)}</div>
</main>
<script nonce="${nonce}">${clientScript(model)}</script>
</body>
</html>`;
}

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function notFound() {
  return new Response('Not found', { status: 404, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });
}

function nonceValue() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** GET /live/<token> and /live/<token>.json, or null when the path is not one. */
export async function handleLive(request, env, url) {
  if (!url.pathname.startsWith('/live/')) return null;
  const match = PATH.exec(url.pathname);
  if (!match || (request.method !== 'GET' && request.method !== 'HEAD') || !env.DB) return notFound();
  const form = await getLiveView(env.DB, match[1]);
  if (!form) return notFound();
  const model = liveModel(form, env);
  if (match[2]) {
    // The sections ready to show, rendered (and escaped) here.
    const body = { updated_at: model.updated_at, expires_at: model.expires_at, html: renderSections(model) };
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
      headers: { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const nonce = nonceValue();
  return new Response(request.method === 'HEAD' ? null : livePage(model, nonce), {
    headers: {
      ...HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
