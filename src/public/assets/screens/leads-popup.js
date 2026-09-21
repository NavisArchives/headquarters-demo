// The lead popup — everything the old app's docked panel held, in HQ's
// modal. Left: the outreach draft (languages, who it is to, mode, subject,
// body, send), the angle for when they reply, why they are on the list.
// Right: the eight-stage status grid, the details, the follow-up date, the
// notes, and what has happened to this lead.
//
// Facts and state come from GET /api/leads/<uid>; every edit is a PATCH, a
// PUT or a DELETE against that lead's own routes. Nothing is remembered in
// the browser.

import { el, clear } from '../dom.js';
import { apiFetch, ApiError } from '../api.js';
import {
  openModal, toast, copyText, copyRichHtml, openTab, openHtmlTab,
} from '../leads-ui.js';
import { createGmailDraft, authorizeUrl } from '../leads-gmail.js';
import { reviewCard, ensureRepliesCss } from '../replies-ui.js';
import {
  STAGES, STAGE_BY, MODES, SEGMENT_LABEL, VERIFIED, CONTACT_LABEL,
  normalizeLead, langsFor, segmentFor, stageStamp, relTime, formatDay, dueReason,
  openInfo, tierClass, applyGreetingName, gmailComposeUrl, contactHref, isUrl, shortUrl,
} from '../leads-lib.js';

const DRAFT_DEBOUNCE_MS = 600;
const NOTES_DEBOUNCE_MS = 400;
const NAME_DEBOUNCE_MS = 300;

const PASTE_KEYS = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘V' : 'Ctrl+V';

/** Leads whose `new` -> `looked` advance has already been sent this session. */
const advanced = new Set();

function debounce(fn, ms) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, ms);
  };
  wrapped.pending = () => timer !== null;
  wrapped.cancel = () => { clearTimeout(timer); timer = null; };
  return wrapped;
}

function errorText(error) {
  return error instanceof ApiError ? error.message : 'something went wrong';
}

function iconButton(glyph, label, onClick) {
  const button = el('button', 'x', glyph);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

function sectionHead(title, action) {
  const head = el('div', 'sec-head');
  head.appendChild(el('h6', null, title));
  if (action) head.appendChild(action);
  return head;
}

function smallButton(label, onClick, className = 'btn quiet small') {
  const button = el('button', className, label);
  button.type = 'button';
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

/**
 * Open the popup on `leads[index]`. `host` is the screen's contract:
 *
 *   listTitle(dataset)     the full name of the list a lead came from
 *   crumbTitle(lead)       that name as the crumb wants it, without the repeat
 *   profile()              the current outreach profile, for the warning line
 *   openProfile()          open "Your details"
 *   gmail()                the cached /api/gmail/status answer
 *   onLeadChanged(lead)    a lead's state changed — repaint the table
 *   onOpens(uid, opens)    the pixel timestamps this lead turned out to have
 */
export function openLeadPopup(leads, startIndex, host) {
  // Defined before the shell so the shell's own close (backdrop, Escape,
  // navigating away) can unhook the keyboard as well.
  let stopListening = () => {};
  const { modal, close } = openModal({
    className: 'lead-modal',
    label: 'Lead',
    onClose: () => stopListening(),
  });

  let index = startIndex;
  let lead = leads[index];
  let events = [];
  let opens = [];
  let drafts = {};
  let composed = null;
  let loadError = null;
  let busy = false;

  // `toName` is the greeting name as typed, kept here so a re-render (a
  // stage change, a star) never throws away what is in the TO field.
  const ui = { mode: 'email', lang: null, toName: null };

  /* ---------------- the wire ---------------- */

  async function patchState(patch) {
    const body = await apiFetch(`/api/leads/${lead.uid}/state`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (body?.lead) {
      lead = normalizeLead(body.lead);
      leads[index] = lead;
      host.onLeadChanged(lead);
    }
    return lead;
  }

  async function fetchCompose(lang, mode) {
    const params = new URLSearchParams();
    if (lang) params.set('lang', lang);
    if (mode) params.set('mode', mode);
    return apiFetch(`/api/leads/${lead.uid}/compose?${params.toString()}`);
  }

  async function loadDetail() {
    const body = await apiFetch(`/api/leads/${lead.uid}`);
    lead = normalizeLead(body.lead);
    leads[index] = lead;
    events = body.lead?.events ?? [];
    opens = Array.isArray(body.opens) ? body.opens : [];
    drafts = body.drafts && typeof body.drafts === 'object' ? body.drafts : {};
    host.onOpens(lead.uid, opens);
    host.onLeadChanged(lead);
  }

  /* ---------------- rendering ---------------- */

  function renderHead() {
    const head = el('div', 'modal-head');
    const left = el('div');

    left.appendChild(el('div', 'crumb', `${lead.business} · ${host.crumbTitle(lead)}`));

    const title = el('h2', null, lead.name);
    left.appendChild(title);

    if (lead.website) {
      const link = el('a', 'dom', `${lead.domain || shortUrl(lead.website)} ↗`);
      link.href = lead.website;
      link.target = '_blank';
      link.rel = 'noreferrer';
      left.appendChild(link);
    }

    const row = el('div');
    row.style.cssText = 'display:flex;align-items:center;gap:9px;margin-top:7px;flex-wrap:wrap';

    const stage = STAGE_BY[lead.stage] || STAGE_BY.new;
    const stageWrap = el('span', `st-${lead.stage}`);
    stageWrap.appendChild(el('span', 'stagepill', `${stage.glyph} ${stage.label}`));
    row.appendChild(stageWrap);

    row.appendChild(el('span', `tierpill ${tierClass(lead.tier)}`, `${lead.tier} · ${lead.scoreLabel}`));

    const verified = VERIFIED[lead.verified];
    if (verified) {
      const badge = el('span', 'verif', `${verified[0] ? `${verified[0]} ` : ''}${verified[1]}`);
      badge.style.color = verified[2];
      badge.title = verified[1];
      row.appendChild(badge);
    }

    const star = el('button', `starbtn${lead.starred ? ' on' : ''}`, lead.starred ? '★' : '☆');
    star.type = 'button';
    star.title = 'Star (s)';
    star.setAttribute('aria-label', 'Star this lead');
    star.setAttribute('aria-pressed', String(lead.starred));
    star.addEventListener('click', () => toggleStar());
    row.appendChild(star);
    left.appendChild(row);

    head.appendChild(left);

    const nav = el('div', 'navbtns');
    const prev = iconButton('‹', 'Previous lead (←)', () => step(-1));
    prev.disabled = index <= 0;
    const next = iconButton('›', 'Next lead (→)', () => step(1));
    next.disabled = index >= leads.length - 1;
    nav.appendChild(prev);
    nav.appendChild(next);
    nav.appendChild(iconButton('✕', 'Close (Esc)', close));
    head.appendChild(nav);

    return head;
  }

  /* ---------- left column: the draft ---------- */

  function renderComposer() {
    const wrap = el('div', 'sec');
    const segment = segmentFor(lead);

    if (segment === 'source') {
      wrap.appendChild(el('h6', null, 'Outreach draft'));
      wrap.appendChild(el(
        'p',
        'sendhelp',
        'This is a prospecting source, not a company to pitch. Use it to find leads, then add them to a list.',
      ));
      return wrap;
    }

    const languages = langsFor(lead);
    const lang = languages.includes(ui.lang) ? ui.lang : languages[0];
    ui.lang = lang;

    const pills = el('div', 'langs');
    for (const code of languages) {
      const pill = el('button', null, code);
      pill.type = 'button';
      pill.setAttribute('aria-pressed', String(code === lang));
      pill.addEventListener('click', () => { ui.lang = code; reload({ composeOnly: true }); });
      pills.appendChild(pill);
    }
    wrap.appendChild(sectionHead('Outreach draft', pills));

    // TO — the greeting name, and the address it will actually go to.
    const to = el('div', 'torow');
    to.appendChild(el('span', 'lbl', 'To'));
    const toBox = el('div', 'to');
    const nameInput = el('input');
    nameInput.type = 'text';
    nameInput.value = ui.toName ?? (drafts[lang]?.to_name || composed?.toName || lead.name);
    nameInput.placeholder = lead.name;
    nameInput.setAttribute('aria-label', 'Greeting name (defaults to the agency or brand)');
    toBox.appendChild(nameInput);
    const address = lead.email
      || (lead.phone ? `${lead.phone} · no email` : (lead.contact || 'no contact address'));
    toBox.appendChild(el('small', null, address));
    to.appendChild(toBox);
    wrap.appendChild(to);

    // Mode, and which template segment this lead falls into.
    const modeRow = el('div', 'moderow');
    const modes = el('div', 'modes');
    for (const mode of MODES) {
      const button = el('button', null, mode.label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(mode.v === ui.mode));
      button.addEventListener('click', () => { ui.mode = mode.v; reload({ composeOnly: true }); });
      modes.appendChild(button);
    }
    modeRow.appendChild(modes);
    modeRow.appendChild(el('span', 'segname', SEGMENT_LABEL[segment] || segment));
    wrap.appendChild(modeRow);

    const profile = host.profile();
    if (!profile.portfolio || !profile.email) {
      const warn = el('p', 'warnline');
      warn.appendChild(document.createTextNode('Add your portfolio link and email in '));
      const link = el('button', null, 'Your details');
      link.type = 'button';
      link.addEventListener('click', () => host.openProfile());
      warn.appendChild(link);
      warn.appendChild(document.createTextNode(' — they drop straight into every draft.'));
      wrap.appendChild(warn);
    }

    if (loadError) {
      wrap.appendChild(el('p', 'warnline', `The draft could not be composed: ${loadError}`));
      return wrap;
    }
    if (!composed) {
      wrap.appendChild(el('p', 'sendhelp', 'Composing…'));
      return wrap;
    }

    const subject = el('input', 'subjbox');
    subject.type = 'text';
    subject.value = composed.subject || '';
    subject.placeholder = 'Subject';
    subject.setAttribute('aria-label', 'Subject');
    if (ui.mode !== 'dm') wrap.appendChild(subject);

    const body = el('textarea', 'bodybox');
    body.value = composed.body || '';
    body.spellcheck = true;
    body.setAttribute('aria-label', 'Message');
    wrap.appendChild(body);

    const savedNote = el('span', 'saved-note');
    const help = el('p', 'sendhelp');

    /* ---- the draft is saved per language, as the API stores it ---- */
    const designed = lead.business === 'UGC' && ui.mode === 'email';
    let htmlFresh = true;

    const saveDraft = debounce(async () => {
      savedNote.textContent = 'Saving…';
      try {
        await apiFetch(`/api/leads/${lead.uid}/draft/${ui.lang}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject: subject.value, body: body.value, to_name: nameInput.value.trim(),
          }),
        });
        drafts[ui.lang] = { subject: subject.value, body: body.value, to_name: nameInput.value.trim() };
        savedNote.textContent = 'Draft saved';
        // The designed email is built on the worker from the saved draft, so
        // it is only trustworthy once the save has landed. Refreshing it here
        // keeps Open in Gmail and Preview synchronous when they are pressed.
        const fresh = await fetchCompose(ui.lang, ui.mode);
        composed = { ...composed, designedHtml: fresh.designedHtml };
        htmlFresh = true;
        paintActions();
      } catch (error) {
        savedNote.textContent = errorText(error);
      }
    }, DRAFT_DEBOUNCE_MS);

    function markEdited() {
      htmlFresh = false;
      savedNote.textContent = 'Saving…';
      paintActions();
      saveDraft();
    }

    subject.addEventListener('input', markEdited);
    body.addEventListener('input', markEdited);

    const renameSoon = debounce(() => {
      body.value = applyGreetingName(body.value, nameInput.value, ui.lang);
      markEdited();
    }, NAME_DEBOUNCE_MS);
    nameInput.addEventListener('input', () => { ui.toName = nameInput.value; renameSoon(); });

    /* ---- the buttons ---- */
    const actions = el('div', 'sendrow');

    const gmail = host.gmail();

    /** What the bridge needs to write the draft: the designed HTML for a UGC
     *  email, the plain message for a DM or a follow-up. */
    function draftPayload() {
      return {
        uid: lead.uid,
        to: lead.email || '',
        subject: subject.value,
        body: body.value,
        html: designed ? (composed.designedHtml || '') : '',
        // The brand's address (from the compose API) is the draft's From; the
        // person's profile address is only a fallback for an old response.
        account: composed.from || host.profile().email || '',
      };
    }

    /** Write the draft, then move the lead on. A draft sitting in Gmail is
     *  outreach that has left, which is where the old app moved it too. */
    async function writeGmailDraft() {
      const result = await createGmailDraft(draftPayload());
      if (lead.stage !== 'sent') await patchState({ stage: 'sent' });
      return result;
    }

    function noAddressNote() {
      return lead.email
        ? ''
        : ` This lead has no published email, so add one in Gmail — its route is ${CONTACT_LABEL[lead.contactType] || lead.contactType}.`;
    }

    /** With no Gmail connection: the message goes on the clipboard (the
     *  designed email as rich text where there is one) and Gmail's compose
     *  window opens already holding the plain text. The old app's route. */
    function pasteIntoCompose() {
      const html = designed ? composed.designedHtml : '';
      const copied = html ? copyRichHtml(html) : copyText(body.value, 'Email');
      const win = openTab(gmailComposeUrl(lead.email, subject.value, body.value));
      if (!win) {
        help.textContent = 'Your browser blocked the Gmail window. Allow pop-ups for this page, then press Open in Gmail again.';
        return;
      }
      if (html) {
        help.textContent = copied
          ? `Opened with the plain text. For the designed version press ${PASTE_KEYS} to replace it, then Send.`
          : 'Opened with the plain text. For the design, use Preview, select it all, copy, and paste over it.';
        toast(copied ? 'Design copied — paste it in Gmail' : 'Opened in Gmail');
      }
    }

    const openGmail = el('button', 'btn primary', 'Open in Gmail');
    openGmail.type = 'button';
    openGmail.addEventListener('click', async () => {
      if (openGmail.disabled) return;
      if (!gmail.connected) { pasteIntoCompose(); return; }

      // The tab has to be opened inside the click or the browser blocks it,
      // so it opens blank and is pointed at the draft once the bridge answers.
      const tab = window.open('about:blank', '_blank');
      if (tab) {
        tab.opener = null;
        tab.document.title = 'Opening Gmail';
        tab.document.body.textContent = 'Creating your draft in Gmail…';
      }
      openGmail.disabled = true;
      help.textContent = 'Creating the draft…';
      try {
        const result = await writeGmailDraft();
        if (tab && !tab.closed && result?.url) tab.location.replace(result.url);
        else if (result?.url) openTab(result.url);
        help.textContent = `Draft saved in ${result?.email || gmail.email || 'Gmail'} and opened.`
          + ` Check it and press Send.${noAddressNote()}`;
        toast('Opened in Gmail');
        render();
      } catch (error) {
        if (tab && !tab.closed) tab.close();
        help.textContent = `${errorText(error)} Copy the message and paste it into Gmail instead.`;
      } finally {
        openGmail.disabled = false;
        paintActions();
      }
    });
    actions.appendChild(openGmail);

    // The same write, without stealing the tab — for building a batch of
    // drafts and going through them in Gmail afterwards.
    const draftOnly = smallButton('Draft only', async () => {
      if (draftOnly.disabled) return;
      draftOnly.disabled = true;
      help.textContent = 'Creating the draft…';
      try {
        const result = await writeGmailDraft();
        clear(help);
        help.appendChild(document.createTextNode(
          `Draft saved in ${result?.email || gmail.email || 'Gmail'}, waiting in your drafts.${noAddressNote()} `,
        ));
        if (result?.url) {
          const link = el('a', null, 'Open it');
          link.href = result.url;
          link.target = '_blank';
          link.rel = 'noreferrer';
          help.appendChild(link);
        }
        toast('Draft created in Gmail');
        render();
      } catch (error) {
        help.textContent = errorText(error);
      } finally {
        draftOnly.disabled = false;
        paintActions();
      }
    }, 'btn quiet');
    actions.appendChild(draftOnly);

    const preview = smallButton('Preview', () => {
      if (!composed.designedHtml) { toast('Nothing to preview yet'); return; }
      openHtmlTab(composed.designedHtml);
    }, 'btn quiet');
    actions.appendChild(preview);

    actions.appendChild(smallButton(
      'Copy',
      () => copyText(body.value, ui.mode === 'dm' ? 'Message' : 'Email'),
      'btn quiet',
    ));

    actions.appendChild(smallButton('Reset', async () => {
      saveDraft.cancel();
      try {
        await apiFetch(`/api/leads/${lead.uid}/draft/${ui.lang}`, { method: 'DELETE' });
      } catch (error) {
        // A lead with no saved draft answers 404 — there is simply nothing to
        // undo, and recomposing below is still the right thing to do.
        if (!(error instanceof ApiError) || error.status !== 404) {
          toast(errorText(error));
          return;
        }
      }
      delete drafts[ui.lang];
      toast('Draft reset');
      reload({ composeOnly: true });
    }, 'btn link'));

    actions.appendChild(savedNote);
    wrap.appendChild(actions);

    /* ---- what the buttons can do right now ---- */
    function paintActions() {
      // Both routes send what has been saved, so neither is offered while a
      // keystroke is still on its way to the draft endpoint.
      const saving = saveDraft.pending() || !htmlFresh;

      if (gmail.connected) {
        // Connected: the draft is written through the bridge and opened in
        // the full Gmail workspace. No address is not a blocker — the draft
        // is still created, and the note says to add one there.
        openGmail.disabled = saving;
        openGmail.title = saving
          ? 'Saving your draft…'
          : `Writes the finished email into ${gmail.email || 'Gmail'} and opens it there`;
        draftOnly.textContent = 'Draft only';
        draftOnly.disabled = saving;
        draftOnly.title = 'Creates the draft without opening Gmail';
      } else {
        openGmail.disabled = !lead.email || saving;
        openGmail.title = !lead.email
          ? 'This lead has no published email address'
          : (saving ? 'Saving your draft…' : 'Copies the message and opens a Gmail compose window');
        draftOnly.disabled = true;
        draftOnly.textContent = gmail.configured ? 'Draft only' : 'Draft only — needs the Mac';
        draftOnly.title = gmail.configured
          ? 'Connect Gmail once to create drafts from here'
          : 'needs the Mac — coming with the local agent';
      }

      preview.disabled = !composed.designedHtml || saving;
      preview.title = saving ? 'Saving your draft…' : 'Open the designed email in a new tab';
    }

    /* ---- the one line that explains the pasting ---- */
    clear(help);
    if (gmail.connected) {
      help.appendChild(document.createTextNode(
        `Connected as ${gmail.email || 'your Gmail account'}. Open in Gmail writes the finished `
        + `${designed ? 'designed email' : 'message'} into your drafts and opens it there — nothing to paste. `
        + 'Draft only leaves it waiting in Gmail instead.',
      ));
    } else {
      help.appendChild(document.createTextNode(
        `Copies the ${designed ? 'designed email' : 'message'} and opens a Gmail compose window — `
        + `click in the message area, press ${PASTE_KEYS}, then Send. To skip the pasting, `,
      ));
      const connect = el('button', 'btn link', 'connect Gmail once');
      connect.type = 'button';
      connect.style.cssText = 'padding:0;font:inherit';
      connect.addEventListener('click', async () => {
        if (gmail.configured) {
          const url = await authorizeUrl();
          if (url) openTab(url);
          else toast('Gmail could not hand over a consent link');
          return;
        }
        // Nothing to consent to from here: the bridge runs on the Mac. The
        // address it would use is the one in Your details, so send them there.
        host.openProfile();
      });
      help.appendChild(connect);
      help.appendChild(document.createTextNode(
        gmail.unreachable ? ' — that needs HQ running on the Mac.' : '.',
      ));
    }
    wrap.appendChild(help);

    paintActions();
    return wrap;
  }

  /**
   * "What they said" — the reading of this lead's reply, and the proposals it
   * produced. It is here because this is where you decide what to do about
   * them; accepting still goes through the missions API, exactly as it does
   * on the Missions screen.
   */
  function renderReview() {
    const review = host.reviewFor ? host.reviewFor(lead) : null;
    if (!review) return null;
    ensureRepliesCss();
    const wrap = el('div', 'sec');
    wrap.appendChild(sectionHead('What they said'));
    wrap.appendChild(reviewCard(review, async () => {
      if (host.onReviewsChanged) await host.onReviewsChanged();
      render();
    }, { showHead: false }));
    return wrap;
  }

  function renderAngle() {
    if (!lead.pitch) return null;
    const wrap = el('div', 'sec');
    wrap.appendChild(sectionHead(
      'Angle · for when they reply',
      smallButton('Copy', () => copyText(lead.pitch, 'Angle')),
    ));
    wrap.appendChild(el('div', 'angle', lead.pitch));
    return wrap;
  }

  function renderWhy() {
    if (!lead.evidence && !lead.research) return null;
    const wrap = el('div', 'sec');
    wrap.appendChild(el('h6', null, 'Why they are on the list'));
    const why = el('div', 'why');
    if (lead.evidence) {
      const line = el('p');
      line.appendChild(el('b', null, 'Evidence. '));
      line.appendChild(document.createTextNode(lead.evidence));
      if (lead.evidenceUrl) {
        line.appendChild(document.createTextNode(' '));
        const source = el('a', null, 'Source ↗');
        source.href = lead.evidenceUrl;
        source.target = '_blank';
        source.rel = 'noreferrer';
        line.appendChild(source);
      }
      why.appendChild(line);
    }
    if (lead.research) {
      const line = el('p');
      line.appendChild(el('b', null, 'Research. '));
      line.appendChild(document.createTextNode(lead.research));
      why.appendChild(line);
    }
    wrap.appendChild(why);
    return wrap;
  }

  /* ---------- right column ---------- */

  function renderStatus() {
    const wrap = el('div', 'sec');
    wrap.appendChild(el('h6', null, 'Status'));

    const grid = el('div', 'stagegrid');
    for (const stage of STAGES) {
      const button = el('button', `stagebtn st-${stage.v}`);
      button.type = 'button';
      button.title = `${stage.hint} (${stage.key})`;
      button.setAttribute('aria-pressed', String(lead.stage === stage.v));
      button.appendChild(el('i', 'sw'));
      button.appendChild(el('span', null, stage.label));
      const stamped = stageStamp(lead, stage.v, events);
      if (stamped) button.appendChild(el('span', 'd', relTime(stamped)));
      button.addEventListener('click', () => setStage(stage.v));
      grid.appendChild(button);
    }
    wrap.appendChild(grid);

    const follow = el('div', 'follow');
    const label = el('label');
    label.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--muted)';
    label.appendChild(document.createTextNode('Follow-up'));
    const date = el('input');
    date.type = 'date';
    date.value = lead.followUp || '';
    date.setAttribute('aria-label', 'Follow-up date');
    date.addEventListener('change', () => guard(() => patchState({ follow_up: date.value || null })
      .then(() => { toast(date.value ? `Follow-up set for ${date.value}` : 'Follow-up cleared'); render(); })));
    label.appendChild(date);
    follow.appendChild(label);

    if (lead.followUp) {
      follow.appendChild(smallButton('Clear', () => guard(() => patchState({ follow_up: null })
        .then(() => { toast('Follow-up cleared'); render(); }))));
    }
    const due = dueReason(lead);
    if (due) follow.appendChild(el('span', 'duepill', `◷ Due now · ${due}`));

    const seen = openInfo(opens);
    if (seen) {
      const pill = el(
        'span',
        'seenpill',
        `◉ Opened ${seen.count}× · last ${relTime(seen.last)}`,
      );
      pill.title = 'Counted when a mail client loads the image in your email';
      follow.appendChild(pill);
    }
    wrap.appendChild(follow);
    return wrap;
  }

  function renderDetails() {
    const wrap = el('div', 'sec');
    wrap.appendChild(el('h6', null, 'Details'));

    const rows = [];
    const route = CONTACT_LABEL[lead.contactType] || lead.contactType || 'Contact';
    rows.push(['Contact', lead.contact || lead.email || '—', contactHref(lead)]);
    if (lead.email && lead.email !== lead.contact) rows.push(['Email', lead.email, `mailto:${lead.email}`]);
    if (lead.phone) rows.push(['Phone', lead.phone, `tel:${lead.phone.replace(/[^\d+]/g, '')}`]);
    if (lead.contactAlt) rows.push(['Also', lead.contactAlt, isUrl(lead.contactAlt) ? lead.contactAlt : null]);
    rows.push(['Route', route, null]);
    rows.push(['Category', [lead.category, lead.subcategory].filter(Boolean).join(' · '), null]);
    rows.push(['Area', [lead.city, lead.area].filter(Boolean).join(' · ') || '—', null]);
    if (lead.region) rows.push(['Region', lead.region, null]);
    rows.push(['Country', lead.country, null]);
    rows.push(['Languages', lead.languages.join(' / ') || '—', null]);
    rows.push(['Website', lead.domain || '—', lead.website || null]);
    rows.push(['List', host.listTitle(lead.dataset), null]);

    // `extra` is whatever the list's own researcher wrote down. Some of it
    // became a column of its own at import ("Region", "Market"), so anything
    // that repeats a row already shown — by name or by value — is dropped
    // rather than printed twice under two headings.
    const shown = new Set(rows.map(([key]) => key.toLowerCase()));
    const values = new Set(rows.map(([, value]) => value));
    for (const [key, value] of Object.entries(lead.extra)) {
      const text = String(value);
      if (shown.has(key.toLowerCase()) || values.has(text)) continue;
      rows.push([key, text, null]);
      shown.add(key.toLowerCase());
      values.add(text);
    }

    rows.push(['Follow-up', lead.followUp || 'none set', null]);
    rows.push(['Touched', lead.updatedAt ? relTime(lead.updatedAt) : 'never', null]);

    const list = el('dl', 'kv');
    for (const [key, value, href] of rows) {
      list.appendChild(el('dt', null, key));
      const dd = el('dd');
      if (href) {
        const link = el('a', null, value);
        link.href = href;
        if (/^https?:/i.test(href)) { link.target = '_blank'; link.rel = 'noreferrer'; }
        dd.appendChild(link);
      } else {
        dd.textContent = value;
      }
      list.appendChild(dd);
    }
    wrap.appendChild(list);
    return wrap;
  }

  function renderNotes() {
    const wrap = el('div', 'sec');
    const saved = el('span', 'saved-note', lead.notes ? 'Saved' : '');
    wrap.appendChild(sectionHead('Your notes', saved));

    const area = el('textarea', 'notesbox');
    area.value = lead.notes || '';
    area.placeholder = 'Anything you want to remember…';
    area.setAttribute('aria-label', 'Your notes about this lead');

    const save = debounce(async () => {
      try {
        await patchState({ notes: area.value });
        saved.textContent = `Saved ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
      } catch (error) {
        saved.textContent = errorText(error);
      }
    }, NOTES_DEBOUNCE_MS);

    area.addEventListener('input', () => { saved.textContent = 'Saving…'; save(); });
    wrap.appendChild(area);
    return wrap;
  }

  function renderTimeline() {
    const wrap = el('div', 'sec');
    wrap.appendChild(el('h6', null, 'What has happened'));

    const entries = [];
    for (const event of events) {
      if (!event?.at) continue;
      let text = '';
      if (event.kind === 'stage') text = `Moved to ${STAGE_BY[event.detail]?.label || event.detail}`;
      else if (event.kind === 'star') text = event.detail === '1' ? 'Starred' : 'Unstarred';
      else if (event.kind === 'note') text = 'Notes edited';
      else if (event.kind === 'followup') text = event.detail ? `Follow-up set for ${event.detail}` : 'Follow-up cleared';
      else if (event.kind === 'opened') text = 'Opened your email';
      else if (event.kind === 'replied') text = 'They replied';
      else text = event.kind;
      entries.push({ at: event.at, text });
    }
    for (const at of opens) entries.push({ at, text: 'A mail client loaded the image in your email' });

    entries.sort((a, b) => String(b.at).localeCompare(String(a.at)));

    const list = el('ol', 'timeline');
    if (!entries.length) {
      const item = el('li', 'tl');
      item.appendChild(el('span', 'when', '—'));
      item.appendChild(el('span', null, 'Nothing yet. Opening this lead is already its first move.'));
      list.appendChild(item);
    } else {
      for (const entry of entries.slice(0, 24)) {
        const item = el('li', 'tl');
        item.appendChild(el('span', 'when', `${formatDay(entry.at)} · ${relTime(entry.at)}`));
        item.appendChild(el('span', null, entry.text));
        list.appendChild(item);
      }
    }
    wrap.appendChild(list);
    return wrap;
  }

  /* ---------------- assembling ---------------- */

  /** Anything typed but not yet saved has to survive a repaint, so the
   *  editors are read back into `composed` before the DOM is thrown away. */
  function snapshot() {
    if (!composed) return;
    const subject = modal.querySelector('.subjbox');
    const body = modal.querySelector('.bodybox');
    if (subject || body) {
      composed = {
        ...composed,
        subject: subject ? subject.value : composed.subject,
        body: body ? body.value : composed.body,
      };
    }
  }

  /**
   * `fromServer` means `composed` was just replaced by a fresh compose, so
   * the editors on screen are the *old* draft and must not be read back over
   * it — that is what made Reset appear to do nothing. Every other repaint
   * (a stage change, a star, a follow-up) keeps what has been typed.
   */
  function render({ fromServer = false } = {}) {
    if (!fromServer) snapshot();
    clear(modal);
    modal.appendChild(renderHead());

    const grid = el('div', 'modal-grid');
    const left = el('div');
    left.appendChild(renderComposer());
    const review = renderReview();
    if (review) left.appendChild(review);
    const angle = renderAngle();
    if (angle) left.appendChild(angle);
    const why = renderWhy();
    if (why) left.appendChild(why);
    grid.appendChild(left);

    const right = el('div');
    right.appendChild(renderStatus());
    right.appendChild(renderDetails());
    right.appendChild(renderNotes());
    right.appendChild(renderTimeline());
    grid.appendChild(right);

    modal.appendChild(grid);
    modal.scrollTop = 0;
  }

  /* ---------------- actions ---------------- */

  async function guard(run) {
    if (busy) return;
    busy = true;
    try {
      await run();
    } catch (error) {
      toast(errorText(error));
    } finally {
      busy = false;
    }
  }

  function setStage(stage) {
    if (lead.stage === stage) return;
    guard(async () => {
      await patchState({ stage });
      const detail = await apiFetch(`/api/leads/${lead.uid}`);
      events = detail.lead?.events ?? events;
      toast(`${lead.name} → ${STAGE_BY[stage].label}`);
      render();
    });
  }

  function toggleStar() {
    guard(async () => {
      await patchState({ starred: !lead.starred });
      render();
    });
  }

  /**
   * Load (or reload) everything the popup shows. `composeOnly` keeps the
   * lead and its events and only recomposes — what a language or mode pill
   * needs.
   */
  async function reload({ composeOnly = false } = {}) {
    loadError = null;
    if (!composeOnly) composed = null;
    render();

    let fromServer = false;
    try {
      if (!composeOnly) {
        await loadDetail();
        // Looking at a lead is itself a move: the old app advanced an
        // untouched lead to "Looked at" the moment you opened it.
        if (lead.stage === 'new' && !advanced.has(lead.uid)) {
          advanced.add(lead.uid);
          await patchState({ stage: 'looked' });
          const again = await apiFetch(`/api/leads/${lead.uid}`);
          events = again.lead?.events ?? events;
        }
      }
      const languages = langsFor(lead);
      const lang = languages.includes(ui.lang) ? ui.lang : languages[0];
      ui.lang = lang;
      composed = await fetchCompose(lang, ui.mode);
      fromServer = true;
    } catch (error) {
      loadError = errorText(error);
    }
    render({ fromServer });
  }

  function step(delta) {
    const next = index + delta;
    if (next < 0 || next >= leads.length) return;
    index = next;
    lead = leads[index];
    events = [];
    opens = [];
    drafts = {};
    ui.mode = 'email';
    ui.lang = null;
    ui.toName = null;
    reload();
  }

  /* ---------------- keyboard ---------------- */

  function onKeydown(event) {
    const tag = (event.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === 'ArrowLeft' || event.key === 'k') { event.preventDefault(); step(-1); return; }
    if (event.key === 'ArrowRight' || event.key === 'j') { event.preventDefault(); step(1); return; }
    if (event.key === 's') { event.preventDefault(); toggleStar(); return; }
    const stage = STAGES.find((s) => s.key === event.key);
    if (stage) { event.preventDefault(); setStage(stage.v); }
  }

  document.addEventListener('keydown', onKeydown);
  stopListening = () => document.removeEventListener('keydown', onKeydown);

  reload();
  return close;
}
