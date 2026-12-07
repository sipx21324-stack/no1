ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_hostname text;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_os text;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS local_ips text;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS link_mode text;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS launcher_version text;
