import { describe, it, expect } from 'vitest';
import { LIGHT_SECTIONS, fieldShown, progress, summarise } from '../src/public/assets/onboarding-form.js';
import { estimate, priceText, PRICES } from '../src/public/assets/pricing.js';
import { liveModel, livePage } from '../src/worker/live.js';

const fieldOf = (key) => LIGHT_SECTIONS.flatMap((s) => s.fields).find((f) => f.key === key);

describe('the light questionnaire (Andy, F27)', () => {
  it('has six sections, starts with "Un site" ticked, and asks what Andy reads aloud', () => {
    expect(LIGHT_SECTIONS.map((s) => s.fr)).toEqual(['La formule', 'Site personnel ou site du cabinet\u00a0?', 'Les langues', 'Les pages', 'Les photos', 'Domaine et calendrier']);
    const needs = fieldOf('light.needs');
    expect(needs.fr).toBe('Quels sont vos besoins\u00a0?');
    expect(needs.preset).toEqual(['site']);
    expect(needs.options.map((o) => o.fr)).toEqual(['Un site', 'Un éditeur (vous modifiez vous-même)', 'Un portail pour vous', 'Un espace patients', 'Réseaux sociaux', 'Paquet photo']);
    expect(needs.options.every((o) => !/^Un site \+/.test(o.fr))).toBe(true);
    expect(fieldOf('light.pro_photos').hint.fr).toMatch(/incluses dans le paquet photo/);
  });

  it('asks the practice name only for a cabinet or clinic, the domain only when he has one', () => {
    const name = fieldOf('light.practice.name');
    expect(fieldShown(name, {})).toBe(false);
    expect(fieldShown(name, { 'light.practice': 'solo' })).toBe(false);
    expect(fieldShown(name, { 'light.practice': 'clinic' })).toBe(true);
    // A name typed before switching to "individuelle" is not in the summary.
    const lines = summarise({ 'light.practice': 'solo', 'light.practice.name': 'Clinique X' }, [], 'fr', LIGHT_SECTIONS).flatMap((g) => g.lines);
    expect(lines.map((l) => l.value)).not.toContain('Clinique X');
    expect(fieldShown(fieldOf('light.domain.name'), { 'light.domain': 'yes' })).toBe(true);
    expect(progress({ 'light.needs': ['site'] }, LIGHT_SECTIONS)).toEqual({ done: 1, total: 6 });
  });
});

describe('the budget estimate (HQ only)', () => {
  it('prices a site at €1,200 + €70/month and leaves unpriced options "à chiffrer"', () => {
    expect(PRICES.site).toMatchObject({ once: 1200, monthly: 70 });
    const site = estimate({ 'light.needs': ['site'] });
    expect(priceText(site)).toBe('€1,200 + €70/month');
    expect(site.pending).toBe(0);
    const more = estimate({ 'light.needs': ['site', 'patients'], 'light.pro_photos': 'shoot' });
    expect(more.lines.map((l) => l.id)).toEqual(['site', 'patients', 'photo']);
    expect(more.pending).toBe(2);
    expect(priceText(more.lines[1])).toBe('à chiffrer');
    expect(estimate({}).lines).toEqual([]);
  });

  it('uses whatever Andy fills into the price table', () => {
    const prices = { ...PRICES, cms: { label: 'CMS', once: 400, monthly: 10 } };
    const est = estimate({ 'light.needs': ['site', 'cms'] }, prices);
    expect([est.once, est.monthly, est.pending]).toEqual([1600, 80, 0]);
  });

  it('never reaches the live mirror', () => {
    const model = liveModel({ name: 'Dr X', brand: 'realis', template: 'light', entities: [],
      answers: { 'light.needs': ['site', 'patients'], 'light.practice': 'solo', 'light.practice.name': 'Hidden Name' } });
    const html = livePage(model, 'n');
    expect(html).toContain('Vos patients échangent avec vous\u00a0');
    expect(html).not.toMatch(/€|1200|1,200|Budget|à chiffrer/);
    expect(html).not.toContain('Hidden Name');
    expect(html).not.toContain('Quel est le nom du cabinet');
  });
});
