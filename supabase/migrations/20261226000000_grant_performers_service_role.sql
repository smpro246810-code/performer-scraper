-- The scraper runs server-side using a Supabase secret/service-role key.
-- It reads existing performer rows, inserts new rows, and updates matched rows.
grant usage on schema public to service_role;
grant select, insert, update on table public."Performers" to service_role;
grant select on table public."Custom Options" to service_role;
