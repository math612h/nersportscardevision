ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS am_race_date timestamptz;
ALTER TABLE public.leagues ADD COLUMN IF NOT EXISTS server_setup jsonb;
COMMENT ON COLUMN public.divisions.am_race_date IS 'Race start for server 2 (the "am" lobby). NULL = same as race_date.';
COMMENT ON COLUMN public.leagues.server_setup IS 'Season server config: {server1_name, server2_name, server2_classes: ["CLASS|Category"]}.';