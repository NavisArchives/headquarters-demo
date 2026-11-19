import { el, emptyState } from '../dom.js';
import { apiFetch } from '../api.js';
import { toast } from '../leads-ui.js';

const request = (path, body, method = 'POST') => apiFetch(path, {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
function button(label, action, primary = false) {
  const node = el('button', `btn small${primary ? ' primary' : ''}`, label);
  node.type = 'button';
  node.addEventListener('click', async () => {
    node.disabled = true;
    try { await action(); } catch (error) { toast(error.message); } finally { node.disabled = false; }
  });
  return node;
}
function field(parent, label, value, type = 'text') {
  const wrap = el('label', 'ow-field');
  wrap.append(el('span', null, label));
  const input = el(type === 'textarea' ? 'textarea' : 'input', 'text-input');
  if (type !== 'textarea') input.type = type;
  input.value = value;
  wrap.append(input);
  parent.append(wrap);
  return input;
}
function card(title) {
  const node = el('section', 'card ow-card');
  node.append(el('h2', null, title));
  return node;
}

export async function renderDailyPlanner({ refresh, reviewBatch }) {
  const [{ senders }, { batches }, { day }] = await Promise.all([
    apiFetch('/api/outreach/senders'), apiFetch('/api/outreach/batches'), apiFetch('/api/outreach/cockpit'),
  ]);
  const root = el('div', 'ow-stack');
  const planner = card('Today’s batch');
  planner.append(el('p', 'hint', 'HQ builds the draft from approved templates. Your edits are saved immediately. Review and approval come before any external scheduling.'));
  const sender = el('select', 'text-input');
  sender.setAttribute('aria-label', 'Batch sender');
  for (const account of senders) {
    const option = el('option', null, `${account.email} · ${account.daily_limit}/day${account.paused ? ' · paused' : ''}`);
    option.value = account.email;
    sender.append(option);
  }
  planner.append(sender);
  const chosenDay = field(planner, 'Day', day, 'date');
  planner.append(button("Build today's batch", async () => {
    if (!sender.value) { toast('Configure a sender first'); return; }
    const { batch } = await request('/api/outreach/batches/build', { day: chosenDay.value, sender: sender.value });
    toast(`${batch.items.length} emails saved in your draft`);
    await refresh();
  }, true));
  root.append(planner);

  for (const summary of batches.filter((batch) => batch.status === 'draft')) {
    let { batch } = await apiFetch(`/api/outreach/batches/${summary.id}`);
    let pending = Promise.resolve();
    const draft = card(`${batch.day} · ${batch.items.length} draft emails`);
    draft.dataset.batchId = batch.id;
    draft.dataset.draftCount = String(batch.items.length);
    draft.append(el('p', 'hint', `From ${batch.sender} · kept on the server`));
    const hash = el('p', 'hint');
    hash.style.overflowWrap = 'anywhere';
    hash.textContent = `sha256 ${batch.content_hash}`;
    draft.append(hash);
    const list = el('div', 'ow-review');
    if (!batch.items.length) list.append(emptyState('No eligible emails', 'Read the held reasons below, or review your sender and lead records.'));
    for (const item of batch.items) {
      const row = el('article', 'ow-message');
      row.append(el('h3', null, `${item.recipient} · Step ${item.step} · ${item.lang}`));
      const subject = field(row, 'Subject', item.subject);
      subject.readOnly = item.step > 1;
      const body = field(row, 'Full email', item.body, 'textarea');
      body.rows = 10;
      const persist = () => {
        const patch = { uid: item.uid, subject: subject.value, body: body.value };
        pending = pending.then(async () => {
          const saved = await request(`/api/outreach/batches/${batch.id}`, { ...patch, content_hash: batch.content_hash }, 'PATCH');
          batch = saved.batch;
          hash.textContent = `sha256 ${batch.content_hash}`;
        }).catch((error) => toast(`Edit was not saved: ${error.message}`));
      };
      subject.addEventListener('input', persist);
      body.addEventListener('input', persist);
      row.append(button('Remove', async () => {
        await pending;
        const saved = await request(`/api/outreach/batches/${batch.id}`, {
          uid: item.uid, content_hash: batch.content_hash, remove: true,
        }, 'PATCH');
        batch = saved.batch;
        toast('Email removed');
        await refresh();
      }));
      list.append(row);
    }
    draft.append(list, button('Review full batch', async () => {
      await pending;
      await reviewBatch(batch.id, refresh);
    }));
    const skipped = JSON.parse(batch.skipped_json || '[]');
    if (skipped.length) {
      const details = el('details');
      details.append(el('summary', null, `${skipped.length} held or outside the sender limit`));
      for (const row of skipped) details.append(el('p', 'hint', `${row.name || row.uid}: ${row.reasons.join(' · ').replaceAll('_', ' ')}`));
      draft.append(details);
    }
    root.append(draft);
  }

  const config = card('Sender limits');
  const email = field(config, 'Sender email', '', 'email');
  const limit = field(config, 'Daily limit (0–280)', '20', 'number');
  const reason = field(config, 'Pause reason', 'Review warm-up and sender health');
  config.append(button('Save paused sender', async () => {
    await request('/api/outreach/senders', { email: email.value, daily_limit: Number(limit.value), paused: true, reason: reason.value }, 'PUT');
    toast('Sender saved paused. Your drafts are kept.');
    await refresh();
  }));
  for (const account of senders) config.append(button(`${account.paused ? 'Allow approval' : 'Pause'} · ${account.email}`, async () => {
    await request('/api/outreach/senders', { ...account, paused: !account.paused }, 'PUT');
    toast('Sender settings saved. Your drafts are kept.');
    await refresh();
  }));
  root.append(config);
  return root;
}
