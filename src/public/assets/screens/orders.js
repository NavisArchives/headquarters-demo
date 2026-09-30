// The order card on a project page: what this client is charged for here, in
// what rhythm, what has accrued since, and the one button that turns it into
// a draft invoice.
//
// Four rhythms, from the API: `once` (a build, a package), `monthly` (care,
// hosting), `daily` (a shoot day, an editing day) and `hourly` (a session, a
// shift). The card never invents money — every figure comes from the order's
// own entries.
import { el, emptyState } from '../dom.js';
import { apiFetch } from '../api.js';
import { toast, openModal } from '../leads-ui.js';
import { money, shortMoney, centsFromEuros } from '../finance-lib.js';

const KIND_LABEL = { once: 'one-off', monthly: 'per month', daily: 'per day', hourly: 'per hour' };
// The two kinds you log by hand, and the words each one is counted in.
const UNIT = {
  daily: { one: 'day', many: 'days', title: 'Log a day', button: '+ Day worked', step: '0.5', preset: 1 },
  hourly: { one: 'hour', many: 'hours', title: 'Log hours', button: '+ Hours worked', step: '0.25', preset: 1 },
};
const countOf = (kind, n) => `${n} ${n === 1 ? UNIT[kind].one : UNIT[kind].many}`;
const day = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString('en', { day: 'numeric', month: 'short' }) : '');

function rateLine(line) {
  const row = el('div', 'ord-line');
  const text = el('div', 'ord-line__text');
  text.append(el('b', null, line.description));
  const meta = line.kind === 'once' && line.quantity !== 1 ? `${line.quantity} × ${money(line.unit_cents)}` : KIND_LABEL[line.kind];
  text.append(el('small', null, meta));
  row.append(text);
  row.append(el('span', `ord-rate k-${line.kind}`, money(line.unit_cents)));
  return row;
}

/** A small form in a pop-up, the way everything else in HQ asks a question. */
function ask(title, fields, onSubmit) {
  const { modal, close } = openModal({ className: 'narrow', label: title });
  const head = el('div', 'modal-head');
  const heading = el('div');
  heading.append(el('div', 'crumb', 'Order'), el('h2', null, title));
  head.append(heading);
  const nav = el('div', 'navbtns');
  const x = el('button', 'x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.addEventListener('click', close);
  nav.append(x);
  head.append(nav);
  modal.append(head);

  const form = el('form', 'ord-form');
  const controls = new Map();
  for (const field of fields) {
    const wrap = el('label', 'field');
    wrap.append(el('span', 'label', field.label));
    let control;
    if (field.type === 'select') {
      control = el('select', 'text-input');
      for (const [value, text] of field.options) {
        const option = el('option', null, text);
        option.value = value;
        control.append(option);
      }
      if (field.value) control.value = field.value;
    } else {
      control = el('input', 'text-input');
      control.type = field.type || 'text';
      if (field.value !== undefined) control.value = field.value;
      if (field.placeholder) control.placeholder = field.placeholder;
      if (field.step) control.step = field.step;
    }
    controls.set(field.name, control);
    wrap.append(control);
    form.append(wrap);
  }
  const actions = el('div', 'sendrow');
  const save = el('button', 'btn primary', 'Save');
  save.type = 'submit';
  actions.append(save);
  form.append(actions);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      const values = Object.fromEntries([...controls].map(([key, node]) => [key, node.value]));
      await onSubmit(values);
      close();
    } catch (error) {
      toast(error?.message || 'That could not be saved');
      save.disabled = false;
    }
  });
  modal.append(form);
  const first = controls.values().next().value;
  if (first) first.focus();
}

/**
 * The card. `slug` is the project; `clients` is the list the picker offers
 * when there is no order yet. Re-renders itself in place after every change,
 * so the figures on screen are always the ones in the database.
 */
export async function orderCard(slug, { navigate, clients = [], orderId = null, onChange } = {}) {
  const card = el('section', 'card ord-card');

  async function load() {
    if (orderId) {
      const one = await apiFetch(`/api/finance/orders/${orderId}`);
      return one?.order ?? null;
    }
    const body = await apiFetch(`/api/finance/orders?slug=${encodeURIComponent(slug)}`);
    const list = body?.orders ?? [];
    if (!list.length) return null;
    const full = await apiFetch(`/api/finance/orders/${list[0].id}`);
    return full?.order ?? null;
  }

  async function refresh() {
    const order = await load().catch(() => null);
    paint(order);
    onChange?.();
  }

  function paint(order) {
    card.replaceChildren();
    const eyebrow = el('p', 'eyebrow');
    eyebrow.append(document.createTextNode('Order'));
    card.append(eyebrow);

    if (!order) {
      card.append(emptyState(
        'No order yet',
        'An order says what this client is charged for on this project: a one-off build, a monthly fee, a day rate — or all three.',
      ));
      if (clients.length) {
        const add = el('button', 'btn primary small', 'Start an order');
        add.type = 'button';
        add.addEventListener('click', () => ask('Start an order', [
          { name: 'client_id', label: 'Client', type: 'select', options: clients.map((c) => [String(c.id), c.name]) },
          { name: 'title', label: 'What is it for', placeholder: 'Website and care' },
          { name: 'started_on', label: 'Starts on', type: 'date', value: new Date().toISOString().slice(0, 10) },
        ], async (values) => {
          await apiFetch('/api/finance/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...values, client_id: Number(values.client_id), slug }),
          });
          toast('Order started');
          await refresh();
        }));
        card.append(add);
      } else {
        card.append(el('p', 'hint', 'Add a client in Finance first — an order belongs to one.'));
      }
      return;
    }

    eyebrow.append(el('span', 'n', `${order.client_name}${order.status === 'ended' ? ' · ended' : ''}`));

    const t = order.totals ?? {};
    const figures = el('div', 'ord-figs');
    const fig = (value, label, cls = '') => {
      const f = el('div', `ord-fig ${cls}`.trim());
      f.append(el('b', null, value), el('span', null, label));
      return f;
    };
    if (t.monthly_cents) figures.append(fig(shortMoney(t.monthly_cents), 'per month'));
    if (t.day_rate_cents) figures.append(fig(shortMoney(t.day_rate_cents), 'per day'));
    if (t.hour_rate_cents) figures.append(fig(shortMoney(t.hour_rate_cents), 'per hour'));
    if (t.days_logged) figures.append(fig(String(t.days_logged), t.days_logged === 1 ? 'day logged' : 'days logged'));
    if (t.hours_logged) figures.append(fig(String(t.hours_logged), t.hours_logged === 1 ? 'hour logged' : 'hours logged'));
    figures.append(fig(shortMoney(t.uninvoiced_cents ?? 0), 'not yet invoiced', t.uninvoiced_cents ? 'is-due' : ''));
    card.append(figures);

    const lines = el('div', 'ord-lines');
    for (const line of order.lines) {
      const row = rateLine(line);
      const remove = el('button', 'ord-x', '✕');
      remove.type = 'button';
      remove.title = `Remove ${line.description}`;
      remove.setAttribute('aria-label', `Remove ${line.description}`);
      remove.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/finance/orders/${order.id}/lines/${line.id}`, { method: 'DELETE' });
          toast('Line removed');
          await refresh();
        } catch (error) { toast(error?.message || 'That line could not be removed'); }
      });
      row.append(remove);
      lines.append(row);
    }
    if (!order.lines.length) lines.append(el('p', 'hint', 'Nothing is charged yet. Add what was agreed.'));
    card.append(lines);

    const actions = el('div', 'ord-actions');
    const addLine = el('button', 'btn small', '+ Charge');
    addLine.type = 'button';
    addLine.title = 'Add something this client is charged for';
    addLine.addEventListener('click', () => ask('Add a charge', [
      { name: 'kind', label: 'How often', type: 'select', options: [['once', 'One-off'], ['monthly', 'Every month'], ['daily', 'Per day worked'], ['hourly', 'Per hour worked']] },
      { name: 'description', label: 'What it is', placeholder: 'Shoot day' },
      { name: 'amount', label: 'Amount (€)', type: 'number', step: '0.01', placeholder: '450' },
      { name: 'quantity', label: 'How many (one-off only)', type: 'number', step: '0.5', value: '1' },
    ], async (values) => {
      await apiFetch(`/api/finance/orders/${order.id}/lines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: values.kind,
          description: values.description,
          unit_cents: centsFromEuros(values.amount, 'amount'),
          quantity: Number(values.quantity) || 1,
        }),
      });
      toast('Charge added');
      await refresh();
    }));
    actions.append(addLine);

    for (const kind of ['daily', 'hourly']) {
      const logged = order.lines.filter((l) => l.kind === kind);
      if (!logged.length) continue;
      const unit = UNIT[kind];
      const log = el('button', 'btn small', unit.button);
      log.type = 'button';
      log.title = `Log ${unit.many} against the ${unit.one} rate`;
      log.addEventListener('click', () => ask(unit.title, [
        { name: 'line_id', label: 'Rate', type: 'select', options: logged.map((l) => [String(l.id), `${l.description} · ${money(l.unit_cents)}`]) },
        { name: 'happened_on', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) },
        { name: 'quantity', label: `How many ${unit.many}`, type: 'number', step: unit.step, value: String(unit.preset) },
        { name: 'description', label: 'Note (optional)', placeholder: '' },
      ], async (values) => {
        const quantity = Number(values.quantity) || 1;
        await apiFetch(`/api/finance/orders/${order.id}/${kind === 'hourly' ? 'hours' : 'days'}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...values, line_id: Number(values.line_id), quantity }),
        });
        toast(`${countOf(kind, quantity)} logged`);
        await refresh();
      }));
      actions.append(log);
    }

    if (t.uninvoiced_count) {
      const invoice = el('button', 'btn primary small', `Invoice ${shortMoney(t.uninvoiced_cents)}`);
      invoice.type = 'button';
      invoice.title = 'Put everything not yet invoiced on a new draft';
      invoice.addEventListener('click', async () => {
        invoice.disabled = true;
        try {
          const made = await apiFetch(`/api/finance/orders/${order.id}/invoice`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
          });
          toast('Draft invoice created');
          if (made?.invoice?.id) navigate?.(`/finance/${made.invoice.id}`);
          else await refresh();
        } catch (error) {
          toast(error?.message || 'That could not be invoiced');
          invoice.disabled = false;
        }
      });
      actions.append(invoice);
    }
    card.append(actions);

    const pending = order.entries.filter((e) => !e.invoice_id);
    if (pending.length) {
      const list = el('div', 'ord-entries');
      list.append(el('p', 'ord-entries__head', 'Waiting to be invoiced'));
      for (const entry of pending.slice(0, 8)) {
        const row = el('div', 'ord-entry');
        row.append(el('span', 'ord-entry__what', entry.period ? `${entry.description} · ${entry.period}` : entry.description));
        const when = UNIT[entry.kind] && entry.quantity !== 1
          ? `${day(entry.happened_on)} · ${countOf(entry.kind, entry.quantity)}`
          : day(entry.happened_on);
        row.append(el('span', 'ord-entry__when', when));
        row.append(el('span', 'ord-entry__sum', money(Math.round(entry.unit_cents * entry.quantity))));
        list.append(row);
      }
      if (pending.length > 8) list.append(el('p', 'hint', `and ${pending.length - 8} more`));
      card.append(list);
    }
  }

  paint(await load().catch(() => null));
  return card;
}

/** The same card, in a pop-up — for an order that has no project page yet. */
export async function openOrderPopup(orderId, { navigate, onChange } = {}) {
  const { modal, close } = openModal({ className: 'narrow', label: 'Order' });
  const head = el('div', 'modal-head');
  const heading = el('div');
  heading.append(el('div', 'crumb', 'Finance'), el('h2', null, 'Order'));
  head.append(heading);
  const nav = el('div', 'navbtns');
  const x = el('button', 'x', '\u2715');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.addEventListener('click', () => { close(); onChange?.(); });
  nav.append(x);
  head.append(nav);
  modal.append(head);
  modal.append(await orderCard(null, { navigate, orderId }));
}

/** Belgium, the Netherlands, France and Luxembourg by name; anything else
 *  keeps the invoice default, which the client screen can correct. */
const COUNTRY_CODE = {
  belgium: 'BE', belgië: 'BE', belgique: 'BE',
  netherlands: 'NL', nederland: 'NL',
  france: 'FR', luxembourg: 'LU', germany: 'DE', deutschland: 'DE',
};

function initialsFrom(name) {
  const words = String(name || '').split(/[^A-Za-zÀ-ÿ0-9]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return letters || 'CL';
}

/**
 * A lead that said yes becomes work: the client is created from what the lead
 * already told us, and an order is opened for it. Nothing is invented — every
 * field comes from the lead's own row, and the lead is marked accepted so the
 * pipeline and the money agree with each other.
 */
export async function leadToProject(lead, { navigate, onChange } = {}) {
  const clients = await apiFetch('/api/finance/clients').then((b) => b?.clients ?? []).catch(() => []);
  const existing = clients.find((c) => (lead.email && c.email && c.email.toLowerCase() === lead.email.toLowerCase())
    || c.name.trim().toLowerCase() === String(lead.name || '').trim().toLowerCase());

  ask('Turn this lead into a project', [
    { name: 'client', label: 'Client', type: 'select', options: [
      ...(existing ? [[String(existing.id), `${existing.name} (already a client)`]] : []),
      ['new', existing ? `Create another client called ${lead.name}` : `Create the client ${lead.name}`],
      ...clients.filter((c) => c.id !== existing?.id).map((c) => [String(c.id), c.name]),
    ] },
    { name: 'title', label: 'What the project is', value: lead.name || '' },
    { name: 'started_on', label: 'Starts on', type: 'date', value: new Date().toISOString().slice(0, 10) },
  ], async (values) => {
    let clientId = Number(values.client);
    if (values.client === 'new') {
      const made = await apiFetch('/api/finance/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: lead.name,
          initials: initialsFrom(lead.name),
          email: lead.email || null,
          address: [lead.city, lead.area].filter(Boolean).join(', ') || null,
          country: COUNTRY_CODE[String(lead.country || '').toLowerCase()] || 'BE',
        }),
      });
      clientId = made?.client?.id;
    }
    const notes = [
      lead.website ? `Site: ${lead.website}` : null,
      lead.languages?.length ? `Languages: ${lead.languages.join(' / ')}` : null,
      lead.category ? `From the ${lead.category} list` : null,
      `Lead: ${lead.uid}`,
    ].filter(Boolean).join('\n');
    const order = await apiFetch('/api/finance/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, title: values.title, started_on: values.started_on, notes }),
    });
    // The pipeline and the money agree: a lead that became work is accepted.
    if (lead.stage !== 'won') {
      await apiFetch(`/api/leads/${lead.uid}/state`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage: 'won' }),
      }).catch(() => {});
    }
    toast(`${lead.name} is a project now — add what they are charged for`);
    onChange?.();
    await openOrderPopup(order?.order?.id, { navigate });
  });
}

/** A mission that turned out to be a piece of paid work. */
export async function missionToProject(mission, { navigate, onChange } = {}) {
  const clients = await apiFetch('/api/finance/clients').then((b) => b?.clients ?? []).catch(() => []);
  if (!clients.length) { toast('Add a client in Finance first — an order belongs to one'); return; }
  ask('Turn this mission into a project', [
    { name: 'client_id', label: 'Client', type: 'select', options: clients.map((c) => [String(c.id), c.name]) },
    { name: 'title', label: 'What the project is', value: mission.title || '' },
    { name: 'started_on', label: 'Starts on', type: 'date', value: new Date().toISOString().slice(0, 10) },
  ], async (values) => {
    const order = await apiFetch('/api/finance/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: Number(values.client_id),
        slug: mission.slug || null,
        title: values.title,
        started_on: values.started_on,
        notes: [mission.detail, `Mission #${mission.id}`].filter(Boolean).join('\n\n'),
      }),
    });
    toast('Project opened from the mission');
    onChange?.();
    await openOrderPopup(order?.order?.id, { navigate });
  });
}

/** Every order, for the Finance screen: one row each, newest first. */
export async function ordersSection(navigate) {
  const card = el('section', 'card');
  const eyebrow = el('p', 'eyebrow');
  eyebrow.append(document.createTextNode('Orders'));
  card.append(eyebrow);

  const body = el('div', 'ord-list');
  card.append(body);

  async function paint() {
    body.replaceChildren();
    const list = await apiFetch('/api/finance/orders').then((b) => b?.orders ?? []).catch(() => []);
    eyebrow.querySelectorAll('.n').forEach((n) => n.remove());
    eyebrow.append(el('span', 'n', `${list.length}`));
    if (!list.length) {
      body.append(el('p', 'hint', 'An order says what a client is charged for on one project — a build, a monthly fee, a day rate. Start one from a project page, a lead or a mission.'));
      return;
    }
    for (const order of list) {
      const row = el('button', 'ord-row');
      row.type = 'button';
      const text = el('span', 'ord-row__text');
      text.append(el('b', null, order.title || 'Untitled order'));
      text.append(el('small', null, [order.client_name, order.project_name || order.slug, order.status === 'ended' ? 'ended' : null].filter(Boolean).join(' · ')));
      row.append(text);
      row.append(el('span', 'ord-row__when', order.started_on));
      row.addEventListener('click', () => openOrderPopup(order.id, { navigate, onChange: paint }));
      body.append(row);
    }
  }
  await paint();
  return card;
}
