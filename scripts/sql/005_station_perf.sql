ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_perf_json text;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_network_ms integer;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_gpu_util integer;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_gpu_temp_c integer;
ALTER TABLE gamenet_stations ADD COLUMN IF NOT EXISTS last_perf_engine text;
