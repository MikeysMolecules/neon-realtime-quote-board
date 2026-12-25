import { createRealtime, rawSql } from "@neon/realtime/server";

const OPS_QUOTES_SQL = `
  SELECT id, public_token, board_key, title, client_label, scope_summary,
         amount_label, is_sample, status, version, decision_note,
         decided_by, decided_at, created_at, updated_at
    FROM quotes
   WHERE board_key = $1
   ORDER BY created_at DESC
   LIMIT 50
`;

const OPS_AUDIT_SQL = `
  SELECT id, quote_id, board_key, event_type, actor_label, note, created_at
    FROM quote_audit_events
   WHERE board_key = $1
   ORDER BY created_at DESC
   LIMIT 100
`;

const SANDBOX_OPS_QUOTES_SQL = `
  SELECT id, board_key, title, client_label, scope_summary,
         amount_label, is_sample, status, version, decision_note,
         decided_by, decided_at, created_at, updated_at
    FROM quotes
   WHERE board_key = $1
     AND is_sample = TRUE
   ORDER BY created_at DESC
   LIMIT 50
`;

const SANDBOX_OPS_AUDIT_SQL = `
  SELECT e.id, e.quote_id, e.board_key, e.event_type, e.actor_label, e.note, e.created_at
    FROM quote_audit_events e
   WHERE e.board_key = $1
     AND EXISTS (
       SELECT 1 FROM quotes q
        WHERE q.id = e.quote_id
          AND q.is_sample = TRUE
     )
   ORDER BY e.created_at DESC
   LIMIT 100
`;

const SINGLE_QUOTE_SQL = `
  SELECT id, public_token, board_key, title, client_label, scope_summary,
         amount_label, is_sample, status, version, decision_note,
         decided_by, decided_at, created_at, updated_at
    FROM quotes
   WHERE public_token = $1
   LIMIT 1
`;

const SINGLE_AUDIT_SQL = `
  SELECT id, quote_id, board_key, event_type, actor_label, note, created_at
    FROM quote_audit_events
   WHERE quote_id = $1
   ORDER BY created_at DESC
   LIMIT 50
`;

export function createNeonRealtimeSealer({ realtimeUrl, realtimeSecret, dbName = "neondb" }) {
  if (!realtimeUrl || !realtimeSecret) {
    return null;
  }
  const realtime = createRealtime({
    secret: realtimeSecret,
    db: dbName,
  });

  return {
    async sealOps(boardKey) {
      const [quotesQuery, auditQuery] = await Promise.all([
        realtime.query(rawSql(OPS_QUOTES_SQL, [boardKey])).seal(),
        realtime.query(rawSql(OPS_AUDIT_SQL, [boardKey])).seal(),
      ]);
      return { realtimeUrl, quotesQuery, auditQuery };
    },

    async sealOpsSandbox(boardKey) {
      const [quotesQuery, auditQuery] = await Promise.all([
        realtime.query(rawSql(SANDBOX_OPS_QUOTES_SQL, [boardKey])).seal(),
        realtime.query(rawSql(SANDBOX_OPS_AUDIT_SQL, [boardKey])).seal(),
      ]);
      return { realtimeUrl, quotesQuery, auditQuery };
    },

    async sealClientQuote(publicToken, quoteId) {
      const [quoteQuery, auditQuery] = await Promise.all([
        realtime.query(rawSql(SINGLE_QUOTE_SQL, [publicToken])).seal(),
        realtime.query(rawSql(SINGLE_AUDIT_SQL, [quoteId])).seal(),
      ]);
      return { realtimeUrl, quoteQuery, auditQuery };
    },
  };
}
