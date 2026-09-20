import { Miniflare } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as db from '../src/worker/db.js';
const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: ['DB'] });
try {
  const database = await mf.getD1Database('DB');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url)).sort()) {
    const sql = readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8').replace(/--[^\n]*/g, '');
    for (const statement of sql.split(';').filter(s => s.trim())) await database.prepare(statement).run();
  }
  const client = await db.createClient(database, { name: 'Smoke test client', initials: 'TEST', country: 'BE', vat_number: 'BE1234567890' });
  const invoice = await db.createInvoice(database, { client_id: client.id, vat_treatment: 'standard', subject: 'Test' });
  await db.setInvoiceLines(database, invoice.id, [{ description: 'Service', qty: 2, unit_cents: 10000 }, { description: 'Included', qty: 1, unit_cents: 5000, no_charge: true }]);
  let detail = await db.getInvoice(database, invoice.id);
  assert.equal(detail.total_cents, 24200); assert.equal(detail.lines.length, 2);
  await assert.rejects(db.setInvoiceLines(database, invoice.id, [{ description: '', qty: 1, unit_cents: 5 }]));
  assert.equal((await db.getInvoice(database, invoice.id)).lines.length, 2);
  const issued = await db.issueInvoice(database, invoice.id, '2026-09-20');
  assert.equal(issued.number, '1.R.TEST.26');
  await assert.rejects(db.issueInvoice(database, invoice.id, '2026-09-20'));
  await assert.rejects(db.deleteDraft(database, invoice.id));
  await db.markSent(database, invoice.id, '2026-09-20');
  assert.equal((await db.financeOverview(database, '2026-11-01')).overdue_cents, 24200);
  await db.markPaid(database, invoice.id, '2026-10-01');
  assert.equal((await db.financeOverview(database, '2026-11-01')).outstanding_cents, 0);
  await db.voidInvoice(database, invoice.id, 'Test finished');
  assert.equal((await db.getInvoice(database, invoice.id)).computed_status, 'void');
  console.log('PASS: actual SQLite migrations, invoice totals, invalid-line rollback, numbering, issue lock, sent, overdue, payment and void lifecycle. No production data used.');
} finally { await mf.dispose(); }
