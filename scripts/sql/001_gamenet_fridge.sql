CREATE TABLE IF NOT EXISTS gamenet_accounts (
  id serial PRIMARY KEY,
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text,
  customer_id integer REFERENCES customers(id) ON DELETE SET NULL,
  credit_balance bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gamenet_stations (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name_fa text NOT NULL,
  agent_token_hash text NOT NULL,
  lock_state text NOT NULL DEFAULT 'locked',
  rate_per_minute bigint NOT NULL DEFAULT 1500,
  last_heartbeat_at timestamptz,
  last_ip text,
  current_session_id integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gamenet_sessions (
  id serial PRIMARY KEY,
  station_id integer NOT NULL REFERENCES gamenet_stations(id),
  account_id integer NOT NULL REFERENCES gamenet_accounts(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  rate_per_minute bigint NOT NULL,
  charged_amount bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  end_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gamenet_charges (
  id serial PRIMARY KEY,
  session_id integer NOT NULL REFERENCES gamenet_sessions(id) ON DELETE CASCADE,
  account_id integer NOT NULL REFERENCES gamenet_accounts(id),
  amount bigint NOT NULL,
  balance_after bigint NOT NULL,
  charged_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fridge_events (
  id serial PRIMARY KEY,
  occurred_at timestamptz NOT NULL,
  camera_code text NOT NULL,
  item_label text NOT NULL,
  direction text NOT NULL DEFAULT 'out',
  confidence real,
  snapshot_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fridge_events_direction_out CHECK (direction = 'out')
);

CREATE INDEX IF NOT EXISTS gamenet_sessions_station_idx ON gamenet_sessions (station_id);
CREATE INDEX IF NOT EXISTS gamenet_sessions_account_idx ON gamenet_sessions (account_id);
CREATE INDEX IF NOT EXISTS fridge_events_time_idx ON fridge_events (occurred_at);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'gamenet_stations_session_fk'
  ) THEN
    ALTER TABLE gamenet_stations
      ADD CONSTRAINT gamenet_stations_session_fk
      FOREIGN KEY (current_session_id) REFERENCES gamenet_sessions(id) ON DELETE SET NULL;
  END IF;
END $$;
