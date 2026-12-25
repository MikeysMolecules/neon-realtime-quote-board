import { createRealtimeClient } from "@neon/realtime/client";

function statusLabel(status) {
  if (status === "approved") return "Approved";
  if (status === "changes_requested") return "Changes Requested";
  return "Pending";
}

function setBanner(el, kind, message) {
  if (!el) return;
  el.className = "banner show " + kind;
  el.textContent = message;
}

function setLiveBadge(isLive, text) {
  const pill = document.getElementById("rt-status");
  const label = document.getElementById("rt-status-text");
  if (!pill || !label) return;
  pill.classList.toggle("is-live", Boolean(isLive));
  label.textContent = text;
}

function buildAuditList(container, events) {
  container.textContent = "";
  const countEl = document.getElementById("audit-count");
  if (countEl) countEl.textContent = String(events.length);
  if (!events.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "No audit events recorded yet.";
    container.appendChild(li);
    return;
  }
  for (const ev of events) {
    const li = document.createElement("li");
    li.className = "audit-item event-" + String(ev.event_type || "created");

    const top = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = String(ev.actor_label || "System");
    top.appendChild(strong);
    top.appendChild(document.createTextNode(" · " + String(ev.event_type || "").replace("_", " ")));

    const noteDiv = document.createElement("div");
    noteDiv.textContent = String(ev.note || "");

    const timeDiv = document.createElement("div");
    timeDiv.className = "audit-time";
    timeDiv.textContent = String(ev.created_at || "");

    li.appendChild(top);
    li.appendChild(noteDiv);
    li.appendChild(timeDiv);
    container.appendChild(li);
  }
}

function buildQuoteCard(q) {
  const article = document.createElement("article");
  article.className = "quote-card";
  article.dataset.quoteId = String(q.id || "");
  article.dataset.status = String(q.status || "pending");

  const head = document.createElement("div");
  head.className = "quote-head";

  const title = document.createElement("h3");
  title.className = "quote-title";
  title.textContent = String(q.title || "");

  const badges = document.createElement("div");
  badges.className = "badges";
  if (q.is_sample === true || q.is_sample === "t") {
    const sample = document.createElement("span");
    sample.className = "badge badge-sample";
    sample.textContent = "Sample Quote (Example Data)";
    badges.appendChild(sample);
  }
  const st = document.createElement("span");
  st.className = "badge badge-" + String(q.status || "pending");
  st.textContent = statusLabel(q.status);
  badges.appendChild(st);

  head.appendChild(title);
  head.appendChild(badges);

  const meta = document.createElement("div");
  meta.className = "quote-meta";
  const addMeta = (lbl, val) => {
    const span = document.createElement("span");
    const b = document.createElement("strong");
    b.textContent = lbl + ": ";
    span.appendChild(b);
    span.appendChild(document.createTextNode(String(val || "")));
    meta.appendChild(span);
  };
  addMeta("Client", q.client_label);
  addMeta("Estimate", q.amount_label);
  addMeta("Rev", "v" + String(q.version || 1));

  const scope = document.createElement("p");
  scope.className = "quote-scope";
  scope.textContent = String(q.scope_summary || "");

  article.appendChild(head);
  article.appendChild(meta);
  article.appendChild(scope);

  if (q.status && q.status !== "pending") {
    const dec = document.createElement("div");
    dec.className = "decision-box";
    const strong = document.createElement("strong");
    strong.textContent = statusLabel(q.status);
    dec.appendChild(strong);
    const byText = " by " + String(q.decided_by || "Client Reviewer");
    const noteText = q.decision_note ? ": " + String(q.decision_note) : "";
    dec.appendChild(document.createTextNode(byText + noteText));
    article.appendChild(dec);
  }

  const foot = document.createElement("div");
  foot.className = "quote-foot";
  const token = typeof q.public_token === "string" ? q.public_token : "";
  if (token) {
    const link = document.createElement("a");
    link.className = "btn btn-sm";
    link.href = "/q/" + encodeURIComponent(token);
    link.textContent = "Open Client Approval Link";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm copy-link-btn";
    copyBtn.dataset.path = "/q/" + encodeURIComponent(token);
    copyBtn.textContent = "Copy Client Link";

    foot.appendChild(link);
    foot.appendChild(copyBtn);
  } else {
    const hidden = document.createElement("span");
    hidden.className = "muted";
    hidden.textContent = "Approval link hidden on the public sandbox. Only the quote creator receives it.";
    foot.appendChild(hidden);
  }
  article.appendChild(foot);
  return article;
}

function renderQuotes(container, quotes) {
  container.textContent = "";
  const countEl = document.getElementById("quote-count");
  if (countEl) countEl.textContent = String(quotes.length);
  if (!quotes.length) {
    const div = document.createElement("div");
    div.className = "empty";
    div.textContent = 'No quotes on this board yet. Click "Load Sample Sandbox" to add example quotes in one click.';
    container.appendChild(div);
    return;
  }
  for (const q of quotes) {
    container.appendChild(buildQuoteCard(q));
  }
}

async function initOpsPage() {
  const boardKey = document.body.dataset.boardKey || "public-sandbox";
  const banner = document.getElementById("ops-banner");
  const quoteList = document.getElementById("quote-list");
  const auditList = document.getElementById("audit-list");
  const seedBtn = document.getElementById("seed-sandbox-btn");
  const form = document.getElementById("create-quote-form");

  document.addEventListener("click", async (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest(".copy-link-btn") : null;
    if (!btn) return;
    const fullUrl = window.location.origin + btn.dataset.path;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setBanner(banner, "ok", "Copied client approval link: " + fullUrl);
    } catch {
      setBanner(banner, "ok", "Client approval link: " + fullUrl);
    }
  });

  if (seedBtn) {
    seedBtn.addEventListener("click", async () => {
      seedBtn.disabled = true;
      try {
        const res = await fetch("/api/sandbox/seed?board=" + encodeURIComponent(boardKey), {
          method: "POST",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Could not seed sandbox.");
        if (quoteList && Array.isArray(data.quotes)) renderQuotes(quoteList, data.quotes);
        if (auditList && Array.isArray(data.auditEvents)) buildAuditList(auditList, data.auditEvents);
        setBanner(
          banner,
          "ok",
          data.seededCount > 0
            ? "Loaded " + data.seededCount + " sample quotes (Example Data)."
            : "Sample sandbox quotes are already loaded on this board."
        );
      } catch (err) {
        setBanner(banner, "err", err.message || "Failed to load sandbox.");
      } finally {
        seedBtn.disabled = false;
      }
    });
  }

  if (form) {
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const submitBtn = document.getElementById("create-quote-btn");
      if (submitBtn) submitBtn.disabled = true;
      try {
        const payload = {
          title: form.title.value,
          clientLabel: form.clientLabel.value,
          amountLabel: form.amountLabel.value,
          scopeSummary: form.scopeSummary.value,
        };
        const res = await fetch("/api/quotes?board=" + encodeURIComponent(boardKey), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Failed to create quote.");
        form.reset();
        const linkUrl = window.location.origin + "/q/" + data.quote.public_token;
        setBanner(banner, "ok", "Quote created. Share this link with your client: " + linkUrl);
      } catch (err) {
        setBanner(banner, "err", err.message || "Failed to create quote.");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  try {
    const fetchSealed = async () => {
      const r = await fetch("/api/realtime/ops?board=" + encodeURIComponent(boardKey));
      if (!r.ok) throw new Error("Realtime endpoint unavailable");
      return r.json();
    };
    const sealed = await fetchSealed();
    const client = createRealtimeClient({ url: sealed.realtimeUrl });

    const qSub = client.subscribe(sealed.quotesQuery, {
      sealer: { seal: async () => (await fetchSealed()).quotesQuery },
    });
    qSub.onChange(({ data, status }) => {
      if (Array.isArray(data) && quoteList) renderQuotes(quoteList, data);
      if (status === "live" || status === "ready" || Array.isArray(data)) {
        setLiveBadge(true, "Live via Neon Postgres 19 Realtime");
      }
    });
    if (typeof qSub.autoRenew === "function") qSub.autoRenew();

    const aSub = client.subscribe(sealed.auditQuery, {
      sealer: { seal: async () => (await fetchSealed()).auditQuery },
    });
    aSub.onChange(({ data }) => {
      if (Array.isArray(data) && auditList) buildAuditList(auditList, data);
    });
    if (typeof aSub.autoRenew === "function") aSub.autoRenew();
  } catch {
    setLiveBadge(false, "Realtime offline (refresh to sync)");
  }
}

async function initClientPage() {
  const token = document.body.dataset.publicToken || "";
  const banner = document.getElementById("client-banner");
  const form = document.getElementById("decision-form");
  const approveBtn = document.getElementById("approve-btn");
  const changeBtn = document.getElementById("change-btn");
  const auditList = document.getElementById("audit-list");
  let currentVersion = Number(document.body.dataset.quoteVersion || "1");

  function applyQuoteState(q) {
    if (!q) return;
    currentVersion = Number(q.version || currentVersion);
    const card = document.getElementById("client-quote-card");
    const badge = document.getElementById("cq-status-badge");
    const ver = document.getElementById("cq-version");
    const summary = document.getElementById("cq-decision-summary");
    if (card) card.dataset.status = String(q.status || "pending");
    if (badge) {
      badge.className = "badge badge-" + String(q.status || "pending");
      badge.textContent = statusLabel(q.status);
    }
    if (ver) ver.textContent = "v" + String(currentVersion);
    const isPending = q.status === "pending";
    if (form) form.style.display = isPending ? "block" : "none";
    if (summary) {
      summary.style.display = isPending ? "none" : "block";
      summary.textContent = "";
      if (!isPending) {
        const strong = document.createElement("strong");
        strong.textContent = statusLabel(q.status);
        summary.appendChild(strong);
        const by = " by " + String(q.decided_by || "Client Reviewer");
        const note = q.decision_note ? ": " + String(q.decision_note) : "";
        summary.appendChild(document.createTextNode(by + note));
      }
    }
  }

  async function submitDecision(action) {
    if (approveBtn) approveBtn.disabled = true;
    if (changeBtn) changeBtn.disabled = true;
    try {
      const actorName = document.getElementById("d-actor")?.value || "";
      const note = document.getElementById("d-note")?.value || "";
      const res = await fetch("/api/quotes/" + encodeURIComponent(token) + "/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          actorName,
          note,
          expectedVersion: currentVersion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Could not record decision.");
      }
      applyQuoteState(data.quote);
      setBanner(
        banner,
        "ok",
        action === "approve"
          ? "Quote approved. The ops board has been updated live."
          : "Change request sent. The ops board has been updated live."
      );
    } catch (err) {
      setBanner(banner, "err", err.message || "Could not record decision.");
      if (approveBtn) approveBtn.disabled = false;
      if (changeBtn) changeBtn.disabled = false;
    }
  }

  if (approveBtn) approveBtn.addEventListener("click", () => submitDecision("approve"));
  if (changeBtn) changeBtn.addEventListener("click", () => submitDecision("request_change"));

  try {
    const fetchSealed = async () => {
      const r = await fetch("/api/realtime/quote/" + encodeURIComponent(token));
      if (!r.ok) throw new Error("Realtime endpoint unavailable");
      return r.json();
    };
    const sealed = await fetchSealed();
    const client = createRealtimeClient({ url: sealed.realtimeUrl });

    const qSub = client.subscribe(sealed.quoteQuery, {
      sealer: { seal: async () => (await fetchSealed()).quoteQuery },
    });
    qSub.onChange(({ data, status }) => {
      if (Array.isArray(data) && data[0]) applyQuoteState(data[0]);
      if (status === "live" || status === "ready" || Array.isArray(data)) {
        setLiveBadge(true, "Live via Neon Postgres 19 Realtime");
      }
    });
    if (typeof qSub.autoRenew === "function") qSub.autoRenew();

    const aSub = client.subscribe(sealed.auditQuery, {
      sealer: { seal: async () => (await fetchSealed()).auditQuery },
    });
    aSub.onChange(({ data }) => {
      if (Array.isArray(data) && auditList) buildAuditList(auditList, data);
    });
    if (typeof aSub.autoRenew === "function") aSub.autoRenew();
  } catch {
    setLiveBadge(false, "Realtime offline (refresh to sync)");
  }
}

const page = document.body.dataset.page;
if (page === "ops") initOpsPage();
if (page === "client") initClientPage();
