---
type: Log
title: User and Operator Documentation Change Log
description: Changes to the user and operator documentation bundle.
tags: [changelog, user-docs, operations]
timestamp: 2026-12-01T00:00:00Z
---

# User and Operator Documentation Change Log

## 2026-12-01

**Corrected (second review `3cab69f6-6ecc-4ca7-803b-29ad2e8f1c8d`):** [Upgrade notes](/docs/user-docs/upgrade-notes.md). The moving-window example now uses non-leap 2025 attempts and leap-year 2024 bounds (24 hours and 1 second apart), the lost stretch is stated as the earlier bound included to the new bound excluded and only when the bound moves later, and the rollback names `v1.3.0` (database version 32) as the no-restore target, with older images still needing a restore.

**Corrected:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). After independent review `bee8ed6a-fcce-494b-9c0c-15cf8067093e`: the moving-window bullet no longer says the lost stretch is at most the time between attempts (calendar-year arithmetic and a changed lookback can make it larger); the no-migration statement is scoped to `v1.3.0` (database version 32); and the version 32 section and status line now say the re-queue release shipped as `v1.3.0` (tag on `41a1423`, GitHub release published 2026-11-24).

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Added the initial upload lookback section for the lookback-only release candidate: no migration, what a channel with and without a saved scan point does, the accepted moving window, undated uploads, the unreadable setting, and rollback by starting the previous image.

## 2026-11-24

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Database version 32 section: replaced the "not rehearsed" and "no recorded result" statements with the recorded evidence and its limits. The operator reported production `31|0` and zero future-dated pending retries at query time (Loom `99e5468f`, not a backup or approval). A synthetic-data rehearsal of 031 to 032 and restore to 031 on real binaries passed (Loom `f1c41ded`). Still not established: a production-copy rehearsal, a published image, hosted CI, the full release check and user approval. Backup and preflight instructions are unchanged.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). New database version 32 section for the re-queue release candidate: migration `032` (no down file), the backup and rollback expectation, ending run 14 before first use of Re-queue, and what is not yet established. Its steps are not rehearsed on real binaries.

## 2026-11-20

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). The version 31 legacy-cohort check is now the exact command that was run on the production database (researcher session `ses_e074e4341ffexQQG6yzEbj7Gbn`), with how to read its output, replacing a reconstruction.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Added the database version 31 section (migration `031`, PR #5), from release check `df803f9f`: stop with no run in progress, the legacy-cohort check with the query, backup of the database and its `-wal` and `-shm` files, the deploy checks (`title search index ready`, no `startup recovery blocked`, `31|0`), rollback by restoring all three files (`967df28` refuses version 31), and the one-way clearing and no-hand-edit warnings.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). `030` now ships in PR #4 (`2930a2d`). Added the release check's (`6d65f7ef`) operator steps, the version-30 check, rollback to `debad57`, and the warning not to deploy onto a database already at version 30 from an interim build.

**Created:** [Upgrade notes](/docs/user-docs/upgrade-notes.md) with the backup step and the database version 30 rollback rule: after `030` is applied, a pre-`030` image fails at startup until a pre-`030` backup is restored. Follows [Discovery ARS-002](/docs/architecture/discovery-source-isolation/specifications/ars-002-durable-source-failure-record.md) Release notes.
