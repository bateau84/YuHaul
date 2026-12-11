---
type: guide
title: Upgrade Notes
description: Operator steps for releases that change the YuHaul database, including backups and rollback.
tags: [operations, upgrade, rollback, migration, release-notes]
timestamp: 2026-12-11T00:00:00Z
---

YuHaul upgrades its SQLite database automatically when a new image starts. Some upgrades cannot be undone by starting the older image again. This page lists those upgrades and what to do.

## Which section applies

Find the release you are deploying. Each section says which database version it must start from, how to back up, what to check after starting, and how to roll back.

| Release (tag on commit) | Database version after it starts | Section |
|---|---|---|
| `v1.0.0` (`019db14`) | 15 | none: this page records no upgrade path from version 15 |
| `debad57` (untagged build from a non-`main` branch, not an ancestor of `v1.1.0`) | 29 | none: the production build that the version 30 rehearsal upgraded from and rolled back to |
| `v1.1.0` (`eed90f1`) | 30 | [Database version 30](#database-version-30-failed-channel-scans) |
| `v1.2.0` (`d1eba51`) to `v1.2.3` (`487eb7e`) | 31 | [Database version 31](#database-version-31-exact-retry-claims) |
| `v1.3.0` (`41a1423`) | 32 | [Database version 32](#database-version-32-run-dispatch-stop-and-re-queue-of-stranded-videos-v130) |
| `v1.4.0` (`7fee2be`), `v1.4.1` (`d69dfc5`) and `v1.4.2` (`1837f84`) | 32 (no migration) | [Initial upload lookback](#initial-upload-lookback-no-database-change-v140) |
| `v1.5.0` (`197c300`, Depot Board redesign) and `v1.5.1` (`308cee7`) | 32 (no migration) | none: these releases add no migration |
| `v1.5.2` (`e8b84be`, saved playlist list) to `v1.7.2` (`736d934`) | 33 | [Database version 33](#database-version-33-saved-playlist-list-v152) |
| `v1.8.0` (`ff9f049`, channel figures without advisories, PR #25) | 34 | [Database version 34](#database-version-34-channel-advisories-retired-v180) |
| `v1.8.1` (`7e49e1e`, discovery survives temporary YouTube faults, PR #26) and `v1.8.2` (`e094b89`, no migration) | 35 | [Database version 35](#database-version-35-discovery-keeps-what-it-found-v181) |
| `v1.9.0` (`4e5c07a`), `v1.9.1` (`81bdf27`), `v1.10.0` (`64793c4`) and `v1.11.0` (`6e93207`) | 35 (no migration) | none: these releases add no migration |
| `v1.12.0` (`c86de9e`, schedule time zone, PR #35) | 35 (no migration) | [Schedule time zone](#schedule-time-zone-no-database-change-v1120) |

The release-to-version mapping was read from the migration files in each tag on 2026-12-09, and for `v1.5.0` to `v1.12.0` on 2026-12-11. Upgrade one database version at a time: the direct 030 to 032 path is not supported (see version 32).

**Where these notes come from.** Migration `030` shipped in PR #4 (`2930a2d`; on `main` as `eed90f1`). Release check `6d65f7ef` proved the version 30 steps on real binaries, upgrading over a `debad57` (version 29) database and rolling back to `debad57`. Migration `031` shipped in PR #5; release check `df803f9f` passed for it. The version 32 section was written for the re-queue release candidate on 2026-11-24; that release shipped as `v1.3.0` (tag on `41a1423`, GitHub release published 2026-11-24). A bounded rehearsal of its upgrade and rollback on real binaries and synthetic data passed, and an operator reported a clean version 31 production database; that section states what each of those does and does not show. The initial upload lookback section was written for its release candidate on 2026-12-01; it shipped as `v1.4.0` (tag on `7fee2be`). No production backup, deployment or release approval is recorded on this page.

## Before any upgrade

1. Stop YuHaul, so no run is writing.
2. Copy the database file (and any `-wal` and `-shm` files next to it) to a safe place. Label the copy with the image version it belongs to.
3. Deploy the new image.

## Database version 30: failed channel scans

**What changes.** Migration `030` adds the record of channel scans that failed (for example when YouTube reports that a channel's uploads playlist was not found). It also adds the run's channel-scan outcome. Errors then shows a read-only **Channel scan errors** section, and Run Detail shows which channels could not be scanned.

**Deploy only onto a version 29 database.** The supported starting point is the production database written by `debad57` (version 29). **Do not deploy onto a database that has already reached version 30 from an interim or candidate build** (any test build of `030` before PR #4's final commits). Such a database counts `030` as applied and is never upgraded again, so it can lack parts of `030`, such as the run's scan-outcome column. If a database reached version 30 that way, restore its version 29 copy first, or start from a fresh database.

**Upgrade steps.**

1. Stop YuHaul, so no run is writing.
2. Copy `yuhaul.db` together with its `yuhaul.db-wal` and `yuhaul.db-shm` files, if present, to a safe place. The default location is `/data/yuhaul.db` (`YUHAUL_DB_PATH`). Copy all three files from the same stopped state. Label the copy `debad57 / version 29`.
3. Deploy the new image.
4. Check the startup log for `title search index ready`, and check that the database is at version 30 and not dirty. For example, with YuHaul stopped or on the copy: `sqlite3 /data/yuhaul.db "SELECT version, dirty FROM schema_migrations;"` should print `30|0`.

**Rollback.** After `030` has been applied, **an image built before `030` fails at startup** (`debad57` exits with `no migration found for version 30`), because it does not know database version 30. The database stays at version 30 and is not damaged. Rolling back the image alone does not work. To roll back:

1. Stop YuHaul.
2. Restore the copy from step 2: put back `yuhaul.db` and its `-wal` and `-shm` files exactly as copied, removing any newer `-wal` and `-shm` files.
3. Start `debad57`. It starts again on the restored version 29 database.

Anything recorded after that copy was taken, including runs, decisions, playlist actions and channel scan errors, is not in the restored database. Do not edit the migration table by hand to make an older image start.

Technical contract: [Discovery ARS-010](../architecture/spec/ars-010-durable-source-failure-record.md#release-notes).

## Database version 31: exact retry claims

**What changes.** Migration `031` adds one column, `run_video_outcome.retry_claim_provenance`, which stores the exact queue rows a retry run claimed for a video. It also clears, once, the old empty values that earlier versions stored for a missing video description or channel name (`''`) and a missing duration (`0`); they become empty (`NULL`) and are fetched again when a rule needs them. Nothing else in the database changes.

**Deploy only onto a version 30 database** written by `967df28` (`eed90f1` on `main`) or an equivalent build. Do not run an older YuHaul against a version 31 database afterwards: it is not a safe writer for it.

**Before deploying.**

1. Stop YuHaul **at a moment when no run is in progress**. A run that is unfinished when YuHaul stops is resumed or settled by the new version, so start from a quiet moment if you can.
2. Re-run the legacy-cohort check below against the stopped database (or a copy) and confirm that **every `[BLOCKS]` line prints `0`**. A non-zero line means unfinished work that an older version claimed for a retry; version 31 treats such work as unverifiable and will not dispatch or hand it off. Do not deploy until you understand the count.
3. Back up the database: copy `yuhaul.db` together with its `yuhaul.db-wal` and `yuhaul.db-shm` files, if present, from the same stopped state. The default location is `/data/yuhaul.db` (`YUHAUL_DB_PATH`). Label the copy `967df28 / version 30`.

The legacy-cohort check is one read-only `sqlite3` command. It is the exact command that was run on the production database before and after `967df28` was deployed, and every `[BLOCKS]` count was 0 both times (Loom records `997bc861` and `61ae9f35`). Run it as one invocation: it is a single statement, so it reads one consistent snapshot, and `-readonly` stops it from writing anything. Its output is `label | count` lines only, with no titles, video IDs or run IDs. The first two lines (`schema.migration_version`, `schema.migration_dirty`) confirm the database is at version 29 or 30 and not dirty. It does not use the new column, so it works on a database that has not been migrated yet.

The database path in the command is the production path of the system it was run on. Replace it with yours (the default is `/data/yuhaul.db`, from `YUHAUL_DB_PATH`), and run it with YuHaul stopped or on the copy from step 3.

```sh
sqlite3 -readonly -batch /data/disk2/opt/yuhaul/yuhaul.db <<'SQL'
.headers off
.mode list
.separator " | "
WITH
rc AS (
  SELECT id, status,
    (run_type IN ('manual','scheduled') AND status IN ('running','interrupted')) AS unfinished,
    (run_type IN ('manual','scheduled') AND status IN ('running','interrupted') AND stop_requested_at IS NOT NULL) AS marked,
    (run_type = 'manual' AND status = 'interrupted' AND interrupt_cause = 'time_limit' AND initiated_by = 'run_now') AS discard_shape
  FROM run
),
q AS (
  SELECT 'deferred' AS kind, video_id, retry_run_id AS owner,
         CASE status WHEN 'retrying' THEN 'claimed' ELSE 'waiting' END AS st
    FROM deferred_item WHERE status IN ('pending','retrying')
  UNION ALL
  SELECT 'error', video_id, retry_run_id,
         CASE status WHEN 'retrying' THEN 'claimed' ELSE 'waiting' END
    FROM error_entry WHERE status IN ('active','retrying')
),
qc AS (
  SELECT q.kind, q.st, q.video_id, q.owner,
    (COALESCE(v.final_outcome,'') IN ('accepted','rejected','excluded','unavailable_on_youtube')) AS on_final,
    (q.owner IS NULL) AS o_none,
    COALESCE(r.unfinished,0) AS o_unfin,
    COALESCE(r.marked,0) AS o_marked,
    COALESCE(r.discard_shape,0) AS o_disc,
    (q.owner IS NOT NULL AND r.id IS NOT NULL AND r.unfinished = 0) AS o_term,
    (q.owner IS NOT NULL AND r.id IS NULL) AS o_missing,
    EXISTS (SELECT 1 FROM run_video_outcome o WHERE o.run_id = q.owner AND o.video_id = q.video_id) AS has_member
  FROM q
  LEFT JOIN video v ON v.id = q.video_id
  LEFT JOIN rc r ON r.id = q.owner
),
m AS (
  SELECT o.run_id, rc.marked, rc.discard_shape,
    (COALESCE(v.final_outcome,'') IN ('accepted','rejected','excluded','unavailable_on_youtube')
       OR v.processing_state = 'completed'
       OR COALESCE(o.final_outcome,'') IN ('accepted','rejected','excluded','deferred','failed','unavailable_on_youtube')) AS finished,
    (v.discovered_in_run_id = o.run_id
       OR EXISTS (SELECT 1 FROM route_decision d WHERE d.video_id = o.video_id AND d.run_id = o.run_id)) AS native_ev,
    (EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = o.video_id AND d.retry_run_id = o.run_id)
       OR EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = o.video_id AND e.retry_run_id = o.run_id)) AS owner_row
  FROM run_video_outcome o
  JOIN rc ON rc.id = o.run_id AND rc.unfinished
  JOIN video v ON v.id = o.video_id
),
mu AS (SELECT * FROM m WHERE NOT finished)
SELECT 'schema.migration_version' AS label, COALESCE((SELECT version FROM schema_migrations LIMIT 1), -1) AS n
UNION ALL SELECT 'schema.migration_dirty', COALESCE((SELECT dirty FROM schema_migrations LIMIT 1), -1)
UNION ALL SELECT 'A.open_queue_rows.total', COUNT(*) FROM qc
UNION ALL SELECT 'A.open_queue_rows.on_final_video (cleanup, not cohort)', COALESCE(SUM(on_final),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_unfinished_run.total [BLOCKS]', COALESCE(SUM(st='claimed' AND NOT on_final AND o_unfin),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_unfinished_run.deferred', COALESCE(SUM(st='claimed' AND NOT on_final AND o_unfin AND kind='deferred'),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_unfinished_run.error', COALESCE(SUM(st='claimed' AND NOT on_final AND o_unfin AND kind='error'),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_marked_stop_run [BLOCKS]', COALESCE(SUM(st='claimed' AND NOT on_final AND o_marked),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_discard_shaped_run [BLOCKS]', COALESCE(SUM(st='claimed' AND NOT on_final AND o_disc),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_unfinished_run.without_membership', COALESCE(SUM(st='claimed' AND NOT on_final AND o_unfin AND NOT has_member),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_terminal_run (anomaly)', COALESCE(SUM(st='claimed' AND NOT on_final AND o_term),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_none (anomaly)', COALESCE(SUM(st='claimed' AND NOT on_final AND o_none),0) FROM qc
UNION ALL SELECT 'A.claimed.owner_missing_run (anomaly)', COALESCE(SUM(st='claimed' AND NOT on_final AND o_missing),0) FROM qc
UNION ALL SELECT 'A.waiting.owner_none (ordinary queue)', COALESCE(SUM(st='waiting' AND NOT on_final AND o_none),0) FROM qc
UNION ALL SELECT 'A.waiting.owner_terminal_run (released marker)', COALESCE(SUM(st='waiting' AND NOT on_final AND o_term),0) FROM qc
UNION ALL SELECT 'A.waiting.owner_unfinished_run (see B)', COALESCE(SUM(st='waiting' AND NOT on_final AND o_unfin),0) FROM qc
UNION ALL SELECT 'B.unfinished_runs.memberships.total', COUNT(*) FROM m
UNION ALL SELECT 'B.unfinished_runs.memberships.finished_member (history)', COALESCE(SUM(finished),0) FROM m
UNION ALL SELECT 'B.unfinished_runs.memberships.unfinished_member', COUNT(*) FROM mu
UNION ALL SELECT 'B.unfinished_member.native_proven (no owner row)', COALESCE(SUM(native_ev AND NOT owner_row),0) FROM mu
UNION ALL SELECT 'B.unfinished_member.AMBIGUOUS.total [BLOCKS]', COALESCE(SUM(NOT (native_ev AND NOT owner_row)),0) FROM mu
UNION ALL SELECT 'B.unfinished_member.AMBIGUOUS.owner_row_no_native', COALESCE(SUM(owner_row AND NOT native_ev),0) FROM mu
UNION ALL SELECT 'B.unfinished_member.AMBIGUOUS.owner_row_and_native', COALESCE(SUM(owner_row AND native_ev),0) FROM mu
UNION ALL SELECT 'B.unfinished_member.AMBIGUOUS.no_owner_no_native', COALESCE(SUM(NOT owner_row AND NOT native_ev),0) FROM mu
UNION ALL SELECT 'B.unfinished_member.AMBIGUOUS.in_marked_stop_run [BLOCKS]', COALESCE(SUM(marked AND NOT (native_ev AND NOT owner_row)),0) FROM mu
UNION ALL SELECT 'B.unfinished_member.AMBIGUOUS.in_discard_shaped_run [BLOCKS]', COALESCE(SUM(discard_shape AND NOT (native_ev AND NOT owner_row)),0) FROM mu
UNION ALL SELECT 'C.runs.production_unfinished', COALESCE(SUM(unfinished),0) FROM rc
UNION ALL SELECT 'C.runs.marked_stop', COALESCE(SUM(marked),0) FROM rc
UNION ALL SELECT 'C.runs.discard_shaped', COALESCE(SUM(discard_shape AND unfinished),0) FROM rc
UNION ALL SELECT 'C.runs.marked_stop_holding_claimed_rows [BLOCKS]', COUNT(DISTINCT CASE WHEN st='claimed' AND NOT on_final AND o_marked THEN owner END) FROM qc
UNION ALL SELECT 'C.runs.discard_shaped_holding_claimed_rows [BLOCKS]', COUNT(DISTINCT CASE WHEN st='claimed' AND NOT on_final AND o_disc THEN owner END) FROM qc
UNION ALL SELECT 'C.runs.marked_stop_with_ambiguous_members [BLOCKS]', COUNT(DISTINCT CASE WHEN marked AND NOT (native_ev AND NOT owner_row) THEN run_id END) FROM mu
UNION ALL SELECT 'C.runs.discard_shaped_with_ambiguous_members [BLOCKS]', COUNT(DISTINCT CASE WHEN discard_shape AND NOT (native_ev AND NOT owner_row) THEN run_id END) FROM mu
UNION ALL SELECT 'D.history.queue_rows_closed_with_owner', (SELECT COUNT(*) FROM deferred_item WHERE status IN ('completed','discarded') AND retry_run_id IS NOT NULL) + (SELECT COUNT(*) FROM error_entry WHERE status IN ('dismissed','resolved') AND retry_run_id IS NOT NULL)
UNION ALL SELECT 'D.history.queue_rows_closed_total', (SELECT COUNT(*) FROM deferred_item WHERE status IN ('completed','discarded')) + (SELECT COUNT(*) FROM error_entry WHERE status IN ('dismissed','resolved'))
UNION ALL SELECT 'D.history.memberships_of_ended_or_nonproduction_runs', (SELECT COUNT(*) FROM run_video_outcome o JOIN rc ON rc.id = o.run_id WHERE NOT rc.unfinished)
UNION ALL SELECT 'D.memberships.all', (SELECT COUNT(*) FROM run_video_outcome);
SQL
```

Every line labelled `[BLOCKS]` must print `0`. A non-zero `[BLOCKS]` line is unfinished retry work that an older version claimed and that version 31 would leave without a stored claim: it would not be dispatched, handed off or settled, so do not deploy until you understand the count. Lines without `[BLOCKS]` are for context: ordinary queue rows, native unfinished work (`native_proven`), closed history and anomalies. The definitions are in [run-initiation ARS-017 section 5.1.1](../architecture/spec/ars-017-requeue-stranded-videos.md#511-durable-retry-claim-provenance).

**Deploying.**

1. Deploy the new image.
2. Check the startup log for `title search index ready`.
3. Check that the startup log has **no** `startup recovery blocked` line. That line means a run could not be settled or resumed and startup stopped.
4. Check that the database is at version 31 and not dirty, with YuHaul stopped or on a copy: `sqlite3 /data/yuhaul.db "SELECT version, dirty FROM schema_migrations;"` should print `31|0`.

**Rollback.** After `031` has been applied, **`967df28` refuses to start** (`no migration found for version 31`), because it does not know database version 31. The database stays at version 31 and is not damaged. Rolling back the image alone does not work. To roll back:

1. Stop YuHaul.
2. Restore all three files from the backup: put back `yuhaul.db`, `yuhaul.db-wal` and `yuhaul.db-shm` exactly as copied, and remove any newer `-wal` and `-shm` files.
3. Start `967df28`. It starts again on the restored version 30 database.

Anything recorded after the backup was taken, including runs, decisions, playlist actions and retry claims, is not in the restored database.

**Warnings.**

- **Clearing the old empty values is one-way.** Migration `031` has no down step. A real empty description or a real zero duration stored before the migration also becomes empty, and only the backup brings the old values back. Values stored after the migration are kept.
- **Never edit `schema_migrations` by hand** to make an older image start or to skip a migration. The database would then claim a version whose changes are missing or present, and neither image would be safe.

Technical contract: [run-initiation ARS-017 section 5.1.1](../architecture/spec/ars-017-requeue-stranded-videos.md#511-durable-retry-claim-provenance) and [section 6.1.1](../architecture/spec/ars-017-requeue-stranded-videos.md).

## Database version 32: run dispatch stop, and re-queue of stranded videos (`v1.3.0`)

This release shipped as `v1.3.0` (tag on `41a1423`; GitHub release published 2026-11-24). This section was written for its release candidate on 2026-11-24, and **What has been checked** and **Not established** below describe what was known then. Its upgrade and rollback steps follow the version 30 and 31 pattern. They were rehearsed once on real binaries against synthetic data, but not on a copy of the production database, and the full release check was not recorded as complete. The rehearsal is not approval to deploy, and no production backup, deployment or release approval is recorded here.

**What changes.** Migration `032` adds one nullable column, `run.dispatch_stop`, with a check that allows only `authorization` or `accounting_or_integrity`, and a trigger that refuses to lower or clear a stored value. Every existing run reads empty (`NULL`); nothing is filled in afterwards. The release also adds the **Re-queue stranded videos** action on the Errors page, Deferred tab, and changes the Mark as ended text so that it says the videos can be re-queued afterwards. Re-queue uses the schema that version 30 already carries (migration `026`); no other table changes.

**Deploy only onto a version 31 database** written by `d1eba51` (PR #5) or `8d7e009` (PR #6, which added no migration), or an equivalent build.

**Upgrade steps.**

1. Stop YuHaul, so no run is writing.
2. Copy `yuhaul.db` together with its `yuhaul.db-wal` and `yuhaul.db-shm` files, if present, to a safe place. The default location is `/data/yuhaul.db` (`YUHAUL_DB_PATH`). Copy all three files from the same stopped state. Label the copy with the image it belongs to and `version 31`.
3. Deploy the new image.
4. Check that the startup log has **no** `startup recovery blocked` line, and that the database is at version 32 and not dirty, with YuHaul stopped or on a copy: `sqlite3 /data/yuhaul.db "SELECT version, dirty FROM schema_migrations;"` should print `32|0`.

**Rollback.** Migration `032` has no down file. An image that does not know version 32 is expected to refuse to start with `no migration found for version 32`, as `debad57` did for version 30 and `967df28` for version 31. The database would stay at version 32 and not be damaged. The rehearsal confirmed this: the version 31 image alone exited with that error and no listener, and the database stayed intact at `32|0`. Rolling back the image alone does not work. To roll back, stop YuHaul, restore all three files from the backup exactly as copied (removing any newer `-wal` and `-shm` files), and start the older image. Anything recorded after the backup, including runs, decisions, playlist actions and re-queued items, is not in the restored database. Do not edit `schema_migrations` by hand to make an older image start.

**Warnings.**

- **A run that was stopped for authorization on a version 31 build and then resumed on version 32 has no stored stop.** It meets the authorization check again and the normal rules decide again ([ARS-017 section 6.1.3](../architecture/spec/ars-017-requeue-stranded-videos.md)).
- **A video that YouTube no longer returns can end as `unavailable on YouTube`.** That outcome and everything that reads it shipped with migration `026` in PR #4, so images from `967df28` on know it. The earlier note in ARS-017 section 1.2 ("do not run an older binary once a row holds it") applies to images built before PR #4. The rehearsal's 031 to 032 and restore run kept such rows intact (their identifiers and values were compared before and after). What it did not test is an image from before PR #4, so keep treating those older images as excluded.

**Before using Re-queue for the first time.** A run that has not ended holds its unfinished videos, and the preview lists them as held ("Run {id} has not ended"). Run 14 is such a run: it is a version 0 run still saved as `running`. End it first with **Mark run 14 as ended** on its Run Detail page, or its videos stay held. Re-queue only adds items to the Deferred queue. It sends nothing to YouTube and starts no run; the next new run processes the items, as far as each day's quota allows. It is refused while a production run is active or startup recovery is in progress.

**What has been checked (2026-11-24).**

- **Production baseline, as reported by the operator (Loom record `99e5468f`).** A read-only check run by the operator printed `31|0` for `SELECT version, dirty FROM schema_migrations`, and `0` for the count of pending deferred items whose `retry_after` is later than now ([ADR-027 decision 5](../architecture/decisions/adr-027-requeue-stranded-videos.md)). So the database was at clean version 31, and no pending retry was dated in the future, at the moment the query ran. This is the operator's report. No agent read the production database. It is a point-in-time reading: it is not a backup, it does not approve a release, and nothing was backed up, migrated or written because of it.
- **Upgrade and rollback rehearsal (Loom record `f1c41ded`).** Real `./cmd/server` binaries were built unmodified for the version 31 image (`8d7e009`) and the candidate (`4dd809f`), and run against stopped SQLite databases seeded with synthetic data. Starting the candidate on a clean version 31 database moved it to `32|0` and it reopened cleanly. A deferred receipt that was still only in the write-ahead log was kept through the upgrade and a restart. The version 31 image alone refused to start (`no migration found for version 32`, exit 1). Restoring the copied `yuhaul.db`, `-wal` and `-shm` files brought back `31|0` with no `dispatch_stop` column, and the version 31 image served the earlier history again; anything written after the backup was gone, as this section says. Every checked state passed SQLite `integrity_check` and `foreign_key_check`. Between `4dd809f` and the final candidate commit `e3e9725` only tests, documentation and a release workflow file changed. No production Go code, database schema, driver, web code or Dockerfile did, so the reviewer judged the result to apply to the candidate. If later commits change any of those, repeat the rehearsal.
- **Direct upgrade from version 30 is still not a supported path.** The rehearsal also ran 030 to 032 as an engineering probe. It worked on the fixture, but it does not change the rule above: deploy 032 only over a clean version 31 database. If production is at version 30, take it to 031 first, with the version 31 steps and a fresh backup.

**Not established (as of 2026-11-24, before the release).**

- The rehearsal used synthetic data and stopped databases. It did not use a copy of the production database, a real volume, a run in progress, a published image, or YouTube credentials.
- The re-queue timing targets were measured on a synthetic fixture on one development host, not on the production database.
- The full release check, hosted CI on the pull request, and the user's approval to merge and deploy had not been recorded as complete. The release was later merged and tagged `v1.3.0`; this page records no further check.
- Before any production upgrade, you still need to stop YuHaul, take the backup in step 2 above, and start only from a clean version 31 database. The operator's `31|0` and zero-retry report is not a substitute for the backup. If a later count of future-dated pending retries is not zero, the claim order must be revisited before release (ADR-027 decision 5).

Technical contract: [run-initiation ARS-017](../architecture/spec/ars-017-requeue-stranded-videos.md) sections 4, 6.1.3, 11.9 and 12.

## Initial upload lookback: no database change (`v1.4.0`)

This release shipped as `v1.4.0` (tag on `7fee2be`, PR #11). This section was written for its release candidate on 2026-12-01. Relative to `v1.3.0` (database version 32; `41a1423`) it adds no migration, so the database version stays at 32 and no backup beyond the one in **Before any upgrade** is needed for this release. `v1.4.1` (`d69dfc5`) adds no migration either. When this section was written the release had not been rehearsed on real binaries or against YouTube, and this page records no later rehearsal or deployment.

**What changes.** Settings gains a **Discovery** card with the **Initial upload lookback**, 1 year until you save another value (for example `30 days and 24 hours`). The value is one row in the existing `settings` table. Discovery now asks YouTube for each upload's own publication date in the same uploads call, at the same quota cost, and uses it for a channel that has no saved scan point.

**What you will see after upgrading.**

- A channel YuHaul has scanned before and that has a saved scan point is not affected. It keeps its old rule (the playlist-insertion time since its last scan), whatever the lookback says. No saved scan point is reset or expired, and nothing is re-imported or re-queued.
- A channel with no saved scan point imports only uploads published at or after the run's start minus the lookback, by the date YouTube says each video was published. Before this release it imported every upload in its playlist. The lookback limits what is imported, not how many pages YouTube is asked for, so each such channel's uploads are still read to the end at one quota unit per 50 uploads.
- **The window moves.** The window is not saved. A first scan that stops (for example on the daily quota), is resumed later, meets an upload it cannot date, or finishes with nothing to import saves no scan point, so the next run counts back again from its own start, using the lookback saved at that time. When the new start is later than the earlier one, an upload published from the earlier start (included) up to the new start (excluded) and not yet imported can be missed; uploads already imported are unaffected, and nothing leaves the window when the new start is not later. The size of that stretch is about the time between the attempts, but it is not limited by it: calendar-year arithmetic can make it larger or smaller (with the 1 year default, attempts one second apart in non-leap 2025, at 2025-02-28T23:59:59Z and 2025-03-01T00:00:00Z, have window starts in leap-year 2024, 2024-02-28T23:59:59Z and 2024-03-01T00:00:00Z, which are 24 hours and 1 second apart), and saving a shorter lookback before the retry moves the start later by the difference. The user accepted a moving window on 2026-12-01 ([BR-002](../requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) release status), not a bound on it. A channel that never stores one of its own uploads stays first-use and is read to the end on every run.
- An upload returned without a usable publication date is not imported, and its channel's scan point is not saved until the upload is stored or dated, so a later run can still import it. A run that meets one writes one warning with a count and no video or channel ID.
- If the stored lookback value is ever damaged, a run that has a channel needing a first scan fails in discovery before any uploads request, with a generic error, and Settings shows "Saved lookback: unreadable". The same happens to a value that reads correctly but is too large to count back from today (for example `999999 years`). The default is never used instead. Save a valid value to repair it. A run whose channels all have a saved scan point does not read the setting and is not affected.
- Saving the lookback does not start a run, does not create a configuration version and does not change any saved scan point.

**Upgrade steps.** Stop YuHaul, copy the database as under **Before any upgrade**, deploy the new image.

**Rollback.** To go back to `v1.3.0` (database version 32, `41a1423`), start that image. The same applies from `v1.4.1`, which adds no migration. This release adds no migration, so the database stays at version 32, `v1.3.0` ignores the `initial_upload_lookback` row, and no restore is needed. After a rollback, a channel with no saved scan point is imported in full again, as before. This applies only to a version 32 database and the `v1.3.0` image. An image older than `v1.3.0` (for example the version 31 image) does not know version 32 and refuses to start; it still needs the restore of a version 31 copy described in the version 32 section.

**Not established (as of 2026-12-01, before the release).** The behavior is tested against a controlled provider and a migrated SQLite database; it was not run against YouTube. Screen-reader, 200% zoom and 320 px checks of the new Settings card were not run. Independent review, hosted CI and the user's approval to merge and deploy had not been recorded. The release was later merged as PR #11 and tagged `v1.4.0`; this page records no further check.

## Database version 33: saved playlist list (`v1.5.2`)

Written on 2026-12-10 for the change on branch `fix/playlist-list-quota` ([ADR-039](../architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)), before it was merged. It shipped as `v1.5.2` (PR #17, tag on `e8b84be`). Start from a version 32 database (`v1.3.0` to `v1.5.1`).

**What changes.** Migration `033` adds one table, `saved_playlist_list`, that holds at most one saved copy of the connected account's playlist list. Opening Settings, a route's delivery sheet or the Backtest editor now reads that copy and never asks YouTube, so viewing these pages uses no quota. YouTube is asked only when someone presses **Load playlists from YouTube** or **Refresh from YouTube**; that costs one quota unit per 50 playlists. The copy belongs to the connected authorization and is used for at most 30 days.

**What you will see after upgrading.**

- The table starts empty. Until someone presses **Load playlists from YouTube** once, every playlist picker says the list isn't loaded yet, and **existing routes show their saved playlist as "Playlist {id}"** (for example "Playlist PLa1b2…") instead of its name. This is expected: the route still delivers to the same playlist, and you can edit and save the rest of a route without loading the list. One press on any of the three pages fills every picker for 30 days.
- A new route needs a playlist, so it can be saved only after a successful load. If the daily quota is already used up, the load is refused ("YouTube quota is used up for today…") and works again after the quota resets.
- The same "not loaded" state comes back after reconnecting the YouTube account (even the same Google account) and 30 days after the last load. A playlist created on YouTube appears only after **Refresh from YouTube**.
- Nothing else changes: routes, retention playlists, runs and quota records are not touched.

**Upgrade steps.** Stop YuHaul, copy the database as under **Before any upgrade**, deploy the new image. After it starts, open Settings → Retention playlists or any delivery sheet and press **Load playlists from YouTube** once.

**Rollback.** Migration `033` has no down file. An image that does not know version 33 (`v1.5.1` and earlier) refuses to start with `no migration found for version 33`, as older images did for versions 30 to 32. The independent reviewer rehearsed this rollback on 2026-12-10 with real binaries and a disposable database, and it behaved as described here. To roll back, stop YuHaul, restore all three files from the version 32 backup exactly as copied (removing any newer `-wal` and `-shm` files), and start the older image. Anything recorded after the backup is not in the restored database. Do not edit `schema_migrations` by hand to make an older image start.

**Checked (2026-12-10, before merge).** Go and web test suites passed on the branch. On the real server binary with a local fake YouTube and a disposable database: opening Settings, a delivery sheet and the Backtest editor sent no request to YouTube and recorded no quota; one load sent one request per page (two pages, two ledger rows); with the daily limit used up, a refresh sent no request, answered `429` and wrote no ERROR log line. Not established: an upgrade of a real production version 32 database, and any run against YouTube or real OAuth.

## Database version 34: channel advisories retired (`v1.8.0`)

Written on 2026-12-11 for branch `feat/insights-figures-wp1` (PR #25; ARS-022 work package 1, [§2.1](../architecture/spec/ars-022-channel-figures-and-keeper-playlists.md#21-migration-retire-channel-advisories-wp1)). It ships as release `v1.8.0`. The release gate below passed on 2026-12-11 on the production database. Start from a version 33 database.

**What changes.** Insights no longer flags channels. Migration `034` deletes the channel advisories ("Low usefulness", "Declining yield", "High duplicate rate"), **including any "action taken" note you wrote on one**, the never-written retention signals, the three advisory threshold settings and the channel's "retained" count (which was a copy of the routed count). Insights · Channels now shows, per channel, the videos picked up, delivered and kept, both keep rates, duplicates and a trend, computed from YuHaul's own records. Kept and the keep rates read *not measured* until keeper checks exist. Your retention playlists are not touched; a later release turns them into keeper playlists.

**Upgrade steps.**

1. Stop YuHaul, so no run is writing.
2. Copy `yuhaul.db` together with its `yuhaul.db-wal` and `yuhaul.db-shm` files, if present, to a safe place, as under **Before any upgrade**. Label the copy `version 33`.
3. **Save your advisory notes, if you want them.** This is the only chance before the notes are deleted. Run, with YuHaul stopped or on the copy from step 2:

   ```sh
   sqlite3 -readonly -batch -header -csv /data/yuhaul.db \
     "SELECT a.id AS advisory_id, c.channel_id, c.channel_name, a.advisory_type, a.status,
             a.generated_at, a.acted_upon_at, a.action_taken
        FROM advisory a LEFT JOIN channel c ON c.id = a.channel_id
       WHERE a.action_taken IS NOT NULL AND trim(a.action_taken) <> ''
       ORDER BY a.acted_upon_at, a.id;" > yuhaul-advisory-notes.csv
   ```

   - Replace `/data/yuhaul.db` with your database path (`YUHAUL_DB_PATH`). Run the command with YuHaul stopped, or on the backup copy. `-readonly` makes it write nothing.
   - The output is one CSV file with a header line. A file with only the header means there were no notes to keep.
   - It contains your own notes and channel names from YouTube. Keep it private; YuHaul does not read it back.
   - The command needs the `advisory` table, so it works only on a database from before this migration. If it prints `Error: in prepare, no such table: advisory` and leaves an empty file, the database was already migrated: run it on the backup copy from step 2, which keeps working for this after the upgrade.
4. Deploy the new image.
5. Check that the database is at version 34 and not dirty: `sqlite3 /data/yuhaul.db "SELECT version, dirty FROM schema_migrations;"` should print `34|0`. Open Insights · Channels: no channel carries a badge, and the line "These are YuHaul's own figures…" is at the top.

**Rollback.** Migration `034` has no down file. An image that does not know version 34 refuses to start with `no migration found for version 34`. To roll back, stop YuHaul, restore all three files from the version 33 backup exactly as copied (removing any newer `-wal` and `-shm` files), and start the older image. Anything recorded after the backup is not in the restored database. Do not edit `schema_migrations` by hand.

**Checked (2026-12-11, before merge).** The export command was run with the `sqlite3` 3.46.1 CLI on a disposable pre-migration database holding three advisories (one noted, with a comma and quotes in the channel name; one without a note; one whose note is only spaces): it exited 0 and wrote the header and exactly one row, correctly quoted. After `DROP TABLE advisory` it exited 1 with `Error: in prepare, no such table: advisory` and left an empty file. Migration test `TestMigration034RetiresChannelAdvisories` checks that the tables, settings and column are gone and every other channel value is unchanged. Not established: the export and the upgrade on a copy of the production database (ARS-022 test M3 asks for that before release).

**Release gate: time the channel figures on a copy of the production database.** ARS-022 §6.4 requires this before the release ships. On a machine with Go and this branch checked out, run on a **copy** of the production database (never the live file; the command opens it read-only and applies no migration, so the version 33 backup works):

```sh
go run ./cmd/figurestiming --db=/path/to/copy/yuhaul.db --runs=10
```

It prints the median and the slowest of 10 requests for the channels table (all time, saved trend periods) and for the detail of the channel with the most videos, for example `table (all time): 10 requests, median 1.28s, slowest 1.333s`, and ends with a verdict line: `release gate (ARS-022 §6.4): PASS: the slowest table request, 1.333s, is under 2s`, or `FAIL: … is not under 2s; do not release`. The slowest table request must be under 2 s. The exit status says the same: **0** for PASS, **3** for FAIL, **1** if the timing could not run (for example a wrong path). **Status: met.** The owner ran it on 2026-12-11 on the production database (106,555 videos from 87 channels): table median 482 ms, slowest 861 ms; detail median 84 ms, slowest 92 ms; `PASS`. A request of 2 s or more also logs `channel figures slow` to stderr. Add `--immutable` for a copy whose `-wal` file was checkpointed into the main file; without it SQLite may create empty `-wal`/`-shm` files beside the copy.

## Schedule time zone: no database change (`v1.12.0`)

Written on 2026-12-11 for the branch `feat/schedule-browser-timezone-impl`, before it was merged; it shipped as `v1.12.0` (PR #35, tag on `c86de9e`) ([BR-016](../requirements/requirements/br-016-configurable-scheduled-runs.md) AC7, [ADR-043](../architecture/decisions/adr-043-schedule-zone-storage-and-wall-clock-slots.md), [ARS-025](../architecture/spec/ars-025-schedule-zone-settings-and-next-run-api.md)). It adds no migration: the database stays at version 35, and no backup beyond the one in **Before any upgrade** is needed for this change.

**What changes.** The schedule's times of day can follow a time zone you choose from your browser. The choice is two new rows in the existing `scheduler_settings` table: `schedule_zone` (for example `Europe/Oslo`) and `schedule_saved_at` (when the schedule, its on/off state or its zone last changed). Settings → Schedule shows which zone is in use and when the next haul is; the Board shows "Next haul …" under its header.

**Nothing changes until you save a zone.** After the upgrade no zone is saved, so cron times are still read in the server's time zone (UTC in the published image), exactly as before, and Settings says "Times are in the server's time zone (UTC). YuHaul uses it until you choose a time zone for the schedule and save." One difference applies only to a server whose own zone has daylight saving (not the published image): a time in the skipped hour now runs once at the end of the gap, and a time in the repeated hour runs once, at its first occurrence.

**How to switch.** Open **Settings → Schedule** in a browser set to the zone you want, tick **Use this browser's time zone ({zone})** and press **Save schedule**. Scheduled times that have already passed at that moment are skipped, including after a restart, so saving never starts a haul; the first haul is the next scheduled time after the save. Saving the schedule from another browser later does not change the zone unless that box is ticked there.

**If scheduled hauls stop.** If the saved zone can't be loaded (for example after rolling back to a build that cannot read it), YuHaul does not fall back to the server's zone: cron hauls stop, Settings and the Board say "Scheduled hauls are stopped", and the log has `scheduler: saved schedule zone cannot be loaded` on every check. Haul Now still works, and an `@every` schedule keeps running. Tick the box in a browser with a recognised zone and save to start them again.

**Rollback.** Start the older image. It ignores the two new rows, so the schedule goes back to the server's zone. Starting this build again restores the saved zone.

**Checked (2026-12-11, before release).** The real server binary was run against disposable databases with `TZ=UTC` and a test clock: the 06:30 Oslo switch, a restart, the Oslo clock-change nights of 28 March and 31 October 2027, and the stopped states. Settings and the Board were checked in headless Chrome at 1280 and 360 px. Not run: a production upgrade, a screen reader, or 200 % zoom.

## Database version 35: discovery keeps what it found (`v1.8.1`)

Written on 2026-12-11 for PR #26, branch `feat/discovery-transient-faults` ([ADR-042](../architecture/decisions/adr-042-discovery-survives-transient-read-faults.md), [ARS-024](../architecture/spec/ars-024-incremental-discovery-admission-and-transient-read-recovery.md)), before it was merged. It shipped as `v1.8.1` (tag on `7e49e1e`). This page records no deployment of it.

**Start from a version 34 database** (`v1.8.0`). Deploy this release only **after** `v1.8.0`. The migration tool never applies a lower version once a higher one is recorded. If version 35 were applied first, a later image carrying `034` would never run it.

**What changes.** Migration `035` makes two changes:

- It rebuilds the `deferred_item` table so that it accepts a new reason, `discovery_processing_pending`. Every row, ID and timestamp is kept.
- It adds one column, `channel.last_completed_scan_run_id`. It is empty on every existing channel.

The release also changes how a haul runs:

- Each YouTube read stops after 30 seconds.
- A temporary YouTube failure is retried once after 3 seconds.
- A channel that still fails is skipped for that haul and polled again in the next one.
- Videos found are saved page by page. If a haul then fails, or stops at its Haul Now time limit during discovery, its saved videos go to the holding bay (Deferred tab) as **Picked up, not yet routed**. The next haul routes them.
- A resumed haul does not list again the channels it already finished.

**What you will see after upgrading.**

- **Holding bay.** It can show **Picked up, not yet routed** rows.
- **Haul Detail** can say how many videos were saved and queued. For example: "12 videos found before the failure were saved and queued for a later haul."
- **Haul Detail channel list.** It can show **Channel skipped (temporary problem)** entries.
- **Errors → Channel scan errors.** It still lists only permanent failures (a missing uploads playlist). Temporary skips appear only on the haul's own page.

**Upgrade steps.**

1. Stop YuHaul.
2. Copy `yuhaul.db` together with its `yuhaul.db-wal` and `yuhaul.db-shm` files, if present, from the same stopped state. Label the copy with the image it belongs to and `version 34`.
3. Deploy the new image and let it start.
4. With YuHaul stopped or on a copy, check that the database is at version 35 and not dirty: `sqlite3 /data/yuhaul.db "SELECT version, dirty FROM schema_migrations;"` should print `35|0`.

**This upgrade cannot be undone in place.** Migration `035` has no down file, and the old `deferred_item` table is replaced. An image that does not know version 35 refuses to start with `no migration found for version 35`. The database stays at version 35 and is not damaged. Rolling back the image alone does not work.

**Rollback.**

1. Stop YuHaul.
2. Restore all three files from the version 34 backup exactly as copied. Remove any newer `-wal` and `-shm` files.
3. Start the older image.

Anything recorded after the backup is not in the restored database: hauls, decisions, playlist actions and queued items. Do not edit `schema_migrations` by hand to make an older image start.

**Checked (2026-12-11, before merge).**

- Migration test `TestMigration035AddsDiscoveryReasonAndCompletionMark` passed. It upgrades a version 33 database and checks that:
  - the deferred rows (including `closed_reason`), IDs, indexes and the ID sequence are kept;
  - the new reason is accepted and an unknown one is refused;
  - the new column is empty and is cleared when its haul is deleted.
- Two hauls ran on the real server binary against a local fake YouTube that injected faults, using a disposable database:
  - the first recovered a reset by retrying, skipped failing channels, stopped on an outage and queued its 5 saved videos;
  - the second routed those 5 videos.

**Not established.**

- An upgrade from a real version 34 database. The test above started from version 33, because version 34 is not on this branch.
- An upgrade of a copy of the production database.
- The rollback on real binaries.
