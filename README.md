# neon-realtime-quote-board

Sending a client quote by email usually turns into lost threads, stale PDFs, and guessing whether anyone actually approved the scope. Create a quote link yourself or let your AI coding agent create one, and watch client approvals or change requests land on your ops board live with a timestamped audit trail.

## Give This to Your AI Coding Bot

Paste this one-line prompt into Grok Bot, Cursor, Claude Code, Codex, or any coding agent:

```text
Clone https://github.com/MikeysMolecules/neon-realtime-quote-board, run npm ci && npm run build:client && npm test, configure DATABASE_URL, NEON_REALTIME_URL, and NEON_REALTIME_SECRET for our Neon Postgres 19 project, deploy to Cloudflare Workers, and use POST /api/quotes whenever we need a live client approval link.
```

## Live Demo

Open the live sandbox at https://quotes.intergalacticunlimited.com and click Load Sample Sandbox. It loads clearly labeled Sample Quote (Example Data) records for fictional businesses so you can test live approvals without signing in.

## How It Works

1. The Ops Board at `/` lists active quotes, shareable client approval links (`/q/<public_token>`), and a live timestamped audit trail synced directly from Neon Postgres 19 Realtime over WebSocket with zero polling and zero page reloads.
2. The Client Approval View at `/q/<public_token>` gives the client a focused page to review scope and click Approve Quote or Request Change with a note.
3. The Cloudflare Worker seals parameterized SQL queries on the server with `@neon/realtime/server`, and the browser subscribes directly with `@neon/realtime/client`. Each client link only receives a sealed query bound to its own `public_token`.

## Security and Concurrency Guarantees

- Decisions run an atomic conditional update (`UPDATE quotes ... WHERE public_token = $4 AND status = 'pending' AND ($5::int IS NULL OR version = $5::int)`). Double-clicks and simultaneous race requests return `409 Conflict` so only one decision and one audit event can commit.
- Request bodies are capped at 8 KB (`413 Payload Too Large`), JSON content types are enforced (`415`), tokens require 32-64 lowercase hex characters (`400` or `404`), and boards are capped at 40 quotes (`429`) to prevent sandbox flooding.
- All SQL statements use parameterized bindings, all server-rendered HTML is escaped, browser updates use `textContent`, and every response ships with a strict `Content-Security-Policy: script-src 'self'`.

## Quickstart

```bash
npm ci
npm run build:client
npm test
```

Apply `sql/schema.sql` to a Neon Postgres 19 project with Neon Realtime enabled, then set your Worker secrets and deploy:

```bash
npx wrangler secret put DATABASE_URL
npx wrangler secret put NEON_REALTIME_URL
npx wrangler secret put NEON_REALTIME_SECRET
npm run deploy
```

## Testing and QA

- `npm test` runs on Node 20 and Node 22 in GitHub Actions with zero external secrets required.
- Live end-to-end smoke testing against Neon Postgres 19 Realtime verified that client approvals and change requests update the open ops board live without reloading and persist timestamped audit rows.
- Adversarial testing ran 86 live checks covering XSS, SQLi, forged tokens, 10-way concurrent race conditions, oversized payloads, mass assignment, and sandbox flooding with 0 crashes, 0 high, and 0 medium findings.

## Maintainer

Maintained by Michael York (Intergalactic Services Unlimited) — info@intergalacticunlimited.com.
Licensed under the MIT License.
