import { escapeHtml } from "./validation.js";

const STYLES = `
:root {
  --bg: #f6f7f9;
  --surface: #ffffff;
  --surface-alt: #f0f3f7;
  --ink: #111827;
  --muted: #4b5563;
  --border: #d8dee6;
  --accent: #0f766e;
  --accent-hover: #115e59;
  --warn: #b45309;
  --warn-bg: #fef3c7;
  --ok: #166534;
  --ok-bg: #dcfce7;
  --pending: #1d4ed8;
  --pending-bg: #dbeafe;
  --danger: #b91c1c;
  --danger-bg: #fee2e2;
  --radius: 12px;
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  max-width: 100%;
  overflow-x: hidden;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: 20px 16px 48px;
}
.hero {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 22px 20px;
  margin-bottom: 20px;
}
.hero-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.brand {
  font-size: 1.35rem;
  font-weight: 700;
  margin: 0;
  letter-spacing: -0.01em;
}
.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.82rem;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 999px;
  background: var(--surface-alt);
  color: var(--muted);
  border: 1px solid var(--border);
  max-width: 100%;
}
.live-pill.is-live {
  background: var(--ok-bg);
  color: var(--ok);
  border-color: #bbf7d0;
}
.live-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.opener {
  margin: 0 0 14px;
  color: var(--muted);
  font-size: 0.98rem;
  max-width: 78ch;
}
.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 15px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  line-height: 1.2;
}
.btn:hover:not(:disabled) { background: var(--surface-alt); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary {
  background: var(--accent);
  color: #ffffff;
  border-color: var(--accent);
}
.btn-primary:hover:not(:disabled) { background: var(--accent-hover); }
.btn-warn {
  background: #ffffff;
  color: var(--warn);
  border-color: #f59e0b;
}
.btn-warn:hover:not(:disabled) { background: var(--warn-bg); }
.btn-sm { padding: 6px 10px; font-size: 0.82rem; }
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
@media (max-width: 900px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
}
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 18px;
  min-width: 0;
}
.panel + .panel { margin-top: 16px; }
.panel h2 {
  margin: 0 0 12px;
  font-size: 1.05rem;
  font-weight: 700;
}
.muted { color: var(--muted); font-size: 0.88rem; }
.banner {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 0.88rem;
  margin-bottom: 12px;
  display: none;
  overflow-wrap: anywhere;
}
.banner.show { display: block; }
.banner.ok { background: var(--ok-bg); color: var(--ok); }
.banner.err { background: var(--danger-bg); color: var(--danger); }
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 600px) {
  .form-grid { grid-template-columns: minmax(0, 1fr); }
}
.field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; min-width: 0; }
.field label { font-size: 0.82rem; font-weight: 600; color: var(--muted); }
.field input, .field textarea {
  width: 100%;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font: inherit;
  font-size: 0.92rem;
  color: var(--ink);
  background: #ffffff;
}
.field textarea { min-height: 76px; resize: vertical; }
.quote-list { display: flex; flex-direction: column; gap: 12px; }
.quote-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
  background: #ffffff;
  min-width: 0;
  overflow-wrap: anywhere;
}
.quote-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.quote-title { margin: 0; font-size: 1rem; font-weight: 700; overflow-wrap: anywhere; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.badge {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.01em;
}
.badge-pending { background: var(--pending-bg); color: var(--pending); }
.badge-approved { background: var(--ok-bg); color: var(--ok); }
.badge-changes_requested { background: var(--warn-bg); color: var(--warn); }
.badge-sample { background: var(--surface-alt); color: var(--muted); border: 1px solid var(--border); }
.quote-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 0.85rem;
  color: var(--muted);
  margin-bottom: 8px;
}
.quote-scope {
  margin: 0 0 10px;
  font-size: 0.92rem;
  color: var(--ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.decision-box {
  background: var(--surface-alt);
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 0.85rem;
  margin-bottom: 10px;
  overflow-wrap: anywhere;
}
.quote-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--surface-alt);
}
.audit-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.audit-item {
  border-left: 3px solid var(--border);
  padding: 4px 0 4px 10px;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.audit-item.event-approved { border-left-color: var(--ok); }
.audit-item.event-changes_requested { border-left-color: var(--warn); }
.audit-item.event-created, .audit-item.event-sandbox_seeded { border-left-color: var(--pending); }
.audit-time { font-size: 0.76rem; color: var(--muted); }
.empty {
  padding: 18px;
  border: 1px dashed var(--border);
  border-radius: 10px;
  text-align: center;
  color: var(--muted);
  font-size: 0.9rem;
}
.client-wrap { max-width: 720px; }
.action-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
.footer-note {
  margin-top: 24px;
  font-size: 0.8rem;
  color: var(--muted);
  text-align: center;
}
`;

function statusLabel(status) {
  if (status === "approved") return "Approved";
  if (status === "changes_requested") return "Changes Requested";
  return "Pending";
}

function renderQuoteCardServer(q) {
  const hasToken = typeof q.public_token === "string" && q.public_token.length > 0;
  const safeToken = hasToken ? escapeHtml(q.public_token) : "";
  const footHtml = hasToken
    ? `<a class="btn btn-sm" href="/q/${safeToken}">Open Client Approval Link</a>
      <button type="button" class="btn btn-sm copy-link-btn" data-path="/q/${safeToken}">Copy Client Link</button>`
    : `<span class="muted">Approval link hidden on the public sandbox. Only the quote creator receives it.</span>`;
  const sampleBadge = q.is_sample
    ? '<span class="badge badge-sample">Sample Quote (Example Data)</span>'
    : "";
  const decisionHtml =
    q.status !== "pending"
      ? `<div class="decision-box"><strong>${escapeHtml(statusLabel(q.status))}</strong> by ${escapeHtml(q.decided_by || "Client Reviewer")}${q.decision_note ? ": " + escapeHtml(q.decision_note) : ""}</div>`
      : "";
  return `<article class="quote-card" data-quote-id="${escapeHtml(q.id)}" data-status="${escapeHtml(q.status)}">
    <div class="quote-head">
      <h3 class="quote-title">${escapeHtml(q.title)}</h3>
      <div class="badges">
        ${sampleBadge}
        <span class="badge badge-${escapeHtml(q.status)}">${escapeHtml(statusLabel(q.status))}</span>
      </div>
    </div>
    <div class="quote-meta">
      <span><strong>Client:</strong> ${escapeHtml(q.client_label)}</span>
      <span><strong>Estimate:</strong> ${escapeHtml(q.amount_label)}</span>
      <span><strong>Rev:</strong> v${Number(q.version) || 1}</span>
    </div>
    <p class="quote-scope">${escapeHtml(q.scope_summary)}</p>
    ${decisionHtml}
    <div class="quote-foot">
      ${footHtml}
    </div>
  </article>`;
}

function renderAuditItemServer(e) {
  return `<li class="audit-item event-${escapeHtml(e.event_type)}">
    <div><strong>${escapeHtml(e.actor_label)}</strong> &middot; ${escapeHtml(e.event_type.replace("_", " "))}</div>
    <div>${escapeHtml(e.note)}</div>
    <div class="audit-time">${escapeHtml(e.created_at)}</div>
  </li>`;
}

export function renderOpsPage({ boardKey, quotes, auditEvents }) {
  const quotesHtml = quotes.length
    ? quotes.map(renderQuoteCardServer).join("")
    : '<div class="empty">No quotes on this board yet. Click "Load Sample Sandbox" to add example quotes in one click.</div>';
  const auditHtml = auditEvents.length
    ? auditEvents.map(renderAuditItemServer).join("")
    : '<li class="muted">No audit events recorded yet.</li>';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Live Client Quote &amp; Approval Board</title>
  <style>${STYLES}</style>
</head>
<body data-page="ops" data-board-key="${escapeHtml(boardKey)}">
  <main class="wrap">
    <header class="hero">
      <div class="hero-top">
        <h1 class="brand">Live Client Quote &amp; Approval Board</h1>
        <span id="rt-status" class="live-pill"><span class="live-dot"></span><span id="rt-status-text">Connecting to Neon Realtime...</span></span>
      </div>
      <p class="opener">Sending a client quote by email usually turns into lost threads, stale PDFs, and guessing whether anyone actually approved the scope. Create a quote link yourself or let your AI coding agent create one, and watch client approvals or change requests land here live with a timestamped audit trail.</p>
      <div class="hero-actions">
        <button id="seed-sandbox-btn" type="button" class="btn btn-primary">Load Sample Sandbox</button>
        <span class="muted">Sandbox quotes use fictional businesses clearly labeled "Sample Quote (Example Data)".</span>
      </div>
    </header>

    <div id="ops-banner" class="banner" role="status" aria-live="polite"></div>

    <div class="grid">
      <section>
        <div class="panel">
          <h2>Active Quotes (<span id="quote-count">${quotes.length}</span>)</h2>
          <div id="quote-list" class="quote-list">${quotesHtml}</div>
        </div>
      </section>

      <aside>
        <div class="panel">
          <h2>Create a Quote Link</h2>
          <form id="create-quote-form">
            <div class="field">
              <label for="q-title">Quote Title</label>
              <input id="q-title" name="title" type="text" required minlength="3" maxlength="140" placeholder="Spring Storefront Checkout Cleanup" />
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="q-client">Client Name</label>
                <input id="q-client" name="clientLabel" type="text" required minlength="2" maxlength="100" placeholder="Harborline Roasters (Sample)" />
              </div>
              <div class="field">
                <label for="q-amount">Example Estimate</label>
                <input id="q-amount" name="amountLabel" type="text" required minlength="1" maxlength="40" placeholder="$1,500 (Example)" />
              </div>
            </div>
            <div class="field">
              <label for="q-scope">Scope Summary</label>
              <textarea id="q-scope" name="scopeSummary" required minlength="5" maxlength="1500" placeholder="Describe deliverables, timeline, and what approval covers."></textarea>
            </div>
            <button id="create-quote-btn" type="submit" class="btn btn-primary">Create Quote &amp; Share Link</button>
          </form>
        </div>

        <div class="panel">
          <h2>Live Audit Trail (<span id="audit-count">${auditEvents.length}</span>)</h2>
          <ul id="audit-list" class="audit-list">${auditHtml}</ul>
        </div>
      </aside>
    </div>

    <p class="footer-note">Powered by Neon Postgres 19 Realtime &middot; Open Source MIT</p>
  </main>
  <script src="/assets/client.js" defer></script>
</body>
</html>`;
}

export function renderClientPage({ quote, auditEvents }) {
  const sampleBadge = quote.is_sample
    ? '<span class="badge badge-sample">Sample Quote (Example Data)</span>'
    : "";
  const isPending = quote.status === "pending";
  const auditHtml = auditEvents.length
    ? auditEvents.map(renderAuditItemServer).join("")
    : '<li class="muted">No audit events recorded yet.</li>';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Review Quote: ${escapeHtml(quote.title)}</title>
  <style>${STYLES}</style>
</head>
<body data-page="client" data-public-token="${escapeHtml(quote.public_token)}" data-quote-version="${Number(quote.version) || 1}">
  <main class="wrap client-wrap">
    <header class="hero">
      <div class="hero-top">
        <h1 class="brand">Client Quote Review</h1>
        <span id="rt-status" class="live-pill"><span class="live-dot"></span><span id="rt-status-text">Connecting to Neon Realtime...</span></span>
      </div>
      <p class="opener">Review the scope below and record your approval or change request in one click. Your decision updates the live ops board immediately and adds a permanent timestamped entry to the audit log.</p>
      <div class="hero-actions">
        <a class="btn btn-sm" href="/?board=${encodeURIComponent(quote.board_key)}">&larr; Back to Ops Board</a>
      </div>
    </header>

    <div id="client-banner" class="banner" role="status" aria-live="polite"></div>

    <article class="panel" id="client-quote-card" data-status="${escapeHtml(quote.status)}">
      <div class="quote-head">
        <h2 id="cq-title" class="quote-title">${escapeHtml(quote.title)}</h2>
        <div class="badges">
          ${sampleBadge}
          <span id="cq-status-badge" class="badge badge-${escapeHtml(quote.status)}">${escapeHtml(statusLabel(quote.status))}</span>
        </div>
      </div>
      <div class="quote-meta">
        <span><strong>Client:</strong> <span id="cq-client">${escapeHtml(quote.client_label)}</span></span>
        <span><strong>Estimate:</strong> <span id="cq-amount">${escapeHtml(quote.amount_label)}</span></span>
        <span><strong>Rev:</strong> <span id="cq-version">v${Number(quote.version) || 1}</span></span>
      </div>
      <p id="cq-scope" class="quote-scope">${escapeHtml(quote.scope_summary)}</p>

      <div id="cq-decision-summary" class="decision-box" style="display:${isPending ? "none" : "block"}">
        ${isPending ? "" : `<strong>${escapeHtml(statusLabel(quote.status))}</strong> by ${escapeHtml(quote.decided_by || "Client Reviewer")}${quote.decision_note ? ": " + escapeHtml(quote.decision_note) : ""}`}
      </div>

      <form id="decision-form" style="display:${isPending ? "block" : "none"}">
        <div class="field">
          <label for="d-actor">Your Name (optional)</label>
          <input id="d-actor" name="actorName" type="text" maxlength="100" placeholder="Jordan Rivera" />
        </div>
        <div class="field">
          <label for="d-note">Note (optional for approval, required for change request)</label>
          <textarea id="d-note" name="note" maxlength="800" placeholder="Looks good to proceed, or tell us what needs to change."></textarea>
        </div>
        <div class="action-row">
          <button id="approve-btn" type="button" class="btn btn-primary" data-action="approve">Approve Quote</button>
          <button id="change-btn" type="button" class="btn btn-warn" data-action="request_change">Request Change</button>
        </div>
      </form>
    </article>

    <section class="panel" style="margin-top:16px">
      <h2>Timestamped Audit Log (<span id="audit-count">${auditEvents.length}</span>)</h2>
      <ul id="audit-list" class="audit-list">${auditHtml}</ul>
    </section>

    <p class="footer-note">Powered by Neon Postgres 19 Realtime &middot; Open Source MIT</p>
  </main>
  <script src="/assets/client.js" defer></script>
</body>
</html>`;
}

export function renderNotFoundPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Quote Not Found</title>
  <style>${STYLES}</style>
</head>
<body>
  <main class="wrap client-wrap">
    <section class="hero">
      <h1 class="brand">Quote link not found</h1>
      <p class="opener">That quote link is invalid or does not exist. Return to the ops board to load the sample sandbox or create a new quote link.</p>
      <a class="btn btn-primary" href="/">Open Ops Board</a>
    </section>
  </main>
</body>
</html>`;
}
