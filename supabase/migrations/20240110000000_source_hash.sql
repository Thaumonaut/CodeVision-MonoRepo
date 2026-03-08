-- Add source_hash column to artifact tables for offline sync conflict detection.
-- source_hash stores the SHA-256 of the last successfully synced content so that
-- SyncService can detect divergence between local and remote copies.

ALTER TABLE chronicles ADD COLUMN IF NOT EXISTS source_hash text;
ALTER TABLE prds ADD COLUMN IF NOT EXISTS source_hash text;
ALTER TABLE erds ADD COLUMN IF NOT EXISTS source_hash text;
ALTER TABLE specs ADD COLUMN IF NOT EXISTS source_hash text;
