ALTER TABLE gamenet_stations
  ADD COLUMN IF NOT EXISTS station_type text NOT NULL DEFAULT 'pc';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'gamenet_stations_type_chk'
  ) THEN
    ALTER TABLE gamenet_stations
      ADD CONSTRAINT gamenet_stations_type_chk
      CHECK (station_type IN ('pc', 'ps5', 'vr'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS gamenet_game_categories (
  id serial PRIMARY KEY,
  station_type text NOT NULL CHECK (station_type IN ('pc', 'ps5', 'vr')),
  name_fa text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (station_type, name_fa)
);

CREATE TABLE IF NOT EXISTS gamenet_games (
  id serial PRIMARY KEY,
  category_id integer NOT NULL REFERENCES gamenet_game_categories(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category_id, slug)
);

INSERT INTO gamenet_game_categories (station_type, name_fa, sort_order)
VALUES ('pc', 'تیراندازی', 1)
ON CONFLICT (station_type, name_fa) DO NOTHING;

INSERT INTO gamenet_games (category_id, name, slug, sort_order)
SELECT id, 'Counter-Strike 2', 'cs2', 1
FROM gamenet_game_categories
WHERE station_type = 'pc' AND name_fa = 'تیراندازی'
ON CONFLICT (category_id, slug) DO NOTHING;

UPDATE gamenet_stations SET station_type = 'pc' WHERE code = 'pc-01';
