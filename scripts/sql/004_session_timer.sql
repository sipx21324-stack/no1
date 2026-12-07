ALTER TABLE gamenet_sessions
  ADD COLUMN IF NOT EXISTS planned_end_at timestamptz;

ALTER TABLE gamenet_sessions
  ADD COLUMN IF NOT EXISTS opened_by_staff boolean NOT NULL DEFAULT false;
