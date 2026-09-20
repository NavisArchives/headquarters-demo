// Keep the complete, established Leads workspace inside the HQ shell.
import { el } from '../dom.js';
export function renderLeads() {
  const frame = el('iframe', 'leads-workspace');
  frame.title = 'Leads pipeline and outreach workspace';
  frame.src = '/assets/leads/index.html';
  frame.allow = 'clipboard-read; clipboard-write';
  return frame;
}
