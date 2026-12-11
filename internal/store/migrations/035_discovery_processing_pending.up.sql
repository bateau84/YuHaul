-- Discovery resilience (ADR-042, ARS-024 §10).
--
-- 1. deferred_item gains the reason discovery_processing_pending: a video a
--    production run discovered and saved but could not process is handed to
--    the Deferred queue for the next run. SQLite cannot alter a CHECK, so the
--    table is rebuilt from its integrated DDL (026 + 027 closed_reason). Every
--    row, ID and timestamp and the AUTOINCREMENT high-water mark are kept,
--    and every index is recreated. No table references deferred_item and it
--    has no triggers. There is no down step: take a backup before the first
--    deploy, as for 030.
-- 2. channel.last_completed_scan_run_id: the latest run that completed the
--    channel's uploads scan (ARS-024 §5.5). A resumed execution of that run
--    does not list the channel again. Additive; existing rows read NULL.
CREATE TABLE deferred_item_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL REFERENCES video(id) ON DELETE CASCADE,
    run_id INTEGER NOT NULL REFERENCES run(id) ON DELETE CASCADE,
    deferral_reason TEXT NOT NULL CHECK(deferral_reason IN ('quota_exhausted', 'api_rate_limited', 'authorization_pending', 'stopped_by_user', 'discarded_by_user', 'requeued_by_user', 'discovery_processing_pending')),
    retry_after TIMESTAMP,
    retry_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('pending', 'retrying', 'completed', 'discarded')),
    created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    retry_run_id INTEGER REFERENCES run(id) ON DELETE SET NULL,
    closed_reason TEXT CHECK (closed_reason IS NULL OR closed_reason = 'final_outcome')
);
INSERT INTO deferred_item_new (id, video_id, run_id, deferral_reason, retry_after, retry_count, status, created_at, retry_run_id, closed_reason)
SELECT id, video_id, run_id, deferral_reason, retry_after, retry_count, status, created_at, retry_run_id, closed_reason FROM deferred_item;
-- Keep the AUTOINCREMENT high-water mark, which may exceed max(id).
DELETE FROM sqlite_sequence WHERE name = 'deferred_item_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'deferred_item_new', seq FROM sqlite_sequence WHERE name = 'deferred_item';
DROP TABLE deferred_item;
ALTER TABLE deferred_item_new RENAME TO deferred_item;
CREATE INDEX idx_deferred_item_status ON deferred_item(status);
CREATE INDEX deferred_item_retry_owner ON deferred_item(retry_run_id, status, video_id);
CREATE INDEX deferred_item_video_status ON deferred_item(video_id, status);

ALTER TABLE channel ADD COLUMN last_completed_scan_run_id INTEGER NULL REFERENCES run(id) ON DELETE SET NULL;
