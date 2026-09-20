import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  VAT_TREATMENTS,
  listClients, createClient, updateClient,
  listInvoices, getInvoice, createInvoice, updateInvoice, setInvoiceLines,
  issueInvoice, markSent, markPaid, voidInvoice, deleteDraft,
  financeOverview, getIssuer,
  ValidationError,
} from '../src/worker/db.js';

/**
 * The same fake-D1 harness as test/db.test.js and test/leads-db.test.js: it
 * records every statement and its bindings, so a test can assert that values
 * were bound rather than interpolated. `first` and `all` are static per-test
 * responses — every `.first()` call gets the same `responses.first`, every
 * `.all()` call gets the same `responses.all`.
 */
function fakeDb(responses = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const call = { sql, args: [] };
      calls.push(call);
      const stmt = {
        bind(...args) { call.args = args; return stmt; },
        async all() { return { results: responses.all ?? [] }; },
        async first() { return responses.first ?? null; },
        async run() { return { success: true, meta: { last_row_id: responses.lastId ?? 1, changes: responses.changes ?? 1 } }; },
      };
      return stmt;
    },
  };
}

const clientRow = (over = {}) => ({
  id: 5, name: 'Slippery Chameleon', initials: 'SC', slug: null, email: 'ap@sc.example',
  address: '1 Example St', country: 'NL', vat_number: 'NL123456789B01', company_reg: null,
  created_at: '2026-09-20T10:00:00.000Z', ...over,
});

const invoiceRow = (over = {}) => ({
  id: 5, number: null, seq: null, year: null, client_id: 5, slug: null,
  subject: 'Italiano Drop (UGC)', po_number: 'PO-42', status: 'draft',
  issued_on: null, due_on: null, sent_on: null, paid_on: null,
  currency: 'EUR', vat_treatment: 'reverse_charge',
  subtotal_cents: 0, vat_cents: 0, total_cents: 0, notes: '',
  created_at: '2026-09-20T10:00:00.000Z', updated_at: '2026-09-20T10:00:00.000Z',
  ...over,
});

describe('VAT_TREATMENTS', () => {
  it('is frozen and describes rate + required mention for each treatment', () => {
    expect(Object.isFrozen(VAT_TREATMENTS)).toBe(true);
    expect(VAT_TREATMENTS.standard.rate).toBe(21);
    expect(VAT_TREATMENTS.reverse_charge.rate).toBe(0);
    expect(VAT_TREATMENTS.reverse_charge.mention).toMatch(/BTW verlegd/);
    expect(VAT_TREATMENTS.reverse_charge.requires_vat_number).toBe(true);
    expect(VAT_TREATMENTS.exempt_small.rate).toBe(0);
    expect(VAT_TREATMENTS.export.rate).toBe(0);
  });
});

describe('getIssuer', () => {
  it('seeds settings.issuer with the real issuer (invoice 5.R.A.L.01) on first read', async () => {
    const db = fakeDb({ first: null });
    const issuer = await getIssuer(db);
    expect(issuer.name).toBe("ANDY's ARCHIVES");
    expect(issuer.iban).toBe('BE00 0000 0000 0001');
    expect(issuer.bic).toBe('TRWIBEB1XXX');
    expect(issuer.vat_number).toBe('0000000000');
    expect(issuer.address.split('\n')).toHaveLength(3);
    expect(issuer.payment_terms_days).toBe(30);
    // getSetting (miss) then setSetting (seed).
    expect(db.calls.some((c) => c.sql.includes('INSERT INTO settings'))).toBe(true);
    expect(db.calls.find((c) => c.sql.includes('INSERT INTO settings')).args).toContain('issuer');
  });

  it('returns the stored value without reseeding once one exists', async () => {
    const db = fakeDb({ first: { value: JSON.stringify({ name: 'Custom Name' }) } });
    const issuer = await getIssuer(db);
    expect(issuer.name).toBe('Custom Name');
    expect(db.calls.some((c) => c.sql.includes('INSERT INTO settings'))).toBe(false);
  });
});

describe('clients', () => {
  it('createClient needs only a name and defaults country to BE', async () => {
    const db = fakeDb({ first: clientRow({ country: 'BE', initials: null, vat_number: null }) });
    const c = await createClient(db, { name: 'Slippery Chameleon' });
    expect(c.name).toBe('Slippery Chameleon');
    expect(db.calls[0].args).toContain('BE');
  });

  it('rejects a missing name before querying', async () => {
    const db = fakeDb();
    await expect(createClient(db, {})).rejects.toBeInstanceOf(ValidationError);
    expect(db.calls).toHaveLength(0);
  });

  it('binds every value rather than interpolating', async () => {
    const db = fakeDb({ first: clientRow() });
    await createClient(db, { name: "Robert'); DROP TABLE clients;--" });
    expect(db.calls[0].sql).not.toContain('DROP TABLE');
    expect(db.calls[0].args).toContain("Robert'); DROP TABLE clients;--");
  });

  it('updateClient rejects an empty patch', async () => {
    const db = fakeDb();
    await expect(updateClient(db, 5, {})).rejects.toBeInstanceOf(ValidationError);
    expect(db.calls).toHaveLength(0);
  });

  it('updateClient binds only the writable fields given', async () => {
    const db = fakeDb({ first: clientRow({ vat_number: 'NL999' }) });
    await updateClient(db, 5, { vat_number: 'NL999' });
    expect(db.calls[0].sql).toContain('vat_number = ?');
    expect(db.calls[0].args).toContain('NL999');
    expect(db.calls[0].args).toContain(5);
  });

  it('listClients orders by name', async () => {
    const db = fakeDb({ all: [clientRow()] });
    const rows = await listClients(db);
    expect(rows).toHaveLength(1);
    expect(db.calls[0].sql).toMatch(/ORDER BY name ASC/);
  });

  // A TEXT column takes text or nothing; anything else binds quietly and is
  // read back as something the invoice layout never expected.
  it('refuses a non-text value for a text column, naming the field', async () => {
    await expect(createClient(fakeDb(), { name: 'X', vat_number: 42 }))
      .rejects.toMatchObject({ field: 'vat_number' });
    await expect(createClient(fakeDb(), { name: 'X', address: { line1: 'Rue de la Démo 1' } }))
      .rejects.toMatchObject({ field: 'address' });
    await expect(updateClient(fakeDb(), 5, { initials: ['S', 'C'] }))
      .rejects.toMatchObject({ field: 'initials' });
  });

  it('still accepts an explicit null for an optional text column', async () => {
    const db = fakeDb({ first: clientRow({ vat_number: null }) });
    await createClient(db, { name: 'X', vat_number: null });
    expect(db.calls[0].args).toContain(null);
  });
});

describe('createInvoice', () => {
  it('needs only a client_id, defaulting vat_treatment to reverse_charge and status to draft', async () => {
    const db = fakeDb({ first: invoiceRow() });
    const inv = await createInvoice(db, { client_id: 5 });
    expect(inv.status).toBe('draft');
    expect(inv.number).toBeNull();
    expect(db.calls[0].sql).toContain("'draft'");
    expect(db.calls[0].args).toContain('reverse_charge');
  });

  it('rejects a missing client_id before querying', async () => {
    const db = fakeDb();
    await expect(createInvoice(db, {})).rejects.toBeInstanceOf(ValidationError);
    expect(db.calls).toHaveLength(0);
  });

  it('rejects an unknown vat_treatment before querying', async () => {
    const db = fakeDb();
    await expect(createInvoice(db, { client_id: 5, vat_treatment: 'made_up' })).rejects.toMatchObject({ field: 'vat_treatment' });
    expect(db.calls).toHaveLength(0);
  });

  it('a draft has no number, seq or year (bound as NULL, not omitted)', async () => {
    const db = fakeDb({ first: invoiceRow() });
    await createInvoice(db, { client_id: 5 });
    expect(db.calls[0].sql).toMatch(/VALUES \(NULL, NULL, NULL,/);
  });
});

describe('updateInvoice', () => {
  it('drafts only: refuses to edit an already-issued invoice', async () => {
    const db = fakeDb({ first: { id: 5, number: '1.R.SC.26' } });
    await expect(updateInvoice(db, 5, { subject: 'New subject' })).rejects.toMatchObject({ field: 'status' });
    expect(db.calls).toHaveLength(1); // only the precheck select; no UPDATE fired
  });

  it('returns null for a missing invoice', async () => {
    const db = fakeDb({ first: null });
    expect(await updateInvoice(db, 999, { subject: 'x' })).toBeNull();
  });

  it('ignores fields a caller may not set', async () => {
    // A single object serves both the draft precheck (reads only `.number`)
    // and the UPDATE...RETURNING (reads the full row) — same static-fake
    // convention as test/leads-db.test.js.
    const db = fakeDb({ first: invoiceRow({ number: null, subject: 'New subject' }) });
    const inv = await updateInvoice(db, 5, { subject: 'New subject', id: 99, created_at: 'forged' });
    expect(inv.subject).toBe('New subject');
    const setClause = db.calls[1].sql.split('WHERE')[0];
    expect(setClause).not.toContain('created_at');
    expect(db.calls[1].args).not.toContain('forged');
  });

  it('rejects a text field that is not text', async () => {
    const db = fakeDb({ first: invoiceRow({ number: null }) });
    await expect(updateInvoice(db, 5, { po_number: { toString: () => 'PO-42' } }))
      .rejects.toMatchObject({ field: 'po_number' });
  });
});

/**
 * The HIGH bug from review round 1: `vat_treatment` is writable here, but VAT
 * was only ever computed in setInvoiceLines. A draft defaults to
 * reverse_charge (0%); once its lines are set, subtotal 250000 / vat 0. Change
 * the treatment to standard and the invoice claims 21% while vat_cents is
 * still 0 — issued €525,00 short, printing "VAT 21%" against €0,00.
 */
describe('updateInvoice — VAT follows the treatment', () => {
  const storedLines = [{ amount_cents: 250000 }];

  function totalsUpdate(db) {
    return db.calls.find((c) => c.sql.includes('vat_cents = ?'));
  }

  it('reverse_charge -> standard recomputes vat_cents and total_cents from the stored lines', async () => {
    const db = fakeDb({
      first: invoiceRow({ number: null, vat_treatment: 'standard', subtotal_cents: 250000, vat_cents: 52500, total_cents: 302500 }),
      all: storedLines,
    });

    await updateInvoice(db, 5, { vat_treatment: 'standard' });

    // The lines are read back rather than trusted from the stale stored totals.
    const lineRead = db.calls.find((c) => c.sql.includes('FROM invoice_lines'));
    expect(lineRead).toBeTruthy();
    expect(lineRead.sql).toContain('amount_cents');
    expect(lineRead.args).toContain(5);

    const update = totalsUpdate(db);
    expect(update.sql).toContain('vat_treatment = ?');
    expect(update.sql).toContain('subtotal_cents = ?');
    expect(update.sql).toContain('total_cents = ?');
    // 250000 subtotal, 21% => 52500 VAT, 302500 total — bound, not left at 0.
    expect(update.args).toEqual(expect.arrayContaining(['standard', 250000, 52500, 302500]));
    expect(update.args).not.toContain(0);
    for (const arg of update.args) {
      if (typeof arg === 'number') expect(Number.isInteger(arg)).toBe(true);
    }
  });

  it('standard -> reverse_charge zeroes the VAT again and drops the total back to the subtotal', async () => {
    const db = fakeDb({
      first: invoiceRow({ number: null, vat_treatment: 'reverse_charge', subtotal_cents: 250000, vat_cents: 0, total_cents: 250000 }),
      all: storedLines,
    });

    await updateInvoice(db, 5, { vat_treatment: 'reverse_charge' });

    const update = totalsUpdate(db);
    expect(update.args).toEqual(expect.arrayContaining(['reverse_charge', 250000, 0, 250000]));
  });

  it('leaves the totals alone when the patch does not touch the treatment', async () => {
    const db = fakeDb({ first: invoiceRow({ number: null, subject: 'New subject' }), all: storedLines });
    await updateInvoice(db, 5, { subject: 'New subject' });
    expect(db.calls.some((c) => c.sql.includes('FROM invoice_lines'))).toBe(false);
    expect(db.calls.some((c) => c.sql.includes('vat_cents = ?'))).toBe(false);
  });
});

describe('setInvoiceLines — the money rule', () => {
  it('qty 3 x 1250 and qty 2.5 x 999 give amount_cents 3750 and 2498, and every cents figure bound is an integer', async () => {
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'standard' }, changes: 1 });
    const result = await setInvoiceLines(db, 5, [
      { description: 'Three units', qty: 3, unit_cents: 1250 },
      { description: 'Half unit', qty: 2.5, unit_cents: 999 },
    ]);

    expect(result.lines[0].amount_cents).toBe(3750);
    expect(result.lines[1].amount_cents).toBe(2498);
    expect(Number.isInteger(result.lines[0].amount_cents)).toBe(true);
    expect(Number.isInteger(result.lines[1].amount_cents)).toBe(true);

    const inserts = db.calls.filter((c) => c.sql.includes('INSERT INTO invoice_lines'));
    expect(inserts).toHaveLength(2);
    // INSERT args are (invoice_id, description, quantity, unit_cents, amount_cents, no_charge, position).
    for (const insert of inserts) {
      const [, , qty, unitCents, amountCents, noCharge, position] = insert.args;
      // quantity is the one legitimately fractional number in this module —
      // the schema declares it REAL. Every cents figure must still be an integer.
      expect(typeof qty).toBe('number');
      expect(Number.isInteger(unitCents)).toBe(true);
      expect(Number.isInteger(amountCents)).toBe(true);
      expect(Number.isInteger(noCharge)).toBe(true);
      expect(Number.isInteger(position)).toBe(true);
    }
    expect(inserts[0].args[2]).toBe(3);
    expect(inserts[1].args[2]).toBe(2.5);

    const totals = db.calls.find((c) => c.sql.includes('subtotal_cents = ?'));
    for (const arg of totals.args) {
      if (typeof arg === 'number') expect(Number.isInteger(arg)).toBe(true);
    }
    expect(totals.args).toContain(3750 + 2498); // subtotal_cents = sum of the two line amounts
  });

  it('a no_charge line contributes 0 to the subtotal regardless of qty/unit', async () => {
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'reverse_charge' } });
    const result = await setInvoiceLines(db, 5, [
      { description: 'Spark Ads / Advertising rights', qty: 1, unit_cents: 50000, no_charge: true },
    ]);
    expect(result.lines[0].amount_cents).toBe(0);
    expect(result.lines[0].no_charge).toBe(1);
  });

  it('applies the invoice vat_treatment rate to the recomputed totals', async () => {
    // The fake hands back exactly what it is told, never what the SQL would
    // actually compute — so the canned RETURNING row is the values this
    // module's own arithmetic (subtotal 10000, 21% VAT) must produce.
    const db = fakeDb({
      first: invoiceRow({ number: null, vat_treatment: 'standard', subtotal_cents: 10000, vat_cents: 2100, total_cents: 12100 }),
    });
    const result = await setInvoiceLines(db, 5, [{ description: 'Work', qty: 1, unit_cents: 10000 }]);
    expect(result.subtotal_cents).toBe(10000);
    expect(result.vat_cents).toBe(2100);
    expect(result.total_cents).toBe(12100);

    const totals = db.calls.find((c) => c.sql.includes('subtotal_cents = ?'));
    expect(totals.args).toEqual(expect.arrayContaining([10000, 2100, 12100]));
  });

  /**
   * Policy: half-up on the EXACT DECIMAL value of qty x unit_cents, never on
   * the binary float. `Math.round(0.29 * 50)` is 14 because 0.29 * 50 is
   * 14.499999999999998 in IEEE-754; the exact decimal is 14.5, which rounds
   * up to 15. These five cases pin the policy down: two float traps, one true
   * tie, and the two cases that must not change.
   */
  it.each([
    ['0.29 x 50 -> 15 (the float says 14.499999999999998; the exact 14.5 rounds up)', 0.29, 50, 15],
    ['2.675 x 180 -> 482 (the float says 481.49999999999994; the exact 481.5 rounds up)', 2.675, 180, 482],
    ['1.5 x 999 -> 1499 (a true tie at 1498.5: half-UP, not half-to-even)', 1.5, 999, 1499],
    ['3 x 1250 -> 3750 (whole quantity, exact)', 3, 1250, 3750],
    ['2.5 x 999 -> 2498 (a true tie at 2497.5: half-UP)', 2.5, 999, 2498],
  ])('rounds %s', async (_label, qty, unitCents, expected) => {
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'exempt_small' } });
    const result = await setInvoiceLines(db, 5, [{ description: 'Line', qty, unit_cents: unitCents }]);
    expect(result.lines[0].amount_cents).toBe(expected);
    expect(Number.isInteger(result.lines[0].amount_cents)).toBe(true);

    const insert = db.calls.find((c) => c.sql.includes('INSERT INTO invoice_lines'));
    expect(insert.args[4]).toBe(expected);
    const totals = db.calls.find((c) => c.sql.includes('subtotal_cents = ?'));
    expect(totals.args).toContain(expected); // subtotal follows the same exact value
  });

  it('refuses a quantity finer than four decimal places rather than silently rounding it', async () => {
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'standard' } });
    await expect(setInvoiceLines(db, 5, [{ description: 'x', qty: 1.23456, unit_cents: 100 }]))
      .rejects.toMatchObject({ field: 'quantity' });
    expect(db.calls.some((c) => c.sql.includes('INSERT INTO invoice_lines'))).toBe(false);
  });

  it('accepts exactly four decimal places', async () => {
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'exempt_small' } });
    const result = await setInvoiceLines(db, 5, [{ description: 'x', qty: 1.0625, unit_cents: 1600 }]);
    expect(result.lines[0].amount_cents).toBe(1700); // 1.0625 x 1600 is exactly 1700
  });

  it('applies 21% VAT half-up on the exact value, not on a float', async () => {
    // subtotal 9995 x 21 / 100 is exactly 2098.95 -> 2099.
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'standard' } });
    await setInvoiceLines(db, 5, [{ description: 'x', qty: 1, unit_cents: 9995 }]);
    const totals = db.calls.find((c) => c.sql.includes('subtotal_cents = ?'));
    expect(totals.args.slice(0, 3)).toEqual([9995, 2099, 12094]);
  });

  it('rejects a quantity above the ceiling and a unit price above €100M', async () => {
    const db = () => fakeDb({ first: { id: 5, number: null, vat_treatment: 'standard' } });
    await expect(setInvoiceLines(db(), 5, [{ description: 'x', qty: 1_000_001, unit_cents: 100 }]))
      .rejects.toMatchObject({ field: 'lines[0].qty' });
    await expect(setInvoiceLines(db(), 5, [{ description: 'x', qty: 1, unit_cents: 10_000_000_001 }]))
      .rejects.toMatchObject({ field: 'lines[0].unit_cents' });
    await expect(setInvoiceLines(db(), 5, [{ description: 'x', qty: 1, unit_cents: -1 }]))
      .rejects.toMatchObject({ field: 'lines[0].unit_cents' });
    // 1000 x €100M would be €100bn: inside neither bound, refused as an amount.
    await expect(setInvoiceLines(db(), 5, [{ description: 'x', qty: 1000, unit_cents: 10_000_000_000 }]))
      .rejects.toMatchObject({ field: 'lines[0].amount_cents' });
  });

  it('rejects a non-integer unit_cents before touching the database', async () => {
    const db = fakeDb({ first: { id: 5, number: null, vat_treatment: 'standard' } });
    await expect(setInvoiceLines(db, 5, [{ description: 'x', qty: 1, unit_cents: 12.5 }]))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses to set lines on an already-issued invoice', async () => {
    const db = fakeDb({ first: { id: 5, number: '1.R.SC.26', vat_treatment: 'standard' } });
    await expect(setInvoiceLines(db, 5, [{ description: 'x', qty: 1, unit_cents: 100 }]))
      .rejects.toMatchObject({ field: 'status' });
    expect(db.calls).toHaveLength(1);
  });

  it('rejects an empty lines array', async () => {
    const db = fakeDb();
    await expect(setInvoiceLines(db, 5, [])).rejects.toBeInstanceOf(ValidationError);
    expect(db.calls).toHaveLength(0);
  });
});

describe('issueInvoice — numbering', () => {
  it('allocates the number via a per-year subquery in the same UPDATE, not a prior JS read', async () => {
    const db = fakeDb({
      first: {
        id: 5, vat_treatment: 'reverse_charge', initials: 'SC', vat_number: 'NL123456789B01',
        seq: 1, year: 2026, number: '1.R.SC.26', status: 'issued',
      },
    });
    const inv = await issueInvoice(db, 5, '2026-01-15');

    expect(inv.number).toBe('1.R.SC.26');
    expect(inv.seq).toBe(1);

    const update = db.calls.find((c) => c.sql.trim().startsWith('UPDATE invoices'));
    expect(update.sql).toMatch(/COALESCE\(MAX\(seq\), 0\) \+ 1/);
    expect(update.sql).toMatch(/WHERE year = \?/);
    expect(update.sql).toMatch(/WHERE id = \? AND number IS NULL/);
    // year is bound twice (seq subquery + number's subquery) plus once as a column.
    expect(update.args.filter((a) => a === 2026)).toHaveLength(3);
  });

  /*
   * The number format is asserted from the SQL itself, never from the fake's
   * canned RETURNING row. A test that cans `number: '1.R.SC.26'` and asserts
   * '1.R.SC.26' back only proves the fake works — `1.R.26.SC` would pass it
   * just as happily. What actually decides the format is the concatenation
   * `<per-year subquery> || '.R.' || ? || '.' || ?` and which value lands in
   * which of those two placeholders, so that is what is checked.
   */
  const NUMBER_CONCAT = /number = (\(SELECT COALESCE\(MAX\(seq\), 0\) \+ 1 FROM invoices WHERE year = \?\)) \|\| '\.R\.' \|\| \? \|\| '\.' \|\| \?/;

  /** Where the initials placeholder sits in the bind list: the number of `?`
   *  that precede it in the statement text. */
  function initialsBindIndex(sql) {
    const match = sql.match(NUMBER_CONCAT);
    expect(match, 'the number is not built by the expected concatenation').toBeTruthy();
    const upToInitials = sql.slice(0, match.index + match[0].indexOf("|| '.R.'"));
    return (upToInitials.match(/\?/g) ?? []).length;
  }

  function issuingUpdate(db) {
    return db.calls.find((c) => c.sql.trim().startsWith('UPDATE invoices'));
  }

  it('builds <seq>.R.<INITIALS>.<YY> in that order: subquery, then initials, then the two-digit year', async () => {
    const db = fakeDb({ first: { id: 5, vat_treatment: 'standard', initials: 'SC', vat_number: null } });
    await issueInvoice(db, 5, '2026-03-01');

    const update = issuingUpdate(db);
    // The whole shape in one go — '.R.' before the initials, the initials
    // before the year. `1.R.26.SC` cannot match this.
    expect(update.sql).toMatch(NUMBER_CONCAT);
    // ... and it is still the same in-statement per-year subquery as `seq`.
    expect(update.sql).toMatch(/seq = \(SELECT COALESCE\(MAX\(seq\), 0\) \+ 1 FROM invoices WHERE year = \?\)/);
    expect(update.sql).toMatch(/WHERE id = \? AND number IS NULL/);

    const at = initialsBindIndex(update.sql);
    expect(update.args[at]).toBe('SC');       // the <INITIALS> placeholder
    expect(update.args[at + 1]).toBe('26');   // the <YY> placeholder
  });

  it('binds the two-digit year of the issue date, not the client or a four-digit year', async () => {
    const db = fakeDb({ first: { id: 9, vat_treatment: 'standard', initials: 'RA', vat_number: null } });
    await issueInvoice(db, 9, '2031-07-04');

    const update = issuingUpdate(db);
    const at = initialsBindIndex(update.sql);
    expect(update.args[at]).toBe('RA');
    expect(update.args[at + 1]).toBe('31');
    expect(update.args[at + 1]).not.toBe('2031');
    // The year column itself stays four digits; only the printed number is short.
    expect(update.args).toContain(2031);
  });

  it('never computes seq in JS: no SELECT of seq precedes the allocating UPDATE', async () => {
    const db = fakeDb({ first: { id: 5, vat_treatment: 'standard', initials: 'SC', vat_number: null } });
    await issueInvoice(db, 5, '2026-01-10');

    const update = issuingUpdate(db);
    const before = db.calls.slice(0, db.calls.indexOf(update));
    for (const call of before) expect(call.sql).not.toMatch(/\bMAX\(seq\)|\bseq\b\s*FROM/);
    // Both the seq and the number read the same year snapshot inside the one
    // statement: year is bound three times (two subqueries + the column).
    expect(update.args.filter((a) => a === 2026)).toHaveLength(3);
  });

  it('sets due_on to issued_on + 30 days', async () => {
    const db = fakeDb({
      first: {
        id: 5, vat_treatment: 'standard', initials: 'SC', vat_number: null,
        seq: 1, year: 2026, number: '1.R.SC.26', issued_on: '2026-01-15', due_on: '2026-02-14',
      },
    });
    await issueInvoice(db, 5, '2026-01-15');
    const update = db.calls.find((c) => c.sql.trim().startsWith('UPDATE invoices'));
    expect(update.args).toContain('2026-02-14');
  });

  it('refuses to issue a reverse_charge invoice when the client has no VAT number', async () => {
    const db = fakeDb({
      first: { id: 5, vat_treatment: 'reverse_charge', initials: 'SC', vat_number: null },
    });
    await expect(issueInvoice(db, 5, '2026-01-15')).rejects.toMatchObject({ field: 'vat_number' });
    // Refused before the allocating UPDATE ever runs.
    expect(db.calls.some((c) => c.sql.trim().startsWith('UPDATE invoices'))).toBe(false);
  });

  it('refuses to issue without client initials', async () => {
    const db = fakeDb({ first: { id: 5, vat_treatment: 'standard', initials: null, vat_number: null } });
    await expect(issueInvoice(db, 5, '2026-01-15')).rejects.toMatchObject({ field: 'initials' });
  });

  it('returns null for a missing invoice', async () => {
    const db = fakeDb({ first: null });
    expect(await issueInvoice(db, 999, '2026-01-15')).toBeNull();
  });

  it('throws when the guarded UPDATE affects no row (already issued)', async () => {
    // The static fakeDb can only hand back one canned value per call type, so
    // this one case — precheck succeeds, the guarded UPDATE affects 0 rows —
    // needs a call-indexed fake rather than test/db.test.js's static one.
    const calls = [];
    const responses = [
      { id: 5, vat_treatment: 'standard', initials: 'SC', vat_number: null }, // the precheck select
      null, // the guarded UPDATE ... RETURNING: no row, because it was already issued
    ];
    const db = {
      calls,
      prepare(sql) {
        const call = { sql, args: [] };
        calls.push(call);
        const index = calls.length - 1;
        const stmt = {
          bind(...args) { call.args = args; return stmt; },
          async all() { return { results: [] }; },
          async first() { return responses[index] ?? null; },
          async run() { return { success: true, meta: { last_row_id: 1, changes: 1 } }; },
        };
        return stmt;
      },
    };
    await expect(issueInvoice(db, 5, '2026-01-15')).rejects.toMatchObject({ field: 'status' });
  });
});

describe('markSent / markPaid', () => {
  const issued = (over) => invoiceRow({ number: '1.R.SC.26', status: 'issued', ...over });
  const update = (db) => db.calls.find((c) => c.sql.trim().startsWith('UPDATE invoices'));

  it('markSent binds the sent_on date and guards status != void', async () => {
    const db = fakeDb({ first: issued({ sent_on: '2026-02-01' }) });
    const inv = await markSent(db, 5, '2026-02-01');
    expect(inv.sent_on).toBe('2026-02-01');
    expect(update(db).sql).toMatch(/status != 'void'/);
    expect(update(db).sql).toMatch(/sent_on = \?/);
    expect(update(db).args).toContain('2026-02-01');
  });

  it('markPaid binds the paid_on date', async () => {
    const db = fakeDb({ first: issued({ paid_on: '2026-03-01' }) });
    const inv = await markPaid(db, 5, '2026-03-01');
    expect(inv.paid_on).toBe('2026-03-01');
    expect(update(db).sql).toMatch(/paid_on = \?/);
    expect(update(db).args).toContain('2026-03-01'); // bound, not interpolated
    expect(update(db).sql).not.toContain('2026-03-01');
  });

  // Previously a silent null — the caller could not tell "that is a draft"
  // from "no such invoice".
  it('markSent refuses a draft with a status error rather than returning null', async () => {
    const db = fakeDb({ first: invoiceRow({ number: null, status: 'draft' }) });
    await expect(markSent(db, 5, '2026-02-01')).rejects.toMatchObject({ field: 'status' });
    expect(db.calls).toHaveLength(1); // the guard read only; no UPDATE fired
  });

  it('markPaid refuses a draft with a status error rather than returning null', async () => {
    const db = fakeDb({ first: invoiceRow({ number: null, status: 'draft' }) });
    await expect(markPaid(db, 5, '2026-03-01')).rejects.toMatchObject({ field: 'status' });
    expect(db.calls).toHaveLength(1);
  });

  it('refuses a void invoice too', async () => {
    const db = fakeDb({ first: issued({ status: 'void' }) });
    await expect(markSent(db, 5, '2026-02-01')).rejects.toMatchObject({ field: 'status' });
    await expect(markPaid(fakeDb({ first: issued({ status: 'void' }) }), 5, '2026-03-01'))
      .rejects.toMatchObject({ field: 'status' });
  });

  it('still returns null when there is no such invoice', async () => {
    expect(await markSent(fakeDb({ first: null }), 999, '2026-02-01')).toBeNull();
    expect(await markPaid(fakeDb({ first: null }), 999, '2026-03-01')).toBeNull();
  });
});

/**
 * Dates are stored and compared as text. '2026-9-5' binds without complaint
 * and then sorts after '2026-12-01' and before '2026-10-01' forever, so due
 * dates and the overdue total are wrong from then on. Each entry point that
 * takes a day refuses a malformed one, naming its own parameter.
 */
describe('date validation', () => {
  it('issueInvoice refuses a malformed `on` before reading anything', async () => {
    const db = fakeDb({ first: { id: 5, vat_treatment: 'standard', initials: 'SC', vat_number: null } });
    await expect(issueInvoice(db, 5, '2026-9-5')).rejects.toMatchObject({ field: 'on' });
    expect(db.calls).toHaveLength(0);
  });

  it('markSent refuses a malformed `on`', async () => {
    const db = fakeDb({ first: invoiceRow({ number: '1.R.SC.26', status: 'issued' }) });
    await expect(markSent(db, 5, '01/02/2026')).rejects.toMatchObject({ field: 'on' });
    expect(db.calls).toHaveLength(0);
  });

  it('markPaid refuses a malformed `on`', async () => {
    const db = fakeDb({ first: invoiceRow({ number: '1.R.SC.26', status: 'issued' }) });
    await expect(markPaid(db, 5, '2026-3-1')).rejects.toMatchObject({ field: 'on' });
    expect(db.calls).toHaveLength(0);
  });

  it('financeOverview refuses a malformed `today`', async () => {
    const db = fakeDb({ first: { cents: 0 }, all: [] });
    await expect(financeOverview(db, '2026-9-20')).rejects.toMatchObject({ field: 'today' });
    expect(db.calls).toHaveLength(0);
  });

  it('refuses a well-shaped day that is not a real date', async () => {
    const db = fakeDb({ first: { cents: 0 }, all: [] });
    await expect(financeOverview(db, '2026-02-30')).rejects.toMatchObject({ field: 'today' });
    await expect(financeOverview(db, '2026-13-01')).rejects.toMatchObject({ field: 'today' });
  });

  it('accepts a real leap day', async () => {
    const db = fakeDb({ first: { cents: 0 }, all: [] });
    await expect(financeOverview(db, '2028-02-29')).resolves.toBeTruthy();
  });
});

describe('voidInvoice', () => {
  it('keeps the number: void never clears or reassigns it', async () => {
    const db = fakeDb({
      first: invoiceRow({ number: '1.R.SC.26', status: 'void', notes: 'Voided: client cancelled the campaign' }),
    });
    const inv = await voidInvoice(db, 5, 'client cancelled the campaign');
    expect(inv.number).toBe('1.R.SC.26');
    const update = db.calls.find((c) => c.sql.trim().startsWith('UPDATE invoices'));
    const setClause = update.sql.split('WHERE')[0];
    expect(setClause).not.toMatch(/\bnumber\s*=/);
    expect(update.sql).toContain("status = 'void'");
  });

  it('requires a reason', async () => {
    const db = fakeDb();
    await expect(voidInvoice(db, 5, '')).rejects.toMatchObject({ field: 'reason' });
    expect(db.calls).toHaveLength(0);
  });

  // Previously a silent null: the guarded UPDATE matched no row and the
  // caller could not tell a draft from a missing invoice.
  it('refuses a draft with a status error rather than returning null', async () => {
    const db = fakeDb({ first: invoiceRow({ number: null, status: 'draft' }) });
    await expect(voidInvoice(db, 5, 'changed my mind')).rejects.toMatchObject({ field: 'status' });
    expect(db.calls).toHaveLength(1); // the guard read only; no UPDATE fired
  });

  it('still returns null when there is no such invoice', async () => {
    const db = fakeDb({ first: null });
    expect(await voidInvoice(db, 999, 'gone')).toBeNull();
  });
});

describe('deleteDraft', () => {
  it('refuses to delete an issued invoice', async () => {
    const db = fakeDb({ first: { id: 5, number: '1.R.SC.26' } });
    await expect(deleteDraft(db, 5)).rejects.toMatchObject({ field: 'status' });
    expect(db.calls).toHaveLength(1); // no DELETE fired
  });

  it('deletes a draft (number is null)', async () => {
    const db = fakeDb({ first: { id: 5, number: null }, changes: 1 });
    expect(await deleteDraft(db, 5)).toBe(true);
    expect(db.calls.some((c) => c.sql.startsWith('DELETE FROM invoices'))).toBe(true);
  });

  it('returns false for a missing invoice, without deleting', async () => {
    const db = fakeDb({ first: null });
    expect(await deleteDraft(db, 999)).toBe(false);
    expect(db.calls).toHaveLength(1);
  });
});

describe('listInvoices / getInvoice — derived status and overdue', () => {
  it('a draft (number null) reads with computed_status "draft"', async () => {
    const db = fakeDb({ all: [invoiceRow()] });
    const [inv] = await listInvoices(db);
    expect(inv.computed_status).toBe('draft');
    expect(inv.overdue).toBe(false);
  });

  it('an issued invoice past its due_on with no paid_on reads overdue: true', async () => {
    const db = fakeDb({
      all: [invoiceRow({ number: '1.R.SC.26', status: 'issued', issued_on: '2020-01-01', due_on: '2020-01-31' })],
    });
    const [inv] = await listInvoices(db);
    expect(inv.computed_status).toBe('issued');
    expect(inv.overdue).toBe(true); // due_on is safely in the past regardless of when this test runs
  });

  it('a paid invoice is never reported overdue even if due_on has passed', async () => {
    const db = fakeDb({
      all: [invoiceRow({ number: '1.R.SC.26', status: 'issued', due_on: '2020-01-01', paid_on: '2020-06-01' })],
    });
    const [inv] = await listInvoices(db);
    expect(inv.computed_status).toBe('paid');
    expect(inv.overdue).toBe(false);
  });

  it('a void invoice is never overdue regardless of dates', async () => {
    const db = fakeDb({ all: [invoiceRow({ number: '1.R.SC.26', status: 'void', due_on: '2020-01-01' })] });
    const [inv] = await listInvoices(db);
    expect(inv.computed_status).toBe('void');
    expect(inv.overdue).toBe(false);
  });

  it('rejects an unknown status filter instead of querying', async () => {
    const db = fakeDb({ all: [] });
    await expect(listInvoices(db, { status: 'nope' })).rejects.toBeInstanceOf(ValidationError);
    expect(db.calls).toHaveLength(0);
  });

  it('binds client_id and year filters rather than interpolating', async () => {
    const db = fakeDb({ all: [] });
    await listInvoices(db, { client_id: 5, year: 2026 });
    expect(db.calls[0].sql).not.toContain('client_id = 5');
    expect(db.calls[0].sql).not.toContain('year = 2026');
    expect(db.calls[0].args).toEqual(expect.arrayContaining([5, 2026]));
  });

  it('getInvoice returns lines and client alongside the invoice', async () => {
    const db = fakeDb({ first: invoiceRow(), all: [{ id: 1, invoice_id: 5, description: 'x', quantity: 1, unit_cents: 100, amount_cents: 100, no_charge: 0, position: 0 }] });
    const inv = await getInvoice(db, 5);
    expect(inv.lines).toHaveLength(1);
  });

  it('getInvoice returns null for a missing invoice without querying lines/client', async () => {
    const db = fakeDb({ first: null });
    expect(await getInvoice(db, 999)).toBeNull();
    expect(db.calls).toHaveLength(1);
  });
});

describe('financeOverview', () => {
  it('computes overdue_cents from due_on against the given "today", never a stored column', async () => {
    const db = fakeDb({ first: { cents: 50000 }, all: [] });
    await financeOverview(db, '2026-09-20');

    const overdueCall = db.calls.find((c) => c.sql.includes('due_on < ?'));
    expect(overdueCall).toBeTruthy();
    expect(overdueCall.sql).not.toMatch(/status\s*=\s*'overdue'/);
    expect(overdueCall.sql).not.toMatch(/\boverdue\b/); // no such column exists — always computed
    expect(overdueCall.args).toContain('2026-09-20');
  });

  it('returns the documented shape', async () => {
    // The static fake answers every .all() call with the same array — real
    // by_month/by_client rows differ in shape, but this only checks that
    // financeOverview assembles its five fields from the right queries.
    const db = fakeDb({
      first: { cents: 1000 },
      all: [{ month: '2026-01', cents: 500 }],
    });
    const overview = await financeOverview(db, '2026-09-20');
    expect(Object.keys(overview).sort()).toEqual(
      ['by_client', 'by_month', 'outstanding_cents', 'overdue_cents', 'paid_this_year_cents'].sort(),
    );
    expect(overview.outstanding_cents).toBe(1000);
    expect(overview.overdue_cents).toBe(1000);
    expect(overview.paid_this_year_cents).toBe(1000);
    expect(overview.by_month).toEqual([{ month: '2026-01', cents: 500 }]);
    expect(overview.by_client).toEqual([{ month: '2026-01', cents: 500 }]);
  });

  it('defaults "today" to now when not given', async () => {
    const db = fakeDb({ first: { cents: 0 }, all: [] });
    await financeOverview(db);
    expect(db.calls.some((c) => c.args.some((a) => typeof a === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a)))).toBe(true);
  });
});

/**
 * 0003 declared `status` and `vat_treatment` in comments only, while 0001 and
 * 0002 constrain their vocabularies with CHECK. SQLite cannot add a constraint
 * in place, so 0005 drops and recreates the three finance tables — safe only
 * because finance starts from zero and they are empty on both databases.
 */
describe('0005_finance_constraints.sql', () => {
  const sql = readFileSync(new URL('../migrations/0005_finance_constraints.sql', import.meta.url), 'utf8');
  const sql0003 = readFileSync(new URL('../migrations/0003_finance.sql', import.meta.url), 'utf8');

  it('constrains status to draft | issued | void', () => {
    expect(sql).toMatch(/CHECK\s*\(\s*status\s+IN\s*\(\s*'draft'\s*,\s*'issued'\s*,\s*'void'\s*\)\s*\)/);
  });

  it('constrains vat_treatment to exactly the treatments db.js knows', () => {
    expect(sql).toMatch(
      /CHECK\s*\(\s*vat_treatment\s+IN\s*\(\s*'standard'\s*,\s*'reverse_charge'\s*,\s*'exempt_small'\s*,\s*'export'\s*\)\s*\)/,
    );
    for (const treatment of Object.keys(VAT_TREATMENTS)) expect(sql).toContain(`'${treatment}'`);
  });

  it('keeps the partial unique index that makes seq unbroken per year', () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS invoices_seq_per_year ON invoices\(year, seq\) WHERE seq IS NOT NULL/,
    );
    for (const index of ['invoices_by_client', 'invoices_by_status', 'invoice_lines_by_invoice']) {
      expect(sql, `${index} missing from 0005`).toContain(index);
    }
  });

  it('drops children before parents and recreates in the reverse order', () => {
    const drops = ['invoice_lines', 'invoices', 'clients']
      .map((t) => sql.indexOf(`DROP TABLE IF EXISTS ${t};`));
    expect(drops.every((i) => i >= 0)).toBe(true);
    expect(drops).toEqual([...drops].sort((a, b) => a - b));

    const creates = ['clients', 'invoices', 'invoice_lines']
      .map((t) => sql.indexOf(`CREATE TABLE IF NOT EXISTS ${t} (`));
    expect(creates.every((i) => i >= 0)).toBe(true);
    expect(creates).toEqual([...creates].sort((a, b) => a - b));
    expect(Math.max(...drops)).toBeLessThan(Math.min(...creates));
  });

  it('keeps every column 0003 declared', () => {
    // Column names as they appear at the start of a line inside 0003's CREATEs.
    const columns = [...sql0003.matchAll(/^\s{2}([a-z_]+)\s+(?:TEXT|INTEGER|REAL)\b/gm)].map((m) => m[1]);
    expect(columns.length).toBeGreaterThan(20);
    for (const column of new Set(columns)) {
      expect(sql, `column ${column} dropped by 0005`).toMatch(new RegExp(`^\\s{2}${column}\\s+`, 'm'));
    }
  });

  it('says in its header that it is safe only because the tables are empty', () => {
    const header = sql.slice(0, sql.indexOf('DROP TABLE'));
    expect(header).toMatch(/2026-09-20/);
    expect(header).toMatch(/empty/i);
  });
});
