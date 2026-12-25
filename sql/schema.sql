-- Neon Postgres 19 Realtime schema for neon-realtime-quote-board
CREATE TABLE IF NOT EXISTS quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_token TEXT NOT NULL UNIQUE CHECK (char_length(public_token) BETWEEN 24 AND 96),
  board_key TEXT NOT NULL DEFAULT 'public-sandbox' CHECK (char_length(board_key) BETWEEN 1 AND 64),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  client_label TEXT NOT NULL CHECK (char_length(client_label) BETWEEN 1 AND 120),
  scope_summary TEXT NOT NULL CHECK (char_length(scope_summary) BETWEEN 1 AND 2000),
  amount_label TEXT NOT NULL CHECK (char_length(amount_label) BETWEEN 1 AND 48),
  is_sample BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'changes_requested')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  decision_note TEXT NOT NULL DEFAULT '' CHECK (char_length(decision_note) <= 1000),
  decided_by TEXT NOT NULL DEFAULT '' CHECK (char_length(decided_by) <= 120),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quotes_board_created
  ON quotes (board_key, created_at DESC);

CREATE TABLE IF NOT EXISTS quote_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id UUID NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  board_key TEXT NOT NULL DEFAULT 'public-sandbox' CHECK (char_length(board_key) BETWEEN 1 AND 64),
  event_type TEXT NOT NULL CHECK (event_type IN ('created', 'approved', 'changes_requested', 'sandbox_seeded')),
  actor_label TEXT NOT NULL CHECK (char_length(actor_label) BETWEEN 1 AND 120),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_board_created
  ON quote_audit_events (board_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_quote_created
  ON quote_audit_events (quote_id, created_at DESC);

-- Additive write-budget counters (NQB-03). Does not alter existing tables.
CREATE TABLE IF NOT EXISTS quote_rate_limits (
  scope TEXT NOT NULL CHECK (scope IN ('ip_day', 'global_day')),
  bucket TEXT NOT NULL CHECK (char_length(bucket) BETWEEN 1 AND 128),
  window_day DATE NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0 CHECK (hits >= 0),
  PRIMARY KEY (scope, bucket, window_day)
);
