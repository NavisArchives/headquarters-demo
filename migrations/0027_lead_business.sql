-- 0027: a lead's tab can differ from its list's (Andy, 13 Nov: « create a new tab
-- that says agencies »). A row here moves one lead to another business (today
-- only « Agencies ») without touching the lead, its state, notes, drafts or
-- events. It lives outside `leads`, so re-importing the lead's list never undoes it.
CREATE TABLE IF NOT EXISTS lead_business (
  uid     TEXT PRIMARY KEY REFERENCES leads(uid) ON DELETE CASCADE,
  business TEXT NOT NULL,
  reason  TEXT NOT NULL DEFAULT '',
  source  TEXT NOT NULL,
  set_at  TEXT NOT NULL
);
