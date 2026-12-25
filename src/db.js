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

export function resolveNeonSqlEndpoint(databaseUrl) {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL secret is not configured.");
  }
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "postgres:" && protocol !== "postgresql:" && protocol !== "https:") {
    throw new Error("DATABASE_URL must use postgres, postgresql, or https.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("DATABASE_URL must use port 443.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith(".neon.tech") || host === ".neon.tech") {
    throw new Error("DATABASE_URL hostname must be a Neon host ending in .neon.tech.");
  }
  return `https://${host}/sql`;
}

function limitError(code, message) {
  return new AppError(429, code, message);
}

function mapQuote(row) {
  if (!row) return null;
  return {
    id: row.id,
    public_token: row.public_token,
    board_key: row.board_key,
    title: row.title,
    client_label: row.client_label,
    scope_summary: row.scope_summary,
    amount_label: row.amount_label,
    is_sample: row.is_sample === true || row.is_sample === "t",
    status: row.status,
    version: Number(row.version),
    decision_note: row.decision_note || "",
    decided_by: row.decided_by || "",
    decided_at: row.decided_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapAudit(row) {
  return {
    id: row.id,
    quote_id: row.quote_id,
    board_key: row.board_key,
    event_type: row.event_type,
    actor_label: row.actor_label,
    note: row.note || "",
    created_at: row.created_at,
  };
}

export function createNeonHttpStore(databaseUrl) {
  const endpoint = resolveNeonSqlEndpoint(databaseUrl);

  async function query(sql, params = []) {
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Neon-Connection-String": databaseUrl,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql, params }),
    });
    if (res.status >= 300 && res.status < 400) {
      throw new AppError(502, "DB_ERROR", "Database operation failed.");
    }
    let data;
    try {
      data = await res.json();
    } catch {
      throw new AppError(500, "DB_ERROR", "Database operation failed.");
    }
    if (!res.ok || data.code) {
      throw new AppError(500, "DB_ERROR", "Database operation failed.");
    }
    return data.rows || [];
  }

  async function bumpCounter(scope, bucket, limit) {
    let rows;
    try {
      rows = await query(
        `INSERT INTO quote_rate_limits (scope, bucket, window_day, hits)
         VALUES ($1, $2, CURRENT_DATE, 1)
         ON CONFLICT (scope, bucket, window_day)
         DO UPDATE SET hits = quote_rate_limits.hits + 1
         WHERE quote_rate_limits.hits < $3
         RETURNING hits`,
        [scope, bucket, limit]
      );
    } catch (err) {
      if (err instanceof AppError && err.code === "DB_ERROR") {
        throw new AppError(503, "RATE_LIMIT_UNAVAILABLE", "Write limits are unavailable.");
      }
      throw err;
    }
    return Boolean(rows[0]);
  }

  return {
    async consumeWriteBudget(ipKey) {
      const bucket = typeof ipKey === "string" && ipKey ? ipKey.slice(0, 128) : "unknown";
      const ipOk = await bumpCounter("ip_day", bucket, MAX_WRITES_PER_IP_PER_DAY);
      if (!ipOk) {
        throw limitError("RATE_LIMITED", "Too many writes from this client today.");
      }
      const globalOk = await bumpCounter("global_day", "global", MAX_WRITES_GLOBAL_PER_DAY);
      if (!globalOk) {
        throw limitError("RATE_LIMITED", "The daily write limit has been reached.");
      }
      return { ok: true };
    },

    async health() {
      const rows = await query("SELECT current_setting('server_version') AS pg_version");
      return {
        ok: true,
        pgVersion: rows[0]?.pg_version || "19",
      };
    },

    async listBoard(boardKey) {
      const [quoteRows, auditRows] = await Promise.all([
        query(
          `SELECT id, public_token, board_key, title, client_label, scope_summary,
                  amount_label, is_sample, status, version, decision_note,
                  decided_by, decided_at, created_at, updated_at
             FROM quotes
            WHERE board_key = $1
            ORDER BY created_at DESC
            LIMIT 50`,
          [boardKey]
        ),
        query(
          `SELECT id, quote_id, board_key, event_type, actor_label, note, created_at
             FROM quote_audit_events
            WHERE board_key = $1
            ORDER BY created_at DESC
            LIMIT 100`,
          [boardKey]
        ),
      ]);
      return {
        quotes: quoteRows.map(mapQuote),
        auditEvents: auditRows.map(mapAudit),
      };
    },

    async seedSandbox(boardKey) {
      const existing = await query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE is_sample = TRUE AND status = 'pending')::int AS pending_samples
           FROM quotes
          WHERE board_key = $1`,
        [boardKey]
      );
      const total = Number(existing[0]?.total || 0);
      const pendingSamples = Number(existing[0]?.pending_samples || 0);

      let seededCount = 0;
      if (pendingSamples < 3) {
        const needed = Math.min(3 - pendingSamples, Math.max(0, MAX_QUOTES_PER_BOARD - total));
        for (let i = 0; i < needed; i++) {
          const sample = SAMPLE_QUOTES[i % SAMPLE_QUOTES.length];
          const token = generatePublicToken();
          const inserted = await query(
            `INSERT INTO quotes (
               public_token, board_key, title, client_label,
               scope_summary, amount_label, is_sample, status
             )
             SELECT $1, $2, $3, $4, $5, $6, TRUE, 'pending'
              WHERE (SELECT count(*) FROM quotes WHERE board_key = $2) < $7
                AND (SELECT count(*) FROM quotes) < $8
             RETURNING id`,
            [
              token,
              boardKey,
              sample.title,
              sample.clientLabel,
              sample.scopeSummary,
              sample.amountLabel,
              MAX_QUOTES_PER_BOARD,
              MAX_QUOTES_GLOBAL,
            ]
          );
          if (!inserted[0]?.id) {
            throw limitError("GLOBAL_LIMIT_REACHED", "The quote store reached its global limit.");
          }
          if (inserted[0]?.id) {
            await query(
              `INSERT INTO quote_audit_events (quote_id, board_key, event_type, actor_label, note)
               VALUES ($1, $2, 'sandbox_seeded', 'Sandbox Loader', $3)`,
              [inserted[0].id, boardKey, `Loaded Sample Quote (Example Data): ${sample.title}`]
            );
            seededCount++;
          }
        }
      }

      const board = await this.listBoard(boardKey);
      return { seededCount, ...board };
    },

    async createQuote(boardKey, input) {
      const token = generatePublicToken();
      const rows = await query(
        `INSERT INTO quotes (
           public_token, board_key, title, client_label,
           scope_summary, amount_label, is_sample, status
         )
         SELECT $1, $2, $3, $4, $5, $6, $7, 'pending'
          WHERE (SELECT count(*) FROM quotes WHERE board_key = $2) < $8
            AND (SELECT count(*) FROM quotes) < $9
            AND (
              EXISTS (SELECT 1 FROM quotes WHERE board_key = $2)
              OR (SELECT count(DISTINCT board_key) FROM quotes) < $10
            )
         RETURNING id, public_token, board_key, title, client_label, scope_summary,
                   amount_label, is_sample, status, version, decision_note,
                   decided_by, decided_at, created_at, updated_at`,
        [
          token,
          boardKey,
          input.title,
          input.clientLabel,
          input.scopeSummary,
          input.amountLabel,
          input.isSample === true,
          MAX_QUOTES_PER_BOARD,
          MAX_QUOTES_GLOBAL,
          MAX_BOARDS_GLOBAL,
        ]
      );
      if (!rows[0]) {
        const stats = await query(
          `SELECT
             (SELECT count(*)::int FROM quotes WHERE board_key = $1) AS board_total,
             (SELECT count(*)::int FROM quotes) AS global_total,
             (SELECT count(DISTINCT board_key)::int FROM quotes) AS board_count,
             EXISTS (SELECT 1 FROM quotes WHERE board_key = $1) AS board_exists`,
          [boardKey]
        );
        const boardTotal = Number(stats[0]?.board_total || 0);
        const globalTotal = Number(stats[0]?.global_total || 0);
        const boardCount = Number(stats[0]?.board_count || 0);
        const boardExists = stats[0]?.board_exists === true || stats[0]?.board_exists === "t";
        if (boardTotal >= MAX_QUOTES_PER_BOARD) {
          throw limitError(
            "BOARD_LIMIT_REACHED",
            "This board reached its limit of " + MAX_QUOTES_PER_BOARD + " quotes."
          );
        }
        if (globalTotal >= MAX_QUOTES_GLOBAL) {
          throw limitError("GLOBAL_LIMIT_REACHED", "The quote store reached its global limit.");
        }
        if (!boardExists && boardCount >= MAX_BOARDS_GLOBAL) {
          throw limitError("BOARD_CAP_REACHED", "The quote store reached its global board limit.");
        }
        throw limitError("GLOBAL_LIMIT_REACHED", "The quote store reached its global limit.");
      }
      const quote = mapQuote(rows[0]);
      const auditRows = await query(
        `INSERT INTO quote_audit_events (quote_id, board_key, event_type, actor_label, note)
         VALUES ($1, $2, 'created', 'Ops Board', $3)
         RETURNING id, quote_id, board_key, event_type, actor_label, note, created_at`,
        [quote.id, boardKey, `Created quote for ${quote.client_label}`]
      );
      return { quote, auditEvent: mapAudit(auditRows[0]) };
    },

    async getQuoteByToken(publicToken) {
      const rows = await query(
        `SELECT id, public_token, board_key, title, client_label, scope_summary,
                amount_label, is_sample, status, version, decision_note,
                decided_by, decided_at, created_at, updated_at
           FROM quotes
          WHERE public_token = $1
          LIMIT 1`,
        [publicToken]
      );
      if (!rows[0]) return null;
      const quote = mapQuote(rows[0]);
      const auditRows = await query(
        `SELECT id, quote_id, board_key, event_type, actor_label, note, created_at
           FROM quote_audit_events
          WHERE quote_id = $1
          ORDER BY created_at DESC
          LIMIT 50`,
        [quote.id]
      );
      return { quote, auditEvents: auditRows.map(mapAudit) };
    },

    async applyDecision(publicToken, { action, actorName, note, expectedVersion }) {
      const nextStatus = action === "approve" ? "approved" : "changes_requested";
      const rows = await query(
        `UPDATE quotes
            SET status = $1,
                version = version + 1,
                decision_note = $2,
                decided_by = $3,
                decided_at = now(),
                updated_at = now()
          WHERE public_token = $4
            AND status = 'pending'
            AND ($5::int IS NULL OR version = $5::int)
          RETURNING id, public_token, board_key, title, client_label, scope_summary,
                    amount_label, is_sample, status, version, decision_note,
                    decided_by, decided_at, created_at, updated_at`,
        [nextStatus, note, actorName, publicToken, expectedVersion]
      );

      if (!rows[0]) {
        const existing = await query(
          "SELECT status, version FROM quotes WHERE public_token = $1 LIMIT 1",
          [publicToken]
        );
        if (!existing[0]) {
          return { kind: "not_found" };
        }
        return {
          kind: "conflict",
          currentStatus: existing[0].status,
          currentVersion: Number(existing[0].version),
        };
      }

      const quote = mapQuote(rows[0]);
      const auditNote =
        note || (nextStatus === "approved" ? "Quote approved by client." : "Changes requested.");
      const auditRows = await query(
        `INSERT INTO quote_audit_events (quote_id, board_key, event_type, actor_label, note)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, quote_id, board_key, event_type, actor_label, note, created_at`,
        [quote.id, quote.board_key, nextStatus, actorName, auditNote]
      );
      return { kind: "ok", quote, auditEvent: mapAudit(auditRows[0]) };
    },
  };
}
