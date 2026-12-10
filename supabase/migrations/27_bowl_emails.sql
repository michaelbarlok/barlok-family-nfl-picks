-- Bowl Pick'em: the admin's email to players (Admin › Email).
--
-- bowl_email_template — the email itself (subject, message, greeting on or
--   off), kept after it's sent so the same email can go to people added
--   later, from any device. One row.
-- bowl_email_sends — who got it, and when: one row per person per send, so
--   the page can show "Sent Dec 10" next to each name and pick out everyone
--   who hasn't had it yet.
--
-- Bowl tables only. Read and written only by the server (service role) — no
-- client policies.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS bowl_email_template (
  id TEXT PRIMARY KEY DEFAULT 'main',
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  greet BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bowl_email_sends (
  id BIGSERIAL PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES bowl_players(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  subject TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bowl_email_sends_player ON bowl_email_sends (player_id, sent_at DESC);

ALTER TABLE bowl_email_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE bowl_email_sends ENABLE ROW LEVEL SECURITY;
