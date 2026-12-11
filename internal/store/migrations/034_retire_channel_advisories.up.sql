-- Retire channel advisories and the old retention model (ARS-022 §2.1,
-- BR-044 AC6). Advisory rows, including the owner's "action taken" notes, and
-- the never-written retention signals are deleted; the upgrade notes give the
-- command that exports the notes before this runs. channel.total_retained was
-- a copy of the routed count and nothing reads it any more. retention_playlist
-- stays: the keeper-playlist migration carries its active designations over.
-- No down migration exists; rollback is the pre-migration backup.
DROP TABLE IF EXISTS advisory;
DROP TABLE IF EXISTS retention_signal;
DELETE FROM settings WHERE key IN (
  'advisory_low_usefulness_threshold',
  'advisory_high_duplicate_rate_threshold',
  'advisory_declining_yield_threshold');
ALTER TABLE channel DROP COLUMN total_retained;
