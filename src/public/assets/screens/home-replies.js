import { el } from '../dom.js';
import { apiFetch } from '../api.js';
import { toast } from '../leads-ui.js';
import { openTimeline } from './outreach.js';

function button(label, action) {
  const node = el('button', 'btn small', label);
  node.type = 'button';
  node.addEventListener('click', async () => {
    node.disabled = true;
    try { await action(); } catch (error) { toast(error.message); } finally { node.disabled = false; }
  });
  return node;
}

export async function homeRepliesPanel() {
  const panel = el('section', 'home-replies');
  panel.setAttribute('aria-label', 'Replies first');
  const count = (value, uids = []) => {
    panel.dataset.attentionCount = String(value);
    panel.dataset.replyUids = JSON.stringify(uids);
    panel.dispatchEvent(new CustomEvent('hq:reply-count'));
  };
  let loading = false;
  let queued = false;
  const paint = async () => {
    if (loading) { queued = true; return; }
    loading = true;
    try {
      const inbox = await apiFetch('/api/outreach/replies');
      count(inbox.warm.length + inbox.declined.length, [...inbox.warm, ...inbox.declined].map((row) => row.uid));
      panel.replaceChildren(el('h3', null, 'Replies first'), el('p', 'hint', inbox.mail_sync));
      if (!inbox.warm.length && !inbox.declined.length) panel.append(el('p', 'hint', 'No recorded conversations need an answer.'));
      const append = (row) => {
        const item = el('article', 'home-reply');
        item.append(el('b', null, row.name), el('p', 'hint', `${row.stage} · ${row.reply_at ? new Date(row.reply_at).toLocaleString() : 'Reply time not recorded'}`));
        if (row.summary) item.append(el('p', null, row.summary));
        const actions = el('div', 'ow-actions');
        const open = button('Open thread', () => window.open(row.thread_href, '_blank', 'noopener,noreferrer'));
        if (!row.thread_href) { open.disabled = true; open.title = 'Thread ID not recorded. History shows the available evidence.'; }
        actions.append(open, button('History', () => openTimeline(row.uid)));
        if (row.can_pass) actions.append(button('Pass', async () => {
          await apiFetch(`/api/leads/${row.uid}/state`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stage: 'passed', follow_up: null }) });
          toast(`${row.name} passed. No future follow-up.`);
          await paint();
        }));
        item.append(actions);
        panel.append(item);
      };
      inbox.warm.forEach(append);
      if (inbox.declined.length) {
        panel.append(el('h3', null, 'Recorded refusals'));
        inbox.declined.forEach(append);
      }
    } catch (error) {
      count(1);
      panel.replaceChildren(el('h3', null, 'Replies could not be loaded'),
        el('p', 'hint', 'Your recorded conversations are unavailable. This does not mean there are no replies.'), button('Try replies again', paint));
      toast(error.message);
    } finally {
      loading = false;
      if (queued) { queued = false; void paint(); }
    }
  };
  await paint();
  const timer = setInterval(() => {
    if (!panel.isConnected) { clearInterval(timer); return; }
    if (!document.hidden && !document.querySelector('.scrim')
      && !document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) void paint();
  }, 60000);
  return panel;
}
