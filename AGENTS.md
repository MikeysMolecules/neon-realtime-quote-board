# AGENTS.md

Instructions for AI coding agents and human contributors working in this repository.

## 1. Project overview

neon-realtime-quote-board is a live client quote and approval board. A business sends a client a link to a quote; the client approves or declines it, and the board updates live. It runs on Cloudflare Workers with Neon Postgres for storage and realtime updates.

The `README.md` must keep a plain-English explanation of the problem and the result near the top: zero unexplained jargon, zero public currency pricing, and zero client names.

## 2. Install, build, and test commands

Use these exact commands. Do not invent alternatives.

```bash
# Install (Node.js 20 or newer)
npm ci

# Build the browser bundle
npm run build:client

# Test (verified: 15 tests pass)
npm test

# Deploy (maintainers only, after approval; secrets are set with wrangler, never committed)
npm run deploy
```

`DATABASE_URL`, `NEON_REALTIME_URL`, and `NEON_REALTIME_SECRET` are Cloudflare Worker secrets. Never commit them or put them in docs.

## 3. Fresh-build real-input smoke test

Before calling a change done, run the tool from a fresh clone or fresh build against real input, not only synthetic unit fixtures. A pass that uses only synthetic inputs does not count.

```bash
git clone https://github.com/MikeysMolecules/neon-realtime-quote-board.git && cd neon-realtime-quote-board
npm ci && npm run build:client && npm test
# On a local dev Worker with real test database settings, create a real quote, open its approval link, approve it, and confirm the board updates
```

## 4. Off-world adversarial "break-it" pass

Run an adversarial pass on separate compute (a detached batch or free cloud runner), not interactively on the maintainer's machine. Cover, as relevant:

- Malformed, truncated, oversized, and wrong-type inputs
- Boundary values and size caps
- Regular expression denial of service (catastrophic backtracking)
- Prototype pollution (`__proto__`, `constructor`, `prototype` keys)
- Path traversal, command injection, and unsafe URL fetching

Every bug found gets a regression test in the test suite.

## 5. 3-layer prerelease security gate

Before any public launch or release, this project must pass a 3-layer security gate:

1. Layer 1: deterministic static analysis, secret and personal data scan, unsafe outbound request (SSRF) check, and dependency audit.
2. Layer 2: manual defensive code review of the source and the release diff.
3. Layer 3: live defensive endpoint check of the deployed site or API (TLS, security headers, CORS, method handling, error leakage). Read-only, with no exploit payloads.

A release passes only with no open HIGH or CRITICAL findings in any layer.

## 6. Hard security and hygiene rules

- Zero secrets, tokens, API keys, passwords, personal phone numbers, private emails, or client names in code, commits, docs, tests, or logs.
- Never force-push, and never rewrite published history.
- Never commit local work folders, proof folders, build output, or environment files.
- Promote any mistake caught twice from prose into a deterministic script, test, or CI check.
- Track test and build elapsed runtime as a first-class metric and report it with results.
- Any exception to a rule or finding must expire and carry both `approved_by=<name>` and `until=YYYY-MM-DD`. An exception missing either field, or past its date, is invalid.
- Keep changes small and scoped. Commit only the files the change needs.
