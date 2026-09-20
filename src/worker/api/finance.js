import * as db from '../db.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});
async function body(request) {
  let value;
  try { value = await request.json(); } catch { throw new db.ValidationError('Expected JSON', 'body'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new db.ValidationError('Expected an object', 'body');
  return value;
}
const result = (key, value, status = 200) => value ? json({ [key]: value }, status) : json({ error: 'Not found or action unavailable' }, 404);

export async function handleFinance(request, env, url) {
  const path = url.pathname;
  if (!path.startsWith('/api/finance/')) return null;
  const method = request.method;
  try {
    if (path === '/api/finance/overview' && method === 'GET') return json(await db.financeOverview(env.DB));
    if (path === '/api/finance/issuer') {
      if (method === 'GET') return json({ issuer: await db.getIssuer(env.DB) });
      if (method === 'PUT') {
        const issuer = await body(request);
        for (const field of ['name', 'address', 'vat_number', 'email', 'iban']) {
          if (typeof issuer[field] !== 'string' || !issuer[field].trim()) throw new db.ValidationError(`${field} is required`, field);
        }
        await db.setSetting(env.DB, 'issuer', issuer);
        return json({ issuer });
      }
    }
    if (path === '/api/finance/clients') {
      if (method === 'GET') return json({ clients: await db.listClients(env.DB) });
      if (method === 'POST') return result('client', await db.createClient(env.DB, await body(request)), 201);
    }
    const client = path.match(/^\/api\/finance\/clients\/(\d+)$/);
    if (client && method === 'PATCH') return result('client', await db.updateClient(env.DB, Number(client[1]), await body(request)));
    if (path === '/api/finance/invoices') {
      if (method === 'GET') return json({ invoices: await db.listInvoices(env.DB, Object.fromEntries(url.searchParams)) });
      if (method === 'POST') return result('invoice', await db.createInvoice(env.DB, await body(request)), 201);
    }
    const item = path.match(/^\/api\/finance\/invoices\/(\d+)(?:\/(lines|issue|sent|paid|void))?$/);
    if (item) {
      const id = Number(item[1]);
      const action = item[2];
      if (!action && method === 'GET') return result('invoice', await db.getInvoice(env.DB, id));
      if (!action && method === 'PATCH') return result('invoice', await db.updateInvoice(env.DB, id, await body(request)));
      if (!action && method === 'DELETE') return result('deleted', await db.deleteDraft(env.DB, id));
      if (action === 'lines' && method === 'PUT') return result('invoice', await db.setInvoiceLines(env.DB, id, (await body(request)).lines));
      if (method === 'POST' && action) {
        const input = await body(request);
        if (action === 'issue') {
          const invoice = await db.getInvoice(env.DB, id);
          if (!invoice) return result('invoice', null);
          if (!invoice.lines.length) throw new db.ValidationError('Add invoice lines before issuing', 'lines');
          return result('invoice', await db.issueInvoice(env.DB, id));
        }
        if (action === 'sent') return result('invoice', await db.markSent(env.DB, id));
        if (action === 'paid') return result('invoice', await db.markPaid(env.DB, id));
        if (action === 'void') return result('invoice', await db.voidInvoice(env.DB, id, input.reason));
      }
    }
    return json({ error: 'Method or route not available' }, 405);
  } catch (error) {
    if (error instanceof db.ValidationError) return json({ error: error.message, field: error.field }, 400);
    console.error('finance api:', error);
    return json({ error: 'Finance could not be saved or loaded' }, 500);
  }
}
