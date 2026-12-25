import {
  AppError,
  MAX_BOARDS_GLOBAL,
  MAX_QUOTES_GLOBAL,
  MAX_QUOTES_PER_BOARD,
  MAX_WRITES_GLOBAL_PER_DAY,
  MAX_WRITES_PER_IP_PER_DAY,
  SAMPLE_QUOTES,
  generatePublicToken,
} from "./validation.js";

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

export function createMemoryStore() {
  const quotes = [];
  const auditEvents = [];
  const counters = new Map();

  function bump(scope, bucket, limit) {
    const key = scope + "|" + bucket + "|" + utcDay();
    const current = counters.get(key) || 0;
    if (current >= limit) return false;
    counters.set(key, current + 1);
    return true;
  }

  function distinctBoards() {
    return new Set(quotes.map((q) => q.board_key)).size;
  }

  return {
    async consumeWriteBudget(ipKey) {
      const bucket = typeof ipKey === "string" && ipKey ? ipKey.slice(0, 128) : "unknown";
      if (!bump("ip_day", bucket, MAX_WRITES_PER_IP_PER_DAY)) {
        throw new AppError(429, "RATE_LIMITED", "Too many writes from this client today.");
      }
      if (!bump("global_day", "global", MAX_WRITES_GLOBAL_PER_DAY)) {
        throw new AppError(429, "RATE_LIMITED", "The daily write limit has been reached.");
      }
      return { ok: true };
    },

    async health() {
      return { ok: true, pgVersion: "19.0-memory-test" };
    },

    async listBoard(boardKey) {
      return {
        quotes: quotes
          .filter((q) => q.board_key === boardKey)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 50)
          .map((q) => ({ ...q })),
        auditEvents: auditEvents
          .filter((e) => e.board_key === boardKey)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 100)
          .map((e) => ({ ...e })),
      };
    },

    async seedSandbox(boardKey) {
      const boardQuotes = quotes.filter((q) => q.board_key === boardKey);
      const pendingSamples = boardQuotes.filter((q) => q.is_sample && q.status === "pending").length;
      let seededCount = 0;
      if (pendingSamples < 3) {
        const needed = Math.min(3 - pendingSamples, Math.max(0, MAX_QUOTES_PER_BOARD - boardQuotes.length));
        for (let i = 0; i < needed; i++) {
          const sample = SAMPLE_QUOTES[i % SAMPLE_QUOTES.length];
          const now = new Date().toISOString();
          const quote = {
            id: crypto.randomUUID(),
            public_token: generatePublicToken(),
            board_key: boardKey,
            title: sample.title,
            client_label: sample.clientLabel,
            scope_summary: sample.scopeSummary,
            amount_label: sample.amountLabel,
            is_sample: true,
            status: "pending",
            version: 1,
            decision_note: "",
            decided_by: "",
            decided_at: null,
            created_at: now,
            updated_at: now,
          };
          if (
            quotes.filter((q) => q.board_key === boardKey).length >= MAX_QUOTES_PER_BOARD ||
            quotes.length >= MAX_QUOTES_GLOBAL
          ) {
            throw new AppError(429, "GLOBAL_LIMIT_REACHED", "The quote store reached its global limit.");
          }
          quotes.push(quote);
          auditEvents.push({
            id: crypto.randomUUID(),
            quote_id: quote.id,
            board_key: boardKey,
            event_type: "sandbox_seeded",
            actor_label: "Sandbox Loader",
            note: `Loaded Sample Quote (Example Data): ${sample.title}`,
            created_at: now,
          });
          seededCount++;
        }
      }
      const board = await this.listBoard(boardKey);
      return { seededCount, ...board };
    },

    async createQuote(boardKey, input) {
      const boardQuotes = quotes.filter((q) => q.board_key === boardKey);
      if (boardQuotes.length >= MAX_QUOTES_PER_BOARD) {
        throw new AppError(
          429,
          "BOARD_LIMIT_REACHED",
          `This board reached its limit of ${MAX_QUOTES_PER_BOARD} quotes.`
        );
      }
      if (quotes.length >= MAX_QUOTES_GLOBAL) {
        throw new AppError(429, "GLOBAL_LIMIT_REACHED", "The quote store reached its global limit.");
      }
      if (boardQuotes.length === 0 && distinctBoards() >= MAX_BOARDS_GLOBAL) {
        throw new AppError(429, "BOARD_CAP_REACHED", "The quote store reached its global board limit.");
      }
      const now = new Date().toISOString();
      const quote = {
        id: crypto.randomUUID(),
        public_token: generatePublicToken(),
        board_key: boardKey,
        title: input.title,
        client_label: input.clientLabel,
        scope_summary: input.scopeSummary,
        amount_label: input.amountLabel,
        is_sample: input.isSample === true,
        status: "pending",
        version: 1,
        decision_note: "",
        decided_by: "",
        decided_at: null,
        created_at: now,
        updated_at: now,
      };
      quotes.push(quote);
      const auditEvent = {
        id: crypto.randomUUID(),
        quote_id: quote.id,
        board_key: boardKey,
        event_type: "created",
        actor_label: "Ops Board",
        note: `Created quote for ${quote.client_label}`,
        created_at: now,
      };
      auditEvents.push(auditEvent);
      return { quote: { ...quote }, auditEvent: { ...auditEvent } };
    },

    async getQuoteByToken(publicToken) {
      const quote = quotes.find((q) => q.public_token === publicToken);
      if (!quote) return null;
      return {
        quote: { ...quote },
        auditEvents: auditEvents
          .filter((e) => e.quote_id === quote.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 50)
          .map((e) => ({ ...e })),
      };
    },

    async applyDecision(publicToken, { action, actorName, note, expectedVersion }) {
      const quote = quotes.find((q) => q.public_token === publicToken);
      if (!quote) return { kind: "not_found" };
      if (quote.status !== "pending") {
        return { kind: "conflict", currentStatus: quote.status, currentVersion: quote.version };
      }
      if (expectedVersion !== null && quote.version !== expectedVersion) {
        return { kind: "conflict", currentStatus: quote.status, currentVersion: quote.version };
      }
      const nextStatus = action === "approve" ? "approved" : "changes_requested";
      const now = new Date().toISOString();
      quote.status = nextStatus;
      quote.version += 1;
      quote.decision_note = note;
      quote.decided_by = actorName;
      quote.decided_at = now;
      quote.updated_at = now;
      const auditEvent = {
        id: crypto.randomUUID(),
        quote_id: quote.id,
        board_key: quote.board_key,
        event_type: nextStatus,
        actor_label: actorName,
        note: note || (nextStatus === "approved" ? "Quote approved by client." : "Changes requested."),
        created_at: now,
      };
      auditEvents.push(auditEvent);
      return { kind: "ok", quote: { ...quote }, auditEvent: { ...auditEvent } };
    },
  };
}
