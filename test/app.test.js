import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { createMemoryStore } from "../src/memory_store.js";
import { MAX_BODY_BYTES, MAX_QUOTES_PER_BOARD } from "../src/validation.js";

function makeApp() {
  const store = createMemoryStore();
  const realtimeSealer = {
    async sealOps(boardKey) {
      return {
        realtimeUrl: "https://example.rt.neon.tech/",
        quotesQuery: { sealed: "ops-quotes-" + boardKey },
        auditQuery: { sealed: "ops-audit-" + boardKey },
      };
    },
    async sealClientQuote(token, quoteId) {
      return {
        realtimeUrl: "https://example.rt.neon.tech/",
        quoteQuery: { sealed: "quote-" + token },
        auditQuery: { sealed: "audit-" + quoteId },
      };
    },
  };
  return createApp({ store, realtimeSealer, clientBundle: "console.log('ok');" });
}

function req(path, { method = "GET", body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    if (!init.headers["Content-Type"]) init.headers["Content-Type"] = "application/json";
  }
  return new Request("https://app.example.test" + path, init);
}

test("GET / returns Ops Board with 10-Second Stranger Gate and security headers", async () => {
  const handle = makeApp();
  const res = await handle(req("/"));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Live Client Quote &amp; Approval Board/);
  assert.match(html, /Load Sample Sandbox/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.match(res.headers.get("content-security-policy") || "", /script-src 'self'/);
});

test("POST /api/sandbox/seed loads 3 clearly labeled Sample Quote (Example Data) items idempotently", async () => {
  const handle = makeApp();
  const first = await handle(req("/api/sandbox/seed", { method: "POST" }));
  assert.equal(first.status, 200);
  const d1 = await first.json();
  assert.equal(d1.seededCount, 3);
  assert.equal(d1.quotes.length, 3);
  assert.ok(d1.quotes.every((q) => q.is_sample === true));

  const second = await handle(req("/api/sandbox/seed", { method: "POST" }));
  const d2 = await second.json();
  assert.equal(d2.seededCount, 0);
  assert.equal(d2.quotes.length, 3);
});

test("Full lifecycle: create quote -> client approves -> audit event persisted -> double-click returns 409", async () => {
  const handle = makeApp();
  const createRes = await handle(
    req("/api/quotes", {
      method: "POST",
      body: {
        title: "Storefront Checkout Cleanup",
        clientLabel: "Harborline Roasters (Sample)",
        scopeSummary: "Fix mobile cart overflow and speed up checkout confirmation.",
        amountLabel: "$1,100 (Example)",
      },
    })
  );
  assert.equal(createRes.status, 201);
  const { quote } = await createRes.json();
  assert.equal(quote.status, "pending");
  assert.equal(quote.is_sample, true);

  // Concurrent double-click race: fire two decisions simultaneously
  const [r1, r2] = await Promise.all([
    handle(
      req(`/api/quotes/${quote.public_token}/decision`, {
        method: "POST",
        body: { action: "approve", actorName: "Sam Lee", note: "Approved!", expectedVersion: 1 },
      })
    ),
    handle(
      req(`/api/quotes/${quote.public_token}/decision`, {
        method: "POST",
        body: { action: "request_change", actorName: "Sam Lee", note: "Wait change it", expectedVersion: 1 },
      })
    ),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const checkRes = await handle(req(`/api/quotes/${quote.public_token}`));
  assert.equal(checkRes.status, 200);
  const checkData = await checkRes.json();
  assert.equal(checkData.quote.status, "approved");
  assert.equal(checkData.auditEvents.length, 2);
});

test("XSS injection payloads are escaped in server-rendered HTML", async () => {
  const handle = makeApp();
  const xss = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
  const createRes = await handle(
    req("/api/quotes", {
      method: "POST",
      body: {
        title: xss,
        clientLabel: 'Bob "<b>Evil</b>"',
        scopeSummary: "Scope with " + xss,
        amountLabel: "$500",
      },
    })
  );
  assert.equal(createRes.status, 201);
  const { quote } = await createRes.json();

  const opsHtml = await (await handle(req("/"))).text();
  assert.ok(!opsHtml.includes("<script>alert"));
  assert.ok(!opsHtml.includes("<img src=x onerror="));
  assert.ok(opsHtml.includes("&lt;script&gt;alert"));

  const clientHtml = await (await handle(req(`/q/${quote.public_token}`))).text();
  assert.ok(!clientHtml.includes("<script>alert"));
  assert.ok(clientHtml.includes("&lt;script&gt;alert"));
});

test("Forged, SQLi, and invalid tokens fail closed with 400 or 404", async () => {
  const handle = makeApp();
  for (const bad of [
    "' OR 1=1 --",
    "../../etc/passwd",
    "short",
    "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz",
  ]) {
    const r = await handle(req(`/api/quotes/${encodeURIComponent(bad)}`));
    assert.equal(r.status, 400);
  }
  const unknownHex = "a".repeat(32);
  const r404 = await handle(req(`/api/quotes/${unknownHex}`));
  assert.equal(r404.status, 404);

  const page404 = await handle(req(`/q/${unknownHex}`));
  assert.equal(page404.status, 404);
});

test("Oversized JSON payloads are rejected with 413", async () => {
  const handle = makeApp();
  const huge = "x".repeat(MAX_BODY_BYTES + 200);
  const r = await handle(
    req("/api/quotes", {
      method: "POST",
      body: JSON.stringify({
        title: "Huge",
        clientLabel: "Client",
        scopeSummary: huge,
        amountLabel: "$1",
      }),
    })
  );
  assert.equal(r.status, 413);
});

test("Cross-quote isolation: client realtime seal only binds to its own quote token", async () => {
  const handle = makeApp();
  const c1 = await (
    await handle(
      req("/api/quotes", {
        method: "POST",
        body: { title: "Quote A", clientLabel: "Alpha", scopeSummary: "Alpha scope details", amountLabel: "$100" },
      })
    )
  ).json();
  const c2 = await (
    await handle(
      req("/api/quotes", {
        method: "POST",
        body: { title: "Quote B", clientLabel: "Beta", scopeSummary: "Beta scope details", amountLabel: "$200" },
      })
    )
  ).json();

  const seal1 = await (await handle(req(`/api/realtime/quote/${c1.quote.public_token}`))).json();
  assert.equal(seal1.quoteQuery.sealed, "quote-" + c1.quote.public_token);
  assert.notEqual(seal1.quoteQuery.sealed, "quote-" + c2.quote.public_token);
});

test("Request Change requires a non-empty note and invalid JSON fails closed with 400", async () => {
  const handle = makeApp();
  const { quote } = await (
    await handle(
      req("/api/quotes", {
        method: "POST",
        body: { title: "Test Quote", clientLabel: "Client A", scopeSummary: "Scope text here", amountLabel: "$100" },
      })
    )
  ).json();

  const noNote = await handle(
    req(`/api/quotes/${quote.public_token}/decision`, {
      method: "POST",
      body: { action: "request_change", note: "" },
    })
  );
  assert.equal(noNote.status, 400);

  const nullBody = await handle(
    req("/api/quotes", { method: "POST", body: "null" })
  );
  assert.equal(nullBody.status, 400);

  const badType = await handle(
    req("/api/quotes", { method: "POST", body: "{}", headers: { "Content-Type": "text/plain" } })
  );
  assert.equal(badType.status, 415);
});

test("Board cap prevents sandbox flooding with 429", async () => {
  const handle = makeApp();
  for (let i = 0; i < MAX_QUOTES_PER_BOARD; i++) {
    const r = await handle(
      req("/api/quotes?board=flood-test", {
        method: "POST",
        body: {
          title: "Quote #" + i,
          clientLabel: "Client " + i,
          scopeSummary: "Sample scope summary #" + i,
          amountLabel: "$100",
        },
      })
    );
    assert.equal(r.status, 201);
  }
  const blocked = await handle(
    req("/api/quotes?board=flood-test", {
      method: "POST",
      body: {
        title: "One Too Many",
        clientLabel: "Flooder",
        scopeSummary: "Should be blocked by board limit.",
        amountLabel: "$100",
      },
    })
  );
  assert.equal(blocked.status, 429);
});
