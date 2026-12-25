import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { createMemoryStore } from "../src/memory_store.js";
import { MAX_BODY_BYTES, MAX_QUOTES_PER_BOARD } from "../src/validation.js";

const OPERATOR_TOKEN = "test-operator-token-value";

function makeApp(operatorToken = OPERATOR_TOKEN) {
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
  const handle = createApp({ store, realtimeSealer, clientBundle: "console.log('ok');", operatorToken });
  handle.store = store;
  return handle;
}

function operatorHeaders(extra = {}) {
  return { Authorization: "Bearer " + OPERATOR_TOKEN, ...extra };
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
  const winner = r1.status === 200 ? await r1.json() : await r2.json();
  assert.equal(checkData.quote.status, winner.quote.status);
  assert.ok(["approved", "changes_requested"].includes(checkData.quote.status));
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
        headers: operatorHeaders(),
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
      headers: operatorHeaders(),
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


test("NQB-01: non-sandbox ops reads fail closed without operator auth", async () => {
  const handle = makeApp();
  assert.equal((await handle(req("/?board=client-board"))).status, 401);
  assert.equal((await handle(req("/api/quotes?board=client-board"))).status, 401);
  assert.equal((await handle(req("/api/realtime/ops?board=client-board"))).status, 401);

  const unset = makeApp("");
  assert.equal((await unset(req("/?board=client-board"))).status, 503);
  assert.equal((await unset(req("/api/quotes?board=client-board", { headers: { Authorization: "Bearer anything" } }))).status, 503);
});

test("NQB-01: operator bearer and X-Operator-Token can read a non-sandbox board", async () => {
  const handle = makeApp();
  const created = await handle(req("/api/quotes?board=client-board", {
    method: "POST",
    headers: operatorHeaders(),
    body: {
      title: "Private Client Quote",
      clientLabel: "Real Client",
      scopeSummary: "Private scope that must not leak to anonymous callers.",
      amountLabel: "$900",
      isSample: false,
    },
  }));
  assert.equal(created.status, 201);
  const { quote } = await created.json();
  assert.equal(quote.is_sample, false);

  const bearer = await handle(req("/api/quotes?board=client-board", { headers: operatorHeaders() }));
  assert.equal(bearer.status, 200);
  const bearerBody = await bearer.json();
  assert.equal(bearerBody.quotes.length, 1);
  assert.equal(bearerBody.quotes[0].public_token, quote.public_token);

  const alt = await handle(req("/?board=client-board", { headers: { "X-Operator-Token": OPERATOR_TOKEN } }));
  assert.equal(alt.status, 200);
  const html = await alt.text();
  assert.ok(html.includes(quote.public_token));

  const wrong = await handle(req("/api/quotes?board=client-board", { headers: { Authorization: "Bearer wrong-token" } }));
  assert.equal(wrong.status, 401);
});

test("NQB-01: anonymous public-sandbox reads return only sample rows", async () => {
  const handle = makeApp();
  await handle(req("/api/sandbox/seed", { method: "POST" }));
  await handle.store.createQuote("public-sandbox", {
    title: "Hidden Non Sample",
    clientLabel: "Private Person",
    scopeSummary: "This non sample row must stay off the public demo.",
    amountLabel: "$10",
    isSample: false,
  });
  const listed = await (await handle(req("/api/quotes"))).json();
  assert.ok(listed.quotes.length >= 3);
  assert.ok(listed.quotes.every((q) => q.is_sample === true));
  assert.ok(!listed.quotes.some((q) => q.title === "Hidden Non Sample"));

  const page = await handle(req("/"));
  const html = await page.text();
  assert.ok(!html.includes("Hidden Non Sample"));
  assert.equal(page.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
});

test("NQB-02: anonymous create is sandbox-only and forced to sample; seed rejects other boards", async () => {
  const handle = makeApp();
  const denied = await handle(req("/api/quotes?board=client-board", {
    method: "POST",
    body: {
      title: "Anonymous Write",
      clientLabel: "Intruder",
      scopeSummary: "Should not be created without operator auth.",
      amountLabel: "$1",
      isSample: false,
    },
  }));
  assert.equal(denied.status, 401);

  const created = await handle(req("/api/quotes", {
    method: "POST",
    body: {
      title: "Public Demo Quote",
      clientLabel: "Demo Visitor",
      scopeSummary: "Anonymous sandbox create must be labeled sample.",
      amountLabel: "$20",
      isSample: false,
    },
  }));
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.quote.is_sample, true);
  assert.equal(body.quote.board_key, "public-sandbox");

  const seedOther = await handle(req("/api/sandbox/seed?board=client-board", { method: "POST" }));
  assert.equal(seedOther.status, 403);
});

test("NQB-03: global board cap and per-IP daily write limit return 429", async () => {
  const handle = makeApp();
  for (let i = 0; i < 20; i++) {
    const r = await handle(req("/api/quotes?board=board-" + String(i).padStart(2, "0"), {
      method: "POST",
      headers: operatorHeaders({ "CF-Connecting-IP": "203.0.113.10" }),
      body: {
        title: "Board quote " + i,
        clientLabel: "Client " + i,
        scopeSummary: "Creates a distinct board for the global board cap.",
        amountLabel: "$5",
      },
    }));
    assert.equal(r.status, 201, "board " + i);
  }
  const capped = await handle(req("/api/quotes?board=board-extra", {
    method: "POST",
    headers: operatorHeaders({ "CF-Connecting-IP": "203.0.113.10" }),
    body: {
      title: "Too many boards",
      clientLabel: "Client extra",
      scopeSummary: "This new board should hit the global board cap.",
      amountLabel: "$5",
    },
  }));
  assert.equal(capped.status, 429);
  const cappedBody = await capped.json();
  assert.equal(cappedBody.error, "BOARD_CAP_REACHED");

  const limited = makeApp();
  let last = 201;
  for (let i = 0; i < 41; i++) {
    const r = await limited(req("/api/quotes", {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.20" },
      body: {
        title: "Rate quote " + i,
        clientLabel: "Visitor",
        scopeSummary: "Anonymous sandbox writes count toward the daily IP budget.",
        amountLabel: "$5",
      },
    }));
    last = r.status;
    if (r.status === 429) break;
  }
  assert.equal(last, 429);
});

test("NQB-01: unauthenticated public-sandbox never exposes public_token or /q/<token>", async () => {
  const { readFileSync } = await import("node:fs");
  const handle = makeApp();
  handle.realtimeSealerSandboxCalls = 0;

  // Visitor A creates a quote on the public sandbox and receives their own link.
  const createdA = await handle(req("/api/quotes?board=public-sandbox", {
    method: "POST",
    headers: { "CF-Connecting-IP": "192.0.2.10" },
    body: {
      title: "Visitor A Quote",
      clientLabel: "Visitor A Client",
      scopeSummary: "Visitor A created this quote and keeps its approval link.",
      amountLabel: "$40",
    },
  }));
  assert.equal(createdA.status, 201);
  const bodyA = await createdA.json();
  const tokenA = bodyA.quote.public_token;
  assert.match(tokenA, /^[0-9a-f]{32}$/, "creator still receives their own public_token");

  const seeded = await handle(req("/api/sandbox/seed?board=public-sandbox", { method: "POST" }));
  assert.equal(seeded.status, 200);
  const seedBody = await seeded.json();
  const seedText = JSON.stringify(seedBody);
  assert.ok(seedBody.quotes.length >= 1);
  assert.ok(!seedText.includes("public_token"), "anonymous seed response must not list public_token");
  assert.ok(!seedText.includes(tokenA), "anonymous seed response must not leak visitor A's token");
  assert.ok(!seedText.includes("/q/"));

  // 1a. Unauthenticated JSON listing
  const listed = await handle(req("/api/quotes?board=public-sandbox"));
  assert.equal(listed.status, 200);
  const listedText = await listed.text();
  const listedBody = JSON.parse(listedText);
  assert.ok(listedBody.quotes.some((q) => q.title === "Visitor A Quote"));
  assert.ok(!listedText.includes("public_token"), "anonymous listing must not contain public_token");
  assert.ok(!listedText.includes(tokenA), "anonymous listing must not contain visitor A's token");
  assert.ok(listedBody.quotes.every((q) => !("public_token" in q)));
  assert.ok(!/\/q\/[0-9a-f]{32}/.test(listedText));

  // 1b. Unauthenticated HTML board
  const page = await handle(req("/?board=public-sandbox"));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes("Visitor A Quote"));
  assert.ok(!html.includes(tokenA), "anonymous HTML must not contain visitor A's token");
  assert.ok(!html.includes("public_token"));
  assert.ok(!/\/q\/[0-9a-f]{32}/.test(html), "anonymous HTML must not link /q/<token>");
  assert.ok(!html.includes('href="/q/'), "anonymous HTML must omit approval links");
  assert.ok(!html.includes('data-path="/q/'), "anonymous HTML must omit copy-link paths");
  assert.ok(html.includes("Approval link hidden on the public sandbox"));

  // 1c. Sandbox realtime SQL (source of the anonymous sealed subscription)
  const realtimeSrc = readFileSync(new URL("../src/realtime.js", import.meta.url), "utf8");
  const sandboxSql = realtimeSrc.match(/const SANDBOX_OPS_QUOTES_SQL = \x60([\s\S]*?)\x60;/);
  assert.ok(sandboxSql, "SANDBOX_OPS_QUOTES_SQL present");
  assert.ok(!sandboxSql[1].includes("public_token"), "SANDBOX_OPS_QUOTES_SQL must not select public_token");
  const sandboxAuditSql = realtimeSrc.match(/const SANDBOX_OPS_AUDIT_SQL = \x60([\s\S]*?)\x60;/);
  assert.ok(sandboxAuditSql && !sandboxAuditSql[1].includes("public_token"));
  const opsSql = realtimeSrc.match(/const OPS_QUOTES_SQL = \x60([\s\S]*?)\x60;/);
  assert.ok(opsSql && opsSql[1].includes("public_token"), "authenticated ops realtime keeps public_token");

  // Client bundle source must not render /q/ links when the token is absent
  const clientSrc = readFileSync(new URL("../src/client.js", import.meta.url), "utf8");
  assert.ok(!clientSrc.includes('String(q.public_token || "")'), "client re-render must not build /q/ from a missing token");

  // 2. Anonymous visitor B reads the sandbox and cannot find visitor A's token to decide it.
  const attackerView = await (await handle(req("/api/quotes?board=public-sandbox"))).text();
  const harvested = attackerView.match(/[0-9a-f]{32}/g) || [];
  assert.ok(!harvested.includes(tokenA));
  for (const candidate of harvested) {
    const attempt = await handle(req("/api/quotes/" + candidate + "/decision", {
      method: "POST",
      body: { action: "approve", actorName: "Visitor B", note: "", expectedVersion: 1 },
    }));
    assert.notEqual(attempt.status, 200);
  }
  // Quote ids are visible but are not approval tokens.
  for (const q of listedBody.quotes) {
    const byId = await handle(req("/api/quotes/" + q.id + "/decision", {
      method: "POST",
      body: { action: "approve", actorName: "Visitor B", note: "", expectedVersion: 1 },
    }));
    assert.ok([400, 404].includes(byId.status), "quote id must not act as an approval token, got " + byId.status);
  }
  const stillPending = await (await handle(req("/api/quotes/" + tokenA))).json();
  assert.equal(stillPending.quote.status, "pending", "visitor A's quote stays undecided");

  // Invalid or missing decision tokens fail closed.
  for (const bad of ["short", "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz", "' OR 1=1 --"]) {
    const r = await handle(req("/api/quotes/" + encodeURIComponent(bad) + "/decision", {
      method: "POST",
      body: { action: "approve", actorName: "Visitor B", note: "", expectedVersion: 1 },
    }));
    assert.equal(r.status, 400, "invalid token " + bad);
  }
  const unknown = await handle(req("/api/quotes/" + "b".repeat(32) + "/decision", {
    method: "POST",
    body: { action: "approve", actorName: "Visitor B", note: "", expectedVersion: 1 },
  }));
  assert.equal(unknown.status, 404);
  const missing = await handle(req("/api/quotes//decision", {
    method: "POST",
    body: { action: "approve", actorName: "Visitor B", note: "", expectedVersion: 1 },
  }));
  assert.ok([400, 404].includes(missing.status), "missing token, got " + missing.status);
  const publicAlias = await handle(req("/api/public/quotes/" + tokenA + "/decision", {
    method: "POST",
    body: { action: "approve", actorName: "Visitor B", note: "", expectedVersion: 1 },
  }));
  assert.equal(publicAlias.status, 404, "no alternate public decision route exists");

  // Authenticated operator views keep public_token and the approval links.
  const opList = await (await handle(req("/api/quotes?board=public-sandbox", { headers: operatorHeaders() }))).json();
  assert.ok(opList.quotes.some((q) => q.public_token === tokenA), "operator listing keeps public_token");
  const opHtml = await (await handle(req("/?board=public-sandbox", { headers: operatorHeaders() }))).text();
  assert.ok(opHtml.includes('href="/q/' + tokenA + '"'), "operator HTML keeps approval links");

  // The creator's own token still decides their own quote.
  const own = await handle(req("/api/quotes/" + tokenA + "/decision", {
    method: "POST",
    body: { action: "approve", actorName: "Visitor A Client", note: "Approved", expectedVersion: 1 },
  }));
  assert.equal(own.status, 200);
});
