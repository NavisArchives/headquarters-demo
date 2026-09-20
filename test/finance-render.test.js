import { describe, it, expect, beforeEach } from 'vitest';
import { installDom, html } from './dom-shim.js';
import { REAL_INVOICE } from './finance-lib.test.js';

// The screens build DOM, so a DOM has to exist before they are imported.
installDom();
const { invoiceRow, moneyBlock, paperDoc, totalsBlock } = await import('../src/public/assets/screens/finance.js');

/** settings.issuer as /api/finance/issuer answers it (design addendum 4). */
const ISSUER = Object.freeze({
  name: "ANDY's ARCHIVES",
  address: 'Demo Street 1,\nBuilding 1\nDemo District, Testville',
  tax_id_label: 'Tax ID',
  vat_number: '0000000000',
  phone: '+32 400 00 00 00',
  email: 'owner@example.com',
  payment_name: 'Huizenga Andy',
  iban: 'BE00 0000 0000 0001',
  bic: 'TRWIBEB1XXX',
  payment_terms_days: 30,
});

const FINANCE_PROJECT = Object.freeze({
  slug: 'marc-aubin',
  client: REAL_INVOICE.client,
  invoices: [REAL_INVOICE],
  totals: {
    invoiced_cents: 300000,
    paid_cents: 170000,
    owed_now_cents: 0,
    not_yet_requested_cents: 130000,
  },
});

beforeEach(() => { installDom(); });

/* ----------------------------------------------------- the printed page --- */

describe('the printed invoice 5.R.A.L.01', () => {
  const paper = () => html(paperDoc(REAL_INVOICE, ISSUER));

  it('prints the totals block exactly as the invoice does', () => {
    const markup = html(totalsBlock(REAL_INVOICE));
    for (const line of [
      ['Project Total', '€3000.00'],
      ['Prepayment website (50%)', '€1300.00'],
      ['Digital marketing', '€400.00'],
      ['Total for prepayment', '€1700.00'],
    ]) {
      expect(markup, line[0]).toContain(`<span class="t-label">${line[0].replace(/&/g, '&amp;')}</span><span class="t-value">${line[1]}</span>`);
    }
    expect(markup).toContain('Tax (0%) - Reverse charge may apply.');
    expect(markup).toContain('class="total-row strong"');
  });

  it('prints no figure the invoice does not have', () => {
    const amounts = html(totalsBlock(REAL_INVOICE)).match(/€[\d.,]+/g) ?? [];
    expect(amounts).toEqual(['€3000.00', '€1300.00', '€400.00', '€1700.00']);
  });

  it('puts the issuer above left and the address above right', () => {
    const markup = paper();
    expect(markup).toContain('<p class="issuer-name">ANDY&#x27;s ARCHIVES</p>'.replace('&#x27;', "'"));
    expect(markup).toContain('+32 400 00 00 00');
    expect(markup).toContain('owner@example.com');
    expect(markup).toContain('Demo Street 1,');
    expect(markup).toContain('Building 1');
    expect(markup).toContain('Demo District, Testville');
    expect(markup).toContain('Tax ID 0000000000');
  });

  it('uses the placeholder mark until the real logo file exists', () => {
    expect(paper()).toContain('/assets/icons/hq-512.png');
  });

  it('bills the client, by number, for the amount requested', () => {
    const markup = paper();
    expect(markup).toContain('Billed to');
    expect(markup).toContain('Aubin chirurgie plastique SRL');
    expect(markup).toContain('Av de la Démo 1');
    expect(markup).toContain('1000 Bruxelles');
    expect(markup).toContain('VAT: BE 0000 000 097');
    expect(markup).toContain('Invoice number');
    expect(markup).toContain('5.R.A.L.01');
    expect(markup).toContain('Invoice of (EUR)');
    expect(markup).toContain('<p class="pf-amount">€1700.00</p>');
  });

  it('prints the subject and the date in the invoice\'s own style', () => {
    const markup = paper();
    expect(markup).toContain('Visual creation package - Prepayment');
    expect(markup).toContain('>09 JUL 2026<');
  });

  it('prints each line as a title, a description and a whole-euro amount', () => {
    const markup = paper();
    expect(markup).toContain('<b>Website</b><small>Design, creation</small>');
    expect(markup).toContain('<span class="amt">€2000</span>');
    expect(markup).toContain('<b>Website marketing</b><small>SEO + Google</small>');
    expect(markup).toContain('<span class="amt">€600</span>');
    expect(markup).toContain('<b>Digital marketing</b>');
    expect(markup).toContain('<span class="amt">€400</span>');
    expect(markup).toContain('Item detail');
    expect(markup).toContain('Amount');
  });

  it('ends on how to pay and by when', () => {
    const markup = paper();
    expect(markup).toContain('Payment Method');
    expect(markup).toContain('Huizenga Andy');
    expect(markup).toContain('IBAN BE00 0000 0000 0001');
    expect(markup).toContain('BIC TRWIBEB1XXX');
    expect(markup).toContain('Terms &amp; Conditions');
    expect(markup).toContain('Please pay within 30 days of receiving this invoice.');
  });

  it('says VOID on a void invoice, and nothing like it otherwise', () => {
    expect(paper()).not.toContain('VOID');
    expect(html(paperDoc({ ...REAL_INVOICE, status: 'void' }, ISSUER))).toContain('VOID');
  });
});

/* ------------------------------------------------------------ list rows --- */

describe('a row in the invoice list', () => {
  const row = (invoice) => html(invoiceRow(
    { client_name: 'Aubin chirurgie plastique SRL', ...invoice },
    { navigate: () => {}, onOpen: () => {} },
  ));

  it('reads the real invoice out in full', () => {
    const markup = row(REAL_INVOICE);
    expect(markup).toContain('5.R.A.L.01');
    expect(markup).toContain('Visual creation package - Prepayment');
    expect(markup).toContain('Aubin chirurgie plastique SRL');
    expect(markup).toContain('€3,000');
    expect(markup).toContain('€1,700');
    expect(markup).toContain('Due now');
    expect(markup).toContain('Part 1 paid – part 2 open');
    expect(markup).toContain('>Open<');
  });

  it('links the project it belongs to, and stays inside HQ', () => {
    const markup = row(REAL_INVOICE);
    expect(markup).toContain('href="/p/marc-aubin"');
    expect(markup).toContain('>Marc Aubin<');
    expect(markup).not.toContain('target=');
  });

  it('carries no project link when the invoice has no project', () => {
    const markup = row({ ...REAL_INVOICE, slug: null, project_name: null });
    expect(markup).not.toContain('<a ');
  });

  it('says what each state is, in the owner\'s words', () => {
    expect(row({ ...REAL_INVOICE, number: null, computed_status: 'draft' })).toContain('>Draft<');
    expect(row({ ...REAL_INVOICE, not_yet_requested_cents: 0 })).toContain('>Paid<');
    expect(row({ ...REAL_INVOICE, computed_status: 'sent', due_cents: 170000, paid_cents: 0 })).toContain('>Sent<');
    expect(row({ ...REAL_INVOICE, computed_status: 'issued', due_cents: 170000, paid_cents: 0 })).toContain('>Issued<');
    // Overdue carries the count: the pill is the whole story, not half of it.
    expect(row({
      ...REAL_INVOICE, computed_status: 'sent', due_cents: 170000, paid_cents: 0, overdue: true, due_on: '2026-08-08',
    })).toMatch(/Overdue · \d+ days?/);
    expect(row({ ...REAL_INVOICE, status: 'void', computed_status: 'void' })).toContain('>Void<');
  });

  it('escapes what it prints instead of interpolating markup', () => {
    const markup = row({ ...REAL_INVOICE, subject: '<script>x</script>' });
    expect(markup).not.toContain('<script>');
    expect(markup).toContain('&lt;script&gt;');
  });
});

/* ----------------------------------------------------- the money block --- */

describe('the Money block on a project page', () => {
  it('reads the Marc Aubin project as the owner describes it', () => {
    const markup = html(moneyBlock(FINANCE_PROJECT, () => {}));
    expect(markup).toContain('Money');
    expect(markup).toContain('Invoiced');
    expect(markup).toContain('€3,000');
    expect(markup).toContain('Visual creation package');
    expect(markup).toContain('€1,700 paid');
    expect(markup).toContain('part 2 €1,300 not yet invoiced');
    expect(markup).toContain('Part 1 paid – part 2 open');
  });

  it('offers the printed invoice by its own URL', () => {
    const markup = html(moneyBlock(FINANCE_PROJECT, () => {}));
    expect(markup).toContain('href="/finance/1"');
  });

  it('shows nothing at all for a project with no finance', () => {
    expect(moneyBlock({ invoices: [], totals: {} }, () => {})).toBe(null);
    expect(moneyBlock(null, () => {})).toBe(null);
  });
});
