// Lists that are Andy's own, never outreach (Andy, 28 Oct: the Travel list list is
// personal; never batch, Brevo or send it). One place, read by the Worker and the app.
export const PERSONAL_DATASETS = Object.freeze(['travel-volunteer-stays']);

export const isPersonalDataset = (key) => PERSONAL_DATASETS.includes(String(key ?? ''));
export const isPersonalUid = (uid) => isPersonalDataset(String(uid ?? '').split('/')[0]);
export const PERSONAL_REFUSAL = 'The Travel list list is personal: no outreach for it.';
