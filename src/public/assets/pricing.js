// The budget estimate for the light questionnaire ("Site web (léger)"):
// worked out from what the client ticks in "La formule" (and the photo
// question), shown to Andy on the prospect page only. Never on the client's
// screen, the safe view or the live mirror: none of those import this file.
//
// THE PRICE TABLE. Andy fills it in: `once` is the one-off price, `monthly`
// the price per month, both in euros. `null` means "not set yet" and shows as
// "à chiffrer" in the estimate.

export const PRICES = {
  site: { label: 'Un site', once: 1200, monthly: 70 },
  // Waiting for Andy's confirmation (NIRMATA proposed +€800 from his Morel tiers).
  cms: { label: 'Un éditeur', once: null, monthly: null },
  portal: { label: 'Un portail pour vous', once: null, monthly: null },
  patients: { label: 'Un espace patients', once: null, monthly: null },
  // A 6-month package: a shoot day + editing = 33 reels + interviews. Andy gives the price.
  social: { label: 'Réseaux sociaux (6 mois)', once: null, monthly: null },
  // Waiting for Andy's confirmation (NIRMATA proposed +€1,800 from his Morel tiers).
  photo: { label: 'Paquet photo', once: null, monthly: null },
};

/**
 * The estimate: one line per option chosen, the totals of what has a price,
 * and how many still need one. A photo shoot to plan brings the photo pack.
 */
export function estimate(answers = {}, prices = PRICES) {
  const chosen = new Set(Array.isArray(answers['light.needs']) ? answers['light.needs'] : []);
  if (answers['light.pro_photos'] === 'shoot') chosen.add('photo');
  const lines = Object.entries(prices)
    .filter(([id]) => chosen.has(id))
    .map(([id, p]) => ({
      id, label: p.label, once: p.once ?? null, monthly: p.monthly ?? null,
      pending: p.once == null && p.monthly == null,
    }));
  return {
    lines,
    once: lines.reduce((sum, l) => sum + (l.once ?? 0), 0),
    monthly: lines.reduce((sum, l) => sum + (l.monthly ?? 0), 0),
    pending: lines.filter((l) => l.pending).length,
  };
}

const euro = (n) => `€${n.toLocaleString('en-GB')}`;

/** "€1,200 + €70/month" for a line or a total; "à chiffrer" when unset. */
export function priceText({ once, monthly }) {
  const parts = [];
  if (once) parts.push(euro(once));
  if (monthly) parts.push(`${euro(monthly)}/month`);
  return parts.length ? parts.join(' + ') : 'à chiffrer';
}
