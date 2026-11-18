-- Retire only the old unaccepted housekeeping proposals, keeping their audit trail.
-- No clients, projects, invoices or financial history are deleted.
INSERT OR IGNORE INTO email_suppression(email,reason,source,at)
SELECT lower(trim(from_email)),'declined outreach','stored reply',COALESCE(received_at,reviewed_at)
FROM reply_reviews WHERE intent='not_interested' AND instr(from_email,'@')>0;

INSERT INTO lead_state(uid,stage,passed_at,updated_at)
SELECT l.uid,'passed',MAX(COALESCE(r.received_at,r.reviewed_at)),strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM leads l JOIN reply_reviews r ON lower(trim(r.from_email))=lower(trim(l.email))
WHERE r.intent='not_interested'
AND NOT EXISTS(SELECT 1 FROM clients c WHERE lower(trim(c.email))=lower(trim(l.email)))
AND NOT EXISTS(SELECT 1 FROM prospects p WHERE p.lead_uid=l.uid AND p.client_id IS NOT NULL)
GROUP BY l.uid
ON CONFLICT(uid) DO UPDATE SET
stage=CASE WHEN lead_state.stage='won' THEN 'won' ELSE 'passed' END,
follow_up=NULL,
passed_at=CASE WHEN lead_state.stage='won' THEN lead_state.passed_at ELSE COALESCE(lead_state.passed_at,excluded.passed_at) END,
updated_at=excluded.updated_at;

UPDATE lead_state SET follow_up=NULL
WHERE uid IN(SELECT l.uid FROM leads l JOIN reply_reviews r ON lower(trim(r.from_email))=lower(trim(l.email)) WHERE r.intent='not_interested');

UPDATE missions SET status='done',done_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE status='proposed' AND title LIKE 'Mark % as passed'
AND source_review_id IN(SELECT id FROM reply_reviews WHERE intent='not_interested');

UPDATE reply_reviews SET status='handled' WHERE intent='not_interested' AND status='open';
