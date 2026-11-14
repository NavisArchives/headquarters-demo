-- Fictional data for the portfolio screenshots. Nothing here is a real
-- person, company, deal or amount. Applied to the throwaway database only:
--   wrangler d1 execute hq-demo --local --config wrangler.demo.jsonc --persist-to .wrangler/demo --file scripts/seed-demo.sql
DELETE FROM lead_state; DELETE FROM leads; DELETE FROM datasets;
DELETE FROM expenses; DELETE FROM prospects; DELETE FROM todos; DELETE FROM missions; DELETE FROM payments; DELETE FROM invoice_lines; DELETE FROM invoices; DELETE FROM clients; DELETE FROM settings;

INSERT INTO datasets (key, business, title, subtitle, collected, method, scoring, tier_hot, tier_warm, row_count, imported_at) VALUES
 ('web-redesign-demo', 'Web design', 'Belgium — website redesign prospects', 'Established businesses with a dated site', '2026-09-01', 'Register and directory research', 'Fit for a rebuild', 75, 55, 6, '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo', 'UGC', 'UGC — brands and agencies buying creator content', 'Beauty, food and tech brands in the Benelux', '2026-09-01', 'Creator programmes and job posts', 'Fit for UGC', 75, 55, 6, '2026-09-01T09:00:00Z');

INSERT INTO leads (uid, dataset, id, business, name, website, category, subcategory, city, area, region, country, languages, email, phone, contact, contact_type, score, tier, verified, payload, imported_at) VALUES
 ('web-redesign-demo/atelier-meridian', 'web-redesign-demo', 'atelier-meridian', 'Web design', 'Atelier Meridian', 'https://example.com/atelier-meridian', 'Architecture', 'Studio', 'Ghent', 'East Flanders', 'Flanders', 'Belgium', '["NL","EN"]', 'hello@atelier-meridian.example', NULL, 'hello@atelier-meridian.example', 'email', 88, 'Hot', 'checked', '{"evidence":"Site last redesigned in 2016; not responsive on a phone.","openingLine":"Your portfolio deserves a site that works on a phone."}', '2026-09-01T09:00:00Z'),
 ('web-redesign-demo/clinique-aurore', 'web-redesign-demo', 'clinique-aurore', 'Web design', 'Clinique Aurore', 'https://example.com/clinique-aurore', 'Clinics', 'Aesthetic medicine', 'Brussels', 'Brussels', 'Brussels', 'Belgium', '["FR","EN"]', 'contact@clinique-aurore.example', NULL, 'contact@clinique-aurore.example', 'email', 84, 'Hot', 'checked', '{"evidence":"Procedure pages are PDFs; no online booking."}', '2026-09-01T09:00:00Z'),
 ('web-redesign-demo/maison-verhoeven', 'web-redesign-demo', 'maison-verhoeven', 'Web design', 'Maison Verhoeven', 'https://example.com/maison-verhoeven', 'Hospitality', 'Boutique hotel', 'Bruges', 'West Flanders', 'Flanders', 'Belgium', '["NL","FR","EN"]', 'info@maison-verhoeven.example', NULL, 'info@maison-verhoeven.example', 'email', 79, 'Hot', 'checked', '{"evidence":"Booking runs through a third-party widget that breaks the layout."}', '2026-09-01T09:00:00Z'),
 ('web-redesign-demo/dr-lena-castel', 'web-redesign-demo', 'dr-lena-castel', 'Web design', 'Dr Lena Castel', '', 'Clinics', 'Practice', 'Luxembourg', 'Luxembourg', 'Luxembourg', 'Luxembourg', '["FR","DE"]', NULL, NULL, 'https://example.com/register/castel', 'other', 72, 'Warm', 'checked', '{"evidence":"No website found in the register."}', '2026-09-01T09:00:00Z'),
 ('web-redesign-demo/studio-berg', 'web-redesign-demo', 'studio-berg', 'Web design', 'Studio Berg', 'https://example.com/studio-halden', 'Architecture', 'Studio', 'Antwerp', 'Antwerp', 'Flanders', 'Belgium', '["NL","EN"]', 'studio@halden.example', NULL, 'studio@halden.example', 'email', 66, 'Warm', 'checked', '{"evidence":"Template site; project pages have no images."}', '2026-09-01T09:00:00Z'),
 ('web-redesign-demo/cabinet-rousseau', 'web-redesign-demo', 'cabinet-rousseau', 'Web design', 'Cabinet Rousseau', 'https://example.com/cabinet-rousseau', 'Professional', 'Law firm', 'Liège', 'Liège', 'Wallonia', 'Belgium', '["FR"]', 'info@cabinet-rousseau.example', NULL, 'info@cabinet-rousseau.example', 'email', 58, 'Warm', NULL, '{"evidence":"Homepage loads in 6 seconds on mobile."}', '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/lumen-skincare', 'ugc-brands-demo', 'lumen-skincare', 'UGC', 'Lumen Skincare', 'https://example.com/lumen', 'Beauty', 'Skincare', 'Amsterdam', 'North Holland', NULL, 'Netherlands', '["NL","EN"]', 'creators@lumen.example', NULL, 'creators@lumen.example', 'email', 91, 'Hot', 'checked', '{"evidence":"Runs a creator programme; briefs in NL and EN."}', '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/ferme-du-soleil', 'ugc-brands-demo', 'ferme-du-soleil', 'UGC', 'Ferme du Soleil', 'https://example.com/ferme', 'Food', 'Organic dairy', 'Namur', 'Namur', 'Wallonia', 'Belgium', '["FR","NL"]', 'marketing@ferme-du-soleil.example', NULL, 'marketing@ferme-du-soleil.example', 'email', 77, 'Hot', 'checked', '{"evidence":"Hiring a UGC creator for autumn campaign."}', '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/orbit-apps', 'ugc-brands-demo', 'orbit-apps', 'UGC', 'Orbit Apps', 'https://example.com/orbit', 'Tech', 'Productivity app', 'Rotterdam', 'South Holland', NULL, 'Netherlands', '["EN","NL"]', 'partners@orbit.example', NULL, 'partners@orbit.example', 'email', 74, 'Warm', 'checked', '{"evidence":"Asks creators for product demos."}', '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/north-creators', 'ugc-brands-demo', 'north-creators', 'UGC', 'North Creators', 'https://example.com/north', 'Agency/Platform', 'Talent agency', 'Antwerp', 'Antwerp', 'Flanders', 'Belgium', '["NL","EN","FR"]', 'roster@north-creators.example', NULL, 'roster@north-creators.example', 'email', 70, 'Warm', NULL, '{"evidence":"Open roster for Benelux creators."}', '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/velvet-home', 'ugc-brands-demo', 'velvet-home', 'UGC', 'Velvet Home', 'https://example.com/velvet', 'Lifestyle', 'Home decor', 'Utrecht', 'Utrecht', NULL, 'Netherlands', '["NL"]', 'hello@velvet-home.example', NULL, 'hello@velvet-home.example', 'email', 61, 'Warm', NULL, '{"evidence":"Instagram-led brand, no video yet."}', '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/brasserie-nova', 'ugc-brands-demo', 'brasserie-nova', 'UGC', 'Brasserie Nova', 'https://example.com/nova', 'Food', 'Craft brewery', 'Leuven', 'Flemish Brabant', 'Flanders', 'Belgium', '["NL","EN"]', 'events@nova.example', NULL, 'events@nova.example', 'email', 52, 'Cool', NULL, '{"evidence":"Seasonal campaigns."}', '2026-09-01T09:00:00Z');

INSERT INTO lead_state (uid, stage, starred, notes, follow_up, looked_at, sent_at, replied_at, updated_at) VALUES
 ('web-redesign-demo/atelier-meridian', 'sent', 1, 'Sent the NL note; portfolio images are strong, site is not.', '2026-09-28', '2026-09-18T10:00:00Z', '2026-09-19T09:30:00Z', NULL, '2026-09-19T09:30:00Z'),
 ('web-redesign-demo/clinique-aurore', 'replied', 0, 'Asked for a proposal for procedure pages and booking.', NULL, '2026-09-15T10:00:00Z', '2026-09-16T09:00:00Z', '2026-09-20T14:12:00Z', '2026-09-20T14:12:00Z'),
 ('web-redesign-demo/maison-verhoeven', 'talks', 0, 'Call booked for Thursday.', '2026-09-25', '2026-09-10T10:00:00Z', '2026-09-11T09:00:00Z', '2026-09-14T08:00:00Z', '2026-09-20T09:00:00Z'),
 ('web-redesign-demo/dr-lena-castel', 'looked', 0, '', NULL, '2026-09-21T08:00:00Z', NULL, NULL, '2026-09-21T08:00:00Z'),
 ('web-redesign-demo/studio-berg', 'new', 0, '', NULL, NULL, NULL, NULL, '2026-09-01T09:00:00Z'),
 ('web-redesign-demo/cabinet-rousseau', 'new', 0, '', NULL, NULL, NULL, NULL, '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/lumen-skincare', 'won', 1, 'Three videos for the autumn launch.', NULL, '2026-08-20T10:00:00Z', '2026-08-21T09:00:00Z', '2026-08-25T11:00:00Z', '2026-09-05T10:00:00Z'),
 ('ugc-brands-demo/ferme-du-soleil', 'sent', 0, '', '2026-09-26', '2026-09-18T10:00:00Z', '2026-09-19T11:00:00Z', NULL, '2026-09-19T11:00:00Z'),
 ('ugc-brands-demo/orbit-apps', 'shortlist', 0, 'Demo-style content fits.', NULL, '2026-09-20T10:00:00Z', NULL, NULL, '2026-09-20T10:00:00Z'),
 ('ugc-brands-demo/north-creators', 'sent', 0, '', NULL, '2026-09-12T10:00:00Z', '2026-09-12T12:00:00Z', NULL, '2026-09-12T12:00:00Z'),
 ('ugc-brands-demo/velvet-home', 'new', 0, '', NULL, NULL, NULL, NULL, '2026-09-01T09:00:00Z'),
 ('ugc-brands-demo/brasserie-nova', 'passed', 0, 'Budget too small.', NULL, '2026-09-08T10:00:00Z', NULL, NULL, '2026-09-08T10:30:00Z');

-- Fictional sends, so Reports has a funnel (0031: batch and template as fields).
DELETE FROM lead_events WHERE detail LIKE 'demo send%';
INSERT INTO lead_events (uid, kind, detail, at, batch, template) VALUES
 ('web-redesign-demo/atelier-meridian', 'sent', 'demo send', '2026-09-19T09:30:00Z', '2026-09-19-web', 'redesign-letter'),
 ('web-redesign-demo/clinique-aurore', 'sent', 'demo send', '2026-09-16T09:00:00Z', '2026-09-16-web', 'redesign-letter'),
 ('web-redesign-demo/maison-verhoeven', 'sent', 'demo send', '2026-09-11T09:00:00Z', '2026-09-11-web', 'redesign-short'),
 ('web-redesign-demo/maison-verhoeven', 'sent', 'demo send', '2026-09-18T09:00:00Z', '2026-09-18-followup', 'followup'),
 ('ugc-brands-demo/lumen-skincare', 'sent', 'demo send', '2026-08-21T09:00:00Z', '2026-08-21-ugc', 'ugc-pitch'),
 ('ugc-brands-demo/ferme-du-soleil', 'sent', 'demo send', '2026-09-19T11:00:00Z', '2026-09-19-ugc', 'ugc-pitch'),
 ('ugc-brands-demo/north-creators', 'sent', 'demo send', '2026-09-12T12:00:00Z', '2026-09-12-ugc', 'ugc-pitch');

INSERT INTO missions (title, detail, slug, status, blocked_on, due, position, created_at, updated_at, done_at) VALUES
 ('Send Clinique Aurore the proposal for procedure pages and booking', 'They replied on Friday asking for scope and a price for twelve procedure pages plus online booking. Two-page proposal, FR.', NULL, 'in_progress', NULL, '2026-09-24', 1, '2026-09-20T14:20:00Z', '2026-09-21T08:00:00Z', NULL),
 ('Prepare the Thursday call with Maison Verhoeven', 'Rooms, restaurant and events on one site in NL, FR and EN; booking without the widget. Bring two references.', NULL, 'in_progress', NULL, '2026-09-25', 2, '2026-09-19T09:00:00Z', '2026-09-21T08:00:00Z', NULL),
 ('Shoot the three Lumen Skincare videos', 'Talking head, product demo, morning routine. Deliver NL and EN cuts, 30–45 s, vertical, with raw files.', NULL, 'pending', NULL, '2026-10-02', 3, '2026-09-05T10:00:00Z', '2026-09-05T10:00:00Z', NULL),
 ('Follow up with Atelier Meridian', 'No reply yet to the NL note. One short nudge with the mobile mock-up attached.', NULL, 'pending', NULL, '2026-09-28', 4, '2026-09-19T09:30:00Z', '2026-09-19T09:30:00Z', NULL),
 ('Publish the Arbor case study', 'Copy is approved; needs the six screenshots and the FR and NL versions.', 'kestrel-studio', 'pending', NULL, NULL, 5, '2026-09-15T10:00:00Z', '2026-09-15T10:00:00Z', NULL),
 ('Renew the Fieldnote domain', 'Expires 12 October. Auto-renew is off on purpose; renew by hand.', 'fieldnote', 'pending', NULL, '2026-10-10', 6, '2026-09-10T10:00:00Z', '2026-09-10T10:00:00Z', NULL),
 ('Waiting on Ferme du Soleil', 'Sent the FR intro on the 19th; their marketing lead is back next week.', NULL, 'blocked', 'their reply', NULL, 7, '2026-09-19T11:00:00Z', '2026-09-19T11:00:00Z', NULL),
 ('North Creators roster application', 'Submitted; they review monthly.', NULL, 'blocked', 'the monthly review', NULL, 8, '2026-09-12T12:00:00Z', '2026-09-12T12:00:00Z', NULL),
 ('Orbit Apps: read the brief and decide', 'A product demo series, six videos, EN first.', NULL, 'proposed', NULL, NULL, 9, '2026-09-21T07:00:00Z', '2026-09-21T07:00:00Z', NULL),
 ('Send the Lumen Skincare invoice for part 1', '', NULL, 'done', NULL, NULL, 10, '2026-09-06T10:00:00Z', '2026-09-08T10:00:00Z', '2026-09-08T10:00:00Z'),
 ('Fix the mobile menu on the practice site', '', 'aubry', 'done', NULL, NULL, 11, '2026-09-02T10:00:00Z', '2026-09-03T10:00:00Z', '2026-09-03T10:00:00Z'),
 ('Set up the hello@ mailbox for the studio', '', 'kestrel-studio', 'done', NULL, NULL, 12, '2026-09-11T10:00:00Z', '2026-09-12T10:00:00Z', '2026-09-12T10:00:00Z'),
 ('Write the September newsletter', '', NULL, 'done', NULL, NULL, 13, '2026-09-14T10:00:00Z', '2026-09-16T10:00:00Z', '2026-09-16T10:00:00Z');

-- To-dos: dated from the day the demo is seeded, so Home always has a today,
-- a late one and a few to come.
INSERT INTO todos (title, note, due, mission_id, created_at, updated_at, done_at) VALUES
 ('Write the two-page proposal', 'FR, twelve procedure pages plus booking.', date('now'), (SELECT id FROM missions WHERE title LIKE 'Send Clinique Aurore%'), '2026-09-20T14:30:00Z', '2026-09-20T14:30:00Z', NULL),
 ('Pick two references for Maison Verhoeven', '', date('now', '+1 day'), (SELECT id FROM missions WHERE title LIKE 'Prepare the Thursday call%'), '2026-09-19T09:10:00Z', '2026-09-19T09:10:00Z', NULL),
 ('Book the studio for the Lumen shoot', 'Half a day, north light.', date('now', '+2 days'), (SELECT id FROM missions WHERE title LIKE 'Shoot the three Lumen%'), '2026-09-05T10:10:00Z', '2026-09-05T10:10:00Z', NULL),
 ('Buy two softbox bulbs', '', date('now', '+6 days'), (SELECT id FROM missions WHERE title LIKE 'Shoot the three Lumen%'), '2026-09-05T10:12:00Z', '2026-09-05T10:12:00Z', NULL),
 ('Write the shot list', '', NULL, (SELECT id FROM missions WHERE title LIKE 'Shoot the three Lumen%'), '2026-09-05T10:11:00Z', '2026-09-05T10:20:00Z', '2026-09-06T10:00:00Z'),
 ('Renew the car insurance', '', date('now', '-2 days'), NULL, '2026-09-01T10:00:00Z', '2026-09-01T10:00:00Z', NULL),
 ('Dentist check-up', 'Call to book.', date('now', '+12 days'), NULL, '2026-09-02T10:00:00Z', '2026-09-02T10:00:00Z', NULL),
 ('Back up the September shoots', '', NULL, NULL, '2026-09-03T10:00:00Z', '2026-09-03T10:00:00Z', NULL);

INSERT INTO clients (id, name, initials, slug, email, address, country, vat_number, created_at) VALUES
 (1, 'Lumen Skincare B.V.', 'LS', NULL, 'finance@lumen.example', 'Keizersgracht 1, 1015 Amsterdam', 'NL', 'NL000000000B01', '2026-08-25T10:00:00Z'),
 (2, 'Clinique Aurore', 'CA', NULL, 'admin@clinique-aurore.example', 'Avenue Louise 1, 1050 Brussels', 'BE', 'BE0000000000', '2026-09-20T10:00:00Z');
INSERT INTO invoices (id, number, seq, year, client_id, slug, subject, status, issued_on, due_on, sent_on, paid_on, currency, vat_treatment, subtotal_cents, vat_cents, total_cents, notes, created_at, updated_at, kind) VALUES
 (1, '2026.LS.01', 1, 2026, 1, NULL, 'Autumn launch — three UGC videos, part 1', 'issued', '2026-09-08', '2026-10-08', '2026-09-08', '2026-09-15', 'EUR', 'reverse_charge', 240000, 0, 240000, '', '2026-09-08T10:00:00Z', '2026-09-15T10:00:00Z', 'invoice'),
 (2, '2026.LS.02', 2, 2026, 1, NULL, 'Autumn launch — three UGC videos, part 2', 'issued', '2026-09-20', '2026-10-20', '2026-09-20', NULL, 'EUR', 'reverse_charge', 240000, 0, 240000, '', '2026-09-20T10:00:00Z', '2026-09-20T10:00:00Z', 'invoice'),
 (3, NULL, NULL, NULL, 2, NULL, 'Procedure pages and booking — deposit', 'draft', NULL, NULL, NULL, NULL, 'EUR', 'standard', 320000, 67200, 387200, '', '2026-09-21T08:00:00Z', '2026-09-21T08:00:00Z', 'invoice');
INSERT INTO invoice_lines (invoice_id, description, quantity, unit_cents, amount_cents, position) VALUES
 (1, 'UGC video — talking head, NL and EN cuts', 1, 80000, 80000, 0), (1, 'UGC video — product demo', 1, 80000, 80000, 1), (1, 'UGC video — morning routine', 1, 80000, 80000, 2),
 (2, 'Raw files and usage rights, 12 months', 1, 240000, 240000, 0),
 (3, 'Twelve procedure pages, FR and NL', 1, 240000, 240000, 0), (3, 'Online booking', 1, 80000, 80000, 1);
-- An issued deposit on a quoted website, so « Quote accepted » (Accept quote) can be checked.
INSERT INTO invoices (id, number, seq, year, client_id, slug, subject, status, issued_on, due_on, sent_on, paid_on, currency, vat_treatment, subtotal_cents, vat_cents, total_cents, notes, created_at, updated_at, kind, request_cents) VALUES
 (4, '2026.CA.01', 3, 2026, 2, NULL, 'Website — deposit 40 %', 'issued', '2026-10-20', '2026-11-19', '2026-10-20', NULL, 'EUR', 'standard', 150000, 31500, 181500, '', '2026-10-20T10:00:00Z', '2026-10-20T10:00:00Z', 'prepayment', 72600);
INSERT INTO invoice_lines (invoice_id, description, quantity, unit_cents, amount_cents, position) VALUES
 (4, 'Website — Package 1, FR and NL', 1, 150000, 150000, 0);
INSERT INTO payments (invoice_id, amount_cents, paid_on, label, method, created_at) VALUES (1, 240000, '2026-09-15', 'Bank transfer', 'transfer', '2026-09-15T10:00:00Z');

-- The pipeline: fictional prospects at each stage, one with the onboarding
-- half filled in, so the board, a prospect's page and the safe view all have
-- something to show.
-- Fixed ids: the gates open /pipeline/1 and /onboarding/1, and a reseed must
-- not move them (AUTOINCREMENT never reuses a deleted id).
INSERT INTO prospects (id, name, organisation, email, address, brand, stage, next_step, next_at, entities, notes, onboarding, onboarding_updated_at, created_at, updated_at) VALUES
 (1, 'Dr Hélène Marchal', 'Clinique des Tilleuls', 'helene@tilleuls.example', '12 Avenue des Tilleuls, 1180 Uccle', 'realis', 'meeting',
  'Meeting at the clinic', date('now', '+1 day') || 'T18:30',
  '[{"id":"dr-marchal","name":"Dr Hélène Marchal","kind":"Marque personnelle"},{"id":"clinique-des-tilleuls","name":"Clinique des Tilleuls","kind":"Clinique"},{"id":"atelier-nutrition","name":"Atelier Nutrition","kind":"Nutrithérapie"},{"id":"academie-tilleuls","name":"Académie des Tilleuls","kind":"Formation"}]',
  'Internal: anchor the website at 7k; she decides alone.',
  '{"activities":["clinique-des-tilleuls","academie-tilleuls"],"web.state":"refresh","web.languages":["fr","nl"],"social.clinique-des-tilleuls.networks":["instagram","facebook"],"social.clinique-des-tilleuls.state":"low","team.size":"11-25"}',
  '2026-09-20T10:00:00Z', '2026-09-18T10:00:00Z', '2026-09-20T10:00:00Z'),
 (2, 'Maison Verhoeven', 'Hotel and restaurant', 'events@verhoeven.example', NULL, 'realis', 'proposal',
  'Send the proposal', date('now', '+3 days'), '[]', '', '{}', NULL, '2026-09-19T09:00:00Z', '2026-09-19T09:00:00Z'),
 (3, 'Atelier Meridian', 'Architecture studio', 'hello@atelier-meridian.example', NULL, 'realis', 'lead',
  'Follow up with the mock-up', date('now', '+2 days'), '[]', '', '{}', NULL, '2026-09-19T09:30:00Z', '2026-09-19T09:30:00Z'),
 (4, 'Lumen Skincare', 'Skincare brand', 'creators@lumen.example', NULL, 'archive', 'contract',
  'Contract back, signed', date('now', '+5 days'), '[]', '', '{}', NULL, '2026-09-05T10:00:00Z', '2026-09-05T10:00:00Z'),
 (5, 'Clinique Aurore', 'Aesthetic clinic', 'contact@aurore.example', NULL, 'realis', 'onboarding',
  'Finish the questionnaire', date('now'), '[{"id":"clinique-aurore","name":"Clinique Aurore","kind":"Clinique"}]', '', '{}', NULL, '2026-09-20T14:20:00Z', '2026-09-20T14:20:00Z'),
 (6, 'Vermeer & Co', 'Notaries', 'office@vermeer.example', NULL, 'realis', 'won', '', NULL, '[]', '', '{}', NULL, '2026-08-01T10:00:00Z', '2026-09-01T10:00:00Z'),
 (7, 'Brasserie Nova', 'Restaurant', NULL, NULL, 'archive', 'lost', '', NULL, '[]', '', '{}', NULL, '2026-09-08T10:00:00Z', '2026-09-08T10:30:00Z');
-- A surgeon on the base questionnaire (migrations 0017–0018), tailored: one
-- own question and one example video.
INSERT INTO prospects (id, name, organisation, email, brand, stage, next_step, next_at, template, entities, notes, onboarding, onboarding_updated_at, created_at, updated_at) VALUES
 (8, 'Dr Paul Lemaire', 'Clinique Lemaire', 'paul@lemaire.example', 'realis', 'meeting', 'Call (Google Meet)', date('now', '+2 days') || 'T11:00', 'light',
  '[]', 'Internal: website 1,200 + 70/month.', '{"light.needs":["site","patients","social"],"light.practice":"clinic","light.practice.name":"Clinique Lemaire","light.langs":["fr","nl"],"light.areas":["face","breasts"],"light.pro_photos":"shoot"}',
  '2026-09-21T10:00:00Z', '2026-09-21T09:00:00Z', '2026-09-21T10:00:00Z');
UPDATE prospects SET form_config = '{"sections":["format","brand","languages","pages","socials","photos","domain","inspiration"],"off":[],"custom":[{"key":"custom.demo1","section":"pages","label":"Une page sur vos travaux de recherche ?"}],"media":[{"tab":"video","url":"https://www.youtube.com/watch?v=Z5nzpaH6ebw&t=34s","title":"Interview"}]}' WHERE id = 8;

-- An architect who answers on his own phone (22 Oct): own sections, every
-- question type, « tu ». Fictional, for the phone questionnaire's screenshots.
INSERT INTO prospects (id, name, organisation, email, brand, stage, next_step, next_at, template, entities, notes, onboarding, form_config, created_at, updated_at) VALUES
 (9, 'Julien Verdier', 'Atelier Verdier, architecte', 'julien@verdier.example', 'realis', 'meeting', 'Questionnaire on his phone', date('now', '+3 days'), 'light',
  '[]', 'Internal: demo client for the phone questionnaire.', '{}', '{"sections": ["c-parcours", "c-projets", "c-pratique"], "customSections": [{"id": "c-parcours", "title": "Ton parcours"}, {"id": "c-projets", "title": "Tes projets"}, {"id": "c-pratique", "title": "Pratique"}], "off": [], "media": [], "clientAnswers": true, "tu": true, "welcome": "Bonjour ! Quelques questions pour préparer ton site. Réponds quand tu veux : chaque réponse est enregistrée.", "custom": [{"key": "custom.d1", "section": "c-parcours", "type": "text", "label": "En quelle année as-tu fondé ton bureau ?"}, {"key": "custom.d2", "section": "c-parcours", "type": "chips", "label": "Quelles missions fais-tu ?", "max": 3, "other": true, "options": [{"id": "conception", "label": "Conception"}, {"id": "expertise", "label": "Expertise judiciaire"}, {"id": "pm", "label": "Project management"}, {"id": "renovation", "label": "Rénovation patrimoniale"}]}, {"key": "custom.d3", "section": "c-projets", "type": "choice", "label": "Qui est ton client type ?", "options": [{"id": "particuliers", "label": "Des particuliers"}, {"id": "entreprises", "label": "Des entreprises"}, {"id": "institutions", "label": "Des institutions"}]}, {"key": "custom.d4", "section": "c-projets", "type": "long", "label": "Quel projet résume le mieux ta démarche ?", "hint": "Le bâtiment, la commune, l’année, ce que tu as fait."}, {"key": "custom.d5", "section": "c-pratique", "type": "text", "label": "Quel domaine doit figurer sur le site ?"}, {"key": "custom.d6", "section": "c-projets", "type": "long", "label": "As-tu des prix, publications ou conférences ?", "optional": true}, {"key": "custom.d7", "section": "c-parcours", "type": "choice", "label": "Es-tu sur une liste d’experts judiciaires ?", "optional": true, "options": [{"id": "oui", "label": "Oui"}, {"id": "non", "label": "Non"}]}]}', '2026-10-22T09:00:00Z', '2026-10-22T09:00:00Z');

-- A client onboarding (0021): Julien Verdier's questionnaire belongs to a client
-- (a fictional architect, on the demo project « arbor »), not to the pipeline.
INSERT INTO clients (id, name, initials, slug, email, address, country, created_at) VALUES
 (3, 'Atelier Verdier SRL', 'AV', 'arbor', 'julien@verdier.example', 'Rue de l’Atelier 1, 1050 Brussels', 'BE', '2024-03-01T10:00:00Z');
UPDATE prospects SET client_id = 3, stage = 'won' WHERE id = 9;

-- Approval mode (24 Oct): the same fictional architect reviews his site's texts one by one; his own accent colour.
INSERT INTO prospects (id, name, organisation, email, brand, stage, next_step, next_at, template, entities, notes, onboarding, form_config, created_at, updated_at) VALUES
 (10, 'Julien Verdier · textes', 'Atelier Verdier, architecte', 'julien.textes@verdier.example', 'realis', 'proposal', 'Texts to approve', date('now', '+2 days'), 'light',
  '[]', 'Internal: demo client for approval mode.', '{}', '{"sections": ["c-accueil", "c-projets"], "customSections": [{"id": "c-accueil", "title": "Page d’accueil"}, {"id": "c-projets", "title": "Projets"}], "off": [], "media": [], "clientAnswers": true, "tu": true, "accent": "#A7DBBB", "welcome": "Voici les textes de ton site. Approuve-les un par un, ou dis-nous ce qu’il faut changer.", "custom": [{"key": "custom.a1", "section": "c-accueil", "type": "approve", "label": "Le titre de la page d’accueil", "content": "Restaurer, transformer, transmettre : l’architecture du patrimoine bruxellois."}, {"key": "custom.a2", "section": "c-accueil", "type": "approve", "label": "Le texte sous le titre", "content": "Atelier Verdier rénove des maisons de maître et des bâtiments classés à Bruxelles depuis 2011, avec des matériaux biosourcés et le réemploi."}, {"key": "custom.a3", "section": "c-projets", "type": "approve", "label": "Le projet mis en avant", "content": "Maison de maître, rue X à Uccle (1905). Rénovation complète : enduits à la chaux, châssis restaurés, isolation en fibre de bois."}]}', '2026-10-24T09:00:00Z', '2026-10-24T09:00:00Z');

-- The morning briefing (22 Oct): a fictional Travel list (two rows new today) and a pushed briefing.
INSERT INTO datasets (key, business, title, subtitle, collected, method, scoring, tier_hot, tier_warm, row_count, imported_at) VALUES
 ('travel-volunteer-stays', 'Travel list', 'Travel — stays and volunteering', 'Fictional demo list', '2026-10-20', 'Demo', 'Fit', 75, 55, 4, datetime('now'));
INSERT INTO leads (uid, dataset, id, business, name, website, category, subcategory, city, area, region, country, languages, email, phone, contact, contact_type, score, tier, verified, payload, imported_at) VALUES
 ('travel-volunteer-stays/casa-alba', 'travel-volunteer-stays', 'casa-alba', 'Travel list', 'Casa Alba eco-lodge', 'https://example.com/casa-alba', 'Stay', 'Eco-lodge', 'Pisac', 'Sacred Valley', 'Cusco', 'Travel', '["EN"]', NULL, NULL, NULL, 'form', 86, 'Hot', NULL, '{}', datetime('now')),
 ('travel-volunteer-stays/lago-azul', 'travel-volunteer-stays', 'lago-azul', 'Travel list', 'Lago Azul hostel', 'https://example.com/lago-azul', 'Stay', 'Hostel', 'Puno', 'Titicaca', 'Puno', 'Travel', '["EN"]', NULL, NULL, NULL, 'form', 78, 'Hot', NULL, '{}', datetime('now')),
 ('travel-volunteer-stays/finca-sol', 'travel-volunteer-stays', 'finca-sol', 'Travel list', 'Finca Sol farm stay', 'https://example.com/finca-sol', 'Stay', 'Farm', 'Tarapoto', 'San Martín', 'San Martín', 'Travel', '["EN"]', NULL, NULL, NULL, 'form', 66, 'Warm', NULL, '{}', '2026-10-20T09:00:00Z'),
 ('travel-volunteer-stays/costa-verde', 'travel-volunteer-stays', 'costa-verde', 'Travel list', 'Costa Verde surf house', 'https://example.com/costa-verde', 'Stay', 'Surf house', 'Máncora', 'Piura', 'Piura', 'Travel', '["EN"]', NULL, NULL, NULL, 'form', 58, 'Warm', NULL, '{}', '2026-10-20T09:00:00Z');
UPDATE leads SET imported_at = datetime('now') WHERE uid = 'web-redesign-demo/atelier-meridian';
-- Fictional issuer and accounts: nothing real prints on a demo invoice.
INSERT INTO settings (key, value, updated_at) VALUES ('issuer', '{"name": "Kestrel Studio", "address": "1 Demo Street\nBuilding A\n1000 Testville", "tax_id_label": "Tax ID", "vat_number": "BE0000000000", "company_reg": "BE0000000000", "phone": "+32 400 00 00 00", "email": "hello@kestrel.example", "payment_name": "Kestrel Studio", "iban": "BE00 0000 0000 0001", "bic": "DEMOBEBB", "payment_terms_days": 30}', '2026-09-20T09:00:00Z'), ('bank_accounts', '[{"id": "wise", "label": "Demo Bank", "payment_name": "Kestrel Studio", "iban": "BE00 0000 0000 0001", "bic": "DEMOBEBB"}, {"id": "bog", "label": "Second Demo Bank", "payment_name": "Kestrel Studio", "iban": "GE00 BG00 0000 0000 0000 00", "bic": "DEMOGE22"}]', '2026-09-20T09:00:00Z');
INSERT INTO settings (key, value, updated_at) VALUES ('morning_briefing', '{"date": "2026-10-23", "generated_at": "2026-10-23T05:15:00Z", "findings": [{"id": "mail", "type": "emails", "title": "Important emails", "summary": "Two replies worth reading before nine.", "items": [{"label": "Dr Hélène Marchal · Re: devis site", "detail": "Says yes to the proposal; asks for a start date in November.", "href": "https://mail.google.com/mail/u/0/#inbox", "meta": "07:02"}, {"label": "Maison Verhoeven · Photos", "detail": "Sent the 40 photos for the gallery; wants the link by Friday.", "href": "https://mail.google.com/mail/u/0/#inbox", "meta": "yesterday"}]}, {"id": "verdier", "type": "commits", "title": "Atelier Verdier site", "summary": "Three changes committed since yesterday.", "items": [{"label": "a1b2c3d · Projects page: four houses with year and place", "detail": "22:41", "href": "http://localhost:4323/"}, {"label": "d4e5f6a · Contact: the practice''s own address", "detail": "21:10", "href": "http://localhost:4323/contact"}, {"label": "Report: 2026-10-22-VERDIER-site.md", "detail": "OFFICE/NIRMATA/REPORTS", "href": "/missions"}]}, {"id": "findings", "type": "reports", "title": "Findings", "summary": "From the night''s reports.", "items": [{"label": "Aesthetic clinics list: 12 new hot leads", "detail": "Brussels and Liège, all with an outdated site.", "href": "/leads"}, {"label": "Invoice archive complete", "detail": "Every past invoice now in Finance.", "href": "/finance"}]}]}', datetime('now'));

-- Quick personalization (culling mode): stable codes in payload.extra.code, as LEADS writes them.
-- Fictional Suisse romande leads (S…), and codes on three existing demo leads (B…, F…).
INSERT INTO datasets (key, business, title, subtitle, collected, method, scoring, tier_hot, tier_warm, row_count, imported_at) VALUES
 ('suisse-romande-demo', 'Web design', 'Suisse romande — architects and clinics', 'Independent studios with a dated site', '2026-10-27', 'Register and directory research', 'Fit for a rebuild', 75, 55, 3, '2026-10-27T09:00:00Z');
INSERT INTO leads (uid, dataset, id, business, name, website, category, subcategory, city, area, region, country, languages, email, phone, contact, contact_type, score, tier, verified, payload, imported_at) VALUES
 ('suisse-romande-demo/atelier-lac', 'suisse-romande-demo', 'atelier-lac', 'Web design', 'Atelier du Lac', 'https://example.com/atelier-du-lac', 'Architecture', 'Studio', 'Lausanne', 'Vaud', 'Vaud', 'Switzerland', '["FR"]', 'bureau@atelier-du-lac.example', NULL, 'bureau@atelier-du-lac.example', 'email', 84, 'Hot', NULL, '{"extra":{"code":"S1"}}', datetime('now')),
 ('suisse-romande-demo/clinique-leman', 'suisse-romande-demo', 'clinique-leman', 'Web design', 'Clinique Léman Esthétique', 'https://example.com/clinique-leman', 'Clinics', 'Aesthetic surgery', 'Genève', 'Genève', 'Genève', 'Switzerland', '["FR","EN"]', 'accueil@clinique-leman.example', NULL, 'accueil@clinique-leman.example', 'email', 80, 'Hot', NULL, '{"extra":{"code":"S2"}}', datetime('now')),
 ('suisse-romande-demo/bureau-jura', 'suisse-romande-demo', 'bureau-jura', 'Web design', 'Bureau Jura Architectes', 'https://example.com/bureau-jura', 'Architecture', 'Studio', 'Delémont', 'Jura', 'Jura', 'Switzerland', '["FR"]', 'info@bureau-jura.example', NULL, 'info@bureau-jura.example', 'email', 71, 'Warm', NULL, '{"extra":{"code":"S10"}}', datetime('now'));
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'B1') WHERE uid = 'web-redesign-demo/atelier-meridian';
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'B2') WHERE uid = 'web-redesign-demo/studio-berg';
-- F is France: the demo lead coded F1 sits in a French town.
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'F1'), city = 'Lille', area = 'Nord', region = 'Hauts-de-France', country = 'France' WHERE uid = 'web-redesign-demo/cabinet-rousseau';
-- Two more coded rows, so Quick personalization's field filter has more than one field.
UPDATE leads SET category = 'Aesthetic clinic', payload = json_set(payload, '$.extra.code', 'B3') WHERE uid = 'web-redesign-demo/clinique-aurore';
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'B4') WHERE uid = 'web-redesign-demo/maison-verhoeven';

-- Travel stays (P…): Andy's personal list in the culling screen. Fictional places; codes, what each
-- offers (research) and how to apply, so the demo shows an email row and a portal row.
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'P1', '$.research', 'Offers: private room with bathroom, two meals a day, wifi · wants a yoga teacher three mornings a week', '$.evidence', 'Minimum stay four weeks; a short video introduction with the application; Spanish basics help.'), contact = 'https://www.workaway.info/en/host/demo-casa-alba', contact_type = 'portal' WHERE uid = 'travel-volunteer-stays/casa-alba';
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'P2', '$.research', 'Offers: dorm bed and breakfast, lake kayak · looking for photos and short videos for Instagram'), email = 'hola@lago-azul.example', contact = 'hola@lago-azul.example', contact_type = 'email' WHERE uid = 'travel-volunteer-stays/lago-azul';
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'P3', '$.research', 'Offers: shared room, all meals from the farm · help with the cacao harvest and a weekly yoga class'), contact = 'https://www.worldpackers.com/positions/demo-finca-sol', contact_type = 'portal' WHERE uid = 'travel-volunteer-stays/finca-sol';
UPDATE leads SET payload = json_set(payload, '$.extra.code', 'P4', '$.research', 'Offers: private cabin by the beach, surf lessons · wants content for their new website'), contact = 'https://example.com/costa-verde/contact', contact_type = 'form' WHERE uid = 'travel-volunteer-stays/costa-verde';

-- G/I/N/D (UK, Ireland, Nordics, Germany): fictional rows with LEADS's « seen: » hint and send rule.
INSERT INTO datasets (key, business, title, subtitle, collected, method, scoring, tier_hot, tier_warm, row_count, imported_at) VALUES
 ('intl-demo', 'Web design', 'UK and Germany — established firms with a dated website', 'Research and one-to-one markets', '2026-10-29', 'Register and directory research', 'Fit for a rebuild', 75, 55, 2, '2026-10-29T09:00:00Z');
INSERT INTO leads (uid, dataset, id, business, name, website, category, subcategory, city, area, region, country, languages, email, phone, contact, contact_type, score, tier, verified, payload, imported_at) VALUES
 ('intl-demo/harbour-architects', 'intl-demo', 'harbour-architects', 'Web design', 'Harbour Architects Ltd', 'https://example.com/harbour-architects', 'Architecture', 'Studio', 'Bristol', 'Avon', 'England', 'United Kingdom', '["EN"]', 'studio@harbour-architects.example', NULL, 'studio@harbour-architects.example', 'email', 82, 'Hot', NULL, '{"evidence":"seen: project pages load slowly and the menu breaks on a phone","extra":{"code":"G1","sendable":"pending-andy","sendRule":"UK corporate body (Ltd printed): one-to-one only, and only once Andy widens the BE/LU/FR rule in chat"}}', datetime('now')),
 ('intl-demo/werkstatt-nord', 'intl-demo', 'werkstatt-nord', 'Web design', 'Werkstatt Nord GmbH', 'https://example.com/werkstatt-nord', 'Industry', 'Workshop', 'Hamburg', 'Hamburg', 'Hamburg', 'Germany', '["DE","EN"]', 'info@werkstatt-nord.example', NULL, 'info@werkstatt-nord.example', 'email', 70, 'Warm', NULL, '{"evidence":"seen: copyright 2014 in the footer, no HTTPS on the contact page","extra":{"code":"D1","sendable":"no","sendRule":"DE: research only, no cold email"}}', datetime('now'));
