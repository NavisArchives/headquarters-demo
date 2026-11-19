/** Read recorded conversations; this does not connect to or classify a mailbox. */
export async function replyInbox(db) {
  const { results } = await db.prepare(`
    SELECT l.uid, l.name, l.email, s.stage, r.summary, r.intent, r.thread_id,
      MAX(COALESCE(s.last_reply_at, ''), COALESCE(r.received_at, r.reviewed_at, '')) AS reply_at
    FROM leads l JOIN lead_state s ON s.uid = l.uid
    LEFT JOIN reply_reviews r ON r.id = (
      SELECT latest.id FROM reply_reviews latest WHERE latest.uid = l.uid
      ORDER BY COALESCE(latest.received_at, latest.reviewed_at) DESC, latest.id DESC LIMIT 1
    )
    WHERE s.stage IN ('replied', 'talks')
      OR (r.intent = 'not_interested' AND s.stage NOT IN ('passed', 'won'))
    ORDER BY CASE WHEN r.intent = 'not_interested' THEN 1 ELSE 0 END, reply_at DESC, l.uid
    LIMIT 100
  `).all();
  const rows = (results || []).map((row) => ({ ...row,
    thread_href: row.thread_id ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(row.thread_id)}` : null,
    can_pass: row.intent === 'not_interested',
  }));
  return {
    warm: rows.filter((row) => !row.can_pass), declined: rows.filter((row) => row.can_pass),
    mail_sync: 'Mailbox sync is not live in HQ. These are recorded replies, updated through external intake or the Mac bridge.',
  };
}
