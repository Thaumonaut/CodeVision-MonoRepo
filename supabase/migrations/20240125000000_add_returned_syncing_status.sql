-- Migration: add 'returned' and 'syncing' to chronicle_status and prd_status enums
--
-- 'returned'  → a reviewer has sent the document back to the PM with comments.
--               Transition: review → returned → review (PM re-submits).
-- 'syncing'   → a transient state while a Google Docs export is in flight.
--               The export route captures preSyncStatus before setting 'syncing'
--               and always reverts to it on success or failure.
--
-- Note: 'approving_pending_export' is retained in the enum (Postgres cannot drop
-- enum values) but is dead code — no application code path sets it any longer.

ALTER TYPE chronicle_status ADD VALUE IF NOT EXISTS 'returned';
ALTER TYPE chronicle_status ADD VALUE IF NOT EXISTS 'syncing';

ALTER TYPE prd_status ADD VALUE IF NOT EXISTS 'returned';
ALTER TYPE prd_status ADD VALUE IF NOT EXISTS 'syncing';
