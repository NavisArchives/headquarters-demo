import { el, hero, emptyState } from '../dom.js';
import { apiFetch } from '../api.js';
import { input, select, button, modal, send, notice, money } from '../forms.js';
const base = '/api/finance';
const treatments = [['standard', 'Standard · 21%'], ['reverse_charge', 'Reverse charge · 0%'], ['exempt_small', 'Small business exemption · 0%'], ['export', 'Export · 0%']];
const mentions = { reverse_charge: 'BTW verlegd — intracommunautaire dienst', exempt_small: 'Bijzondere vrijstellingsregeling kleine ondernemingen', export: 'Export outside the EU' };

export async function renderFinance() {
  // The page is one column on the dashboard's own gap: header row, the three
  // totals, the invoices panel. The action pills live inside the header row
  // (as on Leads) rather than floating between it and the cards below.
  const root = el('div', 'grid');
  const head = hero('Money', 'in', 'Clients, invoices and payments · amounts in EUR');
  const actions = el('div', 'hero-actions');
  head.append(actions);
  const totals = el('div', 'grid g-cards');
  const list = el('section', 'card invoices');
  let clients = [];
  async function refresh() {
    const [overview, customerData, invoiceData] = await Promise.all([apiFetch(`${base}/overview`), apiFetch(`${base}/clients`), apiFetch(`${base}/invoices`)]);
    clients = customerData.clients;
    totals.replaceChildren();
    for (const [label, key] of [['Outstanding', 'outstanding_cents'], ['Overdue', 'overdue_cents'], ['Paid this year', 'paid_this_year_cents']]) {
      const card = el('section', 'card stat'); card.append(el('p', 'eyebrow', label), el('h2', null, money(overview[key]))); totals.append(card);
    }
    list.replaceChildren(el('h2', null, 'Invoices'));
    const rows = el('div', 'invoice-rows');
    if (!invoiceData.invoices.length) list.append(emptyState('Your first invoice starts here', 'Create a client, then a draft invoice. Numbers are assigned when you issue it.'));
    for (const invoice of invoiceData.invoices) {
      const row = el('div', 'invoice-row');
      row.append(el('p', null, `${invoice.number || 'Draft'} · ${invoice.subject || 'Untitled'} · ${clients.find(c => c.id === invoice.client_id)?.name || ''} · ${money(invoice.total_cents)} · ${invoice.overdue ? 'Overdue' : invoice.computed_status}`), button('Open invoice', () => openInvoice(invoice.id, clients, refresh)));
      rows.append(row);
    }
    if (invoiceData.invoices.length) list.append(rows);
  }
  actions.append(button('New invoice', async () => {
    if (!clients.length) { await clientEditor(null, refresh); return; }
    const dialog = modal('New draft invoice');
    const client = select('Client', clients.map(c => [String(c.id), c.name]), String(clients[0].id));
    const subject = input('Subject / campaign');
    const po = input('PO number');
    const vat = select('VAT treatment', [['', 'Choose treatment'], ...treatments]);
    dialog.append(client.wrap, subject.wrap, po.wrap, vat.wrap, el('p', 'hint', 'Choose the VAT treatment confirmed for your business and this client.'), button('Create draft', async () => {
      if (!vat.control.value) throw new Error('Choose a VAT treatment');
      const { invoice } = await send(`${base}/invoices`, 'POST', { client_id: Number(client.control.value), subject: subject.control.value, po_number: po.control.value || null, vat_treatment: vat.control.value });
      dialog.close(); await refresh(); await openInvoice(invoice.id, clients, refresh);
    }, 'btn primary'));
  }, 'btn primary'), button('Clients', async () => {
    const dialog = modal('Clients');
    dialog.append(button('Add client', () => clientEditor(null, async () => { dialog.close(); await refresh(); })));
    for (const client of clients) dialog.append(button(client.name, () => clientEditor(client, async () => { dialog.close(); await refresh(); })));
  }), button('Invoice details', issuerEditor));
  root.append(head, totals, list); await refresh(); return root;
}

async function clientEditor(client, refresh) {
  const dialog = modal(client ? 'Edit client' : 'New client');
  const fields = {};
  for (const [key, label] of [['name', 'Name'], ['initials', 'Initials for invoice number'], ['email', 'Email'], ['address', 'Address'], ['country', 'Country code'], ['vat_number', 'VAT number'], ['company_reg', 'Company registration']]) {
    fields[key] = input(label, client?.[key] ?? (key === 'country' ? 'BE' : '')); dialog.append(fields[key].wrap);
  }
  dialog.append(button('Save client', async () => {
    const data = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.control.value]));
    await send(`${base}/clients${client ? `/${client.id}` : ''}`, client ? 'PATCH' : 'POST', data);
    dialog.close(); await refresh();
  }, 'btn primary'));
}
async function issuerEditor() {
  const { issuer } = await apiFetch(`${base}/issuer`);
  const dialog = modal('Your invoice details');
  const fields = {};
  for (const key of ['name', 'address', 'vat_number', 'company_reg', 'phone', 'email', 'payment_name', 'iban', 'bic']) {
    fields[key] = input(key.replaceAll('_', ' '), issuer[key]); dialog.append(fields[key].wrap);
  }
  dialog.append(button('Save details', async () => {
    await send(`${base}/issuer`, 'PUT', { ...issuer, ...Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.control.value])) });
    notice(dialog, 'Saved');
  }, 'btn primary'));
}
async function openInvoice(id, clients, refresh) {
  const [{ invoice }, { issuer }] = await Promise.all([apiFetch(`${base}/invoices/${id}`), apiFetch(`${base}/issuer`)]);
  const dialog = modal(invoice.number || 'Draft invoice');
  if (!invoice.number) {
    const subject = input('Subject', invoice.subject);
    const po = input('PO number', invoice.po_number);
    const notes = input('Notes', invoice.notes, 'textarea');
    const vat = select('VAT treatment', treatments, invoice.vat_treatment);
    dialog.append(subject.wrap, po.wrap, notes.wrap, vat.wrap);
    const lineList = el('div', 'invoice-lines'); const rows = [];
    function addLine(line = {}) {
      const row = el('div', 'invoice-line');
      const description = input('Description', line.description);
      const qty = input('Quantity', line.quantity ?? 1, 'number'); qty.control.step = '0.01'; qty.control.min = '0.01';
      const price = input('Unit price (€)', ((line.unit_cents ?? 0) / 100).toFixed(2), 'number'); price.control.step = '0.01'; price.control.min = '0';
      const noCharge = select('No charge', [['0', 'No'], ['1', 'Yes']], String(line.no_charge || 0));
      const entry = { row, description, qty, price, noCharge }; rows.push(entry);
      row.append(description.wrap, qty.wrap, price.wrap, noCharge.wrap, button('Remove', () => { row.remove(); rows.splice(rows.indexOf(entry), 1); }));
      lineList.append(row);
    }
    for (const line of invoice.lines.length ? invoice.lines : [{}]) addLine(line);
    dialog.append(lineList, button('Add line', () => addLine()));
    async function save() {
      const lines = rows.map(r => ({ description: r.description.control.value, qty: Number(r.qty.control.value), unit_cents: Math.round(Number(r.price.control.value) * 100), no_charge: r.noCharge.control.value === '1' }));
      if (!lines.length || lines.some(l => !l.description.trim() || l.qty <= 0 || !Number.isFinite(l.qty) || !Number.isSafeInteger(l.unit_cents) || l.unit_cents < 0)) throw new Error('Each line needs a description, positive quantity and valid price');
      await send(`${base}/invoices/${id}`, 'PATCH', { subject: subject.control.value, po_number: po.control.value || null, notes: notes.control.value, vat_treatment: vat.control.value });
      await send(`${base}/invoices/${id}/lines`, 'PUT', { lines });
    }
    dialog.append(button('Save draft', async () => { await save(); notice(dialog, 'Draft saved'); await refresh(); }, 'btn primary'));
    const confirm = input('I checked issuer details, VAT treatment, and that numbering can start at the next HQ number', '', 'checkbox');
    dialog.append(confirm.wrap, button('Issue invoice', async () => {
      if (!confirm.control.checked) throw new Error('Check the invoice details and numbering before issuing');
      await save(); await send(`${base}/invoices/${id}/issue`, 'POST', {}); dialog.close(); await refresh(); await openInvoice(id, clients, refresh);
    }), button('Delete draft', async () => { await send(`${base}/invoices/${id}`, 'DELETE', {}); dialog.close(); await refresh(); }));
    return;
  }
  const printable = el('article', 'invoice-print');
  printable.append(el('h1', null, `Invoice ${invoice.number}`));
  if (invoice.status === 'void') printable.append(el('h2', null, 'VOID'));
  const addresses = el('div', 'addresses');
  addresses.append(el('p', null, `${issuer.name}\n${issuer.address}\nVAT ${issuer.vat_number}\n${issuer.email}`), el('p', null, `${invoice.client?.name}\n${invoice.client?.address || ''}\n${invoice.client?.country || ''}\nVAT ${invoice.client?.vat_number || '—'}\n${invoice.client?.company_reg || ''}`));
  printable.append(addresses, el('h2', null, invoice.subject), el('p', null, `Issued ${invoice.issued_on} · Due ${invoice.due_on}${invoice.po_number ? ` · PO ${invoice.po_number}` : ''}`));
  const table = el('table');
  const head = el('tr'); for (const title of ['Description', 'Quantity', 'Unit price', 'Amount']) head.append(el('th', null, title)); table.append(head);
  for (const line of invoice.lines) { const row = el('tr'); for (const value of [line.description, line.quantity, money(line.unit_cents), line.no_charge ? 'NO CHARGE' : money(line.amount_cents)]) row.append(el('td', null, value)); table.append(row); }
  printable.append(table, el('p', null, `Subtotal ${money(invoice.subtotal_cents)} · VAT ${money(invoice.vat_cents)}`), el('h2', null, `Total ${money(invoice.total_cents)}`));
  if (mentions[invoice.vat_treatment]) printable.append(el('p', null, mentions[invoice.vat_treatment]));
  printable.append(el('p', null, invoice.notes), el('p', null, `Pay to ${issuer.payment_name} · IBAN ${issuer.iban} · BIC ${issuer.bic}\nReference: ${invoice.number}`));
  dialog.append(printable, button('Print / Save PDF', () => window.print()));
  for (const [action, label] of [['sent', 'Mark sent'], ['paid', 'Mark paid']]) if (invoice.status !== 'void' && !invoice[`${action}_on`]) dialog.append(button(label, async () => {
    await send(`${base}/invoices/${id}/${action}`, 'POST', {}); dialog.close(); await refresh(); await openInvoice(id, clients, refresh);
  }));
  if (invoice.status !== 'void') {
    const reason = input('Reason for voiding'); dialog.append(reason.wrap, button('Void invoice', async () => {
      await send(`${base}/invoices/${id}/void`, 'POST', { reason: reason.control.value }); dialog.close(); await refresh();
    }));
  }
}
