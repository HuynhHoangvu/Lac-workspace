-- +goose Up
-- Internal mail, logistics and webinar are gone (2026-12-21): mail repeated chat and
-- announcements, the other two were outside an office suite.
DROP TABLE IF EXISTS email_messages, email_threads CASCADE;
DROP TABLE IF EXISTS logistics_incidents, logistics_events, logistics_shipments, logistics_vehicles,
    logistics_hubs, logistics_counters CASCADE;
DROP TABLE IF EXISTS webinar_polls, webinar_qa, webinar_registrations, webinars CASCADE;
UPDATE tenant_settings SET products = products - 'email' - 'logistics' - 'webinar';

-- +goose Down
-- The tables are not recreated: restore from a backup taken before this migration.
SELECT 1;
