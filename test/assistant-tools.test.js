import { describe, it, expect } from 'vitest';
import { TOOLS, TOOL_NAMES, toolDefinitions, stripFields, ALLOWED_CALLS, FORBIDDEN } from '../src/public/assets/assistant-tools.js';

// The assistant's tool list is closed (NIRMATA-approved plan, 19 Nov): it can read,
// add a to-do / follow-up date / note, build a DRAFT batch and draft reply text.
// It can never send, schedule, approve, export, pass, suppress, delete, touch
// invoices, deploy or run SQL.
describe('assistant tool list', () => {
  it('is exactly the approved list', () => {
    expect(TOOL_NAMES).toEqual(['find_leads', 'lead_card', 'list_replies', 'build_draft_batch', 'open_screen',
      'find_projects', 'list_invoices', 'list_missions', 'add_todo', 'set_follow_up', 'add_note', 'draft_reply']);
  });

  it('every HQ call a tool may make is on the allow-list, and none is forbidden', () => {
    for (const tool of TOOLS) {
      for (const call of tool.calls) {
        expect(ALLOWED_CALLS.some((ok) => ok.method === call.method && ok.path.test(call.example)), `${tool.name} ${call.method} ${call.example}`).toBe(true);
        expect(FORBIDDEN.some((bad) => bad.test(`${call.method} ${call.example}`)), `${tool.name} ${call.method} ${call.example}`).toBe(false);
      }
    }
  });

  it('forbids the dangerous routes outright', () => {
    for (const bad of ['POST /api/outreach/batches/x/approve', 'POST /api/outreach/batches/x/send', 'GET /api/outreach/batches/x/export',
      'POST /api/outreach/batches/x/cancel', 'POST /api/intake', 'POST /api/finance/invoices', 'DELETE /api/todos/1', 'PUT /api/outreach/senders']) {
      expect(FORBIDDEN.some((re) => re.test(bad)), bad).toBe(true);
    }
  });

  it('a follow-up date can never pass a lead: its body carries follow_up only', () => {
    const tool = TOOLS.find((t) => t.name === 'set_follow_up');
    expect(tool.body({ uid: 'x/y', date: '2026-12-01', stage: 'passed' })).toEqual({ follow_up: '2026-12-01' });
    expect(tool.calls[0].path({ uid: 'web-demo/maison-verhoeven' })).toBe('/api/leads/web-demo/maison-verhoeven/state');
    expect(() => tool.calls[0].path({ uid: '../../finance/invoices' })).toThrow();
  });

  it('tool definitions are strict JSON schemas (no extra properties)', () => {
    for (const def of toolDefinitions()) {
      expect(def.input_schema.additionalProperties).toBe(false);
      expect(def.strict).toBe(true);
    }
  });

  it('strips addresses, phones and message bodies before anything leaves the Mac', () => {
    const lead = { uid: 'a/b', name: 'Bakkerij X', city: 'Gent', stage: 'new', email: 'info@x.be', phone: '+32 9', contact: 'info@x.be',
      body: 'Dear…', text: 'Dear…', sent_to: 'info@x.be', notes: 'call', payload: { email: 'info@x.be' } };
    const out = stripFields(lead);
    expect(out).toEqual({ uid: 'a/b', name: 'Bakkerij X', city: 'Gent', stage: 'new', notes: 'call' });
    expect(JSON.stringify(stripFields({ list: [lead] }))).not.toMatch(/@|\+32|Dear/);
    expect(stripFields({ note: 'Call 04 00 00 00 00 or 0300000000 or +32 2 000 00 00' }).note).not.toMatch(/\d{2} \d{2}|\d{6}/);
    expect(stripFields({ at: '2026-11-19T09:00:00Z', amount: '€2,400.00', day: '2026-12-01' })).toEqual({ at: '2026-11-19T09:00:00Z', amount: '€2,400.00', day: '2026-12-01' });
  });
});
