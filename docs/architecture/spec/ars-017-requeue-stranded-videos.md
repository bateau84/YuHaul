---
type: specification
title: ARS-017 — Re-queue Stranded Videos — Migration 026, Outcome Schema Step, Shared Predicates, Scan and Insert SQL, Ordered Batch Claiming, Metadata Precondition, Unavailable Outcome, Paged Deferred Queue, HTTP and Tests
description: Exact contract for BR-037. Covers migration 026 and the final-outcome schema step; the shared send-veto, guard, active-item and removed-by-user predicates; the stranded scan and chunked insert; PreviewStranded and RequeueStranded with their locks and refusal codes; claiming in the existing created-at order while quota remains (with a ready alternative for provider failures); the run dispatch stop (migration 032; quota derived from the ledger); the metadata precondition and the unavailable_on_youtube outcome; the paged GET /api/deferred prerequisite; HTTP bodies; and the conformance tests.
tags: [architecture, specification, runs, deferred-queue, recovery, run-14, send-guard, stranded, metadata, quota, outcomes, paging, migration, api, concurrency, dispatch-stop]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted — exact implementation contract, partly implemented: the run dispatch stop (§6.1.3), the receiving precondition (§6.2), the unavailable outcome and its readers (§6.3, §6.4), the §5.2 claim loop with its resumed-execution boundary, the stranded scan (§3, `scanStrandedTx`), and `PreviewStranded`, `RequeueStranded` and `queue.Store.InsertRequeuedTx` (§4), and the two HTTP routes (§8, `internal/server/stranded_handlers.go`; the SPA is not part of this specification's built record) are built, with the corrections and limits recorded in §12 and §16; the rest is not built unless those sections say so. Revised 2026-11-11 for the amended BR-037, BR-035 AC14 and BR-032 AC1, then corrected after critic review `ses_e33a11010ffe4XP0Rmw0ZVtQBs` (see §13). It realizes [ADR-027](../decisions/adr-027-requeue-stranded-videos.md). Reconciled 2026-11-11 (Plan revision 19): F3 is decided as **variant K** (user decision; BR-035 AC14 unchanged), so the body is the contract and Appendix A is kept only as a rejected alternative. F4 does not apply to production data. §7 gains page jumps, positions and a reason filter. **Amended 2026-11-12 for BR-039:** see §15. **Corrected 2026-11-24 (D7):** an element with an explicit empty-string ID no longer withholds its identified peers (§6.1, §12). **Corrected 2026-11-24 (F4):** a saved receiving decision is not hydrated (§6.2, §12). **Corrected 2026-11-24 (review `d8d611d7` blockers 1 and 2):** a blocked send under an authorization stop settles the exact claim locally, for a receipt with no binding and for a saved decision (§12); the other findings of that review stay open (§12). **Corrected 2026-11-23 (F7):** only the creating execution claims, and a resumed execution settles only its held claims (§5.2, §5.3, B3, B8; see §16). **Reconciled 2026-11-24 (`rq-docs`):** V2 follows BR-039 (§11.2), P1 and J1 are recorded as synthetic run-14-shaped fixtures, and J1 and G2 are the `cmd/server` fixtures and are run by CI, in one invocation with the final-outcomes K18 journey (§11.9, §12). This records no acceptance of any gate and no upgrade or rollback rehearsal.

**2026-12-11 timing semantics ([ADR-027 Decision 11](../decisions/adr-027-requeue-stranded-videos.md#decision-11--what-the-re-queue-timing-figures-mean-2026-12-11)):** the phase B (2 s), preview (30 s) and Deferred page (200 ms) figures are now quiet-host targets that tests report, not gates. `busy_timeout` (5 s) is the limit that protects other writers. §4 step 8 adds the lock wait and hold to the log line. §10 adds invariant 8. §11.9 test 38 now specifies the P1 checks, and test 38a adds a deterministic plan check. §12 records the diagnosis. **Built 2026-12-11** (branch `fix/requeue-budget-semantics`): the log fields, test 38a and the reworked P1; see §12 *P1 timing semantics*.

**2026-11-22 dispatch stop (`rq-stop-arch`):** §6.1.3 pins the run dispatch stop. The `quota` level is derived from the run's `quota` ledger rows (PR #9, [quota-stop ARS-012](ars-012-provider-quota-stop-pacific-reset.md) §1) and is never stored. The `authorization` and `accounting_or_integrity` levels are stored in the raise-only column `run.dispatch_stop`, added by migration `032`. One read function and an admission choke point before token renewal enforce it. Implemented (migration `032` by `rq-stop-schema`; the read function, choke point, writers and readers by `rq-receiving-readiness`, §12).

**2026-11-18 receiving clarification:** §§5–6 also constrain the shared receiver used by [Discovery ARS-009](ars-009-durable-discovery-page-handoff.md). This does not specify new BR-037 admin controls or change the guarded send/result contract.

It amends [ARS-015](ars-015-stop-run-and-deferred-handoff.md) in three places:

- §1.3: one more deferred reason;
- §2 `listUnfinishedRunVideosTx`: one more finished outcome (§6.4 here);
- §2.1 claim path: a limit and a same-run exclusion, in the existing order (§5 here).

The ARS-015 handoff's reuse and removal outcomes (§2 step 3 and test H1(b)) are unchanged; its writes require [exact provenance](#511-durable-retry-claim-provenance).

It refactors `ClaimPlaylistSend` without changing its results ([authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md) guard semantics unchanged). It replaces the unpaged `GET /api/deferred` (§7).

## What the two sides agree on

1. The Deferred view reads `GET /api/deferred?limit=50` and pages with `after_id` and `before_id`.
2. The browser reads `GET /api/stranded-videos` and shows the counts.
3. After the user confirms, the browser sends `POST /api/stranded-videos/requeue` with `{"expected_requeue": <requeue from the preview>}`.
4. The server either inserts every stranded video's deferred item and answers `200`, or refuses with a closed `code` and changes nothing.
5. Run reads carry `videos_unavailable`. Run videos may carry `final_outcome: "unavailable_on_youtube"`, and the run-videos `outcome` filter accepts that value.

Example:

- Preview: `{"available":true,"requeue":70000,"already_queued":{"videos":1180,"in_errors_queue":2},"removed_by_user":3,"blocked":{"videos":41,…},"not_ended":{"videos":12,"runs":[{"run_id":52,"videos":12}]},"no_origin_run":0,"retained_without_queue_item":{"videos":150,"removed_by_user":40}}`.
- Confirm: `200 {"outcome":"requeued","requeued":70000,"expected_requeue":70000,"differs_from_preview":false,…}`.
- Deferred view: `GET /api/deferred` → `{"deferred":[…50 items…],"total":70000,"by_reason":{"requeued_by_user":70000},"page":{"limit":50,"next_after_id":91450,"prev_before_id":null}}`.

## Derived from

- [BR-037](../../requirements/requirements/br-037-requeue-stranded-videos.md) AC1–AC19, including the user decisions of 2026-11-11;
- [BR-035](../../requirements/requirements/br-035-stop-active-run.md) AC14, amended 2026-11-11;
- [BR-032](../../requirements/requirements/br-032-processing-outcome-distinction.md) AC1, amended 2026-11-11, and AC4–5;
- ADR-027;
- [BR-036](../../requirements/requirements/br-036-mark-legacy-run-as-ended.md);
- [authorization ADR-033](../decisions/adr-033-atomic-quota-admission-and-single-attempt-transport.md).

## Satisfies

See ADR-027's Satisfies table. This specification adds no behavior beyond it.

## Scope

In scope:

- migration 026 and the schema step `widenFinalOutcomeChecks`;
- the shared predicates;
- the `ClaimPlaylistSend` refactor;
- `PreviewStranded` and `RequeueStranded`;
- `InsertRequeuedTx`;
- batch claiming in the existing order (variant K, decided); variant S is kept in Appendix A as a rejected alternative;
- `FetchForEvaluation` and the dispositions of retried videos;
- the `unavailable_on_youtube` outcome and its readers;
- the paged deferred read;
- the HTTP contracts;
- SPA obligations;
- tests.

Out of scope: copy and layout (Designer).

## 0. Delivery order

Each step builds on the ones before it. Steps may share a change set, but none may ship before its predecessors.

1. **Before any code:**
   - this specification corrected (done);
   - the user's F3 decision (done 2026-11-11: variant K);
   - the read-only production check for critic finding F4 (done 2026-11-11: runs 17 and 21, 0 open retry rows; F4 does not apply);
   - the one-off count of legacy rows with a future `retry_after` (ADR-027 Decision 5).
2. **Migration 026 (§1.1).** It is the next migration after 025 and lands before any other migration, including video search's. It owns both `(video_id, status)` indexes. No other change creates indexes on those columns.
3. **Schema step, vocabulary and readers.** `widenFinalOutcomeChecks` (§1.2), the vocabulary (§1.3), and **every reader** of `unavailable_on_youtube` (§6.4). Readers exist before any writer.
4. **Paged `GET /api/deferred` and the paged Deferred view (§7, BR-037 AC19).** This step needs no migration and may land in parallel with steps 2–3.
5. **Shared predicates (§2).** Gates: V1 and V2 on the real send path.
6. **Claim and processing changes (§5, §6).** They use variant K (§5.2), read `absent` from the raw response ids, and include `commitUnavailableTx`. They must ship before the action is exposed: today's code would claim every item at once and route on empty metadata.
7. **Scan, preview, confirm, HTTP and SPA (§3, §4, §8, §9).** Gates: P1, the A-series, and J1, each on a synthetic fixture shaped like run 14 (§11.9 tests 38 and 42), not on a copy of the production database. A run on a sanitized copy of the production database is not one of these gates and has not been run; any such run belongs to the release check (reconciled 2026-11-24).

The stranded-videos routes and control must not be registered or shown in any build without step 4. Test X3 enforces this.

## 1. Schema

### 1.1 Migration `026_requeue_stranded.up.sql` (golang-migrate, one transaction)

1. Rebuild `deferred_item` exactly as migration 025 does: the same columns, `INSERT … SELECT` of every row with its id, `DROP`, `RENAME`, and the indexes `idx_deferred_item_status` and `deferred_item_retry_owner`. The only column change:

   ```sql
   deferral_reason TEXT NOT NULL CHECK(deferral_reason IN
     ('quota_exhausted','api_rate_limited','authorization_pending',
      'stopped_by_user','discarded_by_user','requeued_by_user'))
   ```

2. Add:

   ```sql
   CREATE INDEX deferred_item_video_status ON deferred_item(video_id, status);
   CREATE INDEX error_entry_video_status   ON error_entry(video_id, status);
   ALTER TABLE run ADD COLUMN videos_unavailable INTEGER NOT NULL DEFAULT 0;
   ```

### 1.2 Schema step `widenFinalOutcomeChecks` (Go, end of `ApplyMigrations`, after `widenRunStatusCheck`)

- **Per-table skip.** Read each table's `sql` from `sqlite_schema`. A table whose definition already contains `'unavailable_on_youtube'` is skipped. If both are skipped, the step does nothing.
- **Otherwise,** on one `db.Conn`:
  1. `BEGIN IMMEDIATE`;
  2. read `PRAGMA schema_version` as `v`;
  3. `PRAGMA writable_schema=ON`;
  4. run the rewrite below for each table that was not skipped, each required to change exactly one row with the old text present;
  5. `PRAGMA schema_version = v+1`;
  6. `PRAGMA writable_schema=OFF`;
  7. `COMMIT`;
  8. require `PRAGMA integrity_check` = `ok`.

  The two rewrites:

  ```sql
  UPDATE sqlite_schema SET sql = replace(sql,
    'CHECK(final_outcome IN (''accepted'', ''rejected'', ''excluded'', ''deferred'', ''failed'', ''not_yet_evaluated''))',
    'CHECK(final_outcome IN (''accepted'', ''rejected'', ''excluded'', ''deferred'', ''failed'', ''not_yet_evaluated'', ''unavailable_on_youtube''))')
  WHERE type='table' AND name='video' AND instr(sql, 'CHECK(final_outcome IN (''accepted'', ''rejected'', ''excluded'', ''deferred'', ''failed'', ''not_yet_evaluated''))') > 0;

  UPDATE sqlite_schema SET sql = replace(sql,
    'final_outcome IN (''accepted'',''rejected'',''excluded'',''deferred'',''failed'',''not_yet_evaluated'')',
    'final_outcome IN (''accepted'',''rejected'',''excluded'',''deferred'',''failed'',''not_yet_evaluated'',''unavailable_on_youtube'')')
  WHERE type='table' AND name='run_video_outcome' AND instr(sql, 'final_outcome IN (''accepted'',''rejected'',''excluded'',''deferred'',''failed'',''not_yet_evaluated'')') > 0;
  ```

- **Errors** fail `Open`. The step is idempotent, and completes a half-widened database.
- **Release note (no binary rollback).** Once any row holds `unavailable_on_youtube`, do not run an older binary. Its outcome validation rejects the value, and its per-run unfinished list would hand such a video to the deferred queue again on a stop or discard (BR-037 AC18). The widened CHECKs remain after a downgrade. Roll back only with a forward fix.

### 1.3 Vocabulary

- `queue.DeferredReasonRequeuedByUser = "requeued_by_user"`, added to `DeferredReason.Valid`. `HandOffUnfinishedTx` still accepts only its two reasons.
- `state.FinalOutcomeUnavailableOnYouTube = "unavailable_on_youtube"`, added to `VideoFinalOutcome.Valid`. `state.Run.VideosUnavailable int`, JSON `videos_unavailable`.
- `diag`:
  - add `requeued_by_user` to `GuardDisposition`'s `queue_reason` set;
  - add operation `requeue_stranded` (logs only);
  - add code `video_unavailable`. It is valid only with phase `routing` and operation `load_metadata`, and no other field. Stored text: `diag:v1 phase=routing operation=load_metadata code=video_unavailable`.
- `web/src/types.ts`: the deferred reason union gains `'requeued_by_user'`; the final-outcome union gains `'unavailable_on_youtube'`; `Run` gains `videos_unavailable`. `web/src/lib/outcome.ts` gets its own badge variant (label from the Designer).

## 2. Shared predicates

Each predicate is a Go `const` holding SQL text. It refers only to the aliases named here. Callers supply those aliases and never edit the text.

### 2.1 `state.LegacySendVeto`

Aliases:

- `old_run`: a `run` row;
- `subject`: columns `video_id`, `target_playlist_id` (may be NULL), `receiving_run_id` and `assume_acted` (0 or 1).

```sql
old_run.id <> subject.receiving_run_id
AND old_run.run_type IN ('manual','scheduled')
AND old_run.mutation_safety_version = 0
AND (
  EXISTS (
    SELECT 1 FROM route_decision old_decision
    LEFT JOIN config_version old_config ON old_config.id = old_run.config_version_id
    WHERE old_decision.run_id = old_run.id AND old_decision.video_id = subject.video_id
      AND old_decision.decision = 'matched'
      AND (
        old_config.id IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM json_each(old_config.snapshot, '$.routes') route
          WHERE CAST(json_extract(route.value, '$.id') AS INTEGER) = old_decision.route_id)
        OR EXISTS (
          SELECT 1 FROM json_each(old_config.snapshot, '$.routes') route,
                        json_each(route.value, '$.actions') action
          WHERE CAST(json_extract(route.value, '$.id') AS INTEGER) = old_decision.route_id
            AND json_extract(action.value, '$.action_type') = 'playlist_insert'
            AND NOT EXISTS (
              SELECT 1 FROM executed_action resolved
              WHERE resolved.video_id = old_decision.video_id
                AND resolved.target_playlist_id = json_extract(action.value, '$.target_playlist_id')
                AND resolved.action_type = 'playlist_insert' AND resolved.outcome = 'succeeded'))))
  OR EXISTS (
    SELECT 1 FROM executed_action old_action
    WHERE old_action.run_id = old_run.id AND old_action.video_id = subject.video_id
      AND old_action.action_type = 'playlist_insert'
      AND (old_action.target_playlist_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM executed_action resolved
        WHERE resolved.video_id = old_action.video_id
          AND resolved.target_playlist_id = old_action.target_playlist_id
          AND resolved.action_type = 'playlist_insert' AND resolved.outcome = 'succeeded')))
  OR EXISTS (
    SELECT 1 FROM video old_video
    WHERE old_video.id = subject.video_id
      AND (subject.assume_acted = 1 OR old_video.processing_state = 'acted')
      AND old_video.discovered_in_run_id = old_run.id
      AND old_run.current_phase = 'action_execution'
      AND NOT EXISTS (
        SELECT 1 FROM route_decision recorded
        WHERE recorded.run_id = old_run.id AND recorded.video_id = old_video.id
          AND recorded.decision = 'matched'))
  OR (
    old_run.current_phase = 'action_execution'
    AND EXISTS (
      SELECT 1 FROM run_video_outcome retry_outcome
      WHERE retry_outcome.run_id = old_run.id AND retry_outcome.video_id = subject.video_id
        AND (retry_outcome.final_outcome IS NULL
             OR retry_outcome.final_outcome IN ('not_yet_evaluated','failed')))
    AND (
      EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = subject.video_id AND d.retry_run_id = old_run.id)
      OR EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = subject.video_id AND e.retry_run_id = old_run.id))
    AND (subject.target_playlist_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM executed_action resolved
      WHERE resolved.video_id = subject.video_id
        AND resolved.target_playlist_id = subject.target_playlist_id
        AND resolved.action_type = 'playlist_insert' AND resolved.outcome = 'succeeded')))
)
```

This is the current `playlist_guard.go:130–201` text with its positional parameters renamed to `subject` columns. There are only two other changes:

- `subject.target_playlist_id IS NULL OR` in branch 4;
- `subject.assume_acted = 1 OR` in branch 3.

**Why `assume_acted` (critic F1).** Branch 3 reads the video's live state. A claim resets the video to `not_yet_evaluated`, and the receiving run sets it to `acted` before it sends. So the scan must evaluate branch 3 as it will be at send time. With `assume_acted = 0`, the text is the old predicate exactly.

`ClaimPlaylistSend`'s legacy check becomes:

```sql
SELECT 1
FROM (SELECT ?1 AS video_id, ?2 AS target_playlist_id, ?3 AS receiving_run_id, 0 AS assume_acted) subject
JOIN run old_run ON <LegacySendVeto>
LIMIT 1
```

The parameters are `(c.VideoID, c.TargetPlaylistID, c.RunID)`. Nothing else in `ClaimPlaylistSend` changes.

**Open question for the send-guard owner** (non-blocking): is branch 3 meant to fire on the receiving run's own `acted` transition, or only on a video the version-0 run itself left `acted`? If the veto is narrowed, `assume_acted` keeps the scan aligned through the shared text. This specification does not change the veto.

### 2.2 `state.HeldSendGuard`

Alias: `subject.video_id`. This is a row source.

```sql
SELECT g.video_id, g.run_id, g.target_playlist_id,
  EXISTS (SELECT 1 FROM executed_action u
          WHERE u.run_id = g.run_id AND u.video_id = g.video_id
            AND u.target_playlist_id = g.target_playlist_id AND u.action_type = 'playlist_insert'
            AND u.outcome = 'failed' AND u.outcome_reason = 'mutation_application_uncertain') AS uncertain
FROM playlist_send_guard g
WHERE g.video_id = subject.video_id AND g.action_type = 'playlist_insert'
  AND NOT EXISTS (SELECT 1 FROM executed_action s
                  WHERE s.video_id = g.video_id AND s.target_playlist_id = g.target_playlist_id
                    AND s.action_type = 'playlist_insert' AND s.outcome = 'succeeded')
```

### 2.3 `queue.ActiveQueueItem`, `queue.ErrorsQueueItem` and `queue.RemovedByUser`

Alias: `subject.video_id`. Each is a boolean expression.

```sql
-- ErrorsQueueItem
EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = subject.video_id AND e.status IN ('active','retrying'))

-- ActiveQueueItem
(EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = subject.video_id AND d.status IN ('pending','retrying'))
 OR <ErrorsQueueItem>)

-- RemovedByUser: the most recent item over both queues was removed
(COALESCE((
  SELECT q.removed FROM (
    SELECT d.created_at AS at, 0 AS tbl, d.id AS id, (d.status = 'discarded') AS removed
      FROM deferred_item d WHERE d.video_id = subject.video_id
    UNION ALL
    SELECT e.created_at, 1, e.id, (e.status = 'dismissed')
      FROM error_entry e WHERE e.video_id = subject.video_id
  ) q ORDER BY julianday(q.at) DESC, q.tbl DESC, q.id DESC LIMIT 1), 0) = 1)
```

## 3. The stranded scan (package `pipeline`, file `stranded.go`)

### 3.1 Categories query (one read-only transaction)

```sql
WITH
prod AS MATERIALIZED (SELECT id, status FROM run WHERE run_type IN ('manual','scheduled')),
legacy_run AS MATERIALIZED (SELECT * FROM run WHERE run_type IN ('manual','scheduled') AND mutation_safety_version = 0),
unfinished AS MATERIALIZED (
  SELECT v.id AS video_id, v.video_id AS youtube_video_id,
         CAST(NULL AS TEXT) AS target_playlist_id, 0 AS receiving_run_id, 1 AS assume_acted
  FROM video v
  WHERE v.processing_state <> 'completed'
    AND (v.final_outcome IS NULL OR v.final_outcome = 'not_yet_evaluated')),
member(video_id, run_id) AS MATERIALIZED (
  SELECT u.video_id, v.discovered_in_run_id FROM unfinished u JOIN video v ON v.id = u.video_id WHERE v.discovered_in_run_id IS NOT NULL
  UNION SELECT rd.video_id, rd.run_id FROM route_decision rd JOIN unfinished u ON u.video_id = rd.video_id
  UNION SELECT d.video_id, d.retry_run_id FROM deferred_item d JOIN unfinished u ON u.video_id = d.video_id WHERE d.retry_run_id IS NOT NULL
  UNION SELECT e.video_id, e.retry_run_id FROM error_entry e JOIN unfinished u ON u.video_id = e.video_id WHERE e.retry_run_id IS NOT NULL
  UNION SELECT o.video_id, o.run_id FROM run_video_outcome o JOIN unfinished u ON u.video_id = o.video_id),
prod_member AS MATERIALIZED (SELECT m.video_id, m.run_id, p.status FROM member m JOIN prod p ON p.id = m.run_id)
SELECT subject.video_id, subject.youtube_video_id,
  <ActiveQueueItem>                                                       AS queued,
  <ErrorsQueueItem>                                                       AS in_errors,
  <RemovedByUser>                                                         AS removed,
  EXISTS (<HeldSendGuard>)
    OR EXISTS (SELECT 1 FROM legacy_run old_run WHERE <LegacySendVeto>)  AS blocked,
  EXISTS (SELECT 1 FROM prod_member pm WHERE pm.video_id = subject.video_id
          AND pm.status IN ('running','interrupted'))                    AS open_run,
  (SELECT MAX(pm.run_id) FROM prod_member pm WHERE pm.video_id = subject.video_id) AS origin_run_id
FROM unfinished subject
ORDER BY subject.video_id
```

Go assigns exactly one category per row, in this order:

1. `queued` → `already_queued`, and `in_errors` adds to its `in_errors_queue` sub-count;
2. `removed` → `removed_by_user`;
3. `blocked` → `blocked`;
4. `open_run` → `not_ended`;
5. `origin_run_id IS NULL` → `no_origin_run`;
6. otherwise stranded with that origin.

The implementer may prefilter or reorder joins for speed. The result must equal this query's result on the fixtures (test C1).

### 3.2 Detail queries (same transaction)

- **Blocked details:**
  - `HeldSendGuard` rows give reason `uncertain_addition` (when `uncertain`) or `unresolved_send_guard`, with `run_id = g.run_id`;
  - `SELECT subject.video_id, old_run.id FROM <blocked subjects> subject JOIN legacy_run old_run ON <LegacySendVeto>` gives reason `ambiguous_legacy_evidence`.

  `by_reason` counts each video once, under the first of `uncertain_addition`, `unresolved_send_guard`, `ambiguous_legacy_evidence`.
- **Not ended:** `SELECT run_id, COUNT(DISTINCT video_id) FROM prod_member WHERE status IN ('running','interrupted') AND video_id IN <not_ended videos> GROUP BY run_id ORDER BY run_id`. Per-run counts may overlap.
- **Retained without a queue item:**

  ```sql
  SELECT COUNT(*), COALESCE(SUM(<RemovedByUser>), 0)
  FROM (SELECT id AS video_id FROM video WHERE final_outcome IN ('deferred','failed')) subject
  WHERE NOT <ActiveQueueItem>
  ```

### 3.3 Types

```go
type StrandedVideo struct{ VideoID, OriginRunID int64 }
type BlockReason struct{ Reason string; RunID int64 } // uncertain_addition | unresolved_send_guard | ambiguous_legacy_evidence
type BlockedVideo struct{ VideoID int64; YouTubeVideoID string; Reasons []BlockReason }
type RunVideos struct{ RunID int64; Videos int }
type StrandedReport struct {
    Requeue, RemovedByUser, NoOriginRun int
    AlreadyQueued  struct{ Videos, InErrorsQueue int }
    Blocked        struct{ Videos int; ByReason map[string]int; Items []BlockedVideo }
    NotEnded       struct{ Videos int; Runs []RunVideos }
    RetainedWithoutQueueItem struct{ Videos, RemovedByUser int }
}
func scanStrandedTx(ctx context.Context, tx *sql.Tx) (StrandedReport, []StrandedVideo, error)
```

## 4. Preview and confirm (package `pipeline`)

```go
type StrandedPreview struct {
    StrandedReport
    Available         bool
    UnavailableReason string // "" | startup_recovery_active | production_run_active | shutting_down
}
func (p *Pipeline) PreviewStranded(ctx context.Context) (*StrandedPreview, error)

type RequeueResult struct {
    Report              StrandedReport
    Requeued            int
    SkippedConcurrently int // planned - inserted
    Expected            *int
}
var ErrRequeueNotApplied     = errors.New("re-queue did not take effect")
var ErrRequeueOutcomeUnknown = errors.New("re-queue outcome could not be confirmed")
func (p *Pipeline) RequeueStranded(ctx context.Context, expected *int) (*RequeueResult, error)
```

**`PreviewStranded`:** takes no lock. `UnavailableReason` is `startup_recovery_active` while the gate is closed. Otherwise it is `production_run_active` when `productionRegistered(…, registeredRunIDs())` is true. It then runs `scanStrandedTx` in a `ReadOnly` transaction. The pipeline does not know about shutdown. The handler sets `UnavailableReason = shutting_down` and `Available = false` when the server is closing, which overrides any pipeline value.

**`RequeueStranded`.** `ctx` = `context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)`, supplied by the handler.

1. `refuseWhileRecovering()` → `ErrStartupRecoveryActive`.
2. `initiationMu.Lock()`; deferred unlock.
3. `productionMu.TryLock()`, or `ErrProductionRunActive`; deferred unlock. *(Amended 2026-12-11 by [ADR-045](../decisions/adr-045-admission-waits-briefly-for-an-ended-haul.md), not implemented: `p.acquireForAdmission(ctx, "requeue")`, which waits for a holder that has already ended, never refusing on its account (BR-017 AC23). After 30 s (inside the 2-minute context) it answers `503 production_ending_stalled`. A context end maps to the existing not-applied response. `initiationMu` becomes the context-aware initiation semaphore. `productionRegistered` here and in `PreviewStranded` skips registered runs whose terminal state is committed. See [ARS-013 §2.2.1](ars-013-run-initiation-schema-and-api.md#221-production-gate-and-the-ending-wait-added-2026-12-11-adr-045).)*
4. `productionRegistered(…)` → `ErrProductionRunActive`.
5. **Phase A:** a `ReadOnly` transaction runs `scanStrandedTx` and returns `report` and `plan`. A read error → `ErrRequeueNotApplied`.
6. If `plan` is empty, return `Requeued: 0` with nothing written.
7. **Phase B:** `qs.WithRetryTx(ctx, func(tx) error { n, err = qs.InsertRequeuedTx(ctx, tx, plan, now) })`. `WithRetryTx` begins a deferred transaction (`BeginTx(ctx, nil)`). Its first statement is the no-op write `UPDATE run SET id = id WHERE id = -1`, which takes SQLite's writer lock before `fn` runs. The wait for that lock is bounded by `busy_timeout`, and nothing retries the transaction. An error → `ErrRequeueNotApplied`. `queue.ErrCommit` → `ErrRequeueOutcomeUnknown`.
8. Log `stranded videos requeued` with `requeued`, `planned` and the counts (no video IDs).

   *Amended 2026-12-11 (ADR-027 Decision 11).* The line also carries three timings, each as an integer number of milliseconds (`Duration.Milliseconds()`, the repository's `_ms` convention):

   | Field | Measured from | To |
   |---|---|---|
   | `phase_a_ms` | just before the read-only `BeginTx` | after its `Rollback` |
   | `lock_wait_ms` | the call to `runTx` | the first statement of the phase B body. `WithRetryTx` runs the no-op write before the body, so this is the time spent waiting for the writer lock. |
   | `writer_lock_held_ms` | the first statement of the phase B body | `runTx` returning, so the commit is included. This is the same interval P1's seam measures. |

   With an empty plan there is no phase B. The line then carries `phase_a_ms` only and omits the other two.

   The line is logged at **WARN** instead of INFO when `writer_lock_held_ms ≥ 5000`, the store's `busy_timeout`. At that point a concurrent writer may have failed with `SQLITE_BUSY`. Take the threshold from the same constant or source as the DSN's `_busy_timeout`, not from a second literal.

   The two phase B failure lines (`stranded videos requeue not applied` when it comes from phase B, and `stranded videos requeue commit failed`) carry `lock_wait_ms` and `writer_lock_held_ms` when the body was entered. A phase A failure line carries `phase_a_ms`.

   No other field changes, and the line never carries video IDs. The log line itself is not part of the HTTP contract.

Lock order: `initiationMu` → `productionMu` → `runsMu`.

**`queue.Store.InsertRequeuedTx(ctx, tx, plan, now) (int, error)`.** For each chunk of at most 2,000 pairs, marshalled as a JSON array of `[video_id, origin_run_id]`:

```sql
WITH subject(video_id, origin_run_id) AS MATERIALIZED (
  SELECT CAST(json_extract(j.value, '$[0]') AS INTEGER),
         CAST(json_extract(j.value, '$[1]') AS INTEGER)
  FROM json_each(?1) j)
INSERT INTO deferred_item (video_id, run_id, deferral_reason, retry_after, retry_count, status, created_at)
SELECT subject.video_id, subject.origin_run_id, 'requeued_by_user', NULL, 0, 'pending', ?2
FROM subject
CROSS JOIN video v ON v.id = subject.video_id
WHERE v.processing_state <> 'completed'
  AND (v.final_outcome IS NULL OR v.final_outcome = 'not_yet_evaluated')
  AND NOT <ActiveQueueItem>
  AND NOT <RemovedByUser>
  AND NOT EXISTS (<HeldSendGuard>)
```

`?2` = `now.UTC().Format(time.RFC3339)`. It returns the sum of `RowsAffected` and writes nothing else.

Two parts of the text are performance requirements, not style. `CROSS JOIN` keeps the pairs as the outer loop and makes each video a primary-key lookup; a plain `JOIN` can make SQLite drive from the video table and rescan the pair list per video (§12, *Preview and confirm*). `MATERIALIZED` decodes the JSON once per pair; without it SQLite repeats `json_extract` at every use of `subject.video_id`, in the join and in each shared predicate. Neither changes which rows are inserted, the rechecks or the transaction.

## 5. Claiming in the existing order while quota remains (packages `queue`, `pipeline`; BR-035 AC14 amended)

### 5.1 Candidate list

The signature changes to `ListDeferredRetryCandidates(ctx, now time.Time, receivingRunID int64, limit int) ([]DeferredItem, error)`. The query keeps today's text (`retry.go:471–476`), including its selection, eligibility and `ORDER BY d.created_at, d.id`. It gains only two things:

```sql
-- appended to the existing WHERE clause
AND NOT EXISTS (SELECT 1 FROM run_video_outcome o WHERE o.run_id = ?receivingRunID AND o.video_id = d.video_id)
-- appended after the existing ORDER BY
LIMIT ?limit
```

`receivingRunID = 0` excludes nothing. With migration 026's `deferred_item_video_status` index, each correlated subquery is an index range.

**Order.** The order is unchanged: each eligible video's oldest outstanding row, ordered by `created_at`, then `id`. Current code never sets `retry_after` to a future time, so every row that current code writes becomes eligible when it is created. Creation order is therefore eligibility order, which is what amended AC14 requires.

- A claimed and released item keeps its `created_at`, and so its place.
- `run_video_outcome(run_id, video_id)` is the durable admission fence, not `retry_run_id` alone. Recheck it under the writer before any fresh claim, including direct/manual retry entry. An existing marker bars a new claim and reset; only an exact live receipt under §5.1.1 permits recovery, with no retry-count increment. A released previously claimed video is not an ordinary main-loop candidate of that receiving run, even if release cleared `retry_run_id`. On the integrated discovery path identify fresh native inputs by origin, and use durable receiving membership plus existing routability checks to exclude released foreign inputs from dispatch. Capacity-owned aggregate settlement without a live dispatch receipt is not a fresh claim or ordinary dispatch.
- The first draft's eligible-since order was withdrawn (ADR-027 Decision 5).
- Rows from older code that still have a future `retry_after` are counted once before release (§0 step 1). A non-zero count is a revisit trigger.

#### 5.1.1 Durable retry claim provenance

A claim of Deferred row 1 still names only row 1 after restart, even if row 2 now has the same owner. Membership prevents a second claim; the stored exact set identifies the first claim. Neither grants dispatch on its own. This contract realizes [authorization ADR-031](../decisions/adr-031-exact-retry-group-receipts.md) and preserves BR-011 restart and integrity handling, BR-014 removal, BR-035 Stop/handoff, BR-037 receiving and BR-039 finality. Implemented in migration `031` (claim, recovery, validation, failure sweep, Stop/Discard handoff) and the final POST admission fence (see [authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md#authority-at-guard-preparation-and-post-admission)). Legacy-cohort evidence and a real-binary upgrade proof on production-shaped data are separate release evidence.

**Storage.** Add nullable `retry_claim_provenance` (`TEXT`, default SQL `NULL`) to `run_video_outcome`. The `(run_id, video_id)` key supplies receiving run and video. Version 1 is a JSON object with exactly `version` (integer `1`), `deferred_rows` and `error_rows` (arrays of objects with exactly `id` and `origin_run_id`, positive signed 64-bit integers). Each array is sorted by strictly increasing row ID; at least one row is required across the two arrays. Queue kinds have separate ID spaces. Writers emit both arrays even if one is empty. Reject duplicate fields, unknown fields or versions, and invalid or noncanonical member sets. Compare decoded identities, not JSON whitespace or object key order. Do not store credentials, provider data, outcomes or mutable owner/status in this value.

**One writer.** The queue claim reserves the SQLite writer before checking eligibility, ownership, finality and receiving membership. For a fresh winner, take the exact eligible rows by ID and immutable origin, verify the same rows make the guarded owner/status transitions, insert the new membership row with its complete value, and apply the existing reset rules in the same transaction (and run creation where already composed). No receipt on a losing, rolled-back or unconfirmed claim. No receipt on final-close without a claim. Manual and automatic claims keep their distinct sibling rules. Initialize the value only on insertion by the fresh claim; never overwrite or fill it later. Outcome upserts, handoff, release and removal preserve membership and provenance, even when they change or clear `retry_run_id`. They do not update the claim set or add a sink to it.

**Recovery and ending.** Only an explicitly admitted recovery loads a receipt for processing; a same-owner claim lookup uses the same stored value, not a second claim. Live owner rows can nominate work or reveal an integrity problem, but cannot supply receipt members. Keep existing recovery order and include original members in the descriptor even if they are now terminal or missing. Disposed-only history is not a work candidate. Reconcile a committed handoff only from its existing proven disposition and exact source/sink history. [Authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md#exact-retry-ownership-receipt) defines writer-time checks and typed refusals. Failure retention and the shared [Stop/Discard handoff](ars-015-stop-run-and-deferred-handoff.md#21-claim-ownership) use the same provenance, including for released members that are no longer visible by owner. Membership plus current routing evidence must not turn a released retry into native work.

**Compatibility.** The additive migration leaves old values `NULL`. Do not backfill from current or historical owner pointers, counts or timestamps. Terminal history needs no receipt; a genuinely native member requires independent native authority, not just `NULL` or absence of a current owner. An unfinished member that needs exact retry authority but has no trustworthy receipt is an integrity failure, distinct from proved removal or storage I/O failure. No dispatch, claim reset, synthetic handoff or guard change for that work. Apply existing startup integrity rules without widening the time-limit exception; a marked run whose required handoff cannot be proved fails Stop settlement, is not resumed and is not skipped. A compatible rollout requires evidence that no such ambiguous unfinished cohort needs automatic recovery or settlement, or separately authorized remediation based on independent evidence. This is not authority to inspect or change live data.

**Migration order.** `028` remains the deployed baseline for this decision; Search `029` remains reserved for the real Search migration. Apply the receipt migration strictly after actual `029` and any intervening allocations. *(Amended 2026-11-20: `030` is allocated to the discovery source-failure table, [Discovery ARS-010](ars-010-durable-source-failure-record.md) §6, which has no dependency in either direction on this migration. The receipt migration takes the next number at integration under ARS-014 §6's rules, expected `031`.)* Allocate its number with the integration owner coordinating Search, Discovery and Capacity. No placeholder, renumbering, release-order change or migration over an omitted lower version. Stop older writers before migration; all writers that claim or settle must understand the new contract before production admission. Do not treat an older binary as a safe rollback writer or discard nonempty provenance to enable it.

**Required evidence.** Use the actual embedded migration chain on a clean database and on an upgrade from `028` through real `029`. Check old membership/outcomes, queue identities and history, guards, final-outcome triggers and Search state remain intact. Prove native and terminal legacy controls, and block dispatch and handoff of ambiguous unfinished legacy work after upgrade; include marked Stop and a current-format valid Stop as controls. Contrast SQL `NULL`, malformed JSON, duplicate members and unsupported versions; none can authorize work or be silently replaced. Inject a failure after claim writes but before commit: membership, provenance, owner transitions and reset are all absent on reopen. Reopen after confirmed commit: the exact mixed-kind set survives, an outcome upsert preserves it, and removing or releasing rows cannot shrink it or permit a same-receiver reclaim. Contrast a later eligible receiver and unchanged FIFO/due behavior. See the assembled counterexample and ordering proofs in [authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md#exact-receipt-and-admission-verification).

### 5.2 Run loop (variant K — decided 2026-11-11)

- `const retryClaimBatch = 500` (package `pipeline`).
- `createClaimedRunLocked`: if minimum-unit quota is known exhausted, create the run without claiming; otherwise `ListDeferredRetryCandidates(ctx, now, 0, retryClaimBatch)` then recheck claim eligibility under the writer. A preflight storage fault is not a quota result. A supported resume never calls it and is not a second initial claim.
- **Claim authority (corrected 2026-11-23, F7; ADR-027 Decision 5).** `mayClaim := !resumed && initiated_by ∈ {run_now, schedule}` is set once, when the execution starts. `resumed` is true for a Run Now resume admission (`admitLocked` resume branch) and for startup recovery (the row was `interrupted` when execution began). It is the same fact that selects the start checkpoint (`isResume`). It is not derived from `initiated_by`, membership, receipts, queue history or the run's past executions. `createClaimedRunLocked` and step 4 below, run only by an execution with `mayClaim`, are the only callers of a fresh deferred claim on the run path.
- `processDeferredItems(ctx, runID)`:
  1. `ids := ListRetryVideoIDs(runID)`. Run the metadata precondition for `ids` (§6.2), then each video's disposition. In a resumed execution, `ids` are the run's exact held receipts, restored under §5.1.1 recovery.
  2. Leave the loop if any of these holds:
     - `mayClaim` is false: the run's `initiated_by` is not `run_now` or `schedule`, or this execution is resumed;
     - `ctx.Err() != nil`;
     - the run's effective dispatch stop (§6.1.3) is `quota` or `accounting_or_integrity`, or the minimum-unit preflight `CanAfford(ctx, 1)` under the run scope returns a known refusal (reader R1);
     - an integrity/accounting fault blocks reliable admission or settlement, including a `RunDispatchStop` or `CanAfford` read error (propagate it as writer W3, do not treat it as quota).

     A non-quota provider failure does not otherwise leave the loop. In particular, fetch suspension and unrecovered authorization do not prohibit **local-only claim and settlement** while AC14's conditions hold. Section 6 governs what may run for those claims; claiming does not authorize a provider call.
  3. `items := ListDeferredRetryCandidates(ctx, now, runID, retryClaimBatch)`. If it is empty, leave.
  4. In `qs.WithRetryTx`, recheck the run row (`running`, `stop_requested_at` NULL, `dispatch_stop` not `accounting_or_integrity`; reader R2 in §6.1.3); if it fails, claim nothing and leave. Otherwise call `ClaimDeferredGroupTx` per item in list order. A lost claim (`claimed=false`) is skipped: the item was taken by a live owner at that moment.
  5. Go to 1.
- **A resumed execution** therefore runs step 1 only for its exact held receipts. It settles each once under its original ownership, with no new claim and no `retry_count` increment. It then leaves at step 2 before reader R1, and never reaches step 3 or 4. That holds after its held pass settles and while time, quota and a working provider remain. It writes nothing to any row it did not hold: no membership, receipt, reset, decision, outcome or provider work. An eligible Stop or Discard handoff or `requeued_by_user` item that the run never held stays pending and unchanged, first in order for the next new run (BR-035 AC14, BR-037 AC11). Native discovery in a resumed execution is unchanged (§5.1; ARS-018 §5).
- `RetryQueueEntry` uses the same `processDeferredItems`. Its `initiated_by` is `queue_retry`, so it never claims more.

Variant S, which would have changed step 2 and test B7, was rejected (Appendix A).

*(2026-11-22 hotfix: [quota-stop ARS-012](ars-012-provider-quota-stop-pacific-reset.md) §1 realizes the **quota** part of the run dispatch stop in step 2 and in §6.1. It is a ledger predicate over the run's `quota` rows in the current bucket. Until this batch loop is built, a run claims only at creation, and §1.4 there applies the minimum-unit preflight to that claim. The authorization stop and §6.2 are unchanged and still not built.)* *(2026-11-22, `rq-stop-arch`: §6.1.3 keeps that ledger predicate as the only source of the `quota` level and stores only the `authorization` and `accounting_or_integrity` levels, in `run.dispatch_stop`, migration `032`.)*

### 5.3 AC14 conformance argument

The run's claimed set is always a prefix of the created-at order, which equals the eligibility order (§5.1), less only these videos:

- videos owned live by another run, which are not eligible;
- videos this run already claimed;
- claims lost to a concurrent claimer.

The run leaves the loop on quota exhaustion, stop, interruption or shutdown, no remaining candidates, or a local integrity/accounting fault that prevents safe admission or settlement. Unclaimed rows are not written. Provider authorization refusal without an accounting/integrity fault is not that last case. Tests B6 and B7 check the claim order and the non-quota cases.

**Resumed executions (corrected 2026-11-23, F7).** Only the creating execution claims (§5.2 `mayClaim`). AC14 says that when Run Now resumes a run, the handed-over items do not have to be claimed "and they wait for the next new run". BR-037 AC11 gives re-queued items the same boundary ("runs that start as new runs"). A resumed execution, including startup recovery, settles only its exact held claims. It leaves every other eligible item unwritten and in place, so nothing is passed over, and the next new run's claim set is still a prefix of the order. Variant K is unchanged: it decides whether the creating execution keeps claiming after a non-quota provider failure, not who may claim. Test B3 and [ARS-015](ars-015-stop-run-and-deferred-handoff.md) Q3 check this boundary.

## 6. Metadata precondition, dispositions and the unavailable outcome

### 6.1 Metadata manager and read client (packages `youtube`, `metadata`, `cmd/server`)

**Raw item ids (critic F2).** `youtube.Client` gains `GetVideosWithReturnedIDs(ctx, ids) (details []VideoDetail, returned VideoIDs, err error)`, with `VideoIDs struct{ IDs []string; Complete bool }`.

- `returned.IDs` lists the `id` of every element of the raw `items` array of the successful response that names an identifiable requested ID, including items that `GetVideos` skips because `publishedAt` does not parse (`client.go:638–643`). An element with an explicit empty-string `id` names none and is skipped, which leaves `Complete` false (see the D7 bullet below).
- `Complete` is true only for an admitted, successfully accounted, successful response with a decoded top-level object and an explicitly present non-null `items` array, after every element has been structurally read and its nonempty, valid, unique ID matched to the requested set. An empty array is valid. A missing or null array, `{}`, `null`, non-array `items`, invalid item identity, duplicate/unrequested ID, truncated body, or nonempty/unusable `nextPageToken` is not complete for this by-ID request. Do not follow a token or infer omissions. An invalid envelope yields a typed invalid-response error; an incomplete identity set must not yield `absent` for any request. Already returned individually valid details may only be used when the envelope is valid and identities unambiguous; they cannot prove absence.
- **An element that names no ID (2026-11-24, D7).** An element of a valid envelope whose `id` is the empty string names no video. It does not make the envelope invalid, and it cannot make another element ambiguous. The client skips it, takes no detail or live status from it, and returns `Complete` false with the IDs and details of the elements that do name a requested ID, each attributed by its own ID. The manager then evaluates those peers (`fetched`, or `unusable` if a required field is missing) and marks every requested ID without an identifiable return `unusable`, never `absent`, because the set is not complete. Fetching is not suspended. This is the only identity defect that leaves the peers usable. A missing, `null` or non-string `id`, a malformed or unrequested ID, a duplicate ID or a repeated `id` member, a non-object element, a continuation token and a broken envelope still make the whole response an invalid response, and nothing from it is used. Ordinary discovery never uses an incomplete response: its prefetch treats a batch whose `Complete` is false as not supplied, as it treats an invalid response (§6.1.1).
- `GetVideos` keeps its signature and behavior.

```go
type FetchResult struct {
    Details  []TransientMetadata
    Returned []string // raw item ids of the successful response
    Complete bool     // validated complete response; safe to infer omission
}
type BoundFetcher interface {
    FetchMetadataBound(ctx context.Context, binding auth.AuthorizationBinding, videoIDs []string) (FetchResult, error)
}
type FetchStatus string // current | fetched | unusable | absent | quota_refused | authorization_pending | rate_limited | failed
```

`cmd/server`'s `metadataFetcher` implements `FetchMetadataBound` with `boundReadOptions(f.auth, binding, f.ledger)`, the given binding, and `GetVideosWithReturnedIDs`.

`FetchForEvaluation` takes the invocation binding and one input requirement per unique requested ID (fields required by the captured configuration and evaluation path). It returns a status keyed by ID and the run-scoped disposition described below, plus a separate typed error if local classification/persistence failed. A dispatch stop is not an input status.

`FetchForEvaluation` applies this order:

1. Mark `current` only for an unexpired local row supplying the actual required fields of this evaluation, not merely because `GetDisplayMetadata` returns a row. The caller supplies relevant input requirements from its snapshot; presence/validity is separate from value, including valid zero duration or empty description. Classify `final` and `partly_done` first (§6.2).
2. For the rest, take chunks of 50:
   - If the minimum-unit preflight reports known insufficiency, return `quota_refused` with zero attempts. A preflight/store error is a local integrity/accounting failure, not refusal. A positive estimate never overrides final admission or a previously known provider stop.
   - Otherwise call `FetchMetadataBound`.
     - **On success:** persist usable `Details` with Store A's TTL- and index-aware upsert, preserving true field presence and accepting an evicted/missing prior row. Do not count an update of zero rows as saved. Then, for each requested id:
       - in `Details` → `fetched`;
       - in `Returned` but not in `Details` → `unusable`;
       - not in `Returned` and `Complete` true → `absent`;
       - not in `Returned` and `Complete` false → `unusable`.
     - **On error,** carry the primary read fact, accounting error and renewal error separately. Apply the guarded read disposition below before per-ID status; never flatten a wrapped provider error into `failed` or `absent` when it carried a run-wide stop or auxiliary fault.

       Preserve earlier chunks' durably established inputs and settled outcomes. If the run enters an authorization stop, mark the rejected chunk's unresolved inputs and every unsent input that still requires a fetch `authorization_pending`, not `failed`, `rate_limited`, or `absent`. No debit for the unsent suffix. A previously available local input is not invalidated by the stop, but it does not permit a subsequent network operation. An invalid 2xx envelope or unusable item is not evidence of absence.

`absent` is produced only when the validated, complete successful response defined above does not include the ID. This is BR-037's definition of *not returned by YouTube*. Log a fixed `unusable` diagnostic and counts, not provider payload or identifiers.

Per-ID fetch statuses describe inputs, not permission to dispatch. The boundary also returns a typed run dispatch-stop result and separate primary/accounting/renewal facts whenever present. Propagate a typed auxiliary fault through the error result, not a `failed` input status that loses the enclosing disposition. Stop evidence and the fault survive all wrappers through the run owner. In a compound error, a known quota reason still forbids further claims and remains a deferral reason; an accounting fault controls fail-closed propagation. A renewal observation can preserve account status even when another retry is forbidden.

**One guarded Data API disposition for production phases.** Apply this on `videos.list`, uploads and discovery reads, and propagate the corresponding dispatch stop from guarded action results without changing mutation classification. The selected run dispatch scope controls all subsequent production Data API paths, including discovery continuation, enrichment and executor calls. A narrower fetch suspension is not a dispatch stop.

| Evidence | Processing effect and accounting |
|---|---|
| Durable Stop/selection cancellation | Stop/interrupt under the existing lifecycle. Preserve separate facts for any already admitted attempt. It is not a source-local failure or an admission to try another call. |
| Outer `ReadError.Accounting`, or local quota/admission/store integrity error | No further dispatch; keep conservative held cost, and propagate the fault through existing retain-before-fail/recovery. Preserve the primary category/disposition and a separate renewal fact if present. Never turn a known quota/auth reason into a fabricated video failure; never pretend a durable debit or usable response after failed accounting. |
| Authorization refusal, identity changed, unresolved rejection or unavailable renewal | Follow OC-006. Classify the current binding/revision; preserve typed reconnect-required versus temporary/unavailable cause. After acknowledged accounting, allow at most one identical read retry if the authorization boundary proves accepted current access for the **same** identity; account it independently. If no safe authorized continuation, close the run's dispatch scope, preserve authorization deferral, and let variant K continue local-only as applicable. Do not retry a mutation. A first rejection is not an authorization stop if the permitted read recovers. |
| Definitive quota refusal | Typed pre-admission refusal costs zero. A proved admitted quota rejection (`quotaExceeded` or `dailyLimitExceeded`, or equivalent registered classifier evidence) has one `quota` ledger attempt even with positive local headroom. Close the dispatch scope and stop further claims under AC14. Defer remaining API-dependent work under existing quota semantics; no immediate retry. |
| Other bounded provider transport/5xx/rate/invalid-response failures with usable authority and known accounting | Preserve existing fetch-chunk suspension and local variant K. A rate limit does not imply quota exhaustion; no call contrary to applicable pacing. An independently ready video may continue only if the actual operation can pass the same authorization, pacing and quota guards; local claiming itself does not grant dispatch. |

Attribute each admitted send to its actual operation under the bound ledger owner. Persist the run-level known stop before proceeding beyond the boundary; on compatible same-run recovery reuse it. A provider quota stop is persisted by its own `quota` ledger row and is read back from it; there is no separate copy to reconstruct (§6.1.3). Check the stop before any run-owned provider work, including metadata lifecycle refresh and renewal for a new protected request, not just at the next batch. Retain any already-known accounting fault and separately known quota/auth facts; if the local store cannot record or reconcile them, fail closed in the current process using existing retention/recovery. Do not treat unknown accounting as a positive bank of quota or successful result. These rules do not claim crash-complete accounting for a request whose send and result were never durably captured (authorization ADR-033). A fresh eligible run performs ordinary authorized admission again.

### 6.1.1 Legacy Store A defaults (decided 2026-11-19, review `516b34d2` F1; clarified after critic `ses_e0cc26e27ffeKGNU9EOMRb4itV`)

Before the corrected writers, `Store.Refresh` (through the `FetchMetadata` adapter) and discovery's `upsertTransientMetadata` stored `''` for a missing description or channel name and `0` for a missing or unparsable duration. Discovery does this whenever its metadata prefetch is quota-refused or fails, which is the same population that becomes quota-deferred receiving work. A stored row does not record which writer produced it, so in an old row a real empty description or real zero duration cannot be told apart from a fabricated one. Step 1's presence rule (non-`NULL` is present) would otherwise accept those defaults as real inputs.

**Decision.** Clear the legacy defaults once, as SQL statements in a numbered migration:

```sql
UPDATE transient_metadata SET description      = NULL WHERE description      = '';
UPDATE transient_metadata SET channel_name     = NULL WHERE channel_name     = '';
UPDATE transient_metadata SET duration_seconds = NULL WHERE duration_seconds = 0;
```

- **Which migration.** Put the statements in the receipt-provenance migration of §5.1.1, the first receipt migration after the discovery source-failure migration `030` (amended 2026-11-20; `030` creates one unrelated table and has no `FetchForEvaluation` caller). The receiving claim path, the first production caller of `FetchForEvaluation`, needs that migration before it may claim (§5.1.1 *Migration order*). It takes no new number and keeps the fixed order (`029`, `030` source failures, then receipt, then the Discovery page/scope migration). If integration splits or reorders those migrations, the statements go in the earliest migration that must be applied before any production `FetchForEvaluation` caller can run. They never go in a later one.
- **Fallback home.** Suppose the release that enables the first production `FetchForEvaluation` caller contains no receipt-provenance migration, for example because that work was dropped or deferred. Then the statements go in a dedicated data-only migration, numbered by the integration owner after the actual `029` and any numbers already allocated. It must be applied before that caller can run. It has no down step that restores values. Do not skip the clearing because the receipt migration is absent, and do not move it into a Go startup step.
- **Writer boundary.** The binary that carries the migration must also contain the corrected writers. Discovery `persist`, the `FetchMetadata` adapter with `Store.Refresh`, and `Store.Upsert` callers keep the true field presence reported by the by-ID read (`VideoDetail.Present`). They store every supplied value as it is, including a real `''` description and a real zero duration such as `P0D`, and write `NULL` only for a field that was not supplied or was invalid. The rule is "no default for an unsupplied field", not "never store `''` or `0`". §5.1.1 already requires older writers to be stopped before migration. So no legacy writer runs after the clearing.
- **Discovery prefetch failure.** A typed invalid-response result for a discovery `videos.list` batch means the batch supplied no details. Those videos keep their listing title, published date and thumbnail, and their description and duration are `NULL`. Discovery continues with later batches and with persisting the page. It does not return an error for the whole discovery pass and does not substitute defaults. Quota, authorization, accounting and interruption results keep their existing dispositions (§6.1 table and Discovery ARS-009 §3).
- **Exact scope.** Only those three columns change, and only where they equal the default. Do not change `title`, `fetched_at`, `refreshed_at`, `expires_at`, `expired_at`, `is_active`, row count or TTL. None of the three columns is in the `029` title-search update trigger (`UPDATE OF video_id, title, is_active, expired_at, fetched_at, expires_at`), so the search index is untouched. Every reader already scans these columns as nullable.
- **Why titles are not cleared.** The defaulting paths above do not fabricate a title. When the prefetch fails, discovery falls back to the listing title, not `''`, so there is no identified population of fabricated empty titles. A YouTube title is never legitimately empty, so the ambiguity this section resolves does not arise for titles. Clearing `title` would also fire the `029` search purge trigger and change which rows are indexable, for no demonstrated benefit. Revisit this if an upgraded database is found with `title = ''` rows.
- **How a cleared field behaves.** The effect depends on the path that reads it:
  - *Readiness-gated paths* (`FetchForEvaluation` callers): a `NULL` field that the evaluation requires is not `current`. The bound fetch reads it again and `UpsertFetched` stores the real value.
  - *Ordinary routing* (not gated by readiness): a `NULL` duration or description means **no match**, not "unavailable". A duration minimum or maximum exclusion does not exclude the video, and a condition on that field does not match (`router/engine.go`). This is the existing `NULL` behavior, applied to rows that previously held a fabricated `0` or `''`. Dry-run, Replay and Backtest over those old rows behave the same way. Display shows no value instead of an empty one or `0:00`.
  - *Resumed legacy runs (`action_authority_version = 0`)*: `admitLegacy` (`pipeline/authority.go`) is read-only. When an enabled route's snapshot has a duration minimum or maximum exclusion, it requires a non-`NULL` duration. A cleared duration therefore raises an authority error, and the run takes the existing `retainAuthorityFailure` path. Its unfinished videos are retained, not evaluated against `0`, and no re-fetch happens. This is the retention cost of the clearing for any path that continues a version-0 run. It is the same outcome as the row expiring under TTL, and it fails closed. It is accepted, because evaluating against a value that may be fabricated would violate the presence rule. Startup recovery and Run Now resume do not continue version-0 runs automatically (authorization ADR-034), so the cost arises only on a path that continues one explicitly.
- **Cost of the ambiguity.** A real `''` or `0` in an old row also becomes `NULL`. On readiness-gated paths that costs one accounted `videos.list` unit per 50 such IDs, only when a rule actually needs the field. No decision ever uses a fabricated value.
- **One time only.** The migration version is the marker. Do not add a startup step, a recurring sweep or a read-side rule that treats `''` or `0` as missing. Any of those would erase real values that the corrected writers store later.

**Rejected.** *TTL expiry alone:* no caller of `FetchForEvaluation` exists yet, but the receiving consumer is being built now and can ship well within the 30-day TTL. Rows that discovery wrote with defaults after a quota-refused prefetch are exactly the queued work it reads, and nothing enforces a 30-day wait. *Treat rows written before a cutoff as not ready:* this needs a durable epoch, which is itself a migration or setting. It also needs a permanent read-side rule. And `fetched_at` does not reliably identify the writer, because discovery stamps a resumed run's original start time. *Provenance column:* this needs a migration, a value from every writer and a check in every reader, all kept forever to handle a problem that lasts one TTL. It also still cannot classify old rows any better than clearing them.

**Required evidence.**

1. **Upgrade.** Upgrade from `028` through the real `029` to this migration, using seeded rows: legacy `''`/`0`/`''`, real non-empty values, already `NULL`, an expired row and an indexed title. Only the defaulted cells become `NULL`. All other columns, the row count, the `title_search` rows and their rowids are unchanged.
2. **Re-fetch.** On a cleared row, `FetchForEvaluation` with a description or duration requirement makes exactly one bound call and returns `fetched`. A returned real `''` and `P0D` are stored as non-`NULL`, and the next call returns `current` with zero attempts.
3. **One time.** After the next startup, a real `''` written by `UpsertFetched` survives, because the migration does not run again.
4. **Missing fields.** The corrected writers' tests show that a quota-refused discovery prefetch, and a refresh with missing fields, store `NULL`.
5. **Real values.** A successful discovery prefetch whose by-ID response supplies a real `''` description and `P0D` duration stores both as non-`NULL` (`''` and `0`). A later `Store.Refresh` through the `FetchMetadata` adapter, with the same real values, keeps them non-`NULL`.
6. **Invalid response.** A discovery prefetch batch that receives a typed invalid by-ID response persists those videos with `NULL` description and duration and their listing title, then continues with the next batch and the page commit. Contrast quota refusal and authorization refusal, which keep their existing dispositions.
7. **Ordinary routing.** With `NULL` duration and description, a duration minimum or maximum exclusion does not exclude the video and a condition on those fields does not match. A version-0 run with a duration exclusion and a cleared duration takes `retainAuthorityFailure` with no provider call.
8. **Release chain.** The embedded migration chain of the binary that enables the first production `FetchForEvaluation` caller contains these statements, in the receipt migration or the fallback migration.

### 6.1.2 Live-status additions (BR-042, amended 2026-11-19)

[Live ARS-011](ars-011-live-status-read-classification-and-deferral.md) §2–3 extends this read. Nothing above changes for a requirement without `Live`.

- `GetVideosWithReturnedIDs` sends `part=snippet,contentDetails,liveStreamingDetails`. `VideoIDs` gains `Live map[string]LiveStatus` (`none`, `live`, `upcoming`, `unconfirmed`), with one entry per returned ID. It is computed before the `publishedAt` skip, by the fail-closed rules of Live ARS-011 §2. Envelope validation, `Complete` and `absent` are unchanged, and so is `GetVideos`.
- `InputRequirement` gains `Live bool`. A stored row never makes a `Live` requirement `current`, so the ID is always read, even when its other inputs are held.
- Two fields carry the classification alongside `Statuses`:
  - `FetchResult.Live`, which `FetchMetadataBound` copies from `returned.Live`;
  - `FetchOutcome.Live`, which holds only IDs returned by a read in this call.

  Per-ID statuses keep the meanings above. The Store A schema and its writers are unchanged. The caller records the result on the run's own row (Live ARS-011 §4).
- Cost: a claimed open or partly-done item is read on every run that claims it, even when its route inputs are current ([Live ARD-008](../design/ard-008-fresh-live-status-gate.md) *Consequences*).

### 6.1.3 Run dispatch stop: storage, writers and readers (decided 2026-11-22, Plan node `rq-stop-arch`)

**What it decides.** §5.2 step 2, §6.1 and §6.2 need a run-scoped stop with three levels: `authorization` < `quota` < `accounting_or_integrity`. This section says where each level is stored, who writes it and who reads it. The `quota` level already exists on `main`: [quota-stop ARS-012](ars-012-provider-quota-stop-pacific-reset.md) §1 (PR #9) derives it from the run's own `quota` ledger rows. The other two levels have no storage today. So:

- **`quota` is derived from the ledger and never stored.** The ledger is the only source of truth for "this run is quota stopped".
- **`authorization` and `accounting_or_integrity` are stored** in a new nullable column, `run.dispatch_stop`. They can only be raised.
- **The effective stop** is the higher-ranked of the stored value and the derived quota level.

**Example.**
- Run 70 claims 500 videos. Renewal fails during a metadata chunk, and the permitted same-identity retry does not recover. The pipeline raises `run.dispatch_stop` to `authorization` in the transaction of the first `authorization_pending` settlement. Run 70 keeps claiming and settling locally (variant K) but makes no further YouTube request. The stored value stays for the rest of run 70's life, including after a restart.
- Run 71 has no authorization problem. An insert is answered `403 quotaExceeded`. `Hold.Finalize` commits the `quota` ledger row (PR #9), and from that commit run 71's effective stop is `quota`. Nothing is written to `run.dispatch_stop`. After the next Pacific midnight, a same-run resume of run 71 can dispatch again, as PR #9 already allows.

**Why quota is not stored (alternatives).**

| Option | Result |
|---|---|
| **A. Derive quota from the ledger; store only the other two levels (chosen)** | One source of truth. It reuses PR #9's tested predicate, its restart behavior and its Pacific bucket unchanged. There is no copy that can disagree with admission and no recovery writer that rebuilds the copy after a crash. |
| B. Write `quota` to the column alongside the ledger row | Two facts for one meaning. The column is raise-only for the run's life, but the ledger stop ends at the reset. After a reset, the claim loop (reading the column) and admission (reading the ledger) would disagree. It also needs the recovery writer that Discovery ARS-009 had to add for the crash between the ledger row and the column write. It loses. |
| C. Make PR #9's predicate lifetime-wide to match a sticky column | It changes shipped behavior: a same-run resume after the reset could no longer dispatch. No requirement asks for that, and Discovery's reason for a sticky value ("no clearing writer, no reset-time evidence") does not apply to a derived value, which has neither. It loses. |
| D. Store nothing; derive every level | Not possible. An authorization stop depends on OC-006's retry outcome, and an accounting fault means the ledger itself may be unreliable. Neither can be read back from the ledger. §6.2 needs both to survive a restart ("restored authorization stop"). |

A **known local-budget refusal** (the minimum-unit preflight, with no ledger row) is not a run stop and is not stored. `CanAfford` evaluates it fresh at every check, so it holds for as long as it is true and ends when the budget allows again. This is PR #9's existing behavior.

#### Schema: migration `032_run_dispatch_stop.up.sql` (Plan node `rq-stop-schema`)

`032` is the next free number on `main` (latest `031`; PR #9 added none). Under the central allocation rule the number is final when PR-R rebases for merge: if another migration lands first, this file takes `max + 1` and keeps the same content. It is one forward file with no down file, like `029`–`031`.

```sql
-- Run dispatch stop (run-initiation ARS-017 section 6.1.3). The run has proved
-- it must not start another run-owned YouTube request. Only the two levels that
-- cannot be read from the quota ledger are stored; the quota level is derived
-- from the run's own quota_ledger rows (quota-stop ARS-012 section 1) and is
-- never written here. NULL means no stored stop; old runs stay NULL.
ALTER TABLE run ADD COLUMN dispatch_stop TEXT
    CHECK (dispatch_stop IS NULL OR dispatch_stop IN ('authorization', 'accounting_or_integrity'));

-- Raise-only: authorization (rank 1) may become accounting_or_integrity
-- (rank 3); nothing lowers or clears a stored value.
CREATE TRIGGER run_dispatch_stop_raise_only
BEFORE UPDATE OF dispatch_stop ON run
WHEN OLD.dispatch_stop IS NOT NULL AND (
    NEW.dispatch_stop IS NULL OR
    (CASE NEW.dispatch_stop WHEN 'authorization' THEN 1 ELSE 3 END) <
    (CASE OLD.dispatch_stop WHEN 'authorization' THEN 1 ELSE 3 END))
BEGIN
    SELECT RAISE(ABORT, 'run dispatch_stop cannot be lowered or cleared');
END;
```

- **No backfill.** Every existing run reads `NULL`. No `quota` value is ever valid in the column. The CHECK refuses it, so a writer cannot create a second quota fact by mistake.
- **Schema steps.** `widenRunStatusCheck` edits the `run` definition in place by replacing the status CHECK substring. An added column does not touch that substring, so the step still applies on a fresh install (where it runs after `032`) and is skipped on an upgraded database. The rq-stop-schema test checks both.
- **Revisit trigger.** If a requirement later needs a quota stop that outlives the reset, or a stored "stopped on the local budget" fact, add it as its own fact. Do not add `quota` to this CHECK: a CHECK change on `run` needs another `writable_schema` step.

#### Ranks and the effective stop

| Level | Source | Rank | Claims afterwards (§5.2) | Provider requests afterwards |
|---|---|---|---|---|
| none | — | 0 | allowed | allowed under ordinary admission |
| `authorization` | `run.dispatch_stop` | 1 | allowed: local-only claiming and settlement (variant K) | none |
| `quota` | `EXISTS (SELECT 1 FROM quota_ledger WHERE run_id = ?R AND date = ?D AND outcome_category = 'quota')`, D = current bucket | 2 | none | none in bucket D |
| `accounting_or_integrity` | `run.dispatch_stop`, or the in-memory latch below | 3 | none | none |

**Effective stop** = the highest rank among the stored value, the in-memory latch and the derived quota level. A compound error raises to its highest level. A settlement already committed under a lower level (for example `authorization_pending`) stays as it is.

**One read function (package `quota`).**

```go
type DispatchStop int // StopNone, StopAuthorization, StopQuota, StopAccountingOrIntegrity (rank order)

// RunDispatchStop returns the effective stop of the run in ctx's run scope
// (quota.WithRun). Without a run scope it returns StopNone. Any read error is
// returned as an error; the caller treats it as accounting_or_integrity.
func (l *Ledger) RunDispatchStop(ctx context.Context) (DispatchStop, error)

// LatchRunStop raises the in-memory stop of ctx's run scope. It never lowers it.
func LatchRunStop(ctx context.Context, s DispatchStop)
```

- It reads `run.dispatch_stop` by primary key and PR #9's `runStopped` predicate for the current bucket (the same `bucketCalculator` as `CanAfford`), and combines them with the latch.
- **The latch** is a raise-only value in the run scope that `quota.WithRun` already creates (it becomes a small struct instead of a bare run ID). It survives `context.WithoutCancel`. A new execution (resume, restart) starts with a fresh latch and reads the stored value again. The latch exists only for a stored write that failed.
- PR #9's checks inside `Acquire` and `CanAfford` stay unchanged. `Acquire` remains the atomic quota check under `l.mu`.

#### Writers

Only the run's own production execution writes, under the SQLite writer, in a transaction with no provider I/O. Simulations (dry run, Replay, Backtest) never write and always read `NULL`. The statement is:

```sql
UPDATE run SET dispatch_stop = :v
WHERE id = :run
  AND (dispatch_stop IS NULL OR
       (CASE dispatch_stop WHEN 'authorization' THEN 1 ELSE 3 END) <
       (CASE :v WHEN 'authorization' THEN 1 ELSE 3 END));
```

Zero affected rows is not an error: an equal or higher stop is already stored. It is `state.Store.RaiseRunDispatchStopTx(ctx, tx, runID, level)`. Passing `StopNone` or `StopQuota` is a programming error and returns an error without writing.

**Order of every write:** first `quota.LatchRunStop(ctx, level)`, then the stored write. The stored write commits before the execution starts another run-owned provider request. If it fails, the latch still holds the stop, the execution makes no further provider request, and the classified SQLite error propagates under existing retention (fail closed).

| # | Writer | Level | Transaction |
|---|---|---|---|
| W1 | §6.2 precondition, when `FetchForEvaluation` returns a typed authorization disposition (OC-006: no safe authorized continuation) | `authorization` | The `WithRetryTx` of the first `authorization_pending` settlement it causes; its own `WithRetryTx` if it causes none |
| W2 | Executor, when an action result is `MutationNotIssued` with `DispatchRefusalAuthorization` (a mutation is never retried, so there is no safe authorized continuation). Raising is idempotent, so a refusal that R0 produced from an existing stored stop writes zero rows | `authorization` | The transaction that defers the action as `authorization_pending` (`executor.go` handoff) |
| W3 | Any run-owned path that sees an outer `ReadError.Accounting`, `auth.ErrQuotaAccounting`, a `CanAfford` or `RunDispatchStop` error, or another fault that prevents reliable admission or settlement | `accounting_or_integrity` | Its own `WithRetryTx`, best effort (the store may be what failed); the latch is authoritative for this execution |
| W4 | Discovery reads (PR-D, [Discovery ARS-009](ars-009-durable-discovery-page-handoff.md) §1.2) | as W1 and W3 | as W1 and W3 |
| — | Provider quota refusal | `quota` | **No write.** The `quota` ledger row committed by `Hold.Finalize` or `RecordAttempt` (PR #9) is the stop. If that row cannot be written, the result is an accounting fault, which is W3. |

There is **no recovery writer.** A same-run resume reads the stored levels and derives quota from the ledger. The crash window between a provider quota response and its ledger row is the one PR #9 already accepts (authorization ADR-033): at most one more request, which is refused and then stops the run.

#### Readers

| # | Point | Reads | Effect |
|---|---|---|---|
| R0 | **Admission choke point.** `auth.Service.dispatchScoped`, at the top of each loop iteration, **before `Resolve`**, when `ledger != nil` | `ledger.RunDispatchStop(ctx)` | `StopQuota` → `ErrQuotaRefused` (zero cost, as PR #9's `Acquire` refusal). `StopAuthorization` → new `auth.ErrRunAuthorizationStopped`, which `auth.IsPreAdmissionAuthorizationRefusal` accepts, so existing callers map it to `DispatchRefusalAuthorization` and `authorization_pending`. `StopAccountingOrIntegrity` or a read error → joined with `ErrQuotaAccounting` (fail closed). No renewal, no hold, no request. |
| R1 | §5.2 step 2, before each batch, in the creating execution only (a resumed execution has already left at `mayClaim`) | `RunDispatchStop(ctx)`, then `CanAfford(ctx, 1)` with the run scope | Leave the loop for `quota` or `accounting_or_integrity`, or when `CanAfford` refuses (the local budget, which also includes PR #9's run stop). A read error leaves the loop and propagates as W3. `authorization` does not leave the loop. |
| R2 | §5.2 step 4, the claim's `WithRetryTx` | The run row recheck also reads `dispatch_stop` | Claim nothing and leave if it is `accounting_or_integrity`. `authorization` still claims. The quota level is not re-read here. R1 evaluated it from the ledger just before, with no provider I/O in between, and only this run's own sequential execution writes this run's `quota` rows. |
| R3 | `createClaimedRunLocked` (initial claim) | Unchanged: PR #9's unscoped `CanAfford(ctx, 1)` | A fresh run has no stop. A supported resume is not a claim and claims nothing later either (§5.2). |
| R4 | §6.2 precondition, at the start of each claimed pass and before each `FetchForEvaluation` call | `RunDispatchStop(ctx)` | Classify with the effective stop before fetch suspension, a nil binding or the readiness backstop (§6.2). `authorization` → no fetch; inputs that need one are `authorization_pending`. `quota` → `quota_refused`. `accounting_or_integrity` → propagate. |
| R5 | `FetchForEvaluation`, before each chunk's minimum-unit preflight | `m.ledger.RunDispatchStop(ctx)` | Return the typed run disposition with zero attempts for this and every later chunk. The manager never writes the stop; its caller does (W1, W3). |
| R6 | Executor, before guard preparation for each action, next to the existing `CanAfford` pre-checks (`executor.go:344`, `:370`) | `e.ledger.RunDispatchStop(ctx)` | No guard preparation. `authorization` → `authorization_pending` deferral. `quota` → existing `deferActions` with `quota_exhausted`. `accounting_or_integrity` → fail closed. |
| R7 | `state.Store.ClaimPlaylistSend`, in its writer transaction | Its existing `SELECT … FROM run` also reads `dispatch_stop` | Any non-`NULL` stored value → new `state.ErrPlaylistSendDispatchStopped`, before any guard write. The executor then reads the effective stop (R6) to choose the disposition. The quota level is enforced by R0 and by `Acquire`. |
| R8 | Discovery engine and prefetch (PR-D) | `RunDispatchStop(ctx)` | Discovery ARS-009 §1.2. |

R0 is the backstop that makes a missed call site safe: every guarded run-scoped request, including metadata lifecycle refresh, live-status and capacity reads, and the token renewal that `Resolve` would start, passes it. R1–R8 are still required, because they choose the correct disposition (for example `authorization_pending` rather than a generic release) and avoid local work that would only be refused. Run 58 is the evidence for a choke point: a stop that depended on each call site let 199 requests through.

**Cost.** One primary-key read of `run` and PR #9's indexed `EXISTS` per check. Both are local SQLite reads, small beside a YouTube request.

**Not readers:** floors and eligibility, fresh runs, Errors, analytics and simulations. Run Detail reads the stop only through Discovery ARS-009's derived acquisition state.

#### `NULL`, legacy and lifetime

- `NULL` means no stored stop. It does not grant dispatch: admission still applies the derived quota level, `CanAfford` and authorization.
- Runs from before `032` read `NULL`, with no backfill. A run that a `031` build stopped for authorization, then resumed on a `032` build, has no stored stop. It meets the authorization boundary again, and OC-006 decides again.
- A stored level lasts for the run's life. Run Now resume, startup recovery, Stop, Discard and terminal writes never lower or clear it (the trigger refuses).
- The derived `quota` level lasts for the bucket in which its ledger row was written, as PR #9 specifies.
- A fresh run starts with no stop and performs ordinary authorized admission.

#### Required evidence (added to §11.7 as S1–S8)

- **S1 schema:** clean install and upgrade from `031` with rows. Old runs read `NULL`. `'quota'` and any unknown value are refused by the CHECK. Lowering or clearing is refused by the trigger; `authorization` → `accounting_or_integrity` is allowed. `028` triggers, the `029` search index and `031` receipts are intact. `widenRunStatusCheck` is idempotent on both paths.
- **S2 effective stop:** for each combination of stored value, latch and a `quota` row in the current bucket, `RunDispatchStop` returns the highest rank. A `quota` row from the previous bucket gives `StopNone` after the reset. An unscoped context gives `StopNone`.
- **S3 choke point:** with each level set, a guarded read and an insert through the real `dispatchScoped` make zero requests, zero renewals and zero ledger rows, and return the mapped error (`ErrQuotaRefused`, `ErrRunAuthorizationStopped`, `ErrQuotaAccounting`). Another run and an unscoped call in the same bucket are admitted.
- **S4 authorization, variant K:** the receiving proof of §6.2, plus: `dispatch_stop='authorization'` is committed with the first `authorization_pending` settlement; later batches are still claimed and settled locally in the creating execution; zero further provider requests. Reopen the database and resume: the stop is read back, the held live receipts settle `authorization_pending` with no request, and the resumed execution claims no further batch (§5.2).
- **S5 quota without a stored write:** an admitted `quota` attempt during a metadata chunk. The column stays `NULL`. R1 leaves the claim loop, unsent inputs are `quota_refused`, and no second request is made. On a same-run resume in the same bucket there is still no request; after the reset the run is admitted again for its own held work, and it claims nothing new (§5.2).
- **S6 accounting:** inject a ledger read error and, separately, a failure of the stored write itself. In both cases there are zero further provider requests in that execution and the error propagates. With the stored write working, a later resume reads `accounting_or_integrity` and makes no request.
- **S7 per-call readers:** with a stale in-process view, R2 refuses a claim under a stored `accounting_or_integrity` and R7 refuses `ClaimPlaylistSend` under any stored value, each inside its writer transaction with no guard or membership write.
- **S8 simulations:** a dry run, Replay and Backtest never write the column; no stored level. A dry run can still derive a quota stop from the ledger.

#### Write boundary for `rq-receiving-readiness`

This section adds two files to that node's write surface: `internal/quota/quota.go` (`DispatchStop`, `RunDispatchStop`, `LatchRunStop`, the run-scope struct) and `internal/auth/service.go` (R0 and `ErrRunAuthorizationStopped`), with their tests. The persistence (`RaiseRunDispatchStopTx`, R7) stays in `internal/state`. The migration and its test are `rq-stop-schema`'s.

### 6.2 Pipeline precondition (per claimed pass)

- **BR-039 first (§15):** classify each video of `ids` with `state.ClassifyVideoTx`. Only `open` videos enter this precondition and its dispositions. `final` videos are closed and `partly_done` videos are continued, as ARS-018 §5 and §7 say.
- **A saved decision is not hydrated (2026-11-24, assessment `771112e4` F4).** An `open` receipt whose receiving run already finished its evaluation (the claim reset the video to `not_yet_evaluated`, so a state past `not_yet_evaluated` and `evaluating` is the receiving run's own) keeps that decision. It makes no input read, so no `absent`, `failed`, `unusable` or late-expiry answer can settle it as unavailable, release it or fail it, and `processRetryVideo` skips the exclusion gate, duplicate detection and routing and continues with the saved decision's outstanding action under the existing guard and send rules. This holds only without a run dispatch stop; under a stop the receipt takes the stop's disposition below, which makes no provider request. An unfinished evaluation (`not_yet_evaluated`, or `evaluating` with a persisted prefix of decisions) is unchanged: real inputs, then the table.
- Before handling open or partly-done receipts, resolve any current or restored run dispatch stop as in §6.1, with `RunDispatchStop` (§6.1.3 reader R4; writers W1 and W3). Classify incomplete work with that fact **before** consulting generic fetch suspension, a nil binding or a readiness-backstop result. In particular an authorization stop wins over `failed` or unchanged release for missing inputs, even if a prior batch had already suspended fetching. If there is no recorded stop and the binding is absent, obtain the typed authorization disposition at the existing admission boundary; a malformed per-call setup is a local fault, not proof that the user must reconnect.
- Without an effective run-wide stop, check current inputs and fetch the rest for `open` videos. A non-quota `rate_limited` or `failed` metadata result suspends further metadata fetches for the rest of the run, across batches (B7, §11.6), according to §6.1; `unusable` alone does not. The suspension is in memory, keyed by the run in the context's quota scope; a dispatch stop is resolved before it. This generic fallback assigns `failed` only to otherwise unclassified inputs. Quota and accounting faults follow §5.2; a pure authorization stop permits further local claims under variant K, in the creating execution only (§5.2), but no further provider work.
- Under an authorization stop, apply the same `authorization_pending` settlement below to receipts for the unsent suffix, to later locally claimed receipts, and to unfinished exact live receipts restored after restart. Already committed final results reconcile or acknowledge under BR-039; do not rewrite settled receipt history as authorization deferral. An otherwise-ready video may settle only under existing local rules that require no provider work. If an open video still needs metadata or an otherwise authorized network operation cannot start, defer the real unfinished work. For a partly-done video retain only its outstanding work with the original decision and existing exact target/guard authority; do not hydrate it, reroute it or issue a new send. A previously issued or uncertain mutation keeps its established disposition and guard; this table is not a means of reopening, releasing or reinterpreting it. A concurrent accounting/integrity fault still closes dispatch and further claims; preserve established authorization deferral facts without forcing unsafe settlement or swallowing the auxiliary fault.
- `requeued(v)` := `EXISTS (SELECT 1 FROM deferred_item WHERE id IN <receipt.Deferred ids> AND deferral_reason = 'requeued_by_user')`.

| Status | `requeued(v)` | Otherwise |
|---|---|---|
| `current`, `fetched` | `processRetryVideo` | same |
| `quota_refused` | `deferRetryForInputsTx(…, quota_exhausted)`; report a quota refusal | same |
| `authorization_pending` | Exact `authorization_pending` deferral under the protocol below; no generic release or unavailable result | same |
| `rate_limited` | `deferRetryForInputsTx(…, api_rate_limited)` | same |
| `failed` | `RequeueRetryReceiptTx` (released unchanged); one log line per failing read (not per video), `diag.Encode(err, "routing", "load_metadata")` with a count of the pass's released inputs | same |
| `unusable` | `RequeueRetryReceiptTx` (released unchanged); no outcome; fetching not suspended | same |
| `absent` | `commitUnavailableTx` (§6.3) | retry-failure transaction (`FinishRetryFailureTx` + `recordRetryVideoFailureTx`) with message `diag:v1 phase=routing operation=load_metadata code=video_unavailable` |

**`deferRetryForInputsTx(ctx, tx, runID, videoID, receipt, reason)`** runs in one `WithRetryTx`:

1. `ValidateRetryReceiptTx`;
2. `TransitionRunVideoStateTx(not_yet_evaluated → evaluating)`;
3. `TransitionRunVideoStateTx(evaluating → deferred, FinalOutcomeDeferred, &reason)`;
4. when the receipt has no owned Deferred row, establish the appropriate pending Deferred sink without changing the owned Error rows or adding the new row to the receipt;
5. call `AcknowledgeRetryDeferralReceiptTx(receipt)` to return owned Deferred rows to pending and resolve the exact owned Error rows. Do not resolve or release them before acknowledgement revalidates the receipt.

A same-owner resumed claim that is already past `not_yet_evaluated` uses its current state on an allowed edge.

The item keeps its original `deferral_reason` (for example `requeued_by_user`) while the run outcome records the deferral reason. How the Deferred view shows this is for the Designer to decide (ADR-027 Findings). Nothing is changed here.

**Authorization-stop receipt settlement.** In `WithRetryTx`, revalidate the exact live receipt, finality, and the run's authority to settle locally. For open work blocked before evaluation, use `deferRetryForInputsTx`. For other independently authorized unfinished work prevented from sending, use the existing disposition/receipt handoff at the current state without re-running evaluation or writing an attempted action. The receiving-run video outcome is `deferred` with `deferred_reason=authorization_pending`; the separate vetted reconnect-required or temporary/unavailable cause is typed and written to the run-correlated log when it is known (§12), while the durable facts are the stored stop, the exact receipt and this outcome. A restored stop alone does not identify its original cause, and none is reconstructed after a restart. Restore the exact owned Deferred rows to pending with their original IDs, age, reason and most-recent owner. Resolve owned Errors rows only with a durable appropriate Deferred sink in the same transaction; if there was no owned Deferred row, create the needed sink with `deferral_reason=authorization_pending`. Do not substitute an unrelated ordinary or capacity row for an exact obligation. Preserve the run/video membership fence, existing decisions, successes, final outcomes, and all unresolved guards; an unowned or user-removed item is not recreated. Failed settlement rolls back and leaves the receipt recoverable. Recovery after a committed settlement makes no second claim or deferral.

**Backstop.** `processRetryVideo` sets `requireInputsKey{}`. With it set, `videoContextForExclusion`, `detectVideos` and `routeVideos` return `errInputsUnavailable` instead of substituting an empty `TransientMetadata`. Recheck the effective current or restored stop first: authorization uses the exact `authorization_pending` settlement; only a generic input loss without a more specific disposition uses unchanged release. Without the key, this backstop is unchanged; the dispatch stop still applies.

**Receiving proof:** Fail renewal in an admitted metadata batch, then exercise its unsent suffix, a later eligible local batch, and a receiver reopened with the stop and live receipts. Include a pre-existing generic suspension, local-ready inputs, partly-done work and an unresolved guard. Verify zero subsequent run-owned provider calls, no debit for unsent or local-only work, exact authorization deferrals and cause, unchanged queue age/reason and guard history, and no fabricated absence/failure or same-run re-claim. Contrast accounting failure and quota refusal, and recovery after a committed receipt settlement.

**Live gate (BR-042, amended 2026-11-19).** `liveGateClaimed` ([Live ARS-011](ars-011-live-status-read-classification-and-deferral.md) §5.3) runs inside this precondition, after BR-039 classification and the dispatch-stop resolution above. Live ARD-008 P1 makes this precondition a hard prerequisite of the BR-042 claimed paths.

- For each claimed `open` or `partly_done` receipt whose receiving-run `run_video_outcome.live_status` is `NULL`, add `Live` to its requirement. Partly-done, capacity-only and continuation receipts request `Live` only. Record each returned classification with `RecordLiveStatusTx` for the receiving run before any disposition. A resumed receipt uses its stored value, with no read.
- **The live row.** Insert one row ahead of the `current`/`fetched` and `unusable` rows of the table. A recorded `live ≠ none` → `liveSkip` with the receipt (Live ARS-011 §6.1), which:
  1. records the run outcome `deferred` with `live_now`, `live_upcoming` or `live_unconfirmed`;
  2. sets `live_hold` on the owned video-scoped row, or creates exactly one sink with `deferral_reason = live_or_upcoming`, even when the receipt owns only capacity rows;
  3. releases owned capacity rows unchanged;
  4. calls `AcknowledgeRetryDeferralReceiptTx`.

  The rows for `absent`, `quota_refused`, `authorization_pending`, `rate_limited`, `failed`, and `unusable` without a `Live` entry are unchanged.
- **Hold clearing.** When the receiving run records `none`, set `live_hold = NULL` on the receipt's owned video-scoped rows in the transaction that moves the video to `evaluating` or starts `continueOriginalDecision`. No other writer clears it.
- Evaluation and sends in `processRetryVideo` also require `LiveClearedTx(receiving run, video)` (Live ARS-011 §7). A refusal is a live deferral, never a release, an authority failure or a failure.

### 6.3 `commitUnavailableTx(ctx, tx, runID, videoID, receipt)` — one `WithRetryTx`

1. `owned := ValidateRetryReceiptTx(receipt)`. An error rolls back; a removed group writes nothing.
2. `TransitionRunVideoStateTx(not_yet_evaluated → evaluating, FinalOutcomeNotYetEvaluated)`, then `TransitionRunVideoStateTx(evaluating → evaluated, FinalOutcomeUnavailableOnYouTube, nil, nil)`. Afterwards, `video` reads `processing_state='evaluated'` and `final_outcome='unavailable_on_youtube'`, and the run outcome row reads `final_outcome='unavailable_on_youtube'` with NULL reason and message.
3. `acknowledgeRetryReceiptTx(ctx, tx, receipt, owned)`: owned deferred rows become `completed`, and owned error rows `resolved`.

It writes no `route_decision`, `condition_audit`, `executed_action`, `playlist_send_guard`, `error_entry` or new `deferred_item`. It makes no executor or provider call. Afterwards it broadcasts `EventRunVideo` with outcome `unavailable_on_youtube` and `matched=false`.

### 6.4 Readers of the new outcome

- `unfinishedRunMembersTx` (`authority.go:380–381`): the finished list becomes `('accepted','rejected','excluded','deferred','failed','unavailable_on_youtube')`. This amends ARS-015 §2. A stop, discard or failure of the receiving run therefore never re-queues the video.
- `processRetryVideo`'s disposition check (`retry.go:245`) accepts `unavailable_on_youtube` as acknowledged.
- `RecomputeRunCountersTx` adds `videos_unavailable = (SELECT COUNT(*) FROM run_video_outcome WHERE run_id=? AND final_outcome='unavailable_on_youtube')`. Every `SELECT` of the counter columns, `scan` and JSON projection in `internal/state`, `internal/stats` (including the aggregation at `store.go:384–415`) and `internal/config` adds `videos_unavailable`. So do the `run.completed` payload (`events.go`) and the reset at `state/store.go:1045`.
- `GET /api/runs/{id}/videos?outcome=unavailable_on_youtube` filters by it, through `VideoFinalOutcome.Valid`.
- No reader may fold `unavailable_on_youtube` into rejected, excluded or failed. Test O2 audits this.

## 7. Paged deferred queue (BR-037 AC19) — `GET /api/deferred`

Next and Previous move with id cursors (keyset). A jump goes straight to a page by its position. An optional reason filter applies on the server. ADR-027 Decision 9 explains why sequential paging stays keyset while a jump may use a position.

### 7.1 Store

```go
type DeferredPageQuery struct {
    Include  DeferredStatus // "" (all) or DeferredStatusPending
    Reason   DeferredReason // "" = no filter; otherwise must satisfy DeferredReason.Valid
    Limit    int            // 1..200
    AfterID  int64          // 0 = unset
    BeforeID int64          // 0 = unset
    Page     int            // 0 = unset; >= 1 = page number
    Last     bool           // page=last
    // At most one of AfterID, BeforeID, Page, Last is set.
}
type DeferredPage struct {
    Items         []DeferredItem
    Total         int                    // include + reason filter
    QueueTotal    int                    // include only
    ByReason      map[DeferredReason]int // include only
    Number        int                    // page number (see below)
    TotalPages    int                    // max(1, ceil(Total / Limit))
    FirstPosition, LastPosition *int     // 1-based positions in the filtered set; nil when Items is empty
    NextAfterID, PrevBeforeID   *int64
}
func (s *Store) ListDeferredPage(ctx context.Context, q DeferredPageQuery) (DeferredPage, error)
```

It runs in one read-only transaction. `<filter>` is `status = 'pending'` for `pending` and `1=1` for `all`. When `Reason` is set, ` AND d.deferral_reason = :reason` is appended (a bound parameter).

- **Forward or first page:**

  ```sql
  SELECT … FROM deferred_item d JOIN video v ON v.id = d.video_id
  WHERE <filter> AND d.id > :after ORDER BY d.id ASC LIMIT :limit + 1
  ```

  With no cursor, `:after` = 0.
- **Backward:**

  ```sql
  … WHERE <filter> AND d.id < :before ORDER BY d.id DESC LIMIT :limit + 1
  ```

  The rows are then reversed to ascending order.
- **Jump:**
  - `Last` sets `Page = TotalPages`.
  - `offset = (Page − 1) × Limit`, then `… WHERE <filter> ORDER BY d.id ASC LIMIT :limit + 1 OFFSET :offset`.
  - A `Page` greater than `TotalPages` returns no items, with `Number = Page`.
- **Positions:**
  - `FirstPosition = 1 + (SELECT COUNT(*) FROM deferred_item d WHERE <filter> AND d.id < :first_id)`.
  - `LastPosition = FirstPosition + len(Items) − 1`.
  - `Number = (FirstPosition − 1) / Limit + 1` (integer division). For a jump it equals the requested page.
  - When `Items` is empty: for a jump, `Number` is the requested page; otherwise it is 1. Both positions are nil.
- `NextAfterID` is the last returned id when a further row exists past it, otherwise nil. `PrevBeforeID` is the first returned id when an earlier row exists, otherwise nil. Each is checked with the extra fetched row or one `EXISTS` query.
- **Totals:**
  - `Total` = `SELECT COUNT(*) FROM deferred_item d WHERE <filter>`, with the reason filter;
  - `QueueTotal` = the same count without the reason filter;
  - `ByReason` = `SELECT deferral_reason, COUNT(*) … GROUP BY deferral_reason`, without the reason filter.

`ListPendingDeferred` and `ListAllDeferred` stay for internal callers. No HTTP path returns an unbounded list.

### 7.2 HTTP

`GET /api/deferred?include=pending|all&reason=<deferral_reason>&limit=<1..200>&after_id=<id>|before_id=<id>|page=<n>|page=last`

| Outcome | Status | Body |
|---|---|---|
| Page | `200` | `{"deferred":[<item, below>…],"total":N,"queue_total":Q,"by_reason":{"<reason>":n,…},"page":{"limit":L,"number":p,"total_pages":P,"first_position":f\|null,"last_position":l\|null,"next_after_id":id\|null,"prev_before_id":id\|null}}` |
| Bad `include` | `400` | unchanged |
| Bad `limit`; a non-positive id; `page` not a positive integer or `last`; more than one of `after_id`, `before_id` and `page` | `400` | `{"error":"invalid page","code":"invalid_page"}` |
| `reason` not one of the six stored values | `400` | `{"error":"invalid reason","code":"invalid_reason"}` |
| Read failed | `500` | unchanged |

Each item uses the snake_case wire shape of `deferredItemView` (`internal/queue/handlers.go`):

```json
{
  "id": 51,
  "video_id": 7,
  "external_video_id": "dQw4w9WgXcQ",
  "run_id": 3,
  "retry_run_id": 4,
  "deferral_reason": "requeued_by_user",
  "retry_after": "2026-11-12T06:00:00Z",
  "retry_count": 0,
  "status": "pending",
  "created_at": "2026-11-11T00:00:00Z"
}
```

- `video_id` is the internal row id. `external_video_id` is the provider's video ID, and it is the "Video ID" the SPA shows.
- `retry_run_id`, `retry_after`, `deferral_reason` and `deferred_reason_unavailable` are omitted when empty.

- With no parameters, the server returns the first 50 pending items in ascending id order, with every reason.
- A page past the end answers `200` with `deferred: []`, so the SPA can say the queue changed and offer the last page.
- Retry and Dismiss are unchanged.

### 7.3 SPA

- The Deferred view requests one page (`limit=50`) and shows `{first_position}–{last_position} of {total}`, and `queue_total` when a reason filter is applied.
- `Next page` and `Previous page` use the cursors.
- `First page` is `page=1`, `Last page` is `page=last`, and `Go to page` is `page=n`, valid for 1 ≤ n ≤ `total_pages`.
- The URL holds `page={number}` and `reason`. Reloading a URL performs a jump, so it is position-based.
- Removing an item reloads the current page with the same `after_id`, or the same `page` when it was reached by a jump.
- The reason select offers exactly the six stored reasons and `All reasons`; there is no `Other`. It resets to page 1 when the filter changes.
- The item rows, reason labels and Dismiss control are unchanged.

## 8. HTTP — stranded videos

Both routes are registered next to `POST /api/runs` (same access), and only together with §7 (§0).

### 8.1 `GET /api/stranded-videos`

| Outcome | Status | Body |
|---|---|---|
| Report | `200` | below |
| Read failed | `500` | `{"error":"the stranded videos could not be counted","code":"preview_failed"}` |

```json
{
  "available": true,
  "unavailable_reason": null,
  "requeue": 70000,
  "already_queued": {"videos": 1180, "in_errors_queue": 2},
  "removed_by_user": 3,
  "blocked": {
    "videos": 41,
    "by_reason": {"uncertain_addition": 2, "unresolved_send_guard": 4, "ambiguous_legacy_evidence": 35},
    "items": [{"video_id": 812, "youtube_video_id": "dQw4w9WgXcQ",
               "reasons": [{"reason": "ambiguous_legacy_evidence", "run_id": 14}]}]
  },
  "not_ended": {"videos": 12, "runs": [{"run_id": 52, "videos": 12}]},
  "no_origin_run": 0,
  "retained_without_queue_item": {"videos": 150, "removed_by_user": 40}
}
```

`unavailable_reason` is one of `startup_recovery_active`, `production_run_active`, `shutting_down`, or `null`. `items` is complete and ordered by `video_id`.

### 8.2 `POST /api/stranded-videos/requeue`

Body: `{"expected_requeue": <int ≥ 0>}`, or empty. Handler order:

1. parse;
2. `trackRun()`;
3. `RequeueStranded(detachedCtx, expected)`;
4. `runWG.Done()`;
5. respond.

| Outcome | Status | Body |
|---|---|---|
| Inserted | `200` | `{"outcome":"requeued","requeued":N,"skipped_concurrently":K,"expected_requeue":E\|null,"differs_from_preview":bool, <all §8.1 category fields except available>}` |
| Nothing to do | `200` | the same shape, with `"outcome":"nothing_to_requeue","requeued":0` |
| Bad body | `400` | `{"error":"invalid request body","code":"invalid_body"}` |
| Shutting down | `503` | `{"error":"server is shutting down","code":"shutting_down"}` |
| Startup recovery | `503` | `{"error":"<ErrStartupRecoveryActive text>","code":"startup_recovery_active"}` |
| Production run active | `409` | `{"error":"a production run is already active","code":"production_run_active"}` |
| Ended haul still holding production after 30 s *(added 2026-12-11, [ADR-045](../decisions/adr-045-admission-waits-briefly-for-an-ended-haul.md))* | `503` | `{"error":"The previous haul is still finishing. Try again in a moment.","code":"production_ending_stalled"}` |
| Not applied | `500` | `{"error":"the re-queue did not take effect; nothing changed","code":"requeue_failed"}` |
| Outcome unknown | `500` | `{"error":"could not confirm whether the videos were re-queued; reload the preview; repeating is safe","code":"requeue_outcome_unknown"}` |

`differs_from_preview` = `expected_requeue != null && expected_requeue != requeued`. Bodies never carry raw error, SQL, credential or provider text.

## 9. SPA obligations (behavior only; the Designer owns copy and layout)

- The preview shows every count, including the Errors sub-count and the retained-without-item count, plus the blocked list (video, reason, run) and the not-ended runs. It offers confirm only when `available` and `requeue > 0`.
- Confirm sends the preview's `expected_requeue`. Cancelling sends nothing.
- The acknowledgement shows `requeued` and says when `differs_from_preview` is true. Each refusal `code` has its own message.
- `requeued_by_user` has its own deferred-queue label.
- `unavailable_on_youtube` has its own badge in Run Detail, its own count on run summaries (`videos_unavailable`), and its own option in the outcome filter.
- The Errors queue shows `video_unavailable` (other retried videos only).
- The Deferred view is paged (§7.3).

## 10. Invariants

1. After a successful confirm, every planned video that passed phase B has exactly one new pending `requeued_by_user` item with `retry_after` NULL, and no other row changed.
2. For every video and every target T without recorded success: `ClaimPlaylistSend` would refuse T ⇔ the video is `blocked`.
3. No retried video receives `rejected` or `excluded` in a run where its metadata was not current at evaluation.
4. `unavailable_on_youtube` exists only for videos whose claim receipt held a `requeued_by_user` row and whose id was missing from the raw item ids of a successful response in which every item id was readable. A returned but unparseable item never yields it. Such a video has no route decision, action, guard or Errors entry from that run, and no active queue item afterwards.
5. A claim transaction claims at most 500 groups. A run claims a prefix of the existing created-at order (§5.3) and never claims a video twice.
6. Every claimed video ends its run in one of these states:
   - a committed outcome with its item acknowledged;
   - a pending item;
   - still claimed by an `interrupted` run.
7. No HTTP response lists more than 200 deferred items.
8. *(Added 2026-12-11.)* Every table access in the phase B insert's query plan is an index or primary-key search. The only `SCAN` steps are the JSON decode (`SCAN j VIRTUAL TABLE`), the materialized pairs (`SCAN subject`) and the per-video co-routine of the removed-by-user recheck (`SCAN q`, bounded to one video's queue rows). Test 38a.

## 11. Verification — the test list

Real migrated SQLite unless marked *unit*. "Controlled provider" is the counting `httptest` YouTube seam. "Snapshot" means every row of `video`, `run`, `deferred_item`, `error_entry`, `playlist_send_guard`, `executed_action`, `route_decision`, `run_video_outcome` and `transient_metadata`.

### 11.1 Schema and vocabulary

1. **M1 upgrade:** a 025 database with deferred rows of every reason and status → 026:
   - rows identical, ids kept;
   - the new reason inserts and an unknown one aborts;
   - indexes present;
   - `sqlite_sequence` continues above the max id;
   - `run.videos_unavailable` is 0 everywhere.
2. **M2 outcome step:**
   - both CHECKs admit `unavailable_on_youtube` and still reject `bogus`;
   - `integrity_check` = `ok`;
   - running `ApplyMigrations` twice bumps `schema_version` once;
   - reopening keeps the CHECKs;
   - `foreign_key_check` is empty.
3. **M3 vocabulary** (*unit*): `DeferredReason.Valid("requeued_by_user")`; `HandOffUnfinishedTx` rejects it; `VideoFinalOutcome.Valid("unavailable_on_youtube")`; `diag` accepts only `routing/load_metadata/video_unavailable`.

### 11.2 Shared predicates

4. **V1 veto refactor:** every existing `playlist_guard_test.go` case passes unchanged.
5. **V2 veto agreement on the real send path (AC12, AC15; critic F1).**

    **Seeds.** One video per veto condition, each stranded apart from its veto evidence:
    - branch 1 with a matched decision, with a missing config, and with a missing route;
    - branch 2;
    - branch 3: a version-0 run in `action_execution` discovered the video, no matched decision exists, and the video is **not** currently `acted` (for example `not_yet_evaluated`);
    - branch 4 on inactive retry rows, with success recorded for target A only (**partly done**, see below);
    - a held guard;
    - an uncertain addition with its guard;
    - a guard whose target already succeeded (not blocked by the veto; **partly done**, see below);
    - a control video with no evidence.

    The configuration routes every seed to target B, which has no success. Branch 4 also routes to target A.

    **Partly done seeds (BR-039, reconciled 2026-11-24).** The branch 4 seed and the target-A-succeeded guard seed each hold a recorded production success under a decision that matched nothing, so they are *partly done* ([BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md) definitions). Their original decision has no route to continue. A partly done video without a readable original decision is not routed again and nothing is sent for it (BR-039 AC7 and AC10; [ARS-018](ars-018-final-outcomes-are-never-reprocessed.md) §7.2 and K13). The earlier text of this test expected a new-routing send to target B for the guard seed and a `ClaimPlaylistSend` result (target A `already_completed`, target B refused) for branch 4. BR-039 forbids both sends, so those expectations are replaced below. No requirement changed.

    **Run.** Take the preview, then confirm. For each seed the scan reports as blocked, also insert a pending deferred item directly, standing in for a hypothetical unblocked re-queue. Start a new scheduled run against the controlled provider. It performs a real claim, metadata precondition and, for a video that is not partly done, evaluation and send.

    **Assert.**
    - Every seed the scan reported as blocked **and that is not partly done**, with its reason and run, gets `uncertain_blocked` from `ClaimPlaylistSend` for target B, and the provider counts zero `playlistItems.insert` for it.
    - Every seed the scan did not block **and that is not partly done** (the control) is re-queued by the confirm and is inserted to B exactly once, and never to A.
    - **Each partly done seed** (branch 4 and the target-A-succeeded guard): the confirm re-queues the guard seed and does not re-queue branch 4 (blocked; a pending item is inserted directly as its stand-in). The run claims the item, writes no route decision for it, and the provider receives no `playlistItems.insert` for it (to A or to B). The run retains the video in the Errors queue with one active entry and the diagnostic code `original_decision_unavailable`.
    - The branch 3 seed is reported as blocked and is refused at send time, although it was not `acted` at scan time.
    - The preview's blocked set equals the veto definitions in the seed table, including branch 4's reason and run (agreement of the scan and the send-time veto). For branch 4 this agreement is shown by the veto and the scan reading one text, not by a send attempt to target B.
    - With `assume_acted = 0`, the shared text returns the pre-refactor result for every seed (unit).

    **Not shown by V2, and open.** A send-time refusal of target B for a branch 4 video *with a readable original decision* (so that continuation attempts the missing target B and `ClaimPlaylistSend` refuses it) is not asserted end to end by V2 after this reconciliation. Whether that witness is still required is for the architect and specifier to decide. Reviewer assessment `8e50732a` asks them to identify it and to show it, not to force re-routing. Until then the claim is limited to what the bullets above state.
6. **V3 queue predicates** (*SQL*):
   - most-recent ordering across both queues with mixed `created_at` formats and same-second ties;
   - pending, retrying, active and retrying items count as active;
   - completed and resolved items do not;
   - `ErrorsQueueItem` covers only `error_entry`.

### 11.3 Scan and categories

7. **C1 categories (AC4):** the BR-037 "Verified by" seed set, plus:
   - a video in an `interrupted` version-1 run;
   - a video in an unended version-0 `running` run;
   - a video in two open runs;
   - a video whose only run was deleted;
   - committed `deferred`/`failed` videos with and without queue items, some of them removed;
   - two active Errors entries;
   - a committed `unavailable_on_youtube` video.

   Each category count is exact and the categories partition the unfinished videos. `in_errors_queue` = 2. `retained_without_queue_item` and its sub-count are exact. The unavailable video is in no category and gets no item. `blocked.items` names every reason and run.
8. **C2 origin:** a video reached by runs 14 (version 0, ended) and 30 (version 1, failed) gets origin 30. A video reached only by run 14 gets 14.
9. **C3 preview writes nothing:** the snapshot is unchanged and the provider counts zero requests. The `available` and `unavailable_reason` values match the gate and registration state.

### 11.4 Confirm

10. **A1 effect (AC6–8):** only stranded videos get exactly one new item, with:
    - `pending`, `retry_after` NULL, `retry_count` 0;
    - `requeued_by_user`;
    - `run_id` = the origin;
    - one shared `created_at`.

    Every other snapshot row is identical, including both Errors entries. Zero provider requests; no run row.
11. **A2 refusals (AC2–3):** confirm while each of these is active → `409 production_run_active`:
    - a Run Now run;
    - a scheduled run (registered, before `Execute`);
    - a queue-retry run;
    - a resumed run.

    Gated → `503 startup_recovery_active`. After shutdown begins → `503 shutting_down`. The snapshot is unchanged each time. A running dry run → success. Preview, start a production run, then confirm → refused.
12. **A3 atomicity (AC9):**
    - a trigger that aborts the 1,501st insert → `500 requeue_failed` and zero new rows;
    - SIGKILL of the child process while phase B holds the writer → on restart, zero or all of the planned rows (100 iterations).
13. **A4 commit uncertainty:** a seam that returns `queue.ErrCommit` → `500 requeue_outcome_unknown`. A following confirm is correct.
14. **A5 repeats (AC5, AC10):** two concurrent confirms → one `requeued` and one `nothing_to_requeue`. A third → `nothing_to_requeue`. One item per video.
15. **A6 concurrent dismissal (AC5, AC16):** a seam pauses between phase A and phase B. Dismiss an Errors entry and a deferred item of two planned videos. Result: `requeued = planned − 2`, `skipped_concurrently = 2`, and `differs_from_preview` is true.
16. **A7 races (AC16),** at least 100 iterations each, with `-race`: confirm against Run Now, scheduled `StartRun`, `RetryQueueEntry`, Discard, Mark as ended, Dismiss (both queues) and shutdown. Each outcome matches one serial order.

### 11.5 BR-036 order (AC14)

17. **E1:** a run-14-shaped version-0 `running` run (phase `discovery`) with 200 unevaluated videos: 3 with a held guard, and 1 whose deferred item it holds as `retrying`.
    - Preview: 196 `not_ended` for run 14, 3 blocked, 1 already queued. Confirm inserts none of them.
    - `EndLegacyRun(14)`. Preview: 196 stranded. Confirm inserts 196 items with origin 14.
    - The `retrying` item is claimed by the next run.

### 11.6 Claiming (AC11; BR-035 AC14 amended)

18. **B1 batch bound:** with 1,200 eligible items, a scheduled run claims 500 at creation, then 500, then 200. Each claim transaction has at most 500 groups, and no video is claimed twice.
19. **B2 quota stop and rollover:** quota covers the metadata for every item plus 3 additions, and 10 videos match.
    - The run adds 3. The other 7 are deferred with `quota_exhausted` and keep their pending items in place.
    - Below one unit of quota, the run stops claiming, and the unclaimed items are byte-identical.
    - Next quota day: the next run claims those 7 before any younger item.
    - No video is ever left without an active item or a committed outcome.
20. **B3 time limit and resume (corrected 2026-11-23, F7):** use the registered Run Now path, real migrated SQLite, the controlled provider and a real time-limit expiry, not an injected `interrupted` row or injected receipts.
    - Seed more than two batches of eligible items. A new Run Now run R claims batch 1, settles it and claims batch 2. Its time limit expires during batch 2, so R is `interrupted` with a usable checkpoint and holds at most batch 2, by exact receipt (§5.1.1). At least one batch 2 item X is still held and unsettled. X is the positive recovery control.
    - A new scheduled run S claims the unclaimed remainder in order, starting after batch 2. It never touches a row R holds. Leave at least one eligible item W unclaimed when S ends: S's quota runs out, or W is the handoff from a real Stop of another production run P after S ends. Repeat W as a Discard handoff (BR-017 AC17) and as a `requeued_by_user` item.
    - Before the resume, show that W is eligible and that R has no tie to it. W is `pending`, has no owner and is due now. R has no `run_video_outcome` row, receipt, native origin or decision for W. No guard, final outcome, quota refusal or time limit would prevent W's claim. Discovery does not return W. R has enough time and quota and a working provider.
    - Press Run Now. R resumes with the same id, snapshot and checkpoint. Wait until the resumed execution has returned, not only for the `202`. Expected: every held batch 2 item, including X, is settled once under R's original ownership, with no new claim and no `retry_count` increment. R runs no claim transaction. W's row is byte-identical: id, video, origin `run_id`, reason, `retry_after`, `status`, owner and `retry_count`. R has no membership, receipt, decision or outcome for W, and makes no provider request for W.
    - A later new run, scheduled and separately Run Now with no resume candidate, claims W once and processes it without rediscovery (ARS-015 Q2).
    - Test power: the test must fail when `mayClaim` ignores `resumed` (a targeted mutation of §5.2). A fixture with no eligible unclaimed item at resume time cannot prove this, nor can one whose witness was already a member of R.
21. **B4 stop and failure:**
    - Stop during batch 2 → claims released (ARS-015 H1).
    - Run-stopping failure → groups requeued.
    - An `unavailable_on_youtube` video committed earlier in the run is not handed off again.
22. **B5 queue retry does not widen.**
23. **B6 order (AC14, never pass over):**
    - Seed items A (oldest) to Z, created in that order, with quota for half of them.
    - Seed item Q, claimed and released by an earlier run.
    - Seed a stop handoff that creates item H last.

    Across consecutive runs, the claims are exactly the created-at order, then id. Q keeps its original place, and H comes after every older item. The claimed set after each run is a prefix of that order. Unclaimed rows are byte-identical between runs.
24. **B7 keep claiming (variant K, decided):** a provider 5xx on the first metadata chunk.
    - Fetching is suspended. The run keeps claiming batches until no candidates remain.
    - Each claimed video without current metadata is released unchanged.
    - Videos with current metadata are evaluated.
    - After the failure: zero further `videos.list` requests, and each video is claimed once.
25. **B8 ARS-015 regression:** ARS-015 Q2 (handoffs smaller than one batch), Q3 (with its unrelated-handoff fixture, ARS-015 §7.3) and H1 pass unchanged, including H1(b)'s `retry_after` NULL. Add a re-queued contrast to Q3: an eligible `requeued_by_user` item that the resumed run never held also stays pending and unchanged through a Run Now resume, and the next new run claims it (BR-037 AC11).

### 11.7 Metadata and the unavailable outcome (AC13, AC18; BR-032 AC1, AC4–5)

The run dispatch stop tests S1–S8 are listed in §6.1.3 *Required evidence*. S1 belongs to `rq-stop-schema`; S2–S8 belong to `rq-receiving-readiness`.

26. **D1 fetched:** 120 retried videos with expired metadata and title routes → 3 `videos.list` requests (50, 50, 20), with one ledger row each. Videos are evaluated on the fetched titles.
27. **D2 refusals:** quota refusal → `deferred`/`quota_exhausted`. Rate limit (`rateLimitExceeded`) → `deferred`/`api_rate_limited`. Authorization unavailable → `deferred`/`authorization_pending`. 5xx, a network error, or a body that does not decode → released unchanged. None is committed `unavailable_on_youtube`, `rejected` or `excluded`, and none gets an Errors entry.
28. **D3 unavailable (re-queued):** the provider answers successfully, and the raw `items` array omits 2 of 50 re-queued ids. For those 2:
    - `video` reads `evaluated`/`unavailable_on_youtube`;
    - the run outcome is `unavailable_on_youtube`;
    - the item is `completed`;
    - there is no Errors entry, no new deferred item, and no route decision, action or guard row;
    - no `playlistItems.insert`.

    `videos_unavailable` = 2. `GET /api/runs/{id}/videos?outcome=unavailable_on_youtube` returns exactly those 2. The other 48 are evaluated. A later run, a later preview and confirm, and a stop of a later run leave the 2 unchanged.
29. **D4 absent (other retried videos):** the same response for quota-deferred and stop-handoff items → `failed` with `video_unavailable` and one active Errors entry each. Never `unavailable_on_youtube`.
30. **D5 backstop:** `GetDisplayMetadata` fails after the precondition passed → the claim is released; no `rejected` or `excluded`.
31. **D6 discovery unchanged:** a freshly discovered video with unreadable metadata routes as today.
31a. **D7 returned but unusable (critic F2):** a successful response for 50 re-queued ids.
    - Two items have an unparseable `snippet.publishedAt`: those 2 → `unusable`, released unchanged (pending item, `not_yet_evaluated`, no run outcome, no Errors entry).
    - In a second chunk, one item has an empty `id` and 2 requested ids are missing: those 2 → `unusable`, not `absent`.
    - Fetching is not suspended: the next chunk is still requested.
    - The other ids are evaluated, in this run: in the second chunk, the 48 requested ids that the response identifies are evaluated on their fetched inputs. Only the 2 without an identifiable return are released. No id of that chunk is `absent`.
    - A response whose envelope is invalid (a continuation token, a truncated body, a duplicate or unrequested id next to the empty one) is not trusted at all: nothing is evaluated, nothing is `absent`. A clean answer with `items: []` is the control that does prove omission.
    - A later run, with the items parseable, evaluates all of them.
    - `GetVideos` (unit) still drops the unparseable item, and `GetVideosWithReturnedIDs` lists its id in `returned.IDs`.
32. **O1 counts and filter consistency (BR-032 AC4–5):** run history, run detail, statistics aggregation, `run.completed` events and the SPA show `unavailable_on_youtube` as its own category with equal counts.
33. **O2 reader audit:** a test enumerates every SQL `IN (…)` outcome list and Go outcome `switch` in `internal/`, through a maintained list checked against a `grep`. Each one handles the value explicitly.

### 11.8 Paging (AC19)

34. **G1 paging:** with 70,000 pending items, `GET /api/deferred` returns 50 items, `total` = `queue_total` = 70,000, `by_reason`, `number` 1, `total_pages` 1,400 and positions 1–50. Following `next_after_id` reaches every id exactly once, in ascending order, with exact positions. `prev_before_id` walks back. `page=last` returns positions 69,951–70,000 and `number` 1,400. `page=700` returns positions 34,951–35,000. `page=1401` returns `deferred: []` with `number` 1,401. With `reason=quota_exhausted` (51 seeded), `total` = 51, `queue_total` = 70,000, `total_pages` = 2, and paging reaches exactly those 51.
35. **G2 paging under change:** while paging, a run claims 1,000 items and the action inserts 500. Each item present throughout is returned exactly once. Claimed items disappear. New items appear only after the original last id.

    Built as `TestG2_DeferredPagingWhileARunClaimsAndTheConfirmInserts` in `cmd/server` over the real server process. The documented invocation is the one under J1 (test 42), not `./e2e`. See §12, *J1 and G2 fixtures*.
36. **G3 bounds:** `limit=0`, `limit=201`, both cursors, a cursor with `page`, `page=0`, `page=x`, or a negative id → `400 invalid_page`. `reason=other` → `400 invalid_reason`. No response holds more than 200 items. Dismiss and retry behave as before.
37. **G4 SPA:** the Deferred view loads one page, shows the total and positions, pages both ways, and jumps with `First page`, `Last page` and `Go to page`. Reloading `?page=n&reason=…` restores the page. The reason filter is applied by the server, and the select has no `Other`. Reason labels and Dismiss are kept.

### 11.9 Performance, HTTP and composition

38. **P1 scale:** 100,000 stranded videos, 30 version-0 runs with evidence on 1,000 videos, and 10,000 other queue rows. Measure phase A, phase B's writer-lock duration, the preview and a `GET /api/deferred` page (the first page, `page=last` and `page=last&reason=quota_exhausted`, five reads each). A concurrent writer (the real Deferred Discard of an unrelated item) starts while phase B holds the lock.

    **What P1 asserts (amended 2026-12-11, [ADR-027 Decision 11](../decisions/adr-027-requeue-stranded-videos.md#decision-11--what-the-re-queue-timing-figures-mean-2026-12-11)).** Timing on a shared host depends on its load, so P1 separates three kinds of check:

    1. **Counts and behavior, on every run** (unchanged): the report and preview counts, the rows written, no run row, no ledger row, no provider request, a repeat finding nothing, and the page contents.
    2. **The concurrent writer, on every run, including `-race`.** These checks replace the earlier `-race`-only branch and the `waited < busy_timeout` assertion:
       - The writer started before phase B released the lock and waited at least `min(hold, busy_timeout)/2` (unchanged; this shows that it overlapped phase B).
       - If the writer returned an error, the error is `SQLITE_BUSY` (SQLite result code 5, primary code). Any other error fails the test.
       - If `hold ≤ busy_timeout − 1 s` (4 s), the writer must have succeeded. SQLite's busy handler gives up only after it has slept for `busy_timeout`, and a thread never sleeps for less wall time than it asked for. A writer that started after the lock was taken and was released within 4 s therefore cannot have timed out.
       - If the hold is longer, either outcome is accepted and the test logs it. The discard bookkeeping (`discarded`) follows the actual outcome, as it already does.
    3. **Ceilings, only on a quiet host and never under `-race`:**
       - phase B hold ≤ 4 s;
       - preview ≤ 30 s;
       - for each page shape, the **median** of the five reads ≤ 400 ms.

       *Quiet* means that two samples of the 1-minute load average from `/proc/loadavg` are both ≤ `0.5 × runtime.NumCPU() + 1`. Take the first just before phase A and the second after the page reads. If the file cannot be read or parsed, the host is not quiet. These ceilings are about 2× the quiet-host measurements, so they catch gross regressions without failing on noise.

    **Report, on every run.** Keep the existing `P1 RESULT` lines and add the following:
    - each figure beside its quiet-host **target** (phase B 2 s, preview 30 s, page 200 ms) and its **ceiling**;
    - `over_target=true|false` for each figure;
    - `ceilings_asserted=true|false`, with the reason: `quiet`, `loaded`, `race` or `load_unreadable`;
    - both load samples and `NumCPU`;
    - the writer's outcome (`ok` or `SQLITE_BUSY`) and its wait.

    A figure over its target is reported, not failed. No environment variable or flag changes these rules.

    Record measurements that matter for a decision in §12, together with their host conditions.

    *Before 2026-12-11*, P1 asserted phase B ≤ 2 s, preview ≤ 30 s, every page read's maximum ≤ 200 ms and the writer's success on every non-race run. That failed on any busy host (§12, *P1 timing semantics*).

38a. **P1-plan (unit, no build tag; added 2026-12-11).** This test extends `TestInsertRequeuedSQLWalksThePairsThenLooksUpEachVideo` (`internal/queue/requeue_test.go`). It keeps every existing check: `MATERIALIZE subject` first, `SCAN subject` before `SEARCH v USING INTEGER PRIMARY KEY`, one JSON decode, no video scan, and the pinned `CROSS JOIN` text. It adds invariant 8 (§10): every plan line that starts with `SCAN ` is one of `SCAN j VIRTUAL TABLE…`, `SCAN subject` or `SCAN q`. Every line that names `deferred_item`, `error_entry`, `playlist_send_guard` or `executed_action` (aliases `d`, `e`, `g`, `s`) is a `SEARCH … USING [COVERING] INDEX …`. The plan on the migrated schema at `origin/main` `736d934` was read on 2026-12-11 and meets this. Two mutation checks are required:
     - dropping `deferred_item_video_status` (or `error_entry_video_status`) in the test's database fails the test;
     - a recheck that scans a table fails the test.

     Before this test, the plan test did not inspect these lines, and only P1's timing could notice either mutation. Each `SEARCH` on `d`, `e`, `g` or `s` must also use an index on `video_id` (`(video_id=`), so a status-only index does not pass.

    **What the fixture is (reconciled 2026-11-24).** The data is generated in bulk by the test (`TestStrandedP1Scale`, `internal/pipeline/stranded_perf_integration_test.go`, `-tags integration`) in a freshly migrated SQLite file, in the shape of run 14. It is a **synthetic run-14-shaped fixture**, not a sanitized or restored copy of the production database, and no production data was read. The targets above are unchanged and were not relaxed. The numbers in §12 were measured on one development host, with the other limits stated there. They show that the shape and the targets are met on that host and that fixture. They are not a measurement of other hosts, of the production database, or of latency through the HTTP socket. A run on a production-shaped copy has not been done; if one is wanted, it is a release-check item, not part of this test.
39. **X1 contract:** every row of §7.2, §8.1 and §8.2 through the registered handlers. `runWG` stays balanced. No raw text in bodies.
40. **X2 SPA** (`web/`): every preview field, the confirm body, every refusal code, the difference message, and the new reason and outcome labels.
41. **X3 prerequisite (§0):** in the composed server, if `/api/stranded-videos` is registered, then `GET /api/deferred` without parameters returns at most 200 items and carries `total`.
42. **J1 journey** (`-tags=integration`, in `cmd/server`; reconciled 2026-11-24 from `./e2e`):
    1. seed run-14 shape;
    2. end it;
    3. preview;
    4. confirm;
    5. page the Deferred view;
    6. run a scheduled run with partial quota, where some videos are absent from the provider;
    7. restart;
    8. the next run continues oldest first.

    Expected: provider inserts = matched videos admitted by quota, and the absent videos are `unavailable_on_youtube` with no Errors entries.

    **Where it lives and how to run it.** The journey needs the real-process harness (`serverProcess`, the loopback YouTube fake, SIGTERM and restart), which is in `package main` and cannot be imported by `./e2e`. So J1 and G2 are in `cmd/server/requeue_stranded_journey_integration_test.go`. The final-outcomes journey K18 ([ARS-018](ars-018-final-outcomes-are-never-reprocessed.md) §10.4 test 28, built in `cmd/server/final_outcomes_journey_integration_test.go`) uses the same harness and is run by the same invocation. The invocation is:

    ```sh
    go test -tags=integration -count=1 -timeout 10m -run '^Test(J1|G2|K18)_' ./cmd/server
    ```

    The existing `./e2e` job (`go test -tags=integration -count=1 ./e2e/...`) does not reach `cmd/server`, so before the CI change recorded in §12 (*J1 and G2 fixtures*) no CI job ran these tests. The fixture is synthetic and run-14-shaped (run 14 holds 200 unfinished videos, a second legacy run holds two); it is not a production copy.

## 12. Implementation record and deviations

**Built (2026-11-22, `rq-stop-schema`, `rq-receiving-readiness`, branch `feat/requeue-stranded`):** §6.1.3 except R3 (unchanged), R8 (Discovery, PR-D) and the items under "Open after review `d8d611d7`" below, and the §6.2 precondition for the shared receiving path with the same exceptions. Review `d8d611d7` found "in full" and the claimed local authorization settlement to overstate what the earlier revision delivered; the bullets "Receipts settle without a binding" and "Saved decision" and the last bullet below record the corrected scope.

- **Stop mechanism.** `quota.DispatchStop`, `Ledger.RunDispatchStop` and `quota.LatchRunStop` (`internal/quota/quota.go`; the run scope is now a struct holding the latch, and a nested `WithRun` for the same run keeps it). `state.Store.RaiseRunDispatchStopTx` (`internal/state/playlist_guard.go`).
- **Readers.** R0 in `auth.Service.dispatchScoped` before `Resolve`, with `auth.ErrRunAuthorizationStopped` accepted by `IsPreAdmissionAuthorizationRefusal`; R2 as `queue.ErrRunDispatchStopped` from the claim transaction; R4 and R5 (`prepareReceiving` and `FetchForEvaluation`, `FetchOutcome.Stop`); R6 (`Executor.dispatchStopDisposition`); R7 (`state.ErrPlaylistSendDispatchStopped` from `ClaimPlaylistSend`).
- **Writers.** W1 (`settleAuthorizationPending`), W2 (the executor's authorization refusal) and W3 (`failClosed` in the pipeline and the executor).
- **§6.2.** `prepareReceiving` makes one `FetchForEvaluation` call per pass for the pass's open videos; `applyReadiness` settles each status as the §6.2 table says; `deferForInputsTx` is `deferRetryForInputsTx`; the readiness backstop is `requireInputsKey` with `errInputsUnavailable` in the three evaluation readers.

**Deviations and limits.**

- **`absent` splits on `requeued(v)` (`rq-processing`, §6.3).** `settleAbsent` runs one `WithRetryTx`: `requeued(v)` is read from the receipt's deferred ids, then `commitUnavailableTx` (re-queued) or the ordinary `video_unavailable` retry failure (other retried videos) is written in that same transaction. `commitUnavailableTx` writes no decision, audit, action, guard, Errors row or new deferred row and makes no provider call. `EventRunVideo` (`unavailable_on_youtube`, `matched=false`) is broadcast after the commit. A same-owner resumed claim that is already `evaluating` goes `evaluating → evaluated` directly. The §6.4 readers (`unfinishedRunMembersTx`, the disposition check, the `videos_unavailable` counter and its projections, the `outcome` filter) were already in place from the vocabulary step; `rq-processing` added tests only (D3, D4, D8, D9, O1).
- **The readiness gate is active only when `Pipeline.meta` provides `FetchForEvaluation`.** `cmd/server` passes a `*metadata.Manager`, so production is gated. A test double without it keeps the old degraded behavior.
- **`Title` is always a required input** when a pass is gated, because duplicate detection reads it. Other fields follow the enabled routes' conditions and duration exclusions.
- **`RaiseRunDispatchStopTx` writes only for production runs** (`run_type IN ('manual','scheduled')`). The spec's statement did not have this guard; it makes "simulations never write" true at the persistence seam as well as at the call sites.
- **`RunDispatchStop` treats a missing run row as no stored stop** (the derived quota level is independent of it). A read error, or a stored value outside the CHECK, is `accounting_or_integrity`.
- **R0 latches `accounting_or_integrity` on a stop read error** (not on a cancelled context), so a later call in the same execution cannot pass on a lucky read.
- **R1 and the §5.2 batch loop are built** (`rq-claim`, `Pipeline.processRetryBatches`; R2 is enforced in the claim transaction it calls). Only the run's creating execution runs the loop. A resumed execution settles its exact held receipts and leaves before R1 (§16).
- **Run-long fetch suspension (`rq-metadata-fetch`).** `Manager.FetchForEvaluation` keeps a generic provider failure (`failed` or `rate_limited`, not quota, authorization, accounting or interruption) per run, so a later batch of the same run sends no `videos.list` request and its inputs take the same status (B7: one request over three batches). The map is in memory and bounded to 32 runs. A restart or a call without a run scope starts unsuspended. Earlier text said "in the pass", which B7 contradicts; B7 was decided, so the spec text was corrected here.
- **The first accounting fault latches at the ledger and the admission seam (2026-11-23, `rq-gate-claim` critical finding).** A run must send no provider request after its first quota-accounting fault, whichever caller sees the error (S6). `quota.Hold.Finalize`, `Ledger.RecordAttempt` and `Ledger.RecordCalls` latch `accounting_or_integrity` on the run scope when their ledger insert fails; a hold remembers the scope it was acquired under, so the latch does not depend on the context the caller finalizes with. `auth.dispatchScoped` latches when admission accounting fails. R0 then refuses every later guarded request of that execution. The run owner still classifies and stores the stop (W3): `metadata.IsAccountingFault` recognises a lifecycle sweep error that carries an accounting fact, a failed preflight, or `ErrQuotaAccounting`, and `executeHeld` ends the run through `failClosedAtLifecycle` and the ordinary retain-then-fail path with the closed diagnostic `operation=account_quota`, classified from the accounting cause (`metadata.AccountingCause`, because `youtube.ReadError` unwraps only its primary cause) so a failed ledger write keeps its registered `sqlite=` code and a provider result of the same read is not reported for the stop, instead of logging the sweep error and continuing. A `CanAfford` read error in the metadata sweep, in `FetchForEvaluation` and in the executor's two pre-action checks is an accounting fault (it joins `auth.ErrQuotaAccounting`; the executor fails closed through `failClosed`). `processRetryVideo` returns a `runStoppingError` instead of finishing the video as failed or writing an Errors entry. A lifecycle error without an accounting fact stays a warning. Not changed here: discovery's own accounting handling (PR-D, R8/W4) and the other open findings of that assessment.
- **Saved decision (2026-11-24, assessment `771112e4` F4).** `receivingDecisionSaved` (`internal/pipeline/retry_readiness.go`) is true for an open video of a version-1 run whose state is past `not_yet_evaluated` and `evaluating`, the test `routeVideos` already used (now the shared `evaluationFinished`). `prepareReceiving` leaves such a video out of the `FetchForEvaluation` call when no stop is in force, and `processRetryVideo` skips the exclusion gate, duplicate detection and routing for it. Before this, a recovered receipt with a complete decision was fetched, and a successful omission could settle it unavailable or failed, or fail the `evaluated → evaluated` transition, before its outstanding action ran. A receiver restored under a stop still takes the stop's disposition; the correction of review `d8d611d7` (last bullet) makes that disposition durable for a saved decision.
- **No Live gate.** `liveGateClaimed` is not in the receiving path yet.
- **Unguarded authorization paths.** `ActiveToken`, the ledger-less `Dispatch` and the legacy `discovery.Run` bypass R0. A test (`TestUnguardedAuthorizationPathsHaveNoProductionCaller`) pins the exact set of non-test callers, none of which a production run reaches: `cmd/server` wires an auth service, so `Pipeline.Execute` binds the run and uses `RunBound`, and the executor calls `ActiveToken` only without a binding or with a test factory.
- **Authorization refusals and their cause (review `771112e4` F2).** A pre-admission refusal reaches the metadata manager as the wrapped primary error with no renewal observation, because that observation exists only after an admitted request was rejected. `Manager.classifyRead` therefore classifies with `auth.IsPreAdmissionAuthorizationRefusal`, and a connected account whose access expired with no refresh credential now returns the typed `errRefreshMissing` instead of an untyped error. Before this, those reads were `failed`, released unchanged, and stored no stop. The vetted cause is `auth.ClassifyAuthorizationCause` (`reconnect_required`, `temporary_unavailable`, `authorization_changed`). It is carried in `ReadFacts.Authorization`, including inside an accounting compound, and logged once per failing pass as `run authorization stop`. It is **not stored**: §6.1.3 gives the run no cause column, and the account status already derives the same distinction from the credentials. Add a column only if a requirement needs the cause after the credentials change.
- **Receipts settle without a binding.** When `Bind` fails and the run has a stored authorization stop, or the bind refusal itself carries an authorization cause, `settleOwnedReceiptsWithoutBinding` latches the stop and settles the run's open and final receipts locally, including live receipts restored after a restart, before the run fails with `authorization binding failed`. Open receipts become `authorization_pending` with the stop stored in the first settlement's transaction. Partly-done receipts need a guarded send path that a missing binding cannot give, so they stay live for the run's retention sweep. A local bind fault, a quota stop and an accounting stop are left to the ordinary failure path. Before the correction of review `d8d611d7`, an open receipt whose inputs were held locally was classified `current`, evaluated, and sent to the executor, which tried to bind, failed, and turned the receipt into a failed video with an active Errors entry (`TestADR006_ClaimedRetryWorkReturnsToQueueWhenRunFails` failed). Now that settlement marks its context send-blocked: evaluation is still local and still rejects or excludes without a binding, but a video with a matched decision stops in `executeDecision` before any lifecycle write, and `processRetryVideo` settles the exact receipt through `settleAuthorizationPending`.
- **A failed read reports once (review `771112e4` F8).** When `FetchForEvaluation` returns a read failure (`FetchOutcome.Read`) and the pass's inputs take `failed`, `prepareReceiving` logs one warning, `receiving metadata read failed; inputs released unchanged`, with `run_id`, `inputs` (the count of this pass's inputs that took `failed`) and `diagnostic`, which is `diag.Encode(read.Err, "routing", "load_metadata")`: closed vocabulary only, never provider or transport text. The release itself is unchanged: no outcome, no Errors entry. Later passes of the same run that meet the manager's run-long suspension carry no `Read`, so they release without a second line: one line per failure and its suspension, not per batch or per video. Their releases are not counted anywhere; the line's count covers only the pass that met the failure. A restart starts unsuspended and logs again if the read fails again. Unchanged: quota and rate-limit deferrals, authorization (its own `run authorization stop` line) and accounting faults (the run fails closed). Evidence: `pipeline/receiving_failure_diagnostic_test.go`.
- **A missing description or duration never matches a routing condition (review `771112e4` F5, §6.1.1 "How a cleared field behaves", required evidence 7).** `router.VideoContext.Description` is now `*string`, as `DurationSeconds` already was, and `videoContextFromMetadata` passes a missing value through instead of collapsing it to `""`. `conditionValue` reports whether the field is present, and `evaluateCondition` returns no match for every operator when it is absent, so `^$`, `.*`, `contains ""`, `starts_with ""`, `ends_with ""` and `equals ""` cannot match a `NULL` description or duration. The condition audit's `ActualValue` is `nil` for a missing value. A real empty description and a real zero duration still match normally, and the exclusion behavior for a `NULL` duration is unchanged. Discovery, dry-run, replay, backtest and `ExpectedEvaluations` share this through `videoContextFromMetadata`. **Not covered here:** the version-0 resume part of required evidence 7 (`retainAuthorityFailure` for a cleared duration) has no new test, and replay and live discovery are tested only through the shared seam and the dry-run test. **`channel_name` follows the same invariant (scope disposition `16079bbd`, correction `1fbe775`).** `router.VideoContext.ChannelName` is also `*string`, `videoContextFromMetadata` passes a `NULL` channel name through, and no operator can match a missing channel name in ordinary routing, with a `nil` audit `ActualValue`. A supplied empty name still matches normally. This is the narrow correction the disposition allows: a missing name is not substituted with an empty one. It adds no preflight, refetch or deferral to ordinary routing. The discovery writer (`persist`, `upsertTransientMetadata`) now stores an explicitly empty by-ID name as `''` instead of dropping it to `NULL`, and falls back to the listing or `channels.list` name only when the by-ID name was not supplied. **Wording limit:** the §6.1.1 ordinary-routing bullet and required evidence 7 still name only duration and description. Their wording was not extended here, and the `channel_name` tests are not claimed as that evidence; the specifier owns that wording. **Not covered or not changed:** no test joins discovery's writer to the router (they meet at the `NULL`/`''` column and are tested at their own boundaries); discovery's `upsertChannel` still writes a by-ID empty name into `channel.channel_name` through `COALESCE`; the release-chain evidence (§6.1.1 evidence 1, 3, 8) was not touched. Tests: `router/engine_test.go` (the channel-name subtests and `TestEngine_RouteWithMissingChannelNameIsNotMatchedAndAuditHasNoValue`), `pipeline/dryrun_test.go` (`TestDryRun_MissingChannelNameDoesNotMatchEmptyPattern`) and `discovery/metadata_presence_test.go` (`TestRunBoundKeepsExplicitlyEmptyChannelNameAndFallsBackWhenAbsent`, `TestPersistChannelNamePresence`).

- **Open after review `d8d611d7` (not built by this correction).** (1) *Authorization cause.* Settled by the specifier's disposition `815c93c1`: no accepted source requires the finer cause (`reconnect_required` or `temporary_unavailable`) to survive as a separate stored per-run fact, so none is stored and no column is added. The durable facts are the stored `authorization` stop, the exact receipt, and the `deferred`/`authorization_pending` outcome. The typed cause is logged with the run when it is known. When it is not known, as after a restart that restores only the stored stop and the bind refusal carries no cause, the line reports `authorization_cause=stored_stop`, because later account state is not evidence of the original cause. §6.2 now says this in the same words. The architect still owns whether to say it differently, and the Discovery wording that proposes a stored cause is a separate downstream question. (2) *D7 progress.* Review `d8d611d7` found that an element without an ID released a whole 50-ID read unchanged instead of evaluating the other IDs (§11.7 D7, §6.1). That is corrected separately and recorded in the D7 bullet below, for the explicit empty-string ID only. This authorization correction does not touch D7 or Discovery W4. (3) *Compound authorization and accounting.* The per-ID authorization facts retained under a compound fault remain unproven. (4) *The full pipeline integration suite* is not claimed green here; see the evidence recorded with the handoff, not this document.
- **Authorization settlement without a binding and for a saved decision (2026-11-24, review `d8d611d7` blockers `9e327805` and `a4044327`).** Two defects of one rule, "a blocked send settles the exact claim locally, never as an ordinary failure": (a) a receipt with a matched decision and no binding reached the executor (previous bullet "Receipts settle without a binding"); (b) `deferForInputsTx` moved only a `not_yet_evaluated` or `evaluating` video to `deferred`, so a saved decision (`evaluated`, or `acted`) under an authorization stop with no held inputs was acknowledged back to `pending` with no run outcome, leaving `run_video_outcome` `NULL/NULL`. `deferForInputsTx` now also moves `evaluated` and `acted` to `deferred` on an allowed edge in the same `WithRetryTx` as the acknowledgement. It writes no decision, audit, action or Errors row, so the saved decision and its audit are untouched and nothing is rerouted or sent. If a `playlist_send_guard` row exists for the video, a mutation may already have been issued; the receipt is then not settled, the guard is untouched, and it stays live for the run's retention sweep (`receiptGuardedError`, closed diagnostic `mutation_application_uncertain`). **The veto belongs to that receipt alone (review follow-up `35e62dd4`, finding `0bfa9e12`).** The first correction returned the veto out of the pass, so an unguarded peer was left with no outcome and, with no stop stored before, the rolled-back stop was never stored. `processDeferredItems` now logs one bounded line for the guarded receipt, settles every other receipt of the pass, and returns the veto only at the end, so the run still ends and its retention sweep keeps the guarded work live. `settleAuthorizationPending` stores the stop on its own when the guard rolled its transaction back, as it already did for removed work. Accounting and integrity faults, removed or lost claims and unusable claim identity still end the pass at once; they are not guard vetoes. **Only a pure veto is continued past (assessment `44b4cee1`, finding `994c674a`).** `isPureGuardVeto` follows single wraps only, so a veto joined with another fault is not one. When the stop cannot be stored after a veto, `settleAuthorizationPending` returns that storage fault without the veto in its chain, and the pass ends at once with it. **A settlement fault governs the ending.** `settleOwnedReceiptsWithoutBinding` used to log a failed read or write of local state (including the stop writer, W1) and drop it, so `executeHeld` finalized with the binding error: a run with `dispatch_stop` `NULL` and the reason `unknown_error`. It now returns the fault (`governingSettlementFault`), except for a cancelled execution, a claim-integrity refusal and a pure veto, which keep their ordinary endings. `executeHeld` ends the run through writer W3 (`failClosedAtLifecycle`): latch, a best-effort stored `accounting_or_integrity` stop, and the classified fault as the durable reason, here `diag:v1 phase=unknown operation=account_quota code=sqlite_error sqlite=SQLITE_CONSTRAINT`. The exact work stays queued by the ordinary retention sweep and no settlement is claimed as committed. Evidence: `pipeline/receiving_stop_write_fault_test.go` and `cmd/server/startup_stop_write_fault_integration_test.go` (a trigger that refuses only `dispatch_stop='authorization'`; the direct fault, and the guard veto plus the fault, guarded first and last), with the mixed-guard tests above as the pure-veto control. **One rule for the whole no-binding settlement path (assessment `d3160532`, finding `e1e3351e`).** A pure refusal (a removed, lost or unverifiable claim), a pure guard veto and a cancelled execution keep their ordinary endings; a real storage fault that accompanies any of them governs the ending through W3. The first correction fixed the guard branch only: a removal whose standalone stop write then failed was still `errors.Join`ed, `governingSettlementFault` treated any chain holding a refusal as exempt, and the run finished with the binding error (`dispatch_stop` `NULL`, `unknown_error`). Now every place that attaches a fault to a disposition uses `withStorageFault`, whose chain exposes only the fault, so no sentinel test (`isRetryAdmissionRefusal`, `isPureGuardVeto`, `withIntegrityCode`) can read it as the pure disposition. A removal beside a fault reaches `processDeferredItems` as a `retryAdmissionRefusal` that carries the fault: it keeps the removed receipt's identity, so the run's ending still protects that row (`settleRefusedRetry`, no recreation, no continuing the pass), while the run's reason and stored stop are the storage fault's. A guard veto beside a fault has nothing to protect and ends the pass with the fault. Exits checked for the same masking: `settleAuthorizationPending` (both branches), both error sites of `processDeferredItems` and the send-blocked branch of `processRetryVideo`, `governingSettlementFault`, the `fail` exits of `settleOwnedReceiptsWithoutBinding`, and `executeHeld`'s ending. The queue's refusal sentinels are single-wrapped (the only inner cause a refusal may carry is formatted, not wrapped), so a refusal is pure unless this path attached a fault. A fault seen only because the execution was cancelled is not distinguishable from the cancellation and stays resumable. Evidence: `pipeline/receiving_removed_claim_fault_test.go` (the discard committing on the first route decision, then the standalone stop commit failing; the pure-removal ending; a guard veto beside a failing stop commit; the classification) and `cmd/server/startup_removed_claim_fault_integration_test.go` (the real server, both endings, and `GET /api/runs/{id}`). Not covered: a fault that appears only in a later batch's settlement after an earlier commit, a fault beside a cancellation, and a real removal race timed against a live discard request (the trigger commits the same status change at the same point). **One W3 boundary for every caller, with or without a binding (assessment `359587ee`, finding `ee32de34`).** The rule above covered only the no-binding ending: a receiving run that started with a valid binding and met an authorization refusal (a real Run Now, the loopback provider answering `videos.list` with 401) went from a failed W1 stop write straight to the ordinary failure ending, with `dispatch_stop` `NULL` and no W3. The callers of the receiving settlement are `executeHeld` (through `processRetryBatches`), the manual `RetryQueueEntry`, and `settleOwnedReceiptsWithoutBinding`. All three now end through `failClosedAtReceiving`: the no-binding path through `governingSettlementFault` as before, the two bound callers through `receivingEnding`, which routes an error only when `governingStorageFault` says it is a real storage fault (a classified SQLite fault, alone or beside a refusal or veto). Not routed, and so unchanged: a run already ended by W3, a cancelled execution, a pure refusal, a pure guard veto, a user Stop, and any non-storage error (provider, quota and accounting outcomes keep their own handling; a genuine quota stop is still derived from the ledger and never stored). The bound ending adds only the stored integrity stop and the classified reason; the run's reason becomes `diag:v1 phase=unknown operation=account_quota code=sqlite_error sqlite=SQLITE_CONSTRAINT` (the W3 convention) in place of the pass's own operation, and a protected refusal travelling with the fault still protects its row. Evidence: `pipeline/receiving_bound_w3_test.go` (a valid binding with an unrenewable token: no fault control, statement fault, commit fault, a pure guard veto that does not raise the integrity stop, the manual retry, and the classification) and `cmd/server/startup_bound_receiving_w3_integration_test.go` (the real server, a registered Run Now and a 401 provider; the DB row and `GET /api/runs/{id}`). Not covered: a bound removal beside a failing stop write (bound execution reaches a removal through the executor, not W1), a bound guarded saved decision before any stop is stored (it reaches the guard through the executor, unchanged), and W2 (the executor's own deferral write) beyond the same classification. Evidence: `pipeline/receiving_mixed_guard_test.go` (guarded first and last, restored stop and newly detected refusal; only a guarded receipt still stores the stop; an accounting stop still wins) and the real-server `cmd/server/startup_authorization_mixed_guard_integration_test.go` (both stop cases, rows and the registered `GET /api/runs/{id}/videos`). The shared transaction also fixes the quota twin: a saved decision under a derived quota stop with no held inputs now records `deferred/quota_exhausted`; that is the same §6.2 `deferRetryForInputsTx` row, but it is outside the authorization scope of the review and was not separately assessed. Not done: the executor's action-level `deferred` evidence rows (`recordActionEvidenceTx`) are not written for a receipt settled without evaluation or send, because §6.2 forbids writing an attempted action; whether the run detail needs a per-action reason for it is a design question for the owner of the run detail. Unchanged and still proven by their existing tests: the no-stop saved-decision reuse, accounting precedence (`TestReceivingBindRefusalYieldsToAnAccountingStop`) and `TestADR006_ClaimedRetryWorkReturnsToQueueWhenRunFails`, which is not edited. New tests: `pipeline/receiving_send_blocked_test.go` (a locally ready match with a stored stop and with a refusal cause; a saved decision with and without held inputs through `Execute` after a real disconnect; a bound saved decision under a stored stop; the quota twin; an unresolved guard; a locally ready non-match that still settles locally), and `cmd/server/startup_authorization_settlement_integration_test.go`, which starts the real server over a database that holds a live claim and no account and checks the same outcome for three shapes with zero loopback provider requests, no Errors row and no ledger row. Each of these fails when the three changed source files are returned to `f947e34` (the non-match test is a preservation check and passes either way).

**Evidence.** S2 (`quota/dispatch_stop_test.go`), S3 (`auth/dispatch_stop_test.go`), R5 (`metadata/fetch_test.go`), S4–S8 and the §6.2 table (`pipeline/receiving_stop_test.go`, `pipeline/receiving_stop_integration_test.go`). S6 at the product seam: `TestS6_LifecycleAccountingFaultSendsNoFurtherRequest` (`cmd/server/accounting_fault_composition_integration_test.go`: the real server, SQLite and a loopback endpoint; a failed ledger write during a lifecycle refresh leaves that refresh as the run's only provider request), with unit coverage in `quota/dispatch_stop_test.go`, `auth/dispatch_stop_test.go`, `metadata/manager_test.go`, `metadata/fetch_test.go`, `pipeline/executor_test.go` and `pipeline/receiving_stop_test.go`; the same test asserts the stored, logged and served diagnostic `diag:v1 phase=unknown operation=account_quota code=sqlite_error sqlite=SQLITE_CONSTRAINT` with no store text. The authorization cause, a refresh-less expired token, a real close and reopen of the database with live receipts, and settlement without a binding: `pipeline/receiving_authorization_test.go`, `cmd/server/metadata_authorization_cause_test.go` (the real `metadataFetcher`) and `auth/authorization_cause_test.go`. Missing description and duration: `router/engine_test.go` (`TestEngine_MissingFieldNeverMatchesWhileEmptyValueDoes`, `TestEngine_RouteWithMissingDescriptionIsNotMatchedAndAuditHasNoValue`) and `pipeline/dryrun_test.go` (`TestDryRun_MissingDescriptionDoesNotMatchEmptyPattern`). Saved decision against unfinished evaluation: `pipeline/saved_decision_test.go`. Fixtures that relied on degraded empty metadata now seed a current Store A row (`seedCurrentMetadata`), which is the state production guarantees.

- **D7: an element without an ID no longer withholds its peers (2026-11-24, assessment `d8d611d7`, concern `655474c3`, Action `b820f6ca`).** `GetVideosWithReturnedIDs` (`internal/youtube/client.go`) used to return an invalid-response error for the whole chunk when one element had an empty `id`, so the 48 other identified peers of that chunk were released with the two unidentified ones. It now skips only an element whose `id` is the empty string and returns `Complete` false; every other identity defect is unchanged (§6.1). The manager already combined `Returned`, `Details` and `Complete` as §6.1 says, so no manager change was needed. Ordinary discovery treats an incomplete response as an unusable batch (`internal/discovery/engine.go`), as it did, and `GetVideos` is unchanged. Evidence: `TestGetVideosWithReturnedIDsAnonymousElement*` (`internal/youtube/client_test.go`: placement before, between and after peers, two nameless elements, and every ambiguity that still invalidates the response); `TestFetchForEvaluationRealBoundReadAnonymousElementKeepsPeersAndProvesNoAbsence` (`cmd/server/metadata_fetch_bound_test.go`: the real bound read, with a clean-response absence control); `TestRunBoundNamelessMetadataElementKeepsDiscoveryPrefetchUnusable` (`internal/discovery/metadata_presence_test.go`); and, at the product seam, `TestD7_AnonymousElementDoesNotWithholdIdentifiedPeers` and `TestD7_InvalidEnvelopeIsNotTrustedAndCleanEmptyProvesOmission` (`cmd/server/d7_receiving_composition_integration_test.go`). The first runs the real server child process, Run Now, the real SQLite store and the registered run readers against a loopback YouTube whose `videos.list` answers are scripted: 122 pending items with no stored inputs, three requests of 50, 50 and 22 with one ledger row each; two unparseable `publishedAt` in the first, one empty-ID element before other peers and two unidentified requested ids in the second (one re-queued), and a clean third that omits two re-queued and two ordinary ids. It asserts by id that 114 identified videos are decided in the same run on their fetched titles (accepted or rejected by title, one insert per accepted one); the four unresolved ids of the first two requests keep their exact queue row, age, origin and reason, with one claim attempt, no decision, guard, Errors entry or outcome and nothing stored; the two re-queued omissions of the third are `unavailable_on_youtube` and `completed` with no Errors entry and appear in the run's unavailable filter; the two ordinary ones fail as `video_unavailable` with one Errors entry each; and a fresh run, with the four ids now parseable, requests and decides exactly those four. Against the previous client the same test fails at `d7-050`, the first identified peer of the second chunk. **Limits:** the provider is a fake and the bodies are scripted, not recorded; one run of each test, not repeated; a missing, `null` or non-string `id` is deliberately still an invalid response, because §6.1 does not say those shapes are unattributable, and that is left to the contract owner; the composed test seeds its queue rows by SQL rather than through Stop, Discard or the re-queue confirm, and uses the server's default Run Now time limit.

- **Stranded scan (2026-11-24, Plan node `rq-scan`, Action `b820f6ca`).** `scanStrandedTx` and the §3.3 types are in `internal/pipeline/stranded.go`. The categories query is §3.1 built from the shared predicates (`state.LegacySendVeto`, `state.HeldSendGuard`, `queue.ActiveQueueItem`, `queue.ErrorsQueueItem`, `queue.RemovedByUser`), so the scan and the send path read one text. Go assigns one category per video in the §3.1 order. The detail queries run in the same transaction: the held guards come back as one JSON array per blocked video (the guard text is correlated on `subject.video_id` and SQLite has no lateral join), and the legacy veto is joined to the blocked ids passed as a JSON array. Choices the contract leaves open: (a) a blocked video's reasons are ordered `uncertain_addition`, `unresolved_send_guard`, `ambiguous_legacy_evidence`, then by run id, and an identical reason and run is listed once; (b) a blocked video for which neither detail query names a reason is an error, not an empty list, because the two queries would disagree; (c) the empty slices and `ByReason` are non-nil. No lock is taken and nothing is logged; locks, refusals and the log line belong to §4. Evidence (`internal/pipeline/stranded_scan_integration_test.go`, real migrated SQLite and the fake YouTube endpoint, `-tags integration`): C1 (`TestStrandedScanCategoriesPartitionUnfinishedVideos`: every count exact, the categories sum to the unfinished videos, finished, retained and `unavailable_on_youtube` controls in no category); the veto seeds of §11.2 V2 (`TestStrandedScanV2SeedsBlockedWithReasonAndRun`: each blocked seed with its reason and run, and the two unblocked seeds stranded only after the evidence run ended); C2 (`TestStrandedScanOriginIsNewestProductionRun`: the five links, and a finished queue row still links a run); C3 (`TestStrandedScanWritesNothingAndCallsNoProvider`: every table of the snapshot byte-identical, zero provider requests); and the scan part of E1 (`TestStrandedScanRun14ShapeBeforeAndAfterMarkAsEnded`: 196 not ended under run 14, 3 blocked, 1 already queued, then 196 stranded with origin 14 after `EndLegacyRun`). **Limits and observations.** (1) C3's `available` and `unavailable_reason` belong to `PreviewStranded` (§4), built by `rq-confirm` (next bullet). (2) E1's confirm part and A1–A7 are built by `rq-confirm`; the HTTP routes and X1–X3 are not. (3) A video that is blocked and also has an active queue item is `already_queued`, as §3.1 orders. The step-3 V2 test seeds branch 4 with a `retrying` Errors entry, which is an active item, so the real scan reports that seed as already queued, not blocked; §11.2 V2 says branch 4 uses *inactive* retry rows. `rq-confirm` changed that seed to an inactive (`resolved`) row when it switched V2 to the real preview and confirm, so branch 4 is now blocked with `ambiguous_legacy_evidence` and the retry run's id. (4) The scan took about 7 s over 100,000 unfinished videos (1,000 of them with legacy evidence over 30 version-0 runs) on one development machine, in a throwaway test that is not kept. It is not the P1 measurement. (5) Under `-race` the whole `internal/pipeline` suite with `-tags integration` did not finish in 40 minutes (a package timeout; each of the `EndLegacyRunVersus*` tests alone needs about 155 s under `-race`), so the package-wide race run is not claimed; the scan tests, V2 and the `EndLegacyRun` tests passed with `-race -count=3`, and the whole integration suite passed without `-race`. The final-outcome inventory (`internal/state/outcome_inventory_test.go`) lists the scan's two outcome lists as not applicable to `unavailable_on_youtube`.

- **Preview and confirm (2026-11-24, Plan node `rq-confirm`, Action `b820f6ca`).** `PreviewStranded`, `RequeueStranded`, `StrandedPreview`, `RequeueResult`, `ErrRequeueNotApplied` and `ErrRequeueOutcomeUnknown` are in `internal/pipeline/requeue.go`; `queue.Store.InsertRequeuedTx` and `queue.RequeueItem` are in `internal/queue/requeue.go`. Both follow §4: the preview takes no lock and scans even when the action is unavailable (the counts stay current; `UnavailableReason` is `startup_recovery_active`, which wins, or `production_run_active`); the confirm checks the startup gate, takes `initiationMu` then `productionMu` (`TryLock`, as Discard and Mark as ended do), refuses a registered production run, scans in a read-only transaction (phase A), and writes every item in one `WithRetryTx` (phase B). An empty plan writes nothing. `RequeueResult.Report` is the phase A scan, so `Report.Requeue` is the number planned; `SkippedConcurrently` is planned minus written. The failure mapping is the one §4 gives: any read or write error is `ErrRequeueNotApplied`, `queue.ErrCommit` is `ErrRequeueOutcomeUnknown` with no read-back (a repeat is safe), and neither carries raw text. The pipeline does not know about shutdown: `RequeueUnavailableShuttingDown` is only a shared identifier for the HTTP handler. **Test seam.** One new unexported field, `Pipeline.requeueTx`, replaces `WithRetryTx` as `endTx` and `discardTx` do. It is how the tests inject a commit failure (A4) and a queue change between the two phases (A6). **Deviation: join order.** `insertRequeuedSQL` joins `video` with `CROSS JOIN`, not `JOIN`. With `JOIN` SQLite drives from the video table's `final_outcome` index (the unfinished test is an `OR`) and rescans the whole pair list for every video: 4,001 pairs took 27 s and the cost is quadratic, so 100,000 would not finish, against the §11.9 P1 target of phase B within 2 s. With `CROSS JOIN` the pairs are the outer loop and each video is a primary-key lookup: 4,001 pairs took 54 ms, and 100,000 pairs 1.4 s (one informal run on one development machine, in a throwaway test that is not kept; it is not the P1 measurement, which stays with `rq-requeue-scale`). A plan assertion (`TestInsertRequeuedSQLWalksThePairsThenLooksUpEachVideo`) fails if the order changes back (since the *P1 phase B* bullet below, that test pins the `MATERIALIZE subject` plan and the `CROSS JOIN` text instead). **Not specified, so not relied on:** the ids of one confirm's items follow SQLite's plan, not the video order; they share one `created_at`, so the claim order among them (§5.1) is their id order. **V2 switched to the real preview and confirm** (`requeue_veto_agreement_integration_test.go`; the file's name is this, not `send_veto_agreement_…`). The evidence run is ended first, because an interrupted run owns its videos (BR-037 AC14), and the branch 4 retry row is now `resolved` (§11.2 asks for inactive rows; an active one made the scan report the video as already queued). The preview's blocked set equals the veto definitions in the seed table, with branch 4's reason and run; the confirm re-queues exactly the two unblocked seeds; a pending item is inserted directly for each blocked seed as the stand-in; the preview and the confirm make no provider request. **One deviation from the §11.2 V2 text, kept from step 3:** the text predates BR-039 and says the target-A-succeeded guard seed is "inserted to B exactly once". That seed and branch 4 each hold a recorded production success, so BR-039 treats them as partly done: they are re-queued (or stood in for), claimed, never re-evaluated or sent, and retained in Errors with `original_decision_unavailable` (ARS-018 §7.2). The test asserts that, and no `playlistItems.insert` for either. For branch 4 the send-time refusal of target B is therefore shown by the veto agreeing with the scan, not by a send attempt. **Evidence** (`internal/pipeline/requeue_confirm_integration_test.go`, `-tags integration`; real migrated SQLite and the counting fake YouTube endpoint): A1 and K6 (`TestRequeueConfirmWritesOnlyTheStrandedItems`, `TestRequeueFinalVideosGetNoItem`: the §11.4 seed set, every other snapshot row and every earlier queue item byte-identical, one pending item per stranded video with the origin run, no provider request, a repeat changes nothing; finished videos get no item, including one that finishes between the scan and the write); the preview's availability (`TestPreviewStrandedAvailability`); A2 (`TestRequeueRefusals`: a real stalled Run Now run, a registered scheduled run, a real stalled queue-retry run, a resumed run, startup recovery, with a running dry run accepted and a run started after the preview refusing the confirm); A3 (`TestRequeueIsAtomic`: an injected failure at the 1,501st and at the 2,100th of 2,500 items leaves none; `TestRequeueKilledDuringWrite`: 100 SIGKILLs of a helper process during phase B over 6,000 items under `-race`: 38 left none and 62 left all, none partial); A4 (`TestRequeueCommitUncertainty`); A5 (`TestRequeueConcurrentConfirms`); A6 (`TestRequeueSkipsVideosThatChangedBetweenScanAndWrite`: a dismissed Errors entry, a discarded deferred item, two that stay active, one that finishes and one with a held guard are skipped, and the result says so); A7 (`TestRequeueRace*`, 100 iterations each with `-race`, against Run Now, a scheduled start, a queue retry, Discard, Mark as ended and Dismiss in both queues); and E1's confirm part (`TestRequeueRun14ShapeBeforeAndAfterMarkAsEnded`: none of run 14's videos before it ends, 196 with origin 14 after, and the item run 14 held is claimed by the next run). The `InsertRequeuedTx` recheck and chunking are tested in `internal/queue/requeue_test.go`. The final-outcome inventory lists the confirm's unfinished test as not applicable to `unavailable_on_youtube`. **Limits.** (1) The shutdown refusal (`shutting_down`) and the shutdown race of A2 and A7 belong to the HTTP handler (`rq-requeue-http`); the pipeline has no shutdown state, so they are not tested here. (2) A7 under `-race` saw both orders for Run Now and for Mark as ended; the scheduled start and the queue retry saw only the confirm first under `-race` (both orders occurred in a non-race run of 100). (3) A7's Dismiss races cannot change the confirm's outcome for the dismissed video, because only a video with an active item can be dismissed, and such a video is already excluded; the case where a planned video is dismissed in the middle is covered by A6 through the seam. (4) The crash test kills a helper process that opens the migrated database and runs the real `RequeueStranded`, with only the test seam printing a marker line; it shows SQLite atomicity of the single transaction, not a kill during the HTTP handler. (5) P1 and J1 are not run here. (6) Not independently reviewed, and OKF validation was not run (`okf-mcp` indexes the primary checkout, not this worktree).

- **Stranded-video routes (2026-11-24, Plan node `rq-requeue-http`, Action `b820f6ca`).** `GET /api/stranded-videos` and `POST /api/stranded-videos/requeue` are `handleStrandedPreview` and `handleRequeueStranded` in `internal/server/stranded_handlers.go`, registered in `internal/server/server.go` next to `POST /api/runs`, in the same `Handler()` that mounts the paged `GET /api/deferred`. The server's `Pipeline` interface gained `PreviewStranded` and `RequeueStranded`. Every row of the §8.1 and §8.2 tables is answered as written. **Handler order (§8.2).** Parse, `trackRun()`, `RequeueStranded` on `context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Minute)`, `runWG.Done()`, respond. So a confirm that is writing when shutdown begins finishes before `WaitRuns` returns, a client disconnect or the run context ending cannot abort its single write transaction, and once shutdown has begun a new confirm is refused `503 shutting_down` before it reaches the pipeline. The preview takes no lock and starts no run; once `shuttingDown()` is true it reports `available:false`, `unavailable_reason:"shutting_down"` and overrides the pipeline's reason (§4), with the counts still current. **Choices the contract leaves open.** (a) *Body.* The confirm body is empty, or one object whose only member is `expected_requeue`, a non-negative integer or `null`; a negative, fractional, non-numeric or oversized (over 4 KiB) value, an unknown member, trailing data or a non-object is `400 invalid_body`, and the body is parsed before the shutdown check, so a malformed body during shutdown is a 400. (b) *Response shape.* The confirm answer carries every §8.1 category field except `available` and `unavailable_reason`, plus `outcome`, `requeued`, `skipped_concurrently`, `expected_requeue` and `differs_from_preview`; `requeue` is the number planned (the scan the write acted on), `requeued` the number written. `outcome` is `nothing_to_requeue` exactly when `requeued` is 0. (c) *Collections.* `blocked.by_reason`, `blocked.items`, `blocked.items[].reasons` and `not_ended.runs` are always present, never `null`. (d) *Errors.* Both routes send `Cache-Control: no-store`. Any error that is not one of the four classified sentinels answers `500 requeue_failed` and is logged with `diag.Encode`; no body carries SQL, file path, credential or provider text. A preview read that fails because the client left writes nothing (`clientAborted`). **Evidence** (real code through the registered handlers; each handler mutant below fails a test): X1 in `internal/server/stranded_handlers_test.go` (`TestStrandedPreviewHTTPContract`, `TestStrandedPreviewReportsShutdown`, `TestRequeueStrandedHTTPContract`, `TestRequeueStrandedRefusals`, `TestRequeueStrandedRejectsABadBodyBeforeAnythingElse`, `TestRequeueStrandedRefusedAfterShutdownBegins`, `TestRequeueStrandedInFlightJoinsTheShutdownDrain`: the drain waits for a write in progress, its context is bounded and not cancelled by a disconnect or by shutdown; `runWG` is balanced after every path); X3 (`TestStrandedRoutesAreRegisteredOnlyWithThePagedDeferredQueue`: the composed server over the real queue service and 260 deferred items answers the stranded route and `GET /api/deferred` returns one bounded page with `total`); the routes over the real pipeline and migrated SQLite (`internal/server/stranded_pipeline_test.go`: preview, confirm, repeat, the paged Deferred read, startup recovery refusal through `BeginStartupRecovery`, and the shutdown refusal with the counts unchanged and zero rows written); and the real server process (`cmd/server/requeue_stranded_composition_integration_test.go`, `-tags integration`: a run-14-shaped database, the preview counting 58 videos under run 14, Mark as ended, a held Run Now making the preview unavailable and the confirm `409 production_run_active` with nothing written, then the confirm with a stale preview count writing 63 items with `differs_from_preview` true, one `created_at`, origin runs 14 and 15, no run row, no ledger row and no YouTube request, a repeat answering `nothing_to_requeue`, a bad body, the paged `GET /api/deferred` total, and the startup-recovery refusal with the producer gate held by a real recovering run). Mutants that failed a test: confirm on the request context, no shutdown override, `differs_from_preview` always false, `runWG.Done` removed, outcome never `nothing_to_requeue`, unknown body members allowed, `requeue_outcome_unknown` answered as `requeue_failed`. `go test -p 2 -race -count=1 ./internal/server ./cmd/server` and `-tags integration` over the same packages pass; the new handler tests pass 30 times under `-race`. **Limits.** (1) A7's shutdown race is covered at the handler (a confirm already writing finishes before the drain returns; one after shutdown began is refused) and not as 100 iterations of a real pipeline racing a real `WaitRuns`; the real process was not observed refusing during its drain, because the drain is short and the order cannot be forced. (2) J1 is not built: the composition test covers the preview, Mark as ended, confirm and Deferred paging, not a scheduled run with partial quota and absent videos, a restart, or claiming oldest first. (3) P1 is not run. (4) X2 and the SPA belong to `rq-requeue-fe`; the composition test calls the routes with a plain HTTP client, so the browser client's reading of this wire shape is not proven here. (5) No raw-text check beyond the closed bodies above. (6) Not independently reviewed, and OKF validation was not run. **Concerns kept for docs reconciliation, not decided here.** The §11.2 V2 text predates BR-039 (see the V2 note in the *Preview and confirm* bullet), and §4's insert SQL is written with `JOIN` where the code needs `CROSS JOIN` (the *Preview and confirm* bullet). The report fields are unchanged: `not_ended.runs` carries no endable or saved status and `blocked.items` carries no title, so the SPA cannot say "End run N first" or show a title (see `rq-requeue-fe`'s concerns).

- **P1 phase B (2026-11-24, Plan node `rq-requeue-scale`, Action `b820f6ca`; base `cbd171a`, result `e74da2af`).** The scale test `TestStrandedP1Scale` (`internal/pipeline/stranded_perf_integration_test.go`, `-tags integration`) kept the §11.9 assertion of phase B within 2 s, and at `cbd171a` it missed it intermittently: median about 2.0 s, three of nine runs over. The cost split showed the three in-writer rechecks cost about 0.75 s on top of a bare 100,000-row insert of about 1.1 s. **Change.** `insertRequeuedSQL` (§4) now decodes the bound JSON once per 2,000-pair chunk through `WITH subject(video_id, origin_run_id) AS MATERIALIZED (…)`. Before, SQLite inlined `subject` and ran `json_extract` again at every use of `subject.video_id`. `CROSS JOIN`, the WHERE clause with the shared predicates, every recheck under the writer lock, the single transaction, the chunking, the count and the shared `created_at` are unchanged, and no assertion or target was relaxed. **Measurement** (one development machine, 8 CPUs, other agent sessions running, 1-minute load average 1.1–2.5 during the runs; the DB is freshly seeded, 32 MB, warm cache, no `ANALYZE`; non-race; the base and candidate test binaries were built from the same tree apart from this change and run alternately, 12 each, the first of each pair flipping every time). Phase B writer lock held, in run order, base: 1.890, 1.870, 1.919, 1.887, 1.935, 2.204, 1.973, 2.671, 1.950, 1.965, 1.982, 2.108 s (median 1.958, three over 2 s, those three failed the test's 2 s assertion). Candidate: 1.686, 1.564, 1.619, 1.583, 1.538, 1.585, 1.647, 1.972, 1.663, 1.864, 1.826, 1.853 s (median 1.655, min 1.538, max 1.972, none over 2 s, all 12 passed the test). The concurrent real Deferred Discard succeeded in all 24 runs, waiting 1.53–2.03 s (candidate) against `busy_timeout` 5 s. Phase A and the preview did not change (candidate 7.0–8.4 s, base 6.8–9.8 s; target 30 s), and neither did the Deferred pages (target 200 ms; slowest of the five repetitions in any candidate run: first page 120 ms, `page=last` 145 ms, filtered `page=last` 111 ms; in the base runs the same maxima were 125, 247 and 145 ms, the 247 ms one in the run whose phase B was the 2.671 s outlier). A second set of six alternating pairs, taken later the same day on a quieter host (1-minute load average 0.95–1.28) with the candidate built from the signed commits, gave phase B base 1.824, 1.802, 1.788, 1.886, 1.840, 1.816 s (median 1.820, none over 2 s) and candidate 1.541, 1.533, 1.542, 1.561, 1.511, 1.588 s (median 1.542, none over): the base's misses depend on the host, the candidate was lower in every pair of both sets (the first pair of the second set overlapped a short `go test -list` compile). Under `-race` `TestStrandedP1Scale` passes in 1,414 s with counts and behavior asserted, targets only logged, and the concurrent writer, as expected, gets `SQLITE_BUSY` after 5.04 s because the lock outlasts `busy_timeout`. **Limits.** (1) The candidate's slowest run of the first set, 1.972 s, is 1.4 % under the target, and the later runs of both variants were slower than the earlier ones (candidate runs 8–12: 1.972, 1.663, 1.864, 1.826, 1.853 s), so a miss on this machine, or a slower one, is not excluded by 12 runs. (2) The result is for this host and this seeding; the production database was not measured. (3) `-race` was not used for the timing, because the detector makes the numbers meaningless; behavior and atomicity under `-race` are covered by the A-series below. (4) J1 and the G2 rerun are not part of this change. (5) Not independently reviewed, and OKF validation was not run (`okf-mcp` indexes the primary checkout, not this worktree). **Test change.** `TestInsertRequeuedSQLWalksThePairsThenLooksUpEachVideo` (`internal/queue/requeue_test.go`) now asserts `MATERIALIZE subject` first, `SCAN subject` before `SEARCH v USING INTEGER PRIMARY KEY`, exactly one `SCAN j VIRTUAL TABLE` in the whole plan, and no video scan. It fails on the previous SQL and on `NOT MATERIALIZED`. With the pairs materialized, a plain `JOIN` no longer changes the plan on an empty database (checked by mutation), so the plan alone cannot protect the `CROSS JOIN`; the test also pins the `CROSS JOIN video v ON v.id = subject.video_id` text of the SQL. The behavior tests (`TestInsertRequeuedTx*`) are unchanged.

- **J1 and G2 fixtures (2026-11-24, Plan node `rq-requeue-scale`; source commit `d9f5e9e`, Action `b820f6ca`).** J1 (§11.9 test 42) and G2 (§11.8 test 35) are kept as `TestJ1_RequeueStrandedScheduledRunRestartOldestFirst` and `TestG2_DeferredPagingWhileARunClaimsAndTheConfirmInserts` in `cmd/server/requeue_stranded_journey_integration_test.go`. Each re-executes the test binary into the real `main()`, so the migrated SQLite store, the registered routes, the production pipeline, the scheduler and the guarded YouTube adapter are the shipped ones; only YouTube is a loopback fake. Prerequisites written before the process starts are what production already holds (a token, the Jazz route, a schedule and legacy version 0 runs that are still `running`); the run's end, the preview, the confirm, the Deferred view, both scheduled runs, their claims, receipts, outcomes, quota entries and inserts, and a restart on the same database file are produced by the product. **J1** seeds run 14 with 200 unfinished videos and a second legacy run with two younger ones. The provider matches four of run 14's videos and cleanly leaves two out. The daily budget of 54 units pays the four metadata reads and one 50-unit insertion. J1 then ends run 14, previews, confirms, pages the Deferred view, runs a real scheduled run, restarts on the same database with a raised configured budget (a budget change, not a day boundary), and the next run sends the three older matches before the later witnesses. The two absent videos are `unavailable_on_youtube` with no Errors entry. **G2** pages the Deferred view while a real run claims 1,000 of 1,500 items (two batches of 500) and the real confirm then inserts 500; the confirm is refused with `409` while the run is held and applied after it releases its producer slot. **Placement.** The plan and §11.9 named `./e2e`. The harness is in `package main`, which `./e2e` cannot import, so the fixtures stay beside it. The invocation is the one in §11.9 test 42, and the `verify-go` job of `.github/workflows/release.yml` now runs it as its own step after the `./e2e` step (the step and the verification floor in release-automation ADR-016 were added in this reconciliation, and the pattern was widened to `^Test(J1|G2|K18)_` when K18 was integrated, so that one invocation covers the three journeys; before the step, no CI job ran these tests). The CI step has not run in real CI: nothing is pushed. The combined invocation was run once locally on the assembled tree (non-race, one host, task-local caches): K18 PASS 60.20 s, J1 PASS 121.14 s, G2 PASS 6.09 s, package 187.44 s, exit 0. **Evidence.** (1) Run on 2026-11-24 at the tree of `0d468e5` for this reconciliation, with task-local caches, by the documented command with `-timeout 15m -v` and `-p 2`: J1 PASS 121.18 s, G2 PASS 6.11 s, package 127.29 s, exit 0. (2) Reported in Loom reviewer assessment `8e50732a`, which cites record `3b8b4858` for exact-code `d9f5e9e` runs (not rerun by this reconciliation, and agent-reported, not independently validated by Loom): non-race J1 121.11 s and G2 6.10 s, and `-race` J1 144.39 s and G2 174.05 s. The same assessment inspected the fixtures independently. **Limits.** Quota-day rollover is not exercised (§11.6 test 19 owns it); there is no browser; the data is a synthetic run-14-shaped fixture, not a production copy; a single host. A source-level synchronization gap is known and has not been seen to fail: the terminal run row can appear before the producer lock is released, so the test must wait for the confirm to become available before it expects `200`. ARS-018 test 28 (K18) names `./e2e` in the same way; it is outside this reconciliation and is for the K18 work and the final integration to settle.
  - *Note 2026-12-11 (BR-016 AC4).* J1's scheduled runs are no longer started by the first scheduler check after each start: under the owner's decision a start runs nothing unless a scheduled time was missed while the process was down. The first run is a catch-up because the newest production starts are the 2026-10 legacy runs; before the restart the test moves run 16's start, and the recorded handled scheduled time, 48 hours back (`backdateForCatchUp`), so the restart's first check is also a catch-up. `waitScheduledRun` asserts the logged cause `catch_up`. The product behavior J1 exercises is unchanged. Because the legacy runs stay `running`, this journey also shows that a stranded `running` row does not count as an active run for the catch-up rule.
- **Docs reconciliation (2026-11-24, Plan node `rq-docs`, Action `b820f6ca`; base `0d468e5`).** (1) **V2.** §11.2 test 5 is rewritten to BR-039: the two seeds with a recorded success are partly done, so a run claims them, does not route them and sends nothing, and they are retained with `original_decision_unavailable`. The previous *Deviation from the §11.2 V2 text* in the *Preview and confirm* bullet is therefore resolved in the text, not only recorded. One end-to-end witness is not shown by V2 and is open for the architect and specifier: a branch 4 video with a readable original decision whose missing target `ClaimPlaylistSend` refuses. (2) **P1.** §11.9 test 38 and §0 step 7 now say the fixture is synthetic and run-14 shaped, with the targets unchanged and the host limits stated. The Plan r31 wording "production-shaped database copy" is not met by a copy; no sanitized copy was run. (3) **§4 insert SQL.** The earlier concern that §4 wrote `JOIN` where the code needs `CROSS JOIN` is closed: §4 already carries the materialized pairs and `CROSS JOIN` text. (4) **Design text** of the Mark as ended confirmation, the held-run lines, the control description, link targets and the preview read-failure copy follow the designer's settled handoff `566422b5` and the focused browser result `4569478a` (M1 and M2 passed on the linear tip `cbd171a`; M3 link contrast and the minor findings were not rechecked). The web files are unchanged since that tip. (5) **Upgrade notes.** `docs/user-docs/upgrade-notes.md` gains a version 32 section (migration `032`, no down file, backup, rollback expectation, ending run 14 before the first use of Re-queue). Migrations `026`–`029` are already on `main` (PR #4, `eed90f1`); the plan's old "back up before `026`–`029`" notes belong to that earlier deployment, and the upgrade notes cover it. **Not claimed:** no upgrade or rollback rehearsal, no production-schema acceptance, no gate acceptance, and the `retry_after` count (ADR-027 decision 5) has no recorded result.
- **P1 timing semantics (2026-12-11, ADR-027 Decision 11; built the same day on branch `fix/requeue-budget-semantics`).**

  **Why the test changed.** `TestStrandedP1Scale` kept failing on its hard 2 s phase B assertion, and once on its 200 ms page assertion. A debugger diagnosis on `origin/main` (confirmed; it compared main with the PR #26 branch, which had no causal effect) found:

  - Phase B is CPU work inside SQLite's statement engine (98.8 %), with no disk, fsync or lock waiting.
  - On a quiet host, phase B took 1.68–2.13 s in 24 runs (1-minute load average 2.1–3.3 on 8 CPUs). That matches the 1.5–2.0 s of the *P1 phase B* bullet above.
  - On the same host shared with other agent sessions (24 alternating runs, load samples between pairs of 2.8–12.7), 22 runs held the lock for 1.82–3.22 s. 20 of those 22 runs failed the 2 s assertion, and one failed a page read at 409 ms.
  - In the other 2 runs, both next to load samples of about 12, the concurrent Discard got `SQLITE_BUSY` (`database is locked (5)`), because the hold outlasted `busy_timeout`.
  - With added busy loops (loads 7–36), wall time was 2.6–31.8 s and CPU time 2.6–5.3 s.
  - In one run at a load of 6.84, phase B passed at 1.91 s, but the slowest of five reads of each page shape (the largest single read, not a median) was 265–478 ms.

  CPU time therefore varies with load almost as much as wall time does, which is why ADR-027 Decision 11 rejects a CPU-time ceiling.

  **Source.** The numbers come from the debugger's session scratch files (`ambient.txt`, `probe.txt`, `quiet.txt`, `matrix.txt`, `matrix2.txt`), which are not kept. One host, a synthetic fixture, not the production host.

  **Spec changes.** §4 step 8 (log fields and level), §10 invariant 8, §11.9 tests 38 and 38a. The *P1 phase B* bullet's "no assertion or target was relaxed" remains true of that change. Decision 11 changes what the targets mean, not the SQL.

  **Built.**

  - *Log line (§4 step 8).* `RequeueStranded` (`internal/pipeline/requeue.go`) adds `phase_a_ms`, `lock_wait_ms` and `writer_lock_held_ms` to `stranded videos requeued` (only `phase_a_ms` for an empty plan), and the timings it reached to the phase A, phase B and commit failure lines. `requeueLogLevel` makes the line WARN when the hold reaches `store.BusyTimeout`, the new exported constant that also writes the DSN's `_busy_timeout`. Evidence: `internal/pipeline/requeue_log_test.go` (untagged; real migrated SQLite, real `RequeueStranded`, the seam only adds delay or a failure).
  - *Test 38a.* `TestInsertRequeuedSQLWalksThePairsThenLooksUpEachVideo` applies invariant 8 through `requeuePlanViolations`. `TestRequeuePlanCheckRejectsScansAndLostIndexes` keeps the two required mutation checks as a test: dropping `deferred_item_video_status` or `error_entry_video_status`, and a recheck that scans `executed_action`, each produce a violation.
  - *Test 38.* `TestStrandedP1Scale` applies the writer rule (`p1CheckWriter`) on every run, the quiet gate (`p1Gate`, `/proc/loadavg`) and the ceilings (`p1CeilingFailures`), and prints the report. `TestP1RulesRejectDefectsNotBusyHosts` checks the rules against a real driver `SQLITE_BUSY`.

  **Measured (one development host, 8 CPUs, other sessions running, non-race, six consecutive runs, all PASS).** Phase B hold 5.53, 2.59, 1.85, 1.79, 1.87, 2.29 s. Gate: `loaded` for runs 1–3 (load samples 1.67/11.18, 11.18/6.84, 6.62/4.15), `quiet` for runs 4–6 (3.90/2.72, 2.58/2.31, 2.37/2.55). Run 1 overlapped the unit suite: the 5.53 s hold outlasted `busy_timeout`, the writer got `SQLITE_BUSY` after 5.02 s, and that is accepted because the hold was over 4 s. Run 6 was over the 2 s target on a quiet host and passed, where the earlier test would have failed. Page medians 135–251 ms; preview 8.2–21.6 s.

  **Confirmation items 2–4 (ADR-027 Decision 11), observed on a real P1 run with a temporary edit that was then reverted.** With 2.5 s of sleep added inside phase B on a quiet host (load 2.43/2.17), the hold was 4.55 s and the test failed with `phase_B_writer_lock took 4.548659847s on a quiet host, over its ceiling 4s`. With a non-`SQLITE_BUSY` error joined to the writer's result, the test failed with `the concurrent writer failed with something other than SQLITE_BUSY`. Item 2 is runs 1–3 above. Item 5 needs a production re-queue and is open with the operator.

  **Limits.** P1 was not run under `-race` for this change (a previous race run took 1,414 s); the writer rule is the same code on both builds. One host, a synthetic fixture.

  **Insert plan.** The plan was read on 2026-12-11 on the migrated schema at `736d934` with a throwaway test, not kept. In it, every correlated recheck is an index search:

  - `SEARCH d USING COVERING INDEX deferred_item_video_status`;
  - `SEARCH e USING COVERING INDEX error_entry_video_status`;
  - the removed-by-user co-routine `q` over `SEARCH d|e USING INDEX …_video_status (video_id=?)`;
  - `SEARCH g USING INDEX sqlite_autoindex_playlist_send_guard_1`;
  - `SEARCH s USING INDEX idx_executed_action_video_id`.

  The only `SCAN`s are `j`, `subject` and `q`.

  **Built** (see *Built* above). **Open for the operator only:** `writer_lock_held_ms` from a production re-queue.

**Not implemented:** everything else in this document.

## 13. Revision of 2026-11-11

Revised to match the amended BR-037 (AC4, AC11, AC13, AC17–19), BR-035 AC14 and BR-032 AC1:

- §0 delivery order.
- §1: the outcome schema step and `run.videos_unavailable`.
- §2.3: `ErrorsQueueItem`.
- §3: the Errors sub-count.
- §5: eligible-since order, the ARS-015 handoff amendment, and the conformance argument; claiming continues after a non-quota provider failure. The first two were withdrawn later the same day (see below).
- §6: the `absent` split between re-queued and other retried videos, fetch suspension, `commitUnavailableTx`, and the reader changes.
- §7: the paged `GET /api/deferred`.
- Tests: M2, B6–B8, D3–D4, O1–O2, G1–G4 and X3 added.

**Critic review `ses_e33a11010ffe4XP0Rmw0ZVtQBs` (CHANGES REQUIRED), corrections of the same day:**

- **F1:**
  - §2.1 adds `subject.assume_acted`. The scan passes 1, so veto branch 3 is evaluated as at send time. `ClaimPlaylistSend` passes 0 and is unchanged.
  - V2 now runs a real claim, evaluation and send.
  - The open question for the send-guard owner is recorded in §2.1.
- **F2:**
  - §6.1 decides `absent` from the raw response item ids, through `GetVideosWithReturnedIDs`.
  - A returned but unparseable item, or a chunk with an explicit empty-string id in an otherwise valid response, is `unusable` and released unchanged, without suspending fetching.
  - *(Corrected 2026-11-24: an explicit empty-string id in an otherwise valid response makes only the requested ids without an identifiable return `unusable`; the identified peers of the chunk are evaluated. See §6.1 and the D7 record in §12.)*
  - Test D7 is added. Invariant 4 is tightened.
- **F3:** variant K stays in §5.2 until the user decides. Variant S is ready in Appendix A. *(Superseded by the reconciliation below: variant K decided.)*
- **Minor changes:**
  - §5 drops the eligible-since order, the §5.2 handoff amendment and the H1(b) change. The existing created-at order is kept, with a `LIMIT` and the same-run exclusion. B6 and B8 are adjusted.
  - §0 is restated as the build order: migration 026 lands first and owns both indexes.
  - §1.2 skips per table and gains the no-rollback release note.
  - §4 corrects the `WithRetryTx` wording and adds `shutting_down` to `UnavailableReason`.
  - §6.2 notes that the item keeps its reason after a quota re-defer (flagged for the Designer in ADR-027).
  - E1's blocked seeds use guards, because a run-14-shaped run is in phase `discovery`, where branch 3 does not apply.

**Reconciliation of 2026-11-11 (Plan revision 19, Loom Action b820f6ca):**

- **F3 decided: variant K.** The user kept BR-035 AC14 as amended and accepted the claim-and-release churn after a non-quota provider failure. §5.2, §5.3, §6.2 and B7 are the contract. Appendix A is a rejected alternative and must not be applied.
- **F4 does not apply.** The production check found the version-0 runs in `action_execution` to be runs 17 and 21, with 0 open retry rows. §0 step 1 is done.
- **§7:** added page jumps (`page=n|last`), exact positions, `total_pages`, `queue_total` and the `reason` filter; tests G1, G3, G4 and P1 extended. Next and Previous stay keyset.

## Appendix A — Variant S (stop claiming after a provider failure) — rejected alternative, not applied

**Rejected 2026-11-11:** the user chose variant K, and BR-035 AC14 stays unchanged. This appendix is kept only as a record of the alternative the critic recommended. It would have required BR-035 AC14 to allow "MAY stop claiming after a provider failure that prevents processing", and these three changes.

1. **§5.2 step 2** gains one condition: "fetching is suspended for this run (§6.2)". The sentence "In particular, fetch suspension does not" is deleted.
2. **§6.2** second bullet: "Under variant K, suspension does not end claiming. Under variant S it does (Appendix A)" becomes "Suspension also ends claiming after the current pass (§5.2)."
3. **Test B7** is replaced by **B7-S stop claiming:** a provider 5xx on the first metadata chunk of batch 1.
   - Fetching is suspended.
   - The run finishes batch 1: videos with current metadata are evaluated, and the others are released unchanged.
   - It claims no further batch. Every unclaimed item is byte-identical and pending.
   - The run holds no claim afterwards.
   - Zero further `videos.list` requests.
   - The next run claims, in created-at order, from the oldest released or unclaimed item.

It would also have extended §5.3's loop-exit sentence with "or after fetching is suspended". ADR-027's Findings row F3 reads "Decided: variant K".

## 14. Foundation gate correction of 2026-11-12

- **§7.2:** the item shape is now the snake_case wire shape of `deferredItemView`, including `external_video_id` and `retry_run_id`. The earlier text said "unchanged item shape", which did not match the code. The SPA shows `external_video_id` as the "Video ID" in the Deferred tab, not the internal `video_id`.

## 15. BR-039 amendment of 2026-11-12 (partly done exception)

Source: [BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md), realized by [ADR-028](../decisions/adr-028-final-outcomes-are-never-reprocessed.md) and [ARS-018](ars-018-final-outcomes-are-never-reprocessed.md), with ADR-027 Decision 10.

- **§5 claims.** `claimRetryGroupTx` returns `ClaimClosedFinal` for a final video, after closing its claim family with `closed_reason='final_outcome'` (ARS-018 §3). `createClaimedRunLocked` and the §5.2 batch claim treat it like a lost claim. It is not a member, and it counts against nothing. The open-video reset is unchanged. A partly done video is reset to `evaluated`/`not_yet_evaluated` instead, so that it is not routed.
- **§6.2 precondition.** Only `open` videos are fetched and given the dispositions in the §6.2 table. A partly done video is never fetched, never evaluated, and never committed `unavailable_on_youtube`. It goes to ARS-018 §7 (continuation under its original decision). A final video is closed (ARS-018 §5).
- **§6.3 `commitUnavailableTx`** is reachable only for an `open` re-queued video.
- **Invariant 4** gains: "and the video was open (not partly done) when the fetch ran".
- **Tests:**
  - D3 and D7 seed only open videos.
  - New **D8:** a re-queued partly done video whose metadata is expired and whose id is absent from a fetch. It is not fetched, not committed unavailable, and continues only its missing addition (ARS-018 K9).
  - New **D9:** a re-queued item whose video became final after the confirm. It is closed at the claim with `closed_reason='final_outcome'`, with no fetch and no outcome.
- **Delivery order (§0 step 6).** This step ships after ARS-018 §0 step 3 (continuation), as ARS-018 §0 step 5 requires. It is never shipped with the claim reset still unconditional, nor with only the interim hold.
- **Revised 2026-11-12 after critic review `ses_e2e6c22cfffeEhvwlTXJINOyx1` of ARS-018:**
  - *final* now means the four final outcomes only, with no `completed` clause;
  - the main loop of a resumed run drops videos held by the queue or partly done under another run (ARS-018 §5). This step's batch claims are unaffected.

## 16. Resumed-execution claim boundary — correction of 2026-11-23 (F7)

Sources: reviewer assessment `771112e4` and concern `ef7815e7`, and the specifier's semantic handoff `2d76fcfc` (Loom Action b820f6ca, Plan node `rq-gate-claim`), all read at `feat/requeue-stranded` `df91a0c`. Authority: [BR-035](../../requirements/requirements/br-035-stop-active-run.md) AC10, AC13 and AC14, including "they wait for the next new run" and the variant K confirmation. Also [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC7–9, AC12, AC17 and AC21; [BR-037](../../requirements/requirements/br-037-requeue-stranded-videos.md) AC11; and ADR-022 rule 2. No requirement changed, and this correction makes no new behavior decision.

- **§5.2:** `mayClaim` replaces the `initiated_by` test, and a resumed execution settles only its exact held receipts. **§5.3:** the boundary is stated. **§6.1.3:** R1, R3, S4 and S5, and **§6.2:** the authorization-stop sentence, now say "creating execution only". **B3** is rewritten with a real interruption, the scheduled remainder, an unrelated eligible witness and a check of test power. **B8** adds Q3 and a re-queued contrast. ARS-015 Q3's fixture is strengthened, and its expected result is unchanged.
- Native discovery, the variant K decision, explicit "Retry now" (`RetryQueueEntry`), startup selection and validation, finality, guards and the quota reset are unchanged. A startup-recovered execution claims nothing new, which matches `main` (ADR-027 Decision 5, *Startup recovery*).

**Implementation status (F7 code correction, 2026-11-23).** At `df91a0c` the branch did not conform: `processRetryBatches` gated further claiming on `initiated_by` only, so a resumed Run Now execution kept claiming after its held pass settled. The correction is implemented on top of this document commit, in `internal/pipeline`:

- `pipeline.go` `processRetryBatches`: `recovery` (the existing `isResume` fact from `executeHeld`) returns right after the held pass settles. A resumed execution never reaches R1, the candidate list or the claim transaction. The `initiated_by` test is unchanged and still applies to a creating execution.
- `claim_batches_test.go` `TestBatchLoopResumedRunSettlesHeldWorkAndClaimsNothingElseB3` replaces the test that expected widening. It holds three claims (X) through the real batch claim, adds four eligible items W that are not members of the run (Stop, Discard and `requeued_by_user`, for both Run Now and scheduled runs), and checks that X settles in one pass, W is byte-identical, and a fresh run claims W.
- `stop_integration_test.go` `TestQ3_ResumeDoesNotClaimHandedOverItems` interrupts a Run Now run at a real deadline, resumes it through `AdmitRunNow`, and checks the same boundary with an unrelated handoff H. A fresh scheduled run and a fresh Run Now run each claim H once afterwards.
- Both tests fail when the early return is removed (mutation of `mayClaim` ignoring `resumed`), so they can detect the widening.
- `q3_real_handoff_integration_test.go` `TestQ3_ResumeLeavesRealStopAndDiscardHandoffsToFreshRun` (four subtests: Stop or Discard handoff, then a fresh scheduled or Run Now run) makes H with the product's own operations. In the Stop variant a scheduled run P is stopped mid-send by `StopRun`, which writes the `stopped_by_user` handoff. In the Discard variant `DiscardRun` ends an older Run Now run P and writes the `discarded_by_user` handoff, after `AdmitRunNow` refused P. The interrupted Run Now run R holds X by exact receipt before H exists. The test checks that before the resume the candidate list is exactly H, that the resumed R completes with one metadata pass over X only, and that H stays byte-identical, unowned and outside R. A fresh scheduled run and a fresh Run Now run then each claim every H video once, never re-send the uncertain target, and send the formerly unsent target once. With the early return removed, all four subtests fail.

Known limits of those two tests: H's origin run P is a seeded stopped run. The real-handoff test below replaces that seeding for Stop and Discard, but not for the re-queued variant. X in the integration test is claimed through the real batch claim while the run row is briefly set back to `running`, since an interrupted run cannot claim. The run-now fixture has no metadata fetcher, so both resumed-run tests use the scripted readiness seam for X's pass. B3 as written in §11.6 (a real interruption inside batch 2 and a scheduled remainder) is not built as one end-to-end test. B8's re-queued contrast is covered at both levels. The startup-recovered claim-nothing case is covered at unit level only (`recovery` true); no startup-recovery integration test exercises it.

Known limits of the real-handoff test: (1) **Discard fixture lifecycle.** `DiscardRun` ends only the oldest Run Now candidate, and a press resumes the candidate instead of creating another. So a real Discard leaves no second resumable run, and the documented order (Discard produces H, then a different usable R resumes) cannot arise from presses alone. The test builds both runs by real presses, sets P's `interrupt_cause` to `shutdown` only while R is created, then restores it and gives P an unrecognized checkpoint. The Discard transaction, the handoff rows and the resume are real, but for Discard this is the multi-candidate (legacy-data) shape, not a product-reachable one. (2) X is claimed through the real batch claim, not by a real interruption inside batch 2, so B3 as one end-to-end test (§11.6) is still not built. (3) The entry points are `StopRun`, `DiscardRun` and `AdmitRunNow`, not the HTTP layer. (4) The resume uses the scripted readiness seam, X's leftover queue item is deleted before the fresh-run control because the fixture has no metadata fetcher, and discovery videos are dated a few seconds ahead so the watermark returns them. (5) The re-queued producer is not built, so that variant stays covered only by the seeded test. (6) No startup-recovered variant. (7) The mutation proves the first assertion (the resumed pass covers only X) fails in all four subtests. The later byte-identity and membership assertions were not separately mutation-proven.
