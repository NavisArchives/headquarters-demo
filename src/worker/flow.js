// The client answers on his own phone (NIRMATA mission, 22 Oct; Andy: « the
// client is lazy, make the onboarding also available mobile, have him answer
// a few essential questions »). When a prospect's setup has `clientAnswers`,
// his onboarding link shows this instead of the call mirror: one question per
// screen, « 3 sur 8 », Retour / Suivant, Passer for what is optional, every
// tap saved at once, a thank-you at the end. Same link, same token, same
// /answer endpoint and limits as the mirror (clientWrite).
//
// Only the questions the client may answer reach the page, with his own
// answers to them: never notes, prices, contact details or the stage.

import { identityFrom } from '../shared/identity.js';
import { t, resolveSections, clientWritable, configFor } from '../public/assets/onboarding-form.js';

const ASKABLE = new Set(['text', 'long', 'choice', 'chips']);

/** What the phone flow needs: the questions in order (essentials first), and his answers to them. */
export function flowModel(form, env = {}) {
  const who = identityFrom(env);
  const config = form.config ?? configFor(form);
  const answers = form.answers ?? {};
  const questions = [];
  for (const section of resolveSections(config)) {
    for (const field of section.fields) {
      if (!ASKABLE.has(field.type) || !clientWritable(field, config)) continue;
      questions.push({
        key: field.key,
        section: t(section, 'fr'),
        sectionWhen: section.when ?? null,
        label: t(field, 'fr') || t(field.short, 'fr'),
        type: field.type,
        options: (field.options ?? []).map((o) => ({ id: o.id, label: t(o, 'fr'), desc: o.desc ? t(o.desc, 'fr') : '' })),
        max: field.max ?? null,
        optional: Boolean(field.optional),
        hint: field.hint ? t(field.hint, 'fr') : '',
        when: field.when ?? null,
      });
    }
  }
  // The essentials first, then the optional ones, each group in the setup's order.
  questions.sort((a, b) => Number(a.optional) - Number(b.optional));
  const mine = Object.fromEntries(questions.filter((q) => answers[q.key] !== undefined).map((q) => [q.key, answers[q.key]]));
  return {
    brand: (form.brand === 'archive' ? who.brandUgc : who.brandWeb).toUpperCase(),
    name: form.name,
    tu: Boolean(config.tu),
    welcome: config.welcome ?? '',
    questions,
    answers: mine,
  };
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** JSON inside a <script> tag: nothing that can close it. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

const CSS = `
:root { color-scheme: light; --ink: #111; --muted: #6b7280; --soft: #9ca3af; --line: #e5e7eb; --band: #f4f4f5; --ok: #15803d;
  --mono: ui-monospace, SFMono-Regular, Menlo, monospace; --sans: Geist, 'Instrument Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { margin: 0; background: #fff; color: var(--ink); font: 17px/1.5 var(--sans); -webkit-text-size-adjust: 100%; }
body { min-height: 100dvh; }
button { font: inherit; color: inherit; }
.top { position: sticky; top: 0; z-index: 2; background: #fff; padding: max(12px, env(safe-area-inset-top)) 20px 10px; }
.top__row { display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 600px; margin: 0 auto; }
.brand { font: 700 12px var(--mono); letter-spacing: .14em; }
.count { font-size: 14px; color: var(--muted); white-space: nowrap; }
.bar { max-width: 600px; margin: 10px auto 0; height: 3px; background: var(--band); border-radius: 3px; overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--ink); width: 0; transition: width .3s ease; }
.saved { font-size: 13px; color: var(--ok); opacity: 0; transition: opacity .3s; }
.saved.on { opacity: 1; } .saved.bad { color: #b42318; opacity: 1; }
main { max-width: 640px; margin: 0 auto; padding: 24px 20px calc(120px + env(safe-area-inset-bottom)); }
.sec { margin: 0 0 10px; font-size: 13px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
h1 { margin: 0 0 10px; font-weight: 400; font-size: clamp(24px, 6.4vw, 32px); line-height: 1.22; letter-spacing: -.02em; overflow-wrap: anywhere; }
.hint { margin: 0 0 18px; color: var(--muted); font-size: 15px; }
.opt-tag { display: inline-block; margin: 0 0 12px; font-size: 13px; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 2px 10px; }
.opts { display: grid; gap: 10px; margin-top: 18px; }
.opt { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px; padding: 12px 16px; text-align: left; background: #fff; border: 1px solid var(--line); border-radius: 14px; cursor: pointer; font-size: 17px; }
.opt__box { flex: none; width: 22px; height: 22px; border: 1.5px solid var(--soft); border-radius: 50%; display: grid; place-items: center; }
.opts.multi .opt__box { border-radius: 6px; }
.opt[aria-pressed="true"] { border-color: var(--ink); background: var(--band); }
.opt[aria-pressed="true"] .opt__box { border-color: var(--ink); background: var(--ink); }
.opt[aria-pressed="true"] .opt__box::after { content: ''; width: 8px; height: 8px; border-radius: inherit; background: #fff; }
.opt:disabled { opacity: .45; cursor: default; }
.opt small { display: block; color: var(--muted); font-size: 14px; }
.max { margin: 10px 0 0; font-size: 14px; color: var(--muted); }
.in { width: 100%; font: inherit; font-size: 17px; color: var(--ink); padding: 14px 16px; border: 1px solid var(--line); border-radius: 14px; background: #fff; margin-top: 18px; }
.in:focus { outline: 2px solid var(--ink); outline-offset: -1px; }
textarea.in { min-height: 160px; resize: none; line-height: 1.5; }
.mic { margin: 10px 0 0; font-size: 14px; color: var(--muted); }
.foot { position: fixed; left: 0; right: 0; bottom: 0; z-index: 3; background: rgba(255,255,255,.96); border-top: 1px solid var(--line);
  padding: 10px 20px max(10px, env(safe-area-inset-bottom)); }
.foot__row { display: flex; gap: 10px; max-width: 600px; margin: 0 auto; }
/* One column, one width: the bars line up with the question. Skip and Next take the room. */
#skip, #next { flex: 1; }
.btn { min-height: 48px; padding: 0 20px; border-radius: 999px; border: 1px solid var(--line); background: #fff; cursor: pointer; font-size: 16px; }
.btn.primary { background: var(--ink); border-color: var(--ink); color: #fff; font-weight: 500; }
.btn[hidden] { display: none; }
.screen-center { min-height: calc(100dvh - 220px); display: grid; align-content: center; }
.lead { font-size: 18px; color: var(--muted); margin: 0 0 8px; }
.list { margin: 18px 0 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.list button { width: 100%; text-align: left; min-height: 48px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 12px; background: #fff; cursor: pointer; }
.gone { padding: 30vh 20px 0; text-align: center; color: var(--muted); }
@media (prefers-reduced-motion: reduce) { .bar i, .saved { transition: none; } }
`;

/** The page's script: draws one screen at a time from the data, saves every answer. */
const SCRIPT = String.raw`
(function () {
  var data = JSON.parse(document.getElementById('flow-data').textContent);
  var answers = data.answers || {};
  var Q = data.questions;
  var tu = data.tu;
  var T = {
    start: tu ? 'Commencer' : 'Commencer', resume: 'Reprendre', next: 'Suivant', skip: 'Passer', back: 'Retour', finish: 'Terminer',
    of: 'sur', optional: 'Facultatif', optionalOf: 'Facultative',
    intro: tu ? 'Quelques questions pour préparer ton site. Tu réponds quand tu veux, tout est enregistré à chaque réponse.'
              : 'Quelques questions pour préparer votre site. Vous répondez quand vous voulez, tout est enregistré à chaque réponse.',
    mic: tu ? 'Astuce : tu peux dicter avec le micro du clavier.' : 'Astuce : vous pouvez dicter avec le micro du clavier.',
    placeholderText: tu ? 'Ta réponse' : 'Votre réponse',
    max: function (n) { return n + ' choix maximum'; },
    several: tu ? 'Plusieurs choix possibles' : 'Plusieurs choix possibles',
    optIntroTitle: tu ? 'L’essentiel est fait, merci !' : 'L’essentiel est fait, merci !',
    optIntro: function (n) { return (tu ? 'Encore ' : 'Encore ') + n + ' question' + (n > 1 ? 's' : '') + ' facultative' + (n > 1 ? 's' : '') + (tu ? ', si tu as un moment.' : ', si vous avez un moment.'); },
    cont: 'Continuer', doneTitle: 'Merci, c’est enregistré.',
    done: tu ? 'Nous revenons vers toi très vite.' : 'Nous revenons vers vous très vite.',
    missing: function (n) { return n + ' question' + (n > 1 ? 's' : '') + ' sans réponse :'; },
    review: tu ? 'Revoir mes réponses' : 'Revoir mes réponses',
    saved: 'Enregistré', failed: 'Pas enregistré, réessayez', minutes: function (n) { return 'environ ' + n + ' minute' + (n > 1 ? 's' : ''); },
    gone: 'Ce lien n’est plus actif.'
  };
  var main = document.getElementById('main');
  var count = document.getElementById('count');
  var bar = document.getElementById('bar');
  var savedNote = document.getElementById('saved');
  var foot = document.getElementById('foot');
  var backBtn = document.getElementById('back');
  var skipBtn = document.getElementById('skip');
  var nextBtn = document.getElementById('next');
  var screen = { kind: 'welcome', index: 0 };
  var timers = {}, savedTimer = null, stopped = false;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function filled(v) { return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== ''; }
  function shown(rule) {
    if (!rule) return true;
    var v = answers[rule.key];
    return 'has' in rule ? Array.isArray(v) && v.indexOf(rule.has) >= 0 : v === rule.is;
  }
  function visible() { return Q.filter(function (q) { return shown(q.sectionWhen) && shown(q.when); }); }
  function essentials() { return visible().filter(function (q) { return !q.optional; }); }
  function optionals() { return visible().filter(function (q) { return q.optional; }); }

  function note(ok) {
    savedNote.textContent = ok ? T.saved + ' ✓' : T.failed;
    savedNote.className = 'saved ' + (ok ? 'on' : 'bad');
    clearTimeout(savedTimer);
    if (ok) savedTimer = setTimeout(function () { savedNote.className = 'saved'; }, 1500);
  }
  function stop() {
    stopped = true; foot.hidden = true; main.replaceChildren(el('p', 'gone', T.gone));
  }
  function save(key, value) {
    if (stopped) return Promise.resolve();
    return fetch(location.pathname + '/answer', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key, value: value }) })
      .then(function (r) { if (r.status === 404) { stop(); return; } note(r.ok); })
      .catch(function () { note(false); });
  }
  function set(key, value, wait) {
    if (!filled(value)) { delete answers[key]; value = null; } else answers[key] = value;
    clearTimeout(timers[key]);
    if (wait) { timers[key] = setTimeout(function () { delete timers[key]; save(key, value); }, wait); return; }
    save(key, value);
  }
  function flush() {
    Object.keys(timers).forEach(function (key) { clearTimeout(timers[key]); delete timers[key]; save(key, answers[key] === undefined ? null : answers[key]); });
  }

  function progress(n, total, optional) {
    count.textContent = (optional ? T.optionalOf + ' ' : '') + n + ' ' + T.of + ' ' + total;
    bar.style.width = Math.round((n / total) * 100) + '%';
  }

  function footer(back, skip, next) {
    backBtn.hidden = !back; skipBtn.hidden = !skip; nextBtn.hidden = !next;
    if (next) nextBtn.textContent = next;
    if (skip) skipBtn.textContent = skip;
  }

  function drawQuestion(q, n, total) {
    progress(n, total, q.optional);
    var box = el('div');
    box.appendChild(el('p', 'sec', q.section));
    if (q.optional) box.appendChild(el('span', 'opt-tag', T.optional));
    var h = el('h1', null, q.label); h.id = 'q-label'; box.appendChild(h);
    if (q.hint) box.appendChild(el('p', 'hint', q.hint));
    var value = answers[q.key];
    if (q.type === 'choice' || q.type === 'chips') {
      var multi = q.type === 'chips';
      var opts = el('div', 'opts' + (multi ? ' multi' : ''));
      opts.setAttribute('role', 'group'); opts.setAttribute('aria-labelledby', 'q-label');
      var buttons = [];
      var refresh = function () {
        var picked = multi ? (answers[q.key] || []) : [answers[q.key]];
        buttons.forEach(function (b) {
          var on = picked.indexOf(b.dataset.id) >= 0;
          b.setAttribute('aria-pressed', String(on));
          b.disabled = multi && q.max && !on && picked.length >= q.max;
        });
        updateNext(q);
      };
      q.options.forEach(function (o) {
        var b = el('button', 'opt'); b.type = 'button'; b.dataset.id = o.id;
        b.appendChild(el('span', 'opt__box'));
        var text = el('span', null, o.label); if (o.desc) text.appendChild(el('small', null, o.desc)); b.appendChild(text);
        b.addEventListener('click', function () {
          if (multi) {
            var list = (answers[q.key] || []).slice();
            var at = list.indexOf(o.id);
            if (at >= 0) list.splice(at, 1); else list.push(o.id);
            set(q.key, list);
            refresh();
          } else {
            var again = answers[q.key] === o.id;
            set(q.key, again ? null : o.id);
            refresh();
            if (!again) setTimeout(function () { if (screen.key === q.key) go(1); }, 320);
          }
        });
        buttons.push(b); opts.appendChild(b);
      });
      box.appendChild(opts);
      box.appendChild(el('p', 'max', multi ? (q.max ? T.max(q.max) : T.several) : ''));
      main.replaceChildren(box);
      refresh();
    } else {
      var input = el(q.type === 'long' ? 'textarea' : 'input', 'in');
      if (q.type !== 'long') { input.type = 'text'; input.enterKeyHint = 'next'; }
      input.value = value || ''; input.placeholder = T.placeholderText;
      input.maxLength = q.type === 'long' ? 4000 : 300;
      input.setAttribute('aria-labelledby', 'q-label');
      input.addEventListener('input', function () { set(q.key, input.value.trim() ? input.value : null, 600); updateNext(q); });
      if (q.type !== 'long') input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(1); } });
      box.appendChild(input);
      if (q.type === 'long') box.appendChild(el('p', 'mic', T.mic));
      main.replaceChildren(box);
      setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (x) { input.focus(); } }, 60);
    }
    updateNext(q);
  }
  function updateNext(q) {
    var has = filled(answers[q.key]);
    footer(true, has ? null : T.skip, has ? T.next : null);
    if (!has) { skipBtn.hidden = false; nextBtn.hidden = true; }
  }

  function drawWelcome() {
    count.textContent = ''; bar.style.width = '0%';
    var n = essentials().length;
    var box = el('div', 'screen-center');
    box.appendChild(el('p', 'lead', data.name));
    box.appendChild(el('h1', null, data.welcome || T.intro));
    box.appendChild(el('p', 'hint', n + ' question' + (n > 1 ? 's' : '') + ' · ' + T.minutes(Math.max(2, Math.round(n * 0.6)))));
    main.replaceChildren(box);
    var started = visible().some(function (q) { return filled(answers[q.key]); });
    footer(false, null, started ? T.resume : T.start);
  }
  function drawOptionalIntro() {
    var n = optionals().length;
    count.textContent = ''; bar.style.width = '100%';
    var box = el('div', 'screen-center');
    box.appendChild(el('h1', null, T.optIntroTitle));
    box.appendChild(el('p', 'lead', T.optIntro(n)));
    main.replaceChildren(box);
    footer(true, T.finish, T.cont);
  }
  function drawDone() {
    count.textContent = ''; bar.style.width = '100%';
    var box = el('div', 'screen-center');
    box.appendChild(el('h1', null, T.doneTitle));
    box.appendChild(el('p', 'lead', T.done));
    var missing = essentials().filter(function (q) { return !filled(answers[q.key]); });
    if (missing.length) {
      box.appendChild(el('p', 'hint', T.missing(missing.length)));
      var ul = el('ul', 'list');
      missing.forEach(function (q) {
        var li = el('li'); var b = el('button', null, q.label); b.type = 'button';
        b.addEventListener('click', function () { show({ kind: 'q', key: q.key }); });
        li.appendChild(b); ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    main.replaceChildren(box);
    footer(true, null, T.review);
  }

  // The order of screens: welcome, the essentials, (the optional intro and the optional ones), done.
  function sequence() {
    var list = [{ kind: 'welcome' }];
    essentials().forEach(function (q) { list.push({ kind: 'q', key: q.key }); });
    var opt = optionals();
    if (opt.length) { list.push({ kind: 'optional' }); opt.forEach(function (q) { list.push({ kind: 'q', key: q.key }); }); }
    list.push({ kind: 'done' });
    return list;
  }
  function position() {
    var list = sequence();
    for (var i = 0; i < list.length; i++) {
      if (list[i].kind === screen.kind && (screen.kind !== 'q' || list[i].key === screen.key)) return i;
    }
    return 0;
  }
  function show(target) {
    flush();
    screen = target;
    window.scrollTo(0, 0);
    if (target.kind === 'welcome') return drawWelcome();
    if (target.kind === 'optional') return drawOptionalIntro();
    if (target.kind === 'done') return drawDone();
    var q = visible().filter(function (x) { return x.key === target.key; })[0];
    if (!q) return go(1);
    var group = q.optional ? optionals() : essentials();
    drawQuestion(q, group.indexOf(q) + 1, group.length);
  }
  function go(step) {
    var list = sequence();
    var i = position();
    show(list[Math.max(0, Math.min(list.length - 1, i + step))]);
  }

  nextBtn.addEventListener('click', function () {
    if (screen.kind === 'welcome') {
      // Resume where he stopped: the first essential without an answer.
      var first = essentials().filter(function (q) { return !filled(answers[q.key]); })[0];
      return first ? show({ kind: 'q', key: first.key }) : go(1);
    }
    if (screen.kind === 'done') return show({ kind: 'q', key: (essentials()[0] || visible()[0]).key });
    go(1);
  });
  skipBtn.addEventListener('click', function () {
    if (screen.kind === 'optional') return show({ kind: 'done' });
    go(1);
  });
  backBtn.addEventListener('click', function () { go(-1); });

  // The keyboard never covers Suivant: the bar sits on top of it.
  if (window.visualViewport) {
    var lift = function () {
      var vv = window.visualViewport;
      var hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      foot.style.bottom = hidden + 'px';
    };
    window.visualViewport.addEventListener('resize', lift);
    window.visualViewport.addEventListener('scroll', lift);
  }
  window.addEventListener('pagehide', flush);
  show({ kind: 'welcome' });
})();
`;

export function flowPage(model, nonce) {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#ffffff">
<title>${esc(model.brand)} · Questionnaire</title>
<style nonce="${nonce}">${CSS}</style>
</head>
<body>
<header class="top">
  <div class="top__row"><span class="brand">${esc(model.brand)}</span><span class="saved" id="saved" role="status"></span><span class="count" id="count"></span></div>
  <div class="bar"><i id="bar"></i></div>
</header>
<main id="main"><noscript><p>Ce questionnaire a besoin de JavaScript.</p></noscript></main>
<footer class="foot" id="foot">
  <div class="foot__row">
    <button type="button" class="btn" id="back">Retour</button>
    <button type="button" class="btn" id="skip" hidden>Passer</button>
    <button type="button" class="btn primary" id="next">Commencer</button>
  </div>
</footer>
<script type="application/json" id="flow-data">${scriptJson({ name: model.name, tu: model.tu, welcome: model.welcome, questions: model.questions, answers: model.answers })}</script>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>`;
}
