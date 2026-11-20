// HQ assistant — the local helper (Mac only).
// It alone reads Andy's key (~/.config/headquarters/anthropic-key) and talks to the
// Claude API. The HQ page runs the tools with Andy's session and sends only stripped
// facts here. The key is never in the Worker, a secret, wrangler config, .dev.vars,
// the repo or D1 (Andy's rule of 19 Nov, CLAUDE.md §6 exception).
//
//   node assistant/helper.mjs        (started by the HQ Dock app; dies with it)
//
// Listens on 127.0.0.1 only. Answers only http://localhost:8787 (Origin), with the
// per-launch token from GET /session. Body capped, 200 requests a day, the key never
// returned or logged.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { toolDefinitions, TOOL_NAMES } from '../src/public/assets/assistant-tools.js';

export const HELPER_LIMITS = Object.freeze({ body: 65_536, perDay: 200, messages: 40, maxTokens: 2048 });
export const MODEL = 'claude-haiku-5-5'; // lowest-cost current model (claude-api reference, 19 Nov 2026)
const ORIGIN = 'http://localhost:8787';
const CONFIG = join(homedir(), '.config', 'headquarters');

export const SYSTEM = [
  'You are the assistant inside Headquarters (HQ), Andy\'s agency app. Help him start things fast.',
  'Use only the tools. Answer from tool results only; if nothing matches, say so. Never invent leads, numbers or dates.',
  'Reply in the same language as Andy\'s latest message (English, French or Dutch), whatever language the data is in. Short answers, no praise, no filler.',
  'Your answer is ONE sentence of at most 25 words, numbers first, plain text, no markdown, no lists: the tray below it already shows every item and detail.',
  'Never add caveats about HQ itself (mailbox sync, missing dates, what the data lacks) unless Andy asks.',
  'When a tool returns the data, answer with it directly. Use open_screen only when Andy asks to see a screen.',
  'If Andy asks to send, schedule, approve, export, delete, pass or pay anything, refuse in one plain sentence and call no tool.',
  'Talk to Andy directly as "you", never as "Andy" or "he". Refusals follow the language rule too: an English message gets an English refusal.',
  'Dates: use the date given with Andy\'s first message; a day without a year means the next such date.',
  'build_draft_batch builds a DRAFT only; tell Andy to review and approve it himself in Outreach → Approvals.',
  'draft_reply only puts text in the composer; Andy sends it himself.',
].join('\n');

const json = (status, body, extra = {}) => ({ status, headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': 'content-type, x-hq-assistant-token', 'access-control-allow-methods': 'GET, POST' };
const sameToken = (a, b) => {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

/** The request handler, with everything it depends on passed in (tests use fakes). */
/** Today's date goes with Andy's first message (after the cached system prompt and tools). */
const WORDS = {
  English: 'the a an and to of for my me i you what which who is are do have add delete send pay pass everything about show build tomorrow today',
  French: 'le la les des du une un et est pas que qui quel quelle quelles quels pour sur avec mes mon ma je vous ajoute supprime envoie paie factures demain',
  Dutch: 'het een van voor op zet en niet wat welke wie mijn ik je jij is zijn verwijder stuur betaal facturen morgen vandaag opvolging',
};
/** The language of Andy's own words, by common-word count; null when unclear. Lead names
 *  (« Ferme du Soleil ») are short, so his verbs and articles outweigh them (20 Nov eval). */
export function languageOf(text) {
  const words = String(text).toLowerCase().split(/[^a-zàâçéèêëîïôûùüÿœ']+/).filter(Boolean);
  const score = Object.entries(WORDS).map(([lang, list]) => {
    const set = new Set(list.split(' '));
    return [lang, words.filter((w) => set.has(w)).length];
  }).sort((a, b) => b[1] - a[1]);
  return score[0][1] > score[1][1] ? score[0][0] : null;
}
const latestText = (messages) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    const t = (m.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
    if (t) return t;
  }
  return '';
};

export function withToday(messages, day) {
  const tomorrow = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const lang = languageOf(latestText(messages));
  const note = { type: 'text', text: `(Today is ${day}, Lima time; tomorrow is ${tomorrow}.${lang ? ` Andy's latest message is in ${lang}: answer in ${lang}.` : ''})` };
  const [first, ...rest] = messages;
  const content = typeof first.content === 'string' ? [{ type: 'text', text: first.content }] : first.content;
  return [{ ...first, content: [note, ...content] }, ...rest];
}

export function createHelper({ key, token, callModel, usage, today, saveUsage = () => {}, log = () => {}, origin = ORIGIN }) {
  const allowOrigin = { ...cors, 'access-control-allow-origin': origin };
  const scrub = (s) => String(s).split(key || '\u0000').join('[key]').replace(/sk-ant-[A-Za-z0-9_-]+/g, '[key]');
  return async function handle({ method, path, headers = {}, body = '' }) {
    if (headers.origin !== origin) return json(403, { error: 'Only HQ on this Mac can use the assistant.' });
    if (method === 'OPTIONS') return { status: 204, headers: allowOrigin, body: '' };
    if (method === 'GET' && path === '/session') return json(200, { token, model: MODEL }, allowOrigin);
    if (method !== 'POST' || path !== '/assistant') return json(404, { error: 'Not found' }, allowOrigin);
    if (!sameToken(headers['x-hq-assistant-token'], token)) return json(403, { error: 'Reload HQ to reconnect the assistant.' }, allowOrigin);
    if (body.length > HELPER_LIMITS.body) return json(413, { error: 'That request is too long.' }, allowOrigin);
    if (!key) return json(503, { error: 'The assistant key file is missing on this Mac.' }, allowOrigin);
    let input;
    try { input = JSON.parse(body); } catch { return json(400, { error: 'Bad request.' }, allowOrigin); }
    if (!input || !Array.isArray(input.messages) || !input.messages.length || input.messages.length > HELPER_LIMITS.messages) return json(400, { error: 'Bad request.' }, allowOrigin);
    // The page may not bring its own instructions or tools: the helper owns both.
    if ('system' in input || 'tools' in input || 'model' in input) return json(400, { error: 'Bad request.' }, allowOrigin);
    const day = today();
    if (usage.day !== day) { usage.day = day; usage.count = 0; usage.cost = 0; }
    if (usage.count >= HELPER_LIMITS.perDay) return json(429, { error: `Today's ${HELPER_LIMITS.perDay} questions are used up. It resets tomorrow.` }, allowOrigin);
    usage.count += 1; saveUsage(usage);
    try {
      const out = await callModel({
        model: MODEL, max_tokens: HELPER_LIMITS.maxTokens,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        tools: toolDefinitions().map((t, i, all) => (i === all.length - 1 ? { ...t, cache_control: { type: 'ephemeral' } } : t)),
        messages: withToday(input.messages, day),
        output_config: { effort: 'low' },
      });
      // A call for a tool outside the closed list is dropped, never run.
      const content = (out.content || []).filter((b) => b.type !== 'tool_use' || TOOL_NAMES.includes(b.name));
      const u = out.usage || {};
      usage.cost = (usage.cost || 0) + ((u.input_tokens || 0) * 0.10 + (u.output_tokens || 0) * 0.50
        + (u.cache_read_input_tokens || 0) * 0.01 + (u.cache_creation_input_tokens || 0) * 0.125) / 1e6;
      saveUsage(usage);
      return json(200, { content, stop_reason: out.stop_reason, used_today: usage.count, limit: HELPER_LIMITS.perDay, cost_today: Number((usage.cost || 0).toFixed(4)) }, allowOrigin);
    } catch (error) {
      log('assistant: model call failed:', scrub(error?.status ?? ''), scrub(error?.message ?? error));
      return json(502, { error: 'The assistant could not answer just now. HQ works as usual.' }, allowOrigin);
    }
  };
}

function readKey() {
  try { return readFileSync(join(CONFIG, 'anthropic-key'), 'utf8').trim(); } catch { return ''; }
}

async function main() {
  const port = Number(process.env.HQ_ASSISTANT_PORT || 8789);
  const key = readKey();
  const usageFile = join(CONFIG, 'assistant-usage.json');
  let usage = { day: '', count: 0 };
  try { if (existsSync(usageFile)) usage = JSON.parse(readFileSync(usageFile, 'utf8')); } catch { /* fresh count */ }
  const saveUsage = (u) => { try { mkdirSync(CONFIG, { recursive: true }); writeFileSync(usageFile, JSON.stringify(u), { mode: 0o600 }); } catch { /* count stays in memory */ } };
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // 30 s per attempt, one retry: a dead network ends in a plain message, not a 10-minute wait.
  const client = key ? new Anthropic({ apiKey: key, timeout: 30_000, maxRetries: 1 }) : null;
  const handle = createHelper({
    origin: process.env.HQ_ASSISTANT_ORIGIN || ORIGIN, // the demo (8790) for screenshots only
    key, token: randomBytes(32).toString('hex'), usage, saveUsage,
    today: () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date()),
    callModel: (req) => client.messages.create(req),
    log: (...a) => console.error(...a),
  });
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > HELPER_LIMITS.body + 1) req.destroy(); });
    req.on('end', async () => {
      const out = await handle({ method: req.method, path: req.url, headers: req.headers, body });
      res.writeHead(out.status, out.headers); res.end(out.body);
    });
  });
  server.listen(port, '127.0.0.1', () => console.error(`assistant helper on 127.0.0.1:${port}${key ? '' : ' (no key file: answers 503)'}`));
  // Dies with the Dock app: when the parent goes away, so does the helper.
  const parent = process.ppid;
  setInterval(() => { if (process.ppid !== parent || process.ppid === 1) process.exit(0); }, 5000).unref();
}

if (import.meta.url === `file://${process.argv[1]}`) main();
