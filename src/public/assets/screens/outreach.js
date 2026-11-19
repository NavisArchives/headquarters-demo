import { renderDailyPlanner } from './outreach-planner.js';
import { el, hero, emptyState, attentionRow } from "../dom.js";
import { apiFetch } from "../api.js";
import { toast, openModal } from "../leads-ui.js";
const money = (c, currency) => new Intl.NumberFormat("en", { style: "currency", currency }).format(c / 100);
const send = (url, body, method = "POST") => apiFetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
function button(label, fn, primary = false) {
  const b = el("button", `btn small${primary ? " primary" : ""}`, label);
  b.type = "button";
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      toast(e.message);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}
function field(parent, label, value = "", type = "text") {
  const wrap = el("label", "ow-field");
  wrap.append(el("span", null, label));
  const input = el(type === "textarea" ? "textarea" : "input", "text-input");
  if (type !== "textarea") input.type = type;
  input.value = value;
  wrap.append(input);
  parent.append(wrap);
  return input;
}
function card(title) {
  const n = el("section", "card ow-card");
  n.append(el("h2", null, title));
  return n;
}
function link(label, path, ctx) {
  const a = el("a", null, label);
  a.href = path;
  a.addEventListener("click", (e) => {
    e.preventDefault();
    ctx.navigate(path);
  });
  return a;
}
function queuePanel(queue, ctx) {
  const c = card("Needs your attention");
  c.append(el("p", "hint", "Your answers first. Then sales actions, follow-ups, approvals and payments."));
  const list = el("div", "ow-list");
  if (!queue.length) list.append(emptyState("You are up to date", "No urgent actions were found in the connected HQ records."));
  for (const item of queue) {
    const due = item.due ? new Date(item.due.length === 10 ? `${item.due}T12:00:00` : item.due) : null;
    const overdue = due && due < Date.now();
    const row = attentionRow({ dot: overdue ? "d-bad" : item.kind === "warm_reply" ? "d-warn" : "d-idle", who: item.title, sub: `${item.action} \xB7 ${item.detail || ""}`, when: due ? due.toLocaleString("en", { month: "short", day: "numeric", ...item.due.length > 10 ? { hour: "2-digit", minute: "2-digit" } : {} }) : "", onClick: () => ctx.navigate(item.href) });
    list.append(row);
  }
  c.append(list);
  return c;
}
async function reviewBatch(id, refresh) {
  const { batch } = await apiFetch(`/api/outreach/batches/${id}`);
  const { modal, close } = openModal({ label: "Review exact emails", className: "ow-modal" });
  modal.append(el("h2", null, "Review every email"), el("p", "hint", `${batch.day} \xB7 From ${batch.sender} \xB7 ${batch.items.length} emails \xB7 ${batch.status}`));
  modal.append(el("p", "ow-notice", "Approval reserves this batch. Sending is disabled in this review version."));
  const list = el("div", "ow-review");
  for (const x of batch.items) {
    const item = el("article", "ow-message");
    item.append(el("h3", null, `${x.recipient} \xB7 Email ${x.step} of 3`), el("b", null, x.subject), el("pre", null, x.body));
    list.append(item);
  }
  modal.append(list);
  const actions = el("div", "ow-actions");
  if (batch.status === "draft") actions.append(button("Approve these exact emails", async () => {
    await send(`/api/outreach/batches/${id}/approve`, { content_hash: batch.content_hash });
    toast("Batch approved. No emails have been sent.");
    close();
    await refresh();
  }, true));
  if (batch.status !== "cancelled") actions.append(button("Cancel batch", async () => {
    await send(`/api/outreach/batches/${id}/cancel`, {});
    toast("Batch cancelled");
    close();
    await refresh();
  }));
  actions.append(button("Close", close));
  modal.append(actions);
}
async function openTimeline(uid) {
  const { events } = await apiFetch(`/api/outreach/timeline?uid=${encodeURIComponent(uid)}`);
  const { modal, close } = openModal({ label: "Lead timeline", className: "ow-modal" });
  modal.append(el("h2", null, "What happened"), button("Close", close));
  const list = el("div", "ow-review");
  if (!events.length) list.append(emptyState("No recorded activity", "Unknown history is not counted as a send."));
  for (const e of events) {
    const item = el("article", "ow-message");
    item.append(el("h3", null, `${e.kind} \xB7 ${new Date(e.at).toLocaleString()}`), el("p", null, e.detail));
    if (e.kind === "sent" || e.kind === "reply") item.append(el("p", "hint", `From: ${e.sender || "unknown"} \xB7 To: ${e.sent_to || "unknown"} \xB7 Evidence: ${e.provenance || "legacy record"}`), el("b", null, e.subject || "Subject not recorded"), el("pre", null, e.body || "Exact message not recorded"));
    list.append(item);
  }
  modal.append(list);
}
async function renderOutreach(ctx) {
  const root = el("div", "ow-screen phone-frame");
  root.append(hero("Your", "outreach", "Who needs you, what goes out next, and what it brings in."));
  const tabs = el("div", "tabs ow-tabs");
  const body = el("div", "ow-body scroll-region");
  let active = new URLSearchParams(location.search).get("view") || "cockpit";
  const tabButtons = /* @__PURE__ */ new Map();
  const refresh = async () => {
    body.replaceChildren(el("p", "hint", "Loading current records\u2026"));
    for (const [key, b] of tabButtons) b.setAttribute("aria-selected", String(key === active));
    try {
      const out = el("div", "ow-stack");
      if (active === "cockpit" || active === "today") {
        const data = await apiFetch("/api/outreach/cockpit");
        if (active === "cockpit") {
          const stats = el("div", "ow-stats");
          for (const [k, label] of [["today", "Sent today"], ["week", "Sent this week"], ["month", "Sent this month"], ["all", "Sent all time"]]) {
            const c = card(label);
            c.append(el("b", "ow-number", String(data.sent[k])));
            stats.append(c);
          }
          out.append(stats);
          const outcomes = el("div", "ow-money");
          const replies = card("Replies and interest");
          const substantive = data.replies.filter((r) => r.intent !== "auto_reply").reduce((n, r) => n + r.n, 0);
          const warm = data.replies.filter((r) => ["interested", "wants_info", "wants_call", "asks_rate"].includes(r.intent)).reduce((n, r) => n + r.n, 0);
          replies.append(el("b", "ow-number", String(warm)), el("p", "hint", `${substantive} recorded replies \xB7 ${warm} showing interest \xB7 automatic replies excluded`));
          const delivery = card("Delivery outcomes");
          for (const d of data.delivery_events || []) delivery.append(el("p", null, `${d.kind.replaceAll("_", " ")}: ${d.n}`));
          if (!data.delivery_events?.length) delivery.append(el("p", "hint", "No provider delivery events recorded yet"));
          outcomes.append(replies, delivery);
          out.append(outcomes);
          const moneyRow = el("div", "ow-money");
          for (const [title, rows] of [["Signed business", data.signed], ["Money received", data.paid]]) {
            const c = card(title);
            for (const r of rows) c.append(el("b", "ow-number", money(r.cents, r.currency)));
            if (!rows.length) c.append(el("p", "hint", "No confirmed records yet"));
            moneyRow.append(c);
          }
          out.append(moneyRow);
          out.append(el("p", "hint", `History: ${data.sent.all} recorded emails. Earlier Gmail history may still need reconciliation. Delivery is tracked separately.`));
        }
        out.append(queuePanel(data.queue, ctx));
        const health = card("Connections and reminders");
        health.append(el("p", null, data.mail_sync), el("p", "hint", data.calendar), el("p", "ow-notice", "Live dispatch is disabled. Phone alerts require permission; alerts work while HQ is open."));
        health.append(button("Enable warm-lead alerts", async () => {
          if (!("Notification" in window)) {
            toast("This browser does not support notifications. On iPhone, install HQ on the Home Screen.");
            return;
          }
          const permission = await Notification.requestPermission();
          if (permission === "granted") {
            localStorage.setItem("hq.warm-alerts", "on");
            toast("Warm-lead alerts enabled while HQ is open");
          } else toast("Notifications were not enabled");
        }));
        out.append(health);
      } else if (active === "planner") {
        out.append(await renderDailyPlanner({ refresh, reviewBatch }));
      } else if (active === "sent" || active === "no_contact") {
        const c = card(active === "sent" ? "Who has been contacted" : "No contact \xB7 closed or suppressed");
        c.append(el("p", "hint", active === "sent" ? "Actual logged emails. Open the history to see the evidence." : "Suppressed addresses cannot be planned. Closed leads remain out of the sequence."));
        const list = el("div", "ow-list");
        let offset = 0;
        const load = async () => {
          const data = await apiFetch(`/api/outreach/contacts?state=${active}&offset=${offset}`);
          if (!offset && !data.contacts.length) list.append(emptyState("No matching records", "There are no records in this view."));
          for (const r of data.contacts) {
            const row = el("div", "ow-planner-row");
            row.append(
              el("b", null, r.name),
              el("p", "hint", `${r.email || "No email"} \xB7 ${r.sends} emails \xB7 ${r.stage}`),
              el("p", null, r.reason || (r.follow_up ? `Next follow-up: ${r.follow_up}` : "No follow-up scheduled")),
              button("History", () => openTimeline(r.uid)),
              button("Open lead", () => ctx.navigate(`/leads?lead=${encodeURIComponent(r.uid)}`))
            );
            list.append(row);
          }
          offset += data.contacts.length;
          more.hidden = !data.more;
        };
        const more = button("Load more", load);
        await load();
        c.append(list, more);
        out.append(c);
      } else if (active === "batches") {
        const { batches } = await apiFetch("/api/outreach/batches");
        const c = card("Daily approvals");
        if (!batches.length) c.append(emptyState("No batches yet", "Prepare emails in Planner, then review them here."));
        for (const b of batches) c.append(attentionRow({ dot: b.status === "approved" ? "d-ok" : "d-idle", who: `${b.day} \xB7 ${b.emails} emails`, sub: `${b.sender} \xB7 ${b.status}${b.approved_by ? ` \xB7 ${b.approved_by}` : ""}`, when: "Review", onClick: () => void reviewBatch(b.id, refresh).catch((e) => toast(e.message)) }));
        out.append(c);
      }
      body.replaceChildren(out);
    } catch (e) {
      body.replaceChildren(emptyState("Could not load outreach", e.message, button("Try again", refresh)));
    }
  };
  for (const [key, label] of [["cockpit", "Overview"], ["database", "Database"], ["today", "Needs action"], ["planner", "Planner"], ["batches", "Approvals"], ["sent", "Sent"], ["no_contact", "No contact"]]) {
    const b = button(label, async () => {
      if (key === "database") {
        ctx.navigate("/leads");
        return;
      }
      active = key;
      await refresh();
    });
    b.setAttribute("role", "tab");
    tabButtons.set(key, b);
    tabs.append(b);
  }
  tabs.setAttribute("role", "tablist");
  root.append(tabs, body);
  await refresh();
  const timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      return;
    }
    if (!["cockpit", "today"].includes(active) || document.querySelector(".scrim") || document.activeElement?.matches("input,textarea,select")) return;
    void refresh();
  }, 6e4);
  return root;
}
export {
  openTimeline,
  queuePanel,
  renderOutreach
};
