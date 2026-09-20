import { getLeadsWorkspace, mergeLeadProgress, saveDraft, clearDraft, getLead, ValidationError } from '../db.js';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
export async function handleWorkspace(request, env, url) {
  const path = url.pathname;
  if (!['/api/leads/workspace', '/api/progress', '/api/leads/workspace/draft'].includes(path) && !path.startsWith('/api/gmail/')) return null;
  try {
    if (path.startsWith('/api/gmail/')) {
      if (env.LOCAL_GMAIL_URL && ['localhost', '127.0.0.1'].includes(url.hostname)) {
        const target = new URL(path + url.search, env.LOCAL_GMAIL_URL);
        const headers = new Headers(request.headers); headers.delete('Cookie'); headers.set('Origin', target.origin); headers.set('Host', target.host);
        try {
          const response = await fetch(target, { method: request.method, headers, body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer(), redirect: 'manual' });
          return new Response(response.body, { status: response.status, headers: response.headers });
        } catch { return json({ connected: false, error: 'Local Gmail service is not running. Start HQ with Start HQ.command.' }, 503); }
      }
      return json({ connected: false, error: 'Gmail API draft creation and mailbox sync require the local HQ. Open in Gmail still works online.' }, path === '/api/gmail/status' ? 200 : 409);
    }
    if (request.method === 'GET' && path === '/api/leads/workspace') return json(await getLeadsWorkspace(env.DB));
    if (request.method === 'GET' && path === '/api/progress') return json((await getLeadsWorkspace(env.DB)).progress);
    if (request.method === 'PUT' && path === '/api/progress') return json(await mergeLeadProgress(env.DB, await request.json()));
    if (path === '/api/leads/workspace/draft' && ['PUT', 'DELETE'].includes(request.method)) {
      const input = await request.json();
      if (!/^(email|dm|follow):(EN|NL|FR)$|^__name$/.test(input.lang || '')) throw new ValidationError('Invalid draft language');
      if (!(await getLead(env.DB, input.uid))) return json({ error: 'No such lead' }, 404);
      if (request.method === 'DELETE') await clearDraft(env.DB, input.uid, input.lang);
      else await saveDraft(env.DB, input.uid, input.lang, input);
      return json({ saved: true });
    }
    return json({ error: 'Method not allowed' }, 405);
  } catch (error) {
    if (error instanceof ValidationError || error instanceof SyntaxError) return json({ error: error.message }, 400);
    console.error('workspace:', error); return json({ error: 'Could not load or save Leads' }, 500);
  }
}
