import {
  AppError,
  MAX_QUOTES_PER_BOARD,
  SAMPLE_QUOTES,
  generatePublicToken,
} from "./validation.js";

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
  if (!databaseUrl) {
    throw new Error("DATABASE_URL secret is not configured.");
  }
  const parsed = new URL(databaseUrl);
  const endpoint = `https://${parsed.hostname}/sql`;

  async function query(sql, params = []) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Neon-Connection-String": databaseUrl,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql, params }),
    });
    const data = await res.json();
    if (!res.ok || data.code) {
      throw new AppError(500, "DB_ERROR", "Database operation failed.");
    }
    return data.rows || [];
  }

  return {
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
             ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, 'pending')
             RETURNING id`,
            [
              token,
              boardKey,
              sample.title,
              sample.clientLabel,
              sample.scopeSummary,
              sample.amountLabel,
            ]
          );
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
      const countRows = await query(
        "SELECT count(*)::int AS total FROM quotes WHERE board_key = $1",
        [boardKey]
      );
      if (Number(countRows[0]?.total || 0) >= MAX_QUOTES_PER_BOARD) {
        throw new AppError(
          429,
          "BOARD_LIMIT_REACHED",
          `This board reached its limit of ${MAX_QUOTES_PER_BOARD} quotes.`
        );
      }

      const token = generatePublicToken();
      const rows = await query(
        `INSERT INTO quotes (
           public_token, board_key, title, client_label,
           scope_summary, amount_label, is_sample, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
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
          input.isSample,
        ]
      );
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
