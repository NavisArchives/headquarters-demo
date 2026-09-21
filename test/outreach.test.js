import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import * as outreachModule from '../src/shared/outreach.js';
import { langsFor, segmentFor, SEGMENT_LABEL, DEFAULT_PROFILE, compose } from '../src/shared/outreach.js';

function row(overrides) {
  return Object.assign({
    name: 'Test Brand',
    website: 'https://example.com',
    category: 'Beauty',
    country: 'Belgium',
    languages: ['NL', 'FR', 'EN'],
    business: 'UGC'
  }, overrides);
}

describe('langsFor', () => {
  it('puts NL first for a Dutch-speaking lead in Belgium', () => {
    expect(langsFor(row({ languages: ['NL', 'FR'], country: 'Belgium' }))[0]).toBe('NL');
  });

  it('puts NL first for a Dutch-speaking lead in the Netherlands', () => {
    expect(langsFor(row({ languages: ['NL', 'EN'], country: 'Netherlands' }))[0]).toBe('NL');
  });

  it('puts FR first for a French-speaking lead in France', () => {
    expect(langsFor(row({ languages: ['FR', 'EN'], country: 'France' }))[0]).toBe('FR');
  });

  it('puts FR first for a French-speaking lead in Belgium', () => {
    expect(langsFor(row({ languages: ['FR'], country: 'Belgium' }))[0]).toBe('FR');
  });

  it('falls back to EN when nothing matches', () => {
    expect(langsFor(row({ languages: ['DE'], country: 'Germany' }))).toEqual(['EN']);
  });

  it('falls back to EN when the lead has no languages at all', () => {
    expect(langsFor(row({ languages: [], country: 'Germany' }))).toEqual(['EN']);
  });

  it('encodes the exact ordering: write-language first, then EN, FR, NL in that fixed order', () => {
    // NL wins the "write it in" slot (Netherlands), then the fixed EN,FR,NL sweep
    // appends whatever else the lead has, skipping what's already placed.
    expect(langsFor(row({ languages: ['EN', 'NL', 'FR'], country: 'Netherlands' })))
      .toEqual(['NL', 'EN', 'FR']);
  });

  it('does not put FR first for a French speaker outside the FR countries', () => {
    // FR is spoken but the country isn't in the FR_COUNTRIES list, and it isn't
    // NL either — so the fixed EN,FR,NL sweep decides the order, EN first.
    expect(langsFor(row({ languages: ['FR', 'EN'], country: 'Germany' })))
      .toEqual(['EN', 'FR']);
  });

  it('places NL before FR when a lead in Belgium speaks both', () => {
    expect(langsFor(row({ languages: ['FR', 'NL'], country: 'Belgium' })))
      .toEqual(['NL', 'FR']);
  });
});

describe('segmentFor', () => {
  it('maps business "Web design" to webdesign regardless of category', () => {
    expect(segmentFor(row({ business: 'Web design', category: 'Anything' }))).toBe('webdesign');
  });

  it('maps a category containing "agency" to agency', () => {
    expect(segmentFor(row({ category: 'Talent Agency' }))).toBe('agency');
  });

  it('maps a category containing "platform" to agency', () => {
    expect(segmentFor(row({ category: 'Creator Platform' }))).toBe('agency');
  });

  it('maps a category containing "community" to source', () => {
    expect(segmentFor(row({ category: 'Online Community' }))).toBe('source');
  });

  it('maps a category containing "source" to source', () => {
    expect(segmentFor(row({ category: 'Resource / Source Hub' }))).toBe('source');
  });

  it('maps beauty, food and tech categories to their own segments', () => {
    expect(segmentFor(row({ category: 'Beauty Brand' }))).toBe('beauty');
    expect(segmentFor(row({ category: 'Food & Drink' }))).toBe('food');
    expect(segmentFor(row({ category: 'Tech Startup' }))).toBe('tech');
  });

  it('maps everything else to brand', () => {
    expect(segmentFor(row({ category: 'Fashion Retailer' }))).toBe('brand');
  });

  it('has a label for every segment SEGMENT_LABEL exposes', () => {
    expect(SEGMENT_LABEL.source).toMatch(/not an outreach target/i);
    expect(SEGMENT_LABEL.webdesign).toMatch(/web design/i);
  });
});

describe('DEFAULT_PROFILE', () => {
  it('carries Andy\'s real details as the fallback profile', () => {
    expect(DEFAULT_PROFILE.name).toBe('Andy');
    expect(DEFAULT_PROFILE.portfolio).toMatch(/^https:\/\//);
    expect(DEFAULT_PROFILE.email).toContain('@');
  });
});

describe('compose', () => {
  // A web-design lead is the segment whose default ("email") template actually
  // uses {{hook}} — the UGC segments open softly with no hook at all, so this is
  // the only segment where a language-specific hook can leak across languages.
  const webRow = row({
    business: 'Web design',
    category: 'Architecture practice',
    country: 'Belgium',
    languages: ['NL', 'FR', 'EN'],
    evidence: 'saw their open creator programme accepting applications'
  });

  it('produces an NL body containing the NL hook, and never the EN hook', () => {
    const nl = compose(webRow, { lang: 'NL', mode: 'email' });
    const en = compose(webRow, { lang: 'EN', mode: 'email' });
    expect(nl.body).toContain('Ik kwam jullie creator-programma tegen');
    expect(nl.body).not.toContain('I came across your creator programme');
    expect(en.body).toContain('I came across your creator programme');
    expect(en.body).not.toContain('Ik kwam jullie creator-programma tegen');
  });

  it('produces an FR body containing the FR hook, and never the EN or NL hook', () => {
    const fr = compose(webRow, { lang: 'FR', mode: 'email' });
    expect(fr.body).toContain('Je suis tombé sur votre programme créateurs');
    expect(fr.body).not.toContain('I came across your creator programme');
    expect(fr.body).not.toContain('Ik kwam jullie creator-programma tegen');
  });

  it('produces subject and body in the requested language', () => {
    const nl = compose(webRow, { lang: 'NL', mode: 'email' });
    expect(nl.subject).toContain('Jullie website');
    const fr = compose(webRow, { lang: 'FR', mode: 'email' });
    expect(fr.subject).toContain('Votre site');
  });

  it('dm mode is shorter than email mode for the same lead', () => {
    const email = compose(webRow, { lang: 'EN', mode: 'email' });
    const dm = compose(webRow, { lang: 'EN', mode: 'dm' });
    expect(dm.body.length).toBeLessThan(email.body.length);
  });

  it('dm mode has no subject', () => {
    const dm = compose(webRow, { lang: 'EN', mode: 'dm' });
    expect(dm.subject).toBe('');
  });

  it('followup mode produces different text from email mode', () => {
    const email = compose(webRow, { lang: 'EN', mode: 'email' });
    const followup = compose(webRow, { lang: 'EN', mode: 'followup' });
    expect(followup.body).not.toBe(email.body);
    expect(followup.subject).not.toBe(email.subject);
    expect(followup.subject).toMatch(/^Re:/);
  });

  it('returns a saved draft rather than the template', () => {
    const savedDraft = { subject: 'Hand-edited subject', body: 'Hi there,\n\nThis is my own hand-written note.\n\nBest,\nAndy', toName: '' };
    const result = compose(webRow, { lang: 'EN', mode: 'email', draft: savedDraft });
    expect(result.subject).toBe('Hand-edited subject');
    expect(result.body).toContain('This is my own hand-written note.');
    // must not have recomputed the template body
    const template = compose(webRow, { lang: 'EN', mode: 'email' });
    expect(result.body).not.toBe(template.body);
  });

  it('upgrades a bare greeting in a saved draft when a name is now known, without touching the rest', () => {
    const savedDraft = { subject: 'Subj', body: 'Hi there,\n\nBody text unchanged.', toName: 'Jamie' };
    const result = compose(webRow, { lang: 'EN', mode: 'email', draft: savedDraft });
    expect(result.body).toContain('Hi Jamie');
    expect(result.body).toContain('Body text unchanged.');
    expect(result.toName).toBe('Jamie');
  });

  it('falls back to the lead\'s own name when no draft name was set', () => {
    const result = compose(webRow, { lang: 'EN', mode: 'email' });
    expect(result.toName).toBe(webRow.name);
  });

  it('accepts a partial profile and fills the rest from DEFAULT_PROFILE', () => {
    const result = compose(webRow, { lang: 'EN', mode: 'email', profile: { name: 'Someone Else' } });
    expect(result.body).toContain(DEFAULT_PROFILE.phone);
    expect(result.body).toContain('Someone Else');
  });

  it('defaults to the first language langsFor would pick when none is given', () => {
    const noLang = compose(webRow, { mode: 'email' });
    const explicit = compose(webRow, { lang: langsFor(webRow)[0], mode: 'email' });
    expect(noLang.subject).toBe(explicit.subject);
  });
});

describe('French typographic non-breaking spaces', () => {
  // French convention puts U+00A0 (NBSP) before : ; ? ! and inside « » quotes.
  // The owner's original leads/assets/outreach.js has 17 of them across the FR
  // template strings (HOOK.FR.blank, INTRO.FR, CLOSE.FR, CLOSE_AGENCY.FR,
  // CLOSE_WEB.FR, WHY.FR.{beauty,tech,food,agency,webdesign}, DM.FR). A plain
  // space there is a silent edit to the owner's tuned French prose, even though
  // it reads the same to a skim. Pin the count so a future "helpful" formatter
  // normalising whitespace fails loudly instead of silently.
  const ORIGINAL_PATH = new URL('../../leads/assets/outreach.js', import.meta.url);
  // 17 — counted directly from leads/assets/outreach.js (see ORIGINAL_PATH above)
  // at the time this port was made. Hardcoded here so the test still pins the
  // rule when that sibling checkout isn't present (e.g. in CI).
  const FALLBACK_COUNT = 17;

  it('has as many NBSP characters as the original template source', () => {
    const portSrc = readFileSync(new URL('../src/shared/outreach.js', import.meta.url), 'utf8');
    const portCount = (portSrc.match(/ /g) || []).length;

    let expectedCount = FALLBACK_COUNT;
    if (existsSync(ORIGINAL_PATH)) {
      const originalSrc = readFileSync(ORIGINAL_PATH, 'utf8');
      expectedCount = (originalSrc.match(/ /g) || []).length;
    }

    expect(portCount).toBe(expectedCount);
  });
});

describe('two brands, never mixed', () => {
  const { BRANDS, brandFor, profileFor } = outreachModule;
  const web = row({ business: 'Web design', name: 'Studio X', country: 'Belgium', languages: ['FR', 'NL', 'EN'] });
  const ugc = row({ business: 'UGC', name: 'Glow Co', category: 'Beauty Brand', country: 'Belgium', languages: ['NL', 'EN'] });

  it('routes website leads to Realis Studio and UGC to andyssarchives', () => {
    expect(brandFor(web)).toBe(BRANDS.realis);
    expect(brandFor(ugc)).toBe(BRANDS.archive);
    // The plastic-surgeon and architect lists are website prospects too.
    expect(brandFor(row({ business: 'Plastic surgeons', name: 'Dr X' }))).toBe(BRANDS.realis);
    expect(segmentFor(row({ business: 'Plastic surgeons', name: 'Dr X', category: 'Clinics' }))).toBe('webdesign');
    expect(compose(row({ business: 'Plastic surgeons', name: 'Dr X', country: 'Luxembourg', languages: ['FR'] }), { lang: 'FR' }).body).toContain('Realis Studio');
    expect(compose(row({ business: 'Plastic surgeons', name: 'Dr X', country: 'Luxembourg', languages: ['FR'] }), { lang: 'FR' }).body).not.toMatch(/UGC/);
    expect(BRANDS.realis.email).toBe('hello@realisstudio.com');
    expect(BRANDS.archive.email).toBe('contact@andyssarchives.com');
  });

  it('a saved profile cannot override the brand identity, only the person', () => {
    const p = profileFor(web, { name: 'Andy', phone: '+32 1', studio: 'Wrong', email: 'wrong@x', portfolio: 'https://wrong' });
    expect(p.studio).toBe('Realis Studio');
    expect(p.email).toBe('hello@realisstudio.com');
    expect(p.portfolio).toBe('https://realisstudio.com');
    expect(p.phone).toBe('+32 1');
  });

  for (const lang of ['EN', 'FR', 'NL']) {
    for (const mode of ['email', 'dm', 'followup']) {
      it(`Realis ${mode} in ${lang} carries the studio and nothing personal`, () => {
        const out = compose(web, { lang, mode });
        const text = `${out.subject}\n${out.body}`;
        expect(text).toContain('Realis Studio');
        expect(text).not.toMatch(/andyssarchives|Belgium|Belgique|België|travel|voyag|reis|UGC/i);
        if (mode !== 'dm') expect(out.body).toContain('hello@realisstudio.com');
        expect(text).not.toContain('Huizenga');
      });
    }
  }

  it('Realis email says what the studio is for', () => {
    const en = compose(web, { lang: 'EN' }).body;
    expect(en).toMatch(/architects and plastic surgeons/);
    expect(en).toMatch(/websites and social media/);
  });

  it('UGC email stays andyssarchives, signed with the contact@ address', () => {
    const out = compose(ugc, { lang: 'EN' });
    expect(out.body).toContain('andyssarchives');
    expect(out.body).toContain('https://andyssarchives.com');
    expect(out.body).not.toContain('Realis');
  });
});
