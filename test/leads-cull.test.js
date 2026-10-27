// Quick personalization (culling mode): the codes LEADS writes into extra.code,
// their order, and the three marks mapped onto the lead's own state.
import { describe, it, expect } from 'vitest';
import {
  codeOf, codedLeads, marksOf, togglePatch, cullView, cullCounts,
} from '../src/public/assets/leads-cull-lib.js';

const lead = (code, stage = 'new', starred = false, extra = {}) => ({
  uid: `d/${code || 'x'}`, name: code || 'none', stage, starred, extra: code == null ? extra : { ...extra, code },
});

describe('codes', () => {
  it('reads S/B/F + number, and rejects anything else', () => {
    expect(codeOf(lead('S3'))).toEqual({ letter: 'S', n: 3, code: 'S3' });
    expect(codeOf(lead(' b12 '))).toEqual({ letter: 'B', n: 12, code: 'B12' });
    for (const bad of ['X1', 'S', 'S01x', '12', '', null]) expect(codeOf(lead(bad))).toBeNull();
  });

  it('keeps only coded leads, S before B before F, and S2 before S10', () => {
    const order = codedLeads([lead('F1'), lead('S10'), lead(null), lead('B2'), lead('S2'), lead('B1')]).map((l) => l.extra.code);
    expect(order).toEqual(['S2', 'S10', 'B1', 'B2', 'F1']);
  });
});

describe('marks map onto the lead state', () => {
  it('noted = looked, skip = passed, priority = star', () => {
    expect(marksOf(lead('S1', 'looked'))).toMatchObject({ noted: true, skip: false, locked: false });
    expect(marksOf(lead('S1', 'passed'))).toMatchObject({ skip: true, noted: false });
    expect(marksOf(lead('S1', 'new', true)).priority).toBe(true);
  });

  it('toggles on and back off', () => {
    expect(togglePatch(lead('S1'), 'noted')).toEqual({ stage: 'looked' });
    expect(togglePatch(lead('S1', 'looked'), 'noted')).toEqual({ stage: 'new' });
    expect(togglePatch(lead('S1'), 'skip')).toEqual({ stage: 'passed' });
    expect(togglePatch(lead('S1', 'passed'), 'skip')).toEqual({ stage: 'new' });
    expect(togglePatch(lead('S1', 'new', true), 'priority')).toEqual({ starred: false });
  });

  it('never moves a lead that was already written to backwards; only ★ still works', () => {
    for (const stage of ['sent', 'replied', 'talks', 'won', 'shortlist']) {
      expect(togglePatch(lead('B4', stage), 'noted')).toBeNull();
      expect(togglePatch(lead('B4', stage), 'skip')).toBeNull();
      expect(togglePatch(lead('B4', stage), 'priority')).toEqual({ starred: true });
    }
  });
});

describe('the view and the counter', () => {
  const all = [lead('S1', 'looked'), lead('S2'), lead('S3', 'passed'), lead('B1', 'new', true), lead('F1', 'sent'), lead(null)];

  it('filters by market and by mark; To do hides noted, skipped and already-written leads', () => {
    expect(cullView(all, { market: 'S', mark: 'all' }).map((l) => l.extra.code)).toEqual(['S1', 'S2', 'S3']);
    expect(cullView(all, { mark: 'todo' }).map((l) => l.extra.code)).toEqual(['S2', 'B1']);
    expect(cullView(all, { mark: 'priority' }).map((l) => l.extra.code)).toEqual(['B1']);
  });

  it('counts « noted / total » for the chosen market', () => {
    const s = cullCounts(all, 'S');
    expect(s).toMatchObject({ total: 3, noted: 1, skipped: 1 });
    expect(cullCounts(all).byMarket).toEqual({ S: 3, B: 1, F: 1 });
    expect(cullCounts(all).all).toBe(5);
  });
});
