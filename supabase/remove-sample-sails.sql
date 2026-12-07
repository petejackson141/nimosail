-- remove-sample-sails.sql  (made by Claude, 05.12.2026)
-- Removes the demo boats, crew and sails added by sample-sails-for-videos.sql.
-- Soft delete (deleted_at), the same way the app deletes, so the demo phone
-- also drops them on its next sync instead of pushing them back up.
-- Only rows whose id starts with "demo-" are touched.
update public.trips set data = '{}'::jsonb, deleted_at = now(), updated_at = now() where id like 'demo-sail-%';
update public.boats set deleted_at = now(), updated_at = now() where id like 'demo-boat-%';
update public.crew  set deleted_at = now(), updated_at = now() where id like 'demo-crew-%';
