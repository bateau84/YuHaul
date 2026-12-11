---
type: decision
title: ADR-027 — Re-queue Stranded Videos with a Two-Phase Scan-and-Insert Under the Initiation Locks
description: Realize BR-037 as a preview read plus a confirm that scans the stranded set in a read snapshot and inserts every deferred item in one short write transaction, under initiationMu and the production lock. Blocked follows the send-time veto (branch 3 evaluated as at send time) through one shared SQL predicate. Runs claim deferred work in the existing created-at order, in quota-gated batches. Retried videos are never routed on missing or expired metadata, and a re-queued video whose id is absent from YouTube's raw response ends with the final outcome unavailable_on_youtube. A paged GET /api/deferred is a prerequisite.
tags: [architecture, decision, runs, deferred-queue, recovery, run-14, send-guard, stranded, metadata, quota, outcomes, paging, concurrency, migration, performance]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted — technical realization of [BR-037](../../requirements/requirements/br-037-requeue-stranded-videos.md) AC1–AC19, of [BR-035](../../requirements/requirements/br-035-stop-active-run.md) AC14 as amended 2026-11-11, and of [BR-032](../../requirements/requirements/br-032-processing-outcome-distinction.md) AC1 as amended 2026-11-11. Revised 2026-11-11 after those amendments, then corrected the same day after critic review `ses_e33a11010ffe4XP0Rmw0ZVtQBs` (CHANGES REQUIRED; F1, F2 and minors applied, F3 prepared in two variants): see "Revisions" below. Reconciled 2026-11-11 (Plan revision 19) with the user's decisions: F3 is decided as **variant K** (BR-035 AC14 unchanged); F4 does not apply to production data; the paged deferred read gains page jumps, positions and a reason filter (Decision 9). Not implemented when this decision was written; the current implementation state is recorded in ARS-017's status, §12 and §16. The exact contract is [ARS-017](../spec/ars-017-requeue-stranded-videos.md). It reuses the Discard and Mark-as-ended locking ([ADR-024](adr-024-discard-unusable-time-limit-run.md), [ADR-026](adr-026-mark-legacy-run-as-ended.md)), the claim and processing path of the stop handoff ([ADR-025](adr-025-stop-active-run-and-deferred-handoff.md)), and ADR-025's guarded `writable_schema` procedure. Independent critique is recommended before implementation. **Amended 2026-11-12 for [BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md):** Decision 10 adds the final and partly done exceptions to Decision 6. The mechanism is [ADR-028](adr-028-final-outcomes-are-never-reprocessed.md). **Corrected 2026-11-23 (finding F7, reviewer assessment `771112e4`, Loom Action b820f6ca):** Decision 5 said a resumed run continues the claim loop. That contradicted BR-035 AC14, which says the handed-over items wait for the next new run when Run Now resumes a run. Now only the execution that created a run claims more work. A resumed execution settles only the claims it already holds. This restores accepted behavior and makes no new behavior decision. See Revisions. **Amended 2026-12-11 (Decision 11, re-queue timing):** the 2-second phase B figure, the 30-second preview figure and the 200 ms page figure are design targets for a quiet host, not pass/fail gates. The limit that protects behavior is SQLite's `busy_timeout` of 5 seconds: a writer that waits longer than that fails. Test P1 now checks the query plan deterministically and asserts timing only where the measurement means something. Production logs how long phase B held the writer lock.

## Summary

**Prerequisite.** `GET /api/deferred` and the Deferred view first become paged. The read returns 50 items by default, with a total, counts by reason, id-based next and previous cursors, page jumps (`page=n` or `last`) with exact positions, and an optional server-side reason filter (Decision 9). The re-queue endpoints and their control ship only in a build that already has paging.

**What the user gets.** `GET /api/stranded-videos` shows how many videos the action would re-queue. It also shows why every other unfinished video would not be:

- it already has a queue item (with the Errors-queue ones counted separately);
- the user removed it;
- a playlist addition may already have been sent (blocked, listed one by one);
- one of its runs has not ended.

It also counts known videos with a committed `deferred` or `failed` outcome and no active queue item. Those are counted only, never queued. `POST /api/stranded-videos/requeue` repeats the whole check. In one transaction, it gives every stranded video one pending deferred item with the reason `requeued_by_user`, eligible at once. It makes no YouTube call and starts no run.

**How runs then process them.** A new production run claims deferred work in the existing order (each video's oldest outstanding item, by `created_at` then id), 500 videos per claim transaction. It keeps claiming while quota remains, until it is stopped, interrupted or shut down, or no eligible item is left. A resumed run (Run Now resume or startup recovery) claims nothing new. It finishes only the claims it already holds, and other eligible items wait for the next new run (Decision 5). It never skips an eligible item for a later one. A provider failure other than a quota refusal does not end claiming (variant K, decided 2026-11-11; Decision 5). Before a retried video is evaluated, the run makes sure its metadata is current. If it is not, the run fetches it, 50 videos per `videos.list` call, through the shared quota admission ([authorization ADR-033](adr-033-atomic-quota-admission-and-single-attempt-transport.md)). The result decides what happens to the video:

| Result | What happens |
|---|---|
| Metadata arrives | The video is evaluated normally. |
| Quota, rate-limit or authorization refusal | The video is deferred with that reason. |
| Any other failed request | The video is released unchanged. |
| YouTube returned the item but it cannot be used (for example an unparseable `publishedAt`) | The video is released unchanged. |
| A successful answer whose raw item ids lack the video, for a **re-queued** video | The final outcome `unavailable_on_youtube` (Decision 8). No route is evaluated. Its item is completed. No Errors entry is made. Nothing processes it again. |
| A successful answer without the video, for any **other** retried video | `failed` in the Errors queue, as before. |

A retried video is never routed on empty metadata.

**Example.** Run 14 has been marked as ended ([BR-036](../../requirements/requirements/br-036-mark-legacy-run-as-ended.md)). The preview reports:

```
requeue: 70000
blocked: 41 (with the list)
not_ended: [{run_id: 52, videos: 12}]
already_queued: {videos: 1180, in_errors_queue: 2}
removed_by_user: 3
retained_without_queue_item: {videos: 150}
```

The user confirms with `{"expected_requeue": 70000}`. The server holds the initiation and production locks for the scan, a few seconds. It holds the writer lock for the insert, with a target of under 2 seconds on a quiet host; the hard limit is `busy_timeout` (5 seconds), after which other writers fail (Decision 11). It answers `200` with `requeued: 70000`.

The Deferred view then opens on the first 50 of 70,000. The next scheduled run claims the 500 oldest eligible items and fetches their metadata in 10 calls. It evaluates them and adds the matching ones to playlists. It claims the next 500, and so on until quota runs out. It may use the whole day's quota, so new uploads wait (BR-037 AC17). Of the re-queued videos, 300 are deleted or private. Each of these ends as `unavailable_on_youtube`, has its own count in the run, and never reaches the Errors queue.

## Satisfies

| Requirement | How |
|---|---|
| BR-037 AC1 | Only the confirm handler calls `RequeueStranded`. It is registered next to Run Now (same access). No scheduler, startup, run, Stop, Discard or Mark-as-ended path calls it. |
| AC2 | Refusal order: `trackRun` (`shutting_down`), the producer gate (`startup_recovery_active`), `initiationMu`, then `productionMu.TryLock` and the registered-production-run check (both `production_run_active`). A simulation holds neither lock and is not registered as production, so it does not refuse. Refusal bodies carry closed codes only. |
| AC3, AC16 | The scan runs at confirm time, after the locks are taken. The insert transaction rechecks every predicate that a writer outside these locks can change (Decision 3). |
| AC4 | The preview runs the same scan read-only. It returns every count AC4 lists, including `already_queued.in_errors_queue` and `retained_without_queue_item`, with the blocked list and the not-ended runs. It takes no lock and writes nothing. Errors-queue entries are active queue items, so the action never touches them. |
| AC5 | The acknowledgement carries the actual inserted count, the same categories, `expected_requeue` echoed, and `differs_from_preview`. An empty stranded set commits nothing and answers `outcome: "nothing_to_requeue"`. |
| AC6 | One `INSERT … SELECT` per chunk with `status='pending'`, `retry_after=NULL`, `retry_count=0`, `deferral_reason='requeued_by_user'` and `run_id` = the origin run. Earlier rows are not touched. |
| AC7, AC8 | The confirm writes only `deferred_item` inserts. There is no provider client, auth binding, scheduler, `Execute` or `StartRun` on this path. |
| AC9 | All inserts are in one SQLite transaction. A failure rolls back. A crash leaves the WAL without the commit record, so none of the rows survive. |
| AC10 | A video with a pending item has an active queue item and is no longer stranded. The insert's `NOT EXISTS` recheck and `initiationMu` make a double submit insert nothing the second time. |
| AC11; BR-035 AC14 (amended) | Decision 5: claiming in the existing created-at order while quota remains. There is no batch limit of the action's own. Only the execution that created the run claims. A resumed execution settles only the claims it already holds, so handed-over, discarded and re-queued items wait for the next new run (AC14 "they wait for the next new run"; BR-017 AC9; ADR-022 rule 2). |
| AC12 | `ClaimPlaylistSend` behaves exactly as before; it now reads its legacy veto from the shared predicate. |
| AC13 | Decision 6. The three cases are distinct statuses of one fetch. Only a successful answer whose raw item ids lack the video yields case 2. A returned but unusable item is case 3. |
| AC14 | A `running` or `interrupted` run in a video's candidate set puts the video under `not_ended`. Once Mark as ended sets that run to `failed`, the same videos become stranded. |
| AC15 | Each blocked video is listed with its reason and run, in the preview and in the acknowledgement. No request field can include a blocked video. |
| AC17 | Nothing reserves quota. The quota gate only asks whether one unit remains. Processing order is unchanged: deferred work runs before discovery. |
| AC18; BR-032 AC1, AC4–5 | Decision 8: the outcome value `unavailable_on_youtube` on `video`, `run_video_outcome`, counters and filters. The re-queued item becomes `completed`. There is no Errors entry and no new deferred item. The video is committed, so no scan, claim or handoff selects it again. |
| AC19 | Decision 9, shipped before the action. |

Satisfied elsewhere: control placement, confirmation, acknowledgement and refusal copy, the deferred-queue reason label, the outcome label and the Deferred view's paging controls (Designer); send-guard semantics (BR-012, OC-006).

## Current source (read 2026-11-11)

**Send veto and guards**

- `internal/state/playlist_guard.go:79–225`: `ClaimPlaylistSend` runs these checks in order:
  1. exact-target success (`:116–123`);
  2. the legacy veto (`:129–208`);
  3. the guard insert with `ON CONFLICT(video_id,target_playlist_id,action_type) DO NOTHING` (`:210–220`).

  Veto branches 1–3 refuse whatever the target is. Branch 4 refuses only when the requested target has no success (`:195–199`).
- Veto branch 3 (`playlist_guard.go:172–182`) reads the video's *live* `processing_state = 'acted'`. A claim resets a claimed video to `not_yet_evaluated` (`internal/queue/retry.go:229–232`), and the receiving run moves it to `acted` before it sends (`internal/pipeline/pipeline.go:886–897`). So branch 3 can be false when the scan runs and true when the receiving run sends.
- `internal/pipeline/executor.go:956`: an admitted POST with an unknown result is recorded as `executed_action.outcome='failed'`, `outcome_reason='mutation_application_uncertain'`, and its guard is kept. `ResolvePlaylistSendTx` (`playlist_guard.go:248–287`) deletes a guard only with a conclusive outcome, so an uncertain row always has its guard.

**Claiming and retry processing**

- `internal/pipeline/pipeline.go:247–275`: `createClaimedRunLocked` claims every candidate from `ListDeferredRetryCandidates` in the run-creation transaction. `internal/queue/retry.go:470–482`: candidates are ordered by the video's oldest outstanding row (`created_at`, `id`), using correlated subqueries on `deferred_item.video_id`, which has no index. `claimRetryGroupTx` (`:175–263`) inserts a `run_video_outcome` membership row per claimed video and resets the video to `not_yet_evaluated`.
- `retry_after` is only ever cleared, never set to a time, by current code. The only non-test reference is the scan at `internal/queue/store.go:378`.
- `internal/pipeline/pipeline.go:413–418`: deferred work is processed before discovery. `internal/pipeline/retry.go:121–264` (`processRetryVideo`) runs the exclusion gate, duplicate detection and routing for a claimed video. `acknowledgeRetryReceiptTx` (`:328–357`) completes deferred rows and resolves error rows.
- `internal/pipeline/authority.go:371–382`: a run's unfinished set treats a video as finished only if it is `completed`, or has a `run_video_outcome` in `('accepted','rejected','excluded','deferred','failed')`. Stop and Discard hand every other member to the deferred queue.

**Metadata**

- `internal/pipeline/pipeline.go:747–751`, `exclusion.go:195–205` and `pipeline.go:683–687`: routing, the exclusion gate and duplicate detection replace unreadable or expired metadata with an empty record.
- `internal/metadata/manager.go:264–273`: `GetDisplayMetadata` returns `MetadataExpiredError` for an inactive or expired row.
- `cmd/server/main.go:656–697`: `metadataFetcher.FetchMetadata` calls `videos.list` through `DispatchWithQuota`. A response simply omits ids that YouTube does not return. `internal/youtube/client.go:638–643`: `GetVideos` also silently drops a returned item whose `publishedAt` does not parse, so the adapter's output is not the set of ids YouTube returned.
- `internal/auth/service.go:323`: `ErrQuotaRefused`. `internal/youtube/client.go:90`: `APIError.Reason`.

**Outcomes and their schema**

- `internal/store/migrations/001_initial_schema.up.sql:83`: `video.final_outcome CHECK(final_outcome IN ('accepted', 'rejected', 'excluded', 'deferred', 'failed', 'not_yet_evaluated'))`. Many tables reference `video`, and `deferred_item` cascades on delete, so `video` cannot be rebuilt inside a migration (same reason as ADR-025 Decision 1).
- `015_run_video_outcome.up.sql:4`: the same value list on `run_video_outcome`.
- `internal/store/store.go:111`: `widenRunStatusCheck` is the proven `writable_schema` step (ARS-015 §9, M0).
- Rejected and excluded videos stay `evaluated` with their outcome (`pipeline.go:792–803`).
- `internal/state/store.go:961–966`: counters are recomputed per outcome value. `internal/state/models.go:280–283`: `VideoFinalOutcome.Valid` gates the run-videos `outcome` filter (`internal/server/run_handlers.go:246–248`).
- `internal/stats/store.go:384–415` aggregates the counter columns.

**Concurrency and the existing deferred list**

- `internal/server/server.go:181–183, 661`: only Run Now has a time limit (30 minutes). `internal/scheduler/scheduler.go:173–182`: a scheduled tick blocks in `StartRun` while the production lock is held.
- `internal/store/store.go:64–69`: WAL with `busy_timeout=5000`. `internal/queue/retry.go:124–142`: `WithRetryTx` begins a deferred transaction (`BeginTx(ctx, nil)`). Its first statement is a no-op write, `UPDATE run SET id = id WHERE id = -1`, which acquires SQLite's writer lock before `fn` runs. Waiting for that lock is bounded by `busy_timeout`, and the transaction is not retried.
- `internal/queue/handlers.go:111–133`, `store.go:220–246`: `GET /api/deferred?include=pending|all` returns every row, ordered by `created_at`.
- `internal/pipeline/end_legacy.go:136–152`: `productionRegistered`.

## Decision 1 — where the stranded and blocked rules live

**Blocked follows the veto through one SQL text.** The legacy veto in `ClaimPlaylistSend` moves into one exported predicate, `state.LegacySendVeto`. It is written against two aliases:

- `old_run`: a `run` row;
- `subject`: a row with `video_id`, `target_playlist_id`, `receiving_run_id` and `assume_acted`.

`ClaimPlaylistSend` supplies one `subject` row from its parameters, with `assume_acted = 0`. The stranded scan supplies one `subject` row per candidate video, with `target_playlist_id = NULL`, `receiving_run_id = 0` and `assume_acted = 1`. The only textual change to the veto is in branch 4: `NOT EXISTS (success for the target)` becomes `(subject.target_playlist_id IS NULL OR NOT EXISTS (…))`. With a real target, this is exactly the old predicate. With NULL, it reads "some playlist target has no success". That is always true, because the set of possible playlists is open.

**Branch 3 is evaluated as it will be at send time** (critic F1). Branch 3 tests the video's *live* `processing_state = 'acted'`. A re-queued video is not `acted` when the scan runs. A run that later claims it resets it to `not_yet_evaluated`, and then moves it to `acted` itself just before sending (Current source). So at send time, branch 3 sees `acted` and refuses every target.

The predicate's branch 3 condition becomes `(subject.assume_acted = 1 OR old_video.processing_state = 'acted')`. The scan sets `assume_acted = 1`, so it blocks exactly the videos the send path will refuse. `ClaimPlaylistSend` sets `assume_acted = 0`, so its behavior is unchanged.

The other live inputs of the veto are stable between the scan and the send for a stranded video:

- Guards, version-0 decisions and actions change only under `productionMu`, and successes only remove blocks.
- Branch 4's `retry_run_id` link is on queue rows that are no longer active. A stranded video has no active queue item, and a claim rewrites only `pending` and `retrying` rows.

**Question for the send-guard owner** (authorization [ARS-021](../spec/ars-021-authorization-state-dispatch-and-send-guard.md)). Branch 3 fires on the receiving run's own `acted` transition. Was it meant only for videos the version-0 run itself left `acted`? If it is narrowed (for example to "acted and not reset by a later claim"), the scan's `assume_acted` must follow it, because the shared text keeps them aligned. This design does not change the veto. Not blocking.

*Blocked*, exactly: a video is blocked when `ClaimPlaylistSend` would refuse at least one playlist addition for it, over every possible target. Following the claim's order:

1. The success check returns `already_completed` only for a target that already succeeded. So a refusal needs a target without success, and one always exists.
2. Legacy veto: branches 1–3 do not depend on the target, and branch 4 holds for any target without success. So the legacy part refuses some addition exactly when `LegacySendVeto` holds with a NULL target.
3. Guard insert: refused for target T when a guard for (video, T) exists and T has no recorded success. Otherwise step 1 would have returned first.

So `blocked(v) = EXISTS(guard (v,T) with no success for (v,T)) OR EXISTS(old_run satisfying LegacySendVeto for subject (v, NULL, 0, assume_acted = 1))`.

The reported reason is:

- *uncertain addition* when the guard's run has an uncertain `executed_action` row for the same video and target;
- *unresolved send guard* for any other guard;
- *ambiguous legacy evidence*, with `old_run.id`, for the legacy part.

A video may have several (reason, run) pairs. It is counted once, under the first of uncertain addition, unresolved send guard and ambiguous legacy evidence.

*Removed by the user* and *active queue item* are two more shared predicates, in package `queue` (`queue.ActiveQueueItem`, `queue.RemovedByUser`). The scan and the insert's recheck use the same text.

| Option | Verdict |
|---|---|
| **One predicate text with a nullable target (chosen)** | The send path and the report read the same SQL, and one test suite covers both. |
| Copy the veto into the scan | Rejected: two copies drift. |
| Call `ClaimPlaylistSend` per video and target in a rolled-back transaction | Rejected: it needs a receiving run and a target list, and it would take the writer lock 100,000 times. |
| A SQL `VIEW` | Rejected: views cannot take the receiving run and target parameters. |

## Decision 2 — the stranded scan and its categories

The scan reads in one transaction. It starts from known unfinished videos: `processing_state <> 'completed'` and `final_outcome` NULL or `not_yet_evaluated`. A video with any committed outcome, including `unavailable_on_youtube`, is never a candidate.

The *video's runs* are the production runs (`manual`, `scheduled`) that reach it through any of these:

- `video.discovered_in_run_id`;
- `route_decision.run_id`;
- `deferred_item.retry_run_id`;
- `error_entry.retry_run_id`;
- `run_video_outcome.run_id`.

Each unfinished video falls into exactly one category, in this precedence:

1. `already_queued`: it has an active queue item (a pending or claimed deferred item, or an active or claimed Errors entry). Sub-count `in_errors_queue`: those with an active or claimed Errors entry (AC4).
2. `removed_by_user`: its most recent queue item over both queues, by `created_at` then id, is a `discarded` deferred item or a `dismissed` Errors entry.
3. `blocked`: Decision 1.
4. `not_ended`: one of its runs is `running` or `interrupted`. Reported per run.
5. `no_origin_run`: none of its runs exists. This is an integrity count, expected to be 0.
6. Otherwise **stranded**. Its origin run is the highest id among its runs, which is the run that most recently owned it.

Blocked comes before not-ended, so every blocked video the user could otherwise reach is listed (AC15). The separate count `retained_without_queue_item` covers known videos with `final_outcome IN ('deferred','failed')` and no active queue item, with a sub-count of those the user removed (AC4).

## Decision 3 — the confirm: two phases under the locks, one write transaction

The order is:

1. `trackRun`;
2. the producer gate;
3. `initiationMu.Lock()`;
4. `productionMu.TryLock()`;
5. the registered-production-run check;
6. **phase A**;
7. **phase B**;
8. release.

The confirm runs under a context detached from the request (`context.WithoutCancel`), bounded to 2 minutes. A closed browser tab does not cut it short, and shutdown waits for it through `runWG`.

- **Phase A (read).** A read-only transaction runs the scan from Decision 2. It produces every stranded `(video_id, origin_run_id)` pair and the category counts.
- **Phase B (write).** `WithRetryTx` begins a deferred transaction whose first statement is a no-op write, so the writer lock is held before any recheck runs. It inserts in chunks of 2,000 pairs, one `INSERT … SELECT … FROM json_each(?)` per chunk. Each row is inserted only if the video still meets all of these:
  - it is still unfinished;
  - it has no active queue item;
  - it is not removed by the user;
  - it has no guard without a success.

  Target: under 2 seconds at 100,000 rows. Other writers wait at most 5 seconds (`busy_timeout`).

  *Note 2026-12-11 (Decision 11):* the 2-second figure is a design target on a quiet host, not a gate. The limit that matters is `busy_timeout`. A writer that waits longer than 5 seconds for the lock gets `SQLITE_BUSY` and its action fails. So phase B must stay well under 5 seconds on the production host. Measured on one development laptop with 8 CPUs:

- 1.5–2.1 s at a 1-minute load average of about 1–3;
- 1.8–3.2 s on a shared host whose load samples were 2.8–12.7. In two more runs, both next to load samples of about 12, the hold outlasted `busy_timeout` and the concurrent writer failed.
- up to 32 s with added busy loops.

**Why phase B does not repeat the full scan.** With `initiationMu` and `productionMu` held, the gate open and no production run registered, nothing can change the inputs of the legacy veto or of the "runs ended" test:

- Run status changes come from executing production runs, Discard, Mark as ended, stop settling and startup. Every one of them is excluded.
- Version-0 evidence is never written again.
- A new success can only remove a block.
- Simulations write only rows of simulation runs.

The queue's Dismiss handlers take none of these locks, and phase B rechecks their effect. Rule 4 below records this assumption.

| Option | Pros | Cons / failure modes | Verdict |
|---|---|---|---|
| **Read-only scan, then a short insert transaction with a cheap recheck, under the locks (chosen)** | Short writer lock; atomic insert | Relies on the lock argument for the expensive predicates | **Chosen.** |
| Scan and insert in one `IMMEDIATE` transaction | Simplest proof | Writer lock held for the whole scan (estimated 5–30 s, [unverified]); concurrent writers fail with `SQLITE_BUSY` after 5 s | Rejected. |
| Several insert transactions | Short locks | Violates AC9 | Rejected. |
| A temporary table on a pinned connection | Set-based recheck | Needs a connection-scoped `WithRetryTx`, for no gain over a JSON parameter | Rejected. |

**Commit uncertainty.** If `Commit` fails (`queue.ErrCommit`), the server answers `500 requeue_outcome_unknown`. It makes no confirming read. Repeating the action is harmless (AC10), and the preview shows the truth.

**Preview.** `PreviewStranded` runs only phase A, takes no lock, and adds an advisory `available` flag with an `unavailable_reason`.

## Decision 4 — migration 026 and the outcome schema step

Migration 026 (SQL, one transaction) does three things:

1. Rebuild `deferred_item` exactly as migration 025 does, with `'requeued_by_user'` added to the `deferral_reason` CHECK.
2. Add the indexes `deferred_item_video_status ON deferred_item(video_id, status)` and `error_entry_video_status ON error_entry(video_id, status)`.
3. Add the column `run.videos_unavailable INTEGER NOT NULL DEFAULT 0`.

The origin run is stored in the existing `deferred_item.run_id`.

**Migration 026 owns both `(video_id, status)` indexes and lands first.** It must be the next migration after 025, before any other change that needs these indexes, including video search. The `deferred_item` rebuild drops every index on that table that the rebuild does not recreate. So no other change may create an index on `deferred_item` or `error_entry` for the same columns. Video search relies on 026's indexes and adds no migration for them.

A Go schema step, `widenFinalOutcomeChecks`, runs after `m.Up()` and after `widenRunStatusCheck`. It uses the same guarded `writable_schema` procedure (ARS-015 §1.2) to rewrite the exact CHECK texts of `video.final_outcome` and `run_video_outcome.final_outcome` so they admit `'unavailable_on_youtube'`.

- **Per-table skip.** Each table is skipped when its own definition already contains `'unavailable_on_youtube'`. The remaining rewrites run in one transaction, with `schema_version` bumped once, and `integrity_check = ok` is required afterwards. A database where only one table was widened therefore completes the other, and a fully widened database is untouched.
- **Why not a rebuild.** `video` cannot be rebuilt (Current source). `run_video_outcome` could be, but one mechanism for both tables is simpler and copies no data.

**Release note (no rollback).** Once any row holds `unavailable_on_youtube`, running an older binary is unsafe. An older binary rejects the value in its outcome validation. Worse, its per-run "unfinished" list does not count the value as finished, so a stop or discard would hand that video back to the deferred queue, breaking BR-037 AC18. The widened CHECKs stay after a downgrade. Rolling back past this release needs a forward fix, not a binary swap.

Rejected: a `requeue_action_id` column on `deferred_item`. Idempotency and `created_at` already cover confirmation and audit.

## Decision 5 — claiming in the existing order, in quota-gated batches

**Claim order (unchanged).** Candidates come in today's `ListDeferredRetryCandidates` order: each eligible video's oldest outstanding row, ordered by `created_at`, then id (`retry.go:470–476`). The query only gains a `LIMIT` and an exclusion of videos this run already claimed.

An item that a run claimed and then released, for example deferred for quota, keeps its `created_at`, so it keeps its place. The backlog therefore continues oldest first on the next quota day.

Current code never sets `retry_after` to a future time (Current source). So for every row it creates, an item is eligible from its creation onward, and creation order *is* eligibility order. That is why this order already satisfies "never pass over an earlier-eligible item".

A row written by older code with a future `retry_after` would sort by its `created_at` once it becomes eligible. It could then be claimed ahead of rows that became eligible before it. Before release, a one-off read-only check counts such rows: `SELECT COUNT(*) FROM deferred_item WHERE status='pending' AND retry_after IS NOT NULL AND julianday(retry_after) > julianday('now')`. A non-zero count goes to the revisit trigger below.

The first draft's "eligible-since" order and its change to the ARS-015 handoff are withdrawn (critic minor): they produced the same sequence for every reachable row, and added text and an amendment of implemented behavior.

**Batches.** `retryClaimBatch = 500`.

1. `createClaimedRunLocked` claims the first 500 in that order.
2. `processDeferredItems` processes every owned video. It then claims the next 500 in its own `WithRetryTx` while all of these hold:
   - this execution created the run: it is not a Run Now resume or a startup recovery of an existing run (corrected 2026-11-23, see below);
   - the run's `initiated_by` is `run_now` or `schedule`;
   - its context is not done (stop, time limit or shutdown);
   - `ledger.CanAfford(ctx, OpVideosList cost)` is true;
   - eligible candidates remain;
3. A next batch excludes only videos that already have a `run_video_outcome` row in this run. The run has already claimed those, so excluding them passes nothing over. It only stops one run from claiming the same video twice.

**Only the creating execution claims (corrected 2026-11-23, finding F7).** An *execution* is one run of the pipeline for a run row. The *creating execution* is the one that `createClaimedRunLocked` started when it created the row: a scheduled `StartRun`, or a Run Now press that starts a new run. Every later execution of the same row is a *resumed execution*. That includes a Run Now resume (BR-017 AC7) and startup recovery, and it applies however the run was first started. Whether an execution is resumed is the same fact that already decides where processing starts (`isResume`: the row was `interrupted` when execution began, or Run Now admitted a resume). It is fixed when the execution starts.

A resumed execution keeps the run's id, snapshot and checkpoint. It settles the exact claims it already holds, each once under its original ownership, using its stored receipt (ARS-017 §5.1.1). It does not list candidates, claim, reset, increment `retry_count` or write membership for any other video. That holds at admission and for the whole execution, including after its held pass settles and while quota, time and a working provider remain. An eligible Stop or Discard handoff, or a `requeued_by_user` item, that the run never held stays pending and unchanged. It is first in line for the next new run, subject to quota, order and any queue action the user takes in between.

Example: Run Now run R is interrupted by its time limit while holding batch 2. Another run P is then stopped, and its handoff H is pending and eligible. The user presses Run Now, and R resumes. R settles its batch 2 claims and ends. H is not claimed by R, is not in R's inspection, and its row is unchanged. The next scheduled run (or a Run Now press with no resume candidate) claims H and processes it.

Native discovery in a resumed execution is not affected. A queue claim is the only thing this rule restricts. Variant K below does not change who may claim. It decides only whether the creating execution keeps claiming after a non-quota provider failure.

| Option | Verdict |
|---|---|
| **Only the creating execution claims; every resumed execution claims nothing (chosen)** | Meets BR-035 AC14's "they wait for the next new run", BR-037 AC11 ("runs that start as new runs") and ADR-022 rule 2 ("a resume press … never claims queue groups"). It uses a fact the pipeline already computes, and needs no new state. It also covers a chain: Run Now resumes R, a shutdown interrupts R, and startup recovers R, which still claims nothing. |
| Gate only the Run Now resume admission, and let startup recovery continue the loop | Rejected. After the chain above, startup recovery would let R claim the items that BR-035 AC14 says wait for a new run. Closing that gap needs a durable "resumed by Run Now" marker on the run row: a migration, a writer and a reader for one exception. |
| Gate on `initiated_by` alone (the first text of this decision) | Rejected. A resumed Run Now run still has `initiated_by = run_now`, so it widens to unrelated handoffs. This is F7. |
| Freeze a candidate set at run creation | Rejected. It needs new storage, and it is not needed: the creating execution claims in order, and resumed executions claim nothing. |

**Startup recovery.** Under this rule, a startup-recovered run also claims nothing new. This leaves startup's selection, validation and order unchanged. It also matches what `main` ships: every claim there happens when the run is created (Current source, `createClaimedRunLocked`), so a recovered run has never claimed more work (ADR-022 rule 5, "Startup's observable behavior does not change"). BR-035 AC14 lets a run stop claiming once it is interrupted or shut down. Work the recovered run did not claim stays pending for the next new run.

**Provider failures during claiming — decided: variant K (critic F3; user decision 2026-11-11).** A provider failure other than a quota refusal is an authorization lapse, a rate limit, or a network, 5xx or malformed response. It always suspends metadata fetching for the rest of the run (Decision 6). The variants differ only in whether the run then keeps claiming.

| | **Variant K — keep claiming (decided)** | **Variant S — stop claiming (rejected)** |
|---|---|---|
| Requirement | Amended BR-035 AC14 as written: the run may stop claiming only on quota exhaustion, stop, interruption or shutdown. | Needs BR-035 AC14 to add: "MAY stop claiming after a provider failure that prevents processing". |
| After a provider failure | The run keeps claiming batches. Each claimed video without current metadata is released unchanged without a call. Videos with current metadata are evaluated. | The run finishes its current batch (same per-video handling) and then claims no more. Unclaimed items stay pending and untouched. |
| Cost of one transient failure | One pass over the whole remaining queue: about 70,000 claims, membership rows and release transactions, and about 140 candidate scans. A stop of that run hands off all of its members. | At most one batch (500) claimed and released. |
| Spec delta | None. | Would have needed an AC14 amendment and the changes kept in ARS-017 Appendix A as a rejected alternative. |

**Decided: variant K.** The user chose it on 2026-11-11 (BR-035 Derived from, AC14 confirmation), so BR-035 AC14 stays as amended and ARS-017 §5.2 is the contract. The critic and this ADR had recommended S. **Accepted trade-off (user):** after one non-quota provider failure, a run can claim and release the rest of a large backlog (about 70,000 items) in one pass without processing it, and a stop of that run hands all its claimed items back. This costs local work and saves only; it makes no YouTube call, and no item is lost or stranded. Variant S stays in ARS-017 Appendix A only as a rejected alternative. Revisit only if the requirement changes.

**BR-035 AC14 (amended) — check.**

- *Keep claiming while quota is left, not stopped or interrupted, and items remain:* the loop's conditions are exactly these (variant K). A queue-retry run is not a run that "starts as a new run".
- *May stop once quota is exhausted, stopped, interrupted or shut down:* yes. The quota test is "one more metadata call is affordable", checked between batches. Inside a batch, items claimed after quota runs out are deferred with `quota_exhausted` and keep their pending item.
- *Unclaimed items stay pending and eligible, unchanged:* the loop never writes to an unclaimed row.
- *Never pass over an earlier-eligible item for a later one:* claims follow creation order, which equals eligibility order for every row current code writes. The claim set is always a prefix of that order. It skips only three kinds of video, none of which is passed over:
  - videos with a live owner, which are not eligible;
  - videos this run already claimed;
  - videos whose claim was lost to a concurrent claimer.
- *Resumed runs (corrected 2026-11-23, F7):* a resumed execution claims nothing new. It settles only its exact held claims. AC14 says that when Run Now resumes a run, the handed-over items "wait for the next new run". The earlier text ("a resumed run of these types continues the loop") read only the first half of that sentence and is withdrawn.
- *Interrupted Run Now:* it holds at most one batch. A new run (scheduled, or Run Now with no resume candidate) claims the rest in order, because the held videos are not eligible. When Run Now resumes the interrupted run, it settles its held batch and claims nothing more.
- *Nothing is passed over:* an item a resumed execution leaves alone is unchanged and keeps its place. The next new run's claim set is still a prefix of the order.

| Option | Verdict |
|---|---|
| **Existing created-at order, quota-gated batches of 500 (chosen)** | Bounded locks and churn; satisfies amended AC14 for every row current code writes; quota remains the only limit (BR-037 AC11, AC17). |
| Eligible-since order plus a handoff change | Withdrawn: same sequence today, more text, and an amendment of implemented ARS-015 behavior. Revisit if any code sets a future `retry_after`. |
| Claim everything at start (today) | Rejected at this scale: a long writer lock, 70,000 membership rows per run, and an interrupted Run Now run would hold the whole backlog. |
| Move a released item to the back of the line | Rejected: the backlog would cycle instead of draining oldest first. |
| A per-day item budget, or quota reserved for discovery | Rejected by BR-037 AC11 and AC17. |

## Decision 6 — no rejection or exclusion from missing metadata (AC13)

**The rule applies to every open retried video** (`processRetryVideo`: every claimed group whose video is neither final nor partly done; see Decision 10). Before a claimed batch is processed, the run collects the batch's videos that lack eligible metadata (`GetDisplayMetadata` fails). It fetches them in chunks of 50 with `metadata.Manager.FetchForEvaluation`, bound to the run's authorization binding. That function issues `videos.list` through `DispatchWithQuota` with `quota.OpVideosList` and stores each usable returned record with the normal 30-day TTL.

**`absent` comes from the raw response** (critic F2). The adapter's parsed list drops items it cannot parse (Current source), so it cannot show what YouTube returned. The read client therefore reports, alongside the parsed details, the `id` of every item in the raw `items` array of a successful response, parsed or not. Then, per requested id:

- in the raw ids and parsed → `fetched`;
- in the raw ids but not parsed → `unusable`;
- not in the raw ids → `absent`.

If any raw item in a chunk has no readable `id`, no id from that chunk can be shown to be missing. Every id of that chunk that is not parsed becomes `unusable`, never `absent`.

Each video gets one status:

| Status | Re-queued video | Other retried video |
|---|---|---|
| `current` or `fetched` | Evaluate normally. | Same. |
| `quota_refused` (`ErrQuotaRefused`, or `CanAfford` false before the call) | Deferred (`quota_exhausted`): `not_yet_evaluated → evaluating → deferred`, run outcome `deferred`, `AcknowledgeRetryDeferralReceiptTx`, all in one transaction. The pending item keeps its place. The run stops claiming (quota exhausted). | Same. |
| `authorization_pending` | Deferred (`authorization_pending`), as above. Fetching is suspended for the rest of the run. | Same. |
| `rate_limited` (`APIError.Reason` `rateLimitExceeded` or `userRateLimitExceeded`) | Deferred (`api_rate_limited`), as above. Fetching is suspended. | Same. |
| `failed` (network, 5xx, malformed body or any other error) | Released unchanged (`RequeueRetryReceiptTx`). The item is pending and the video stays `not_yet_evaluated`. The failure is logged with `diag`. Fetching is suspended. | Same. |
| `unusable` (YouTube returned the item, but it could not be parsed) | Released unchanged, as for `failed`, but fetching is **not** suspended: the call itself succeeded. Logged with the item's video id only. | Same. |
| `absent`: a successful response whose raw item ids lack it | **`unavailable_on_youtube`** (Decision 8). | `failed` with `diag:v1 phase=routing operation=load_metadata code=video_unavailable` through the existing retry-failure transaction (one active Errors entry). This is the existing retention, because routing would otherwise run on empty inputs. |

*Re-queued video* means the claim receipt holds at least one `deferred_item` with `deferral_reason = 'requeued_by_user'`. That stays true while the video's re-queued item is deferred again or released, because those keep the row and its reason.

**Fetching suspended** means that for the rest of the run, every claimed video without current metadata is released unchanged without a call, while videos with current metadata are processed. Claiming continues (variant K, decided): each video is claimed at most once per run, so a run with a broken provider makes one pass over the queue and makes no further failing calls.

An `unusable` item is released, not ended. That costs one metadata unit per affected chunk on every run that reaches the item. If a real video is never parseable, it is retried indefinitely and never lost. Revisit if logs show a persistently unusable video.

**Backstop at the point of use.** For a retried video, the exclusion gate, duplicate detection and routing never substitute an empty record. If `GetDisplayMetadata` fails at that moment, they return `errInputsUnavailable`, which `processRetryVideo` maps to the `failed` row (released unchanged). Freshly discovered videos keep today's behavior.

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Fetch within the run through ADR-025 admission, then evaluate, defer, release or end as unavailable (chosen)** | Real inputs. About 1 unit per 50 videos, around 2,000 units for 100,000. Uses the existing fetcher and ledger. | A new `videos.list` call site inside processing; the read client must expose raw item ids. | **Chosen.** |
| Decide `absent` from the parsed list | No client change | A returned but unparseable video gets a final, false outcome (critic F2). | Rejected. |
| Defer without fetching | No quota use | Expired metadata never returns, so the work never finishes. | Rejected. |
| Skip routing | No new path | The work never finishes, which equals stranding. | Rejected. |
| Fetch only the fields the routes need | Saves a few units | More logic for little gain | Rejected; revisit if metadata spend becomes material. |

## Decision 7 — interaction with Mark as ended (BR-036, AC14)

There is no change to BR-036.

- Before run 14 is ended, it is `running`. Each of its unfinished videos counts as `not_ended` with `run_id: 14`, or as `blocked`.
- Once `EndLegacyRun` sets the run to `failed`, the next preview counts those videos as stranded, except blocked or removed ones. Their origin is 14 unless a later production run also reached them.
- Queue items that run 14 held as `retrying` become reclaimable. They are active queue items, so the action does not touch them, and the next run claims them in order. The claim rewrites their `retry_run_id`, which removes veto branch 4's evidence for any version-0 run left in `action_execution` (critic F4, pre-existing). Run 14 is in phase `discovery`, so branch 4 does not apply to it. The production check (Findings, F4) found no other such run with open retry rows.
- The two actions serialize on `initiationMu`.

## Decision 8 — the `unavailable_on_youtube` outcome (BR-037 AC18, BR-032 AC1)

**Representation.**

| Place | Change |
|---|---|
| `video.final_outcome` and `run_video_outcome.final_outcome` | The value `unavailable_on_youtube` (Decision 4 schema step). |
| `video.processing_state` | `evaluated`, the same finished state that rejected and excluded videos keep. There is no new processing state and no new transition edge. |
| `run_video_outcome` | `deferred_reason` and `error_message` are NULL, as the existing CHECKs require for every outcome except deferred and failed. |
| `run.videos_unavailable` | Recomputed with the other counters. |
| `VideoFinalOutcome` | Gains `FinalOutcomeUnavailableOnYouTube`, so `Valid` and the run-videos `outcome` filter accept it. |

**Commit** (`commitUnavailableTx`, one `WithRetryTx`):

1. Validate the receipt.
2. Transition `not_yet_evaluated → evaluating → evaluated` with `FinalOutcomeUnavailableOnYouTube`, recorded as the receiving run's outcome.
3. `acknowledgeRetryReceiptTx`: the owned deferred rows become `completed`, which keeps their history; owned error rows, if any, become `resolved`.

No route decision, condition audit, executor call, guard, Errors entry or deferred item is written.

**Never touched again.**

- The video now has a committed outcome, so the stranded scan skips it.
- Its items are `completed`, so no claim selects it.
- Discovery skips known videos.
- The per-run unfinished set (`authority.go:380–381`) gains `'unavailable_on_youtube'` in its finished list. Without this, a stop or discard of the receiving run would hand the video to the deferred queue again. This amends ARS-015 §2's `listUnfinishedRunVideosTx`.

**Readers.** Each of these places must list the value as its own category, and never count it under rejected or failed:

- outcome lists in Go and SQL (`authority.go:381`; `processRetryVideo`'s disposition check);
- the counter recompute and every `SELECT` of the counter columns (`internal/state`, `internal/stats`, `internal/config`);
- the `run.completed` event payload;
- the SPA (`web/src/types.ts`, `web/src/lib/outcome.ts`).

Statistics that count only `completed` runs and `accepted` outcomes are unchanged.

| Option | Verdict |
|---|---|
| **New outcome value, `evaluated` processing state, items completed (chosen)** | Minimal schema change; the existing "finished, not accepted" state; no new edge. |
| New processing state `unavailable` | Rejected: it widens a second CHECK, the state machine and every state switch, for no behavior that an outcome value cannot express. |
| `completed` processing state | Rejected: `completed` maps to `accepted` (`machine.go:241–242`) and to the accepted reconciliation path. |
| Rebuild `video` | Rejected: cascading foreign keys (ADR-025 Decision 1). |

## Decision 9 — paged deferred queue (BR-037 AC19), a prerequisite

`GET /api/deferred` becomes a paged read. Moving one page forward or back uses id cursors (keyset). Jumping straight to a page uses its position. A reason filter applies on the server.

- **Parameters:**
  - `include=pending|all` (as today);
  - `reason` (optional, one stored `deferral_reason`);
  - `limit` (default 50, from 1 to 200);
  - at most one of `after_id`, `before_id` or `page` (a positive integer, or `last`).
- **Order:** rows come back by ascending `id`, in one read-only transaction.
- **Response:**
  - the page;
  - `total` for the filtered set (include and reason);
  - `queue_total` and `by_reason` for the include set without the reason filter;
  - `page`: `number`, `total_pages`, `first_position`, `last_position`, `next_after_id` and `prev_before_id`.

**Why both mechanisms (reconciled 2026-11-11).** This design first rejected offset paging because it skips or repeats rows when earlier rows leave the set while the user pages forward. That reason still holds for **sequential** paging, so `Next page` and `Previous page` keep using `next_after_id` and `prev_before_id`. Every item that stays in the set is reached exactly once moving forward, new items (higher ids) appear at the end, and BR-037 AC19's "reach every item by paging" rests on this path.

A **jump** (`First page`, `Last page`, `Go to page`, or reloading `?page=n`) has no earlier position to stay consistent with. It returns whatever sits at that position at request time, so the skip-or-repeat problem cannot arise inside one forward walk.

The page number shown after cursor moves comes from the first item's exact position, `1 + COUNT(*)` of earlier rows in the set, so `Page {p} of {pages}` and `{first}–{last} of {total}` are exact at request time. When rows leave the set, cursor pages may stop lining up with the jump-page boundaries. The number shown is then the page that contains the first item, and the positions remain exact.

Costs:

- a jump scans at most `total` entries of `idx_deferred_item_status`;
- the position is one count over the same index range;
- the reason filter is checked row by row (no index on `deferral_reason`).

At 70,000 rows these are expected well under the 200 ms page target `[unverified]`. Test P1 measures them. An index on `(status, deferral_reason, id)` is the revisit if they are slow. *Note 2026-12-11 (Decision 11):* 200 ms is a quiet-host target, not a gate. On one development laptop, the slowest page median was 120–175 ms on a quiet host and up to 373 ms on a loaded one.

**Reason filter.** The value must be one of the stored reasons: `quota_exhausted`, `api_rate_limited`, `authorization_pending`, `stopped_by_user`, `discarded_by_user` or `requeued_by_user`. There is no "Other" value. `total`, positions and pages describe the filtered set. `queue_total` and `by_reason` let the view say how many items are in the whole queue.

The response keeps the key `deferred` and the item shape. Dismiss (`POST /api/deferred/{id}/discard`) and retry are unchanged.

**Prerequisite enforcement.** The stranded-videos routes and the SPA control are added only in a change set that already contains the paged read and view. Composition test X3 fails a build where the action is registered and `GET /api/deferred` without parameters can return more than 200 items. No runtime flag is added.

## Decision 10 — BR-039 exceptions (amendment of 2026-11-12)

[BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md) limits which claimed videos this design may evaluate. [ADR-028](adr-028-final-outcomes-are-never-reprocessed.md) and [ARS-018](../spec/ars-018-final-outcomes-are-never-reprocessed.md) own the mechanism. Here, `processRetryVideo` dispatches on the video's class before anything in Decision 6 runs:

- **Final video** (accepted, rejected, excluded or `unavailable_on_youtube`): the claim closes its queue items with `closed_reason='final_outcome'` and does not claim it, so Decision 6 never sees it. A re-queued item can only belong to a final video if the video became final after the re-queue. The BR-037 scan never queues a final video.
- **Partly done video** (not final, with at least one recorded success). This includes a stranded video that was mid-action when its run ended. For such a video:
  - **No metadata precondition.** It is not evaluated, so it needs no inputs, and no `videos.list` call is made for it.
  - **Never `unavailable_on_youtube`.** It has a recorded success, and committing a final "not on YouTube" outcome would contradict that success (BR-039 AC8). If the video is gone, the missing addition fails at send time and the video is retained as `failed`.
  - **Continued under its original decision.** Only the missing additions of the run that made its recorded successes are sent, under that run's decisions (ADR-028 Decision 7).
- **Open video:** Decision 6 applies unchanged.

**Delivery.** Decision 5's batched claiming and Decision 6's precondition (ARS-017 step 6) ship only after ADR-028's continuation is in place (ARS-018 §0 step 3). The interim hold is not enough for step 6.

The BR-037 scan, the blocked set and the re-queue action are unchanged. A partly done stranded video is re-queued like any other, and BR-039 decides how it is processed. Decision 5's batches count a closed claim as not claimed.

## Decision 11 — what the re-queue timing figures mean (2026-12-11)

**Decision.** One timing limit protects behavior: SQLite's `busy_timeout` of 5 seconds. While phase B holds the writer lock, every other writer waits. One that waits longer than 5 seconds gets `SQLITE_BUSY`, and its action fails. The other figures are **design targets for a quiet host**, not pass/fail gates:

- phase B under 2 s;
- preview under 30 s;
- a Deferred page under 200 ms.

Test P1 (ARS-017 §11.9 test 38) checks three things that stay true however busy the host is. It checks the insert's query plan, so a missing index cannot make phase B grow quadratically. It checks that a concurrent writer succeeds whenever the measured hold is clearly under `busy_timeout`. It always reports every figure against its target. P1 asserts generous ceilings (phase B ≤ 4 s, preview ≤ 30 s, page median ≤ 400 ms) only when the host is quiet. Production logs the phase B lock wait and hold with the row count, and logs a warning when the hold reaches `busy_timeout`.

No product behavior changes. BR-037 sets no timing requirement, so these figures belong to this architecture. No accepted Quality Scenario covers them.

**Problem.** `TestStrandedP1Scale` failed again and again on its hard 2-second phase B assertion and on its 200 ms page assertion. No code change caused it. The diagnosis (debugger, confirmed, 2026-12-11) found:

- Phase B is one transaction that inserts 100,000 `deferred_item` rows and rechecks each one under the writer lock. 98.8 % of the time is CPU work in SQLite's statement engine. There is no disk, fsync or lock waiting.
- On a quiet host (1-minute load average 2.1–3.3), phase B took 1.68–2.13 s in 24 runs on the development laptop (8 CPUs). The 2026-11-24 runs in ARS-017 §12 measured 1.5–2.0 s. The 2-second assertion therefore had no headroom, and any other CPU work on the host failed it. ARS-017 §12 already recorded 3 of 12 base runs over 2 s.
- On the same host shared with other agent sessions, 22 of 24 runs held the lock for 1.82–3.22 s, with load samples between pairs of 2.8–12.7. 20 of those 22 runs failed the 2 s assertion, and one failed a 200 ms page read at 409 ms. In the other 2 runs, both next to load samples of about 12, the hold outlasted `busy_timeout` and the concurrent Discard got `SQLITE_BUSY`. With added busy loops (loads 7–36), wall time reached 2.6–32 s.
- **CPU time is not stable either.** In those busy-loop runs, the statement's CPU time was 2.6–5.3 s, against about 1.8 s on a quiet host. Busy cores, shared caches and clock speed slow the same work.
- The page reads (slowest of five on a quiet host 111–175 ms, ARS-017 §12) are just as close to their 200 ms target.

So the test failed whenever the host was busy, and a pass proved nothing about the production host. Meanwhile, the regression that actually happened (a plain `JOIN` that made the insert quadratic, ARS-017 §12) shows up deterministically in the query plan.

**Decision drivers.**

1. A failed test must mean a defect, not a busy host.
2. Real regressions must still be caught. Two kinds have been seen or are plausible:
   - Structural: a join order or missing index that makes per-row work scan a table. One case took 27 s for 4,001 pairs and grows quadratically. Decision 4 also warns that a `deferred_item` rebuild drops indexes.
   - Gross constant-factor slowdowns: extra per-row work added under rule 4, or a SQLite or driver change.
3. The guarantee that matters to other actions is "no other writer fails because of the re-queue". It holds exactly while the hold stays under `busy_timeout`.
4. The production host's speed has not been measured `[unverified]`. The only durable evidence for production is a production measurement.
5. BR-037 AC9 requires one transaction, so splitting phase B is not an option.

**Options.**

| Option | Mechanism | For | Against | Verdict |
|---|---|---|---|---|
| A. Keep hard wall-clock targets | Status quo | Simple | Fails on any busy host. Its 2 s figure is not the real limit (5 s). It cannot see a 20 % regression through the noise anyway. | Rejected |
| B. Assert the CPU time of the phase B statement, with 1.5–2× headroom | Per-thread CPU accounting around the statement | Leaves out time spent waiting to be scheduled | Measured CPU time itself rose up to about 3× under contention (1.8 → 5.3 s), so a 4 s ceiling still fails on a loaded host. It also needs per-thread CPU accounting around a cgo/transpiled SQLite call. | Rejected |
| C. Log only, no timing assertions | Report numbers | Never fails spuriously | Unattended suite runs would not notice a gross slowdown | Rejected as the whole answer. Its logging is kept. |
| D. Compare against a reference workload | Time a bare insert next to phase B and assert a ratio | Normalizes host speed | More code. The ratio's variance under bursty contention is unmeasured, so it could fail spuriously too. | Rejected |
| E. Shorten the hold (fewer index probes or rechecks per row) | Change the SQL | Lower production risk | The quiet-host hold already leaves about 2.4× headroom under `busy_timeout` at 100,000 rows, and BR-037's example is 70,000. Nothing shows the production hold is a problem. | Deferred to the revisit trigger |
| F. Raise `busy_timeout` (globally or during the re-queue) | Other writers wait longer instead of failing | Removes the failure mode | Changes how long every other user action can hang. That is a user-visible trade-off. | Not decided here; see "For the product owner" |
| **G. Deterministic plan check + hold-conditioned writer check + quiet-host ceilings + always-on report + production log (chosen)** | See below | Each check holds on any host. Structural regressions fail deterministically in the ordinary suite. Gross regressions fail on a quiet host. Production gets the one figure that matters. | Constant-factor regressions under about 2× go unnoticed in a single run and need a paired comparison (as in ARS-017 §12). The quiet gate depends on the Linux load average. | **Chosen** |

**What option G specifies.** The exact rules are in ARS-017 §4 (log line) and §11.9 test 38 (P1).

1. **Plan check (deterministic; runs without the integration tag).** In the insert's `EXPLAIN QUERY PLAN`, every table access other than the decoded pairs is an index or primary-key search. The only `SCAN` lines allowed are the JSON decode, the materialized pairs and the per-video co-routine. This extends `TestInsertRequeuedSQLWalksThePairsThenLooksUpEachVideo`. It catches the demonstrated quadratic failure and a lost index on any host.
2. **Writer check (every run, `-race` included).** If the measured hold is at most `busy_timeout − 1 s` (4 s), the concurrent writer must succeed. Its wait cannot have reached the timeout, because SQLite's busy handler counts only time it actually slept, and that is never more than the wall time. If the writer fails, the error must be `SQLITE_BUSY`. Any other error fails the test. When the hold is longer, either outcome is accepted and logged. This replaces the special case for `-race`.
3. **Ceilings, asserted only on a quiet host.** Phase B ≤ 4 s (about 2× the quiet maximum, and 1 s under `busy_timeout`). Preview ≤ 30 s. Each Deferred page shape's median of 5 ≤ 400 ms (2× the target; a median ignores one burst). A host is quiet when two samples of the Linux 1-minute load average are both ≤ `0.5 × NumCPU + 1`: one just before phase A, one after the page reads. The `+ 1` allows for the test's own thread. If the load average cannot be read, the host is not treated as quiet.
4. **Report (every run).** Each figure with its target, its ceiling, and whether the ceilings were asserted, plus the load samples and `NumCPU`.
5. **Production log.** The existing `stranded videos requeued` line gains `phase_a_ms`, `lock_wait_ms` (waiting for the writer lock) and `writer_lock_held_ms` (from the start of the phase B body, when the lock is already held, until the commit returns). Together with `requeued`, that gives the row count. The two phase B failure lines carry the same fields. The line is logged at WARN instead of INFO when `writer_lock_held_ms` ≥ 5,000, because concurrent writes may then have failed with `SQLITE_BUSY`.

**Consequences.**

- *Positive.* P1 fails only for a structural defect, a broken busy handler, or a gross slowdown on a quiet host. The plan check moves the most likely regression into the ordinary, untagged test run (`go test ./...`, which CI runs). Production evidence replaces guesses about the production host.
- *Negative.* A constant-factor regression under about 2× is not caught by a single P1 run. Detecting one needs a paired base-versus-candidate comparison, as ARS-017 §12 did. On a host without `/proc/loadavg`, or on a busy one, P1 asserts behavior and structure only. This is reported in the test output, never hidden.
- *Neutral.* The test fixture, the counts it asserts and the transaction are unchanged. No requirement changes.

**For the product owner (not decided here).** If production logs show the hold approaching `busy_timeout`, the choices are:

- accept that other actions may rarely fail during this one-off admin action;
- raise `busy_timeout`, so other actions wait longer instead of failing;
- spend engineering effort on option E.

The first two change what users experience, so they need a product decision. The third is an architecture task. Splitting the transaction is excluded by BR-037 AC9.

**Confirmation.** This decision is confirmed when all of the following hold:

1. The extended plan test fails when one `(video_id, status)` index is dropped, and when `CROSS JOIN` becomes `JOIN`.
2. P1 passes on a loaded host (load above the gate), with the ceilings reported as not asserted.
3. P1 still fails on a quiet host when phase B is artificially slowed past 4 s.
4. The writer check fails when a non-`SQLITE_BUSY` writer error is injected.
5. A production re-queue logs `writer_lock_held_ms`.

Items 1–4 are the coder's and reviewer's evidence. Item 5 needs a production run, so the evidence comes from the operator.

**Reconsider when:**

- a production log shows `writer_lock_held_ms` ≥ 2,500 (half of `busy_timeout`) or a WARN line;
- a different production scale is expected (more than 100,000 stranded videos);
- `busy_timeout` changes;
- the plan check needs an exception for a new correlated subquery;
- the quiet gate is seen to fail P1 on a host that was quiet when checked.

## Rules the implementation must preserve

1. Only the confirm handler calls `RequeueStranded`. Only `InsertRequeuedTx` writes `deferral_reason='requeued_by_user'`.
2. `ClaimPlaylistSend` and the scan use the same `state.LegacySendVeto` text. `ClaimPlaylistSend` passes `assume_acted = 0`, the scan passes `1`, and `ClaimPlaylistSend`'s results do not change.
3. All re-queue rows are written in one transaction. Phase B writes nothing but `deferred_item` inserts.
4. Phase B runs while `initiationMu` and `productionMu` are held, the gate is open, and no production run is registered. Any new writer of run status, guards, actions, decisions or video state that does not hold `productionMu` invalidates Decision 3 and must be added to phase B's recheck.
5. The confirm and the preview make no provider call. The preview takes no lock and writes nothing.
6. A retried video is never evaluated on substituted empty metadata. Its outcome is one of:
   - evaluated;
   - deferred;
   - released;
   - `unavailable_on_youtube`, for re-queued videos only, and only when a successful response's raw item ids lack the video;
   - `failed`/`video_unavailable`, for other retried videos on the same evidence.

   A returned but unusable item is always released. This rule and Decision 6 apply only to open videos. Final videos are closed at the claim, and partly done videos are continued without evaluation (Decision 10, ADR-028).
7. Claims follow the existing created-at order. A claim transaction claims at most 500 groups. A run never claims a video twice and stops claiming only under the Decision 5 conditions of the chosen variant. Only the creating execution claims. A resumed execution (Run Now resume or startup recovery) never lists or claims candidates. It settles only the exact claims it already holds.
8. `unavailable_on_youtube` is written only by `commitUnavailableTx`. Every outcome list treats it as a finished, separate category, and readers map stored outcomes by identity.
9. Migration 026 lands before any other migration and owns both `(video_id, status)` indexes. The action ships only with the paged deferred read and view.
10. *(Added 2026-12-11, Decision 11.)* Phase B's per-row work is index lookups only: no correlated recheck may scan a table. The plan test enforces this. Phase B must finish well within `busy_timeout` on the production host. The 2-second, 30-second and 200 ms figures are quiet-host targets; tests report them but do not fail on them alone.

## Findings

| Finding | Disposition | Owner | Blocks? |
|---|---|---|---|
| **F1** (critic): the blocked scan read veto branch 3 against the live `processing_state`. At send time the receiving run has made the video `acted`, so the veto refused videos the scan had re-queued. | **Fixed.** Branch 3 now uses `subject.assume_acted`, set to 1 by the scan and 0 by `ClaimPlaylistSend` (Decision 1). V2 now proves agreement through a real claim, evaluation and send (ARS-017 §11). | Architect | No |
| Does veto branch 3 deliberately fire on the receiving run's own `acted` transition? | **Open question** for the send-guard owner (Decision 1). Any narrowing must keep `assume_acted` aligned through the shared text. | Send-guard owner (youtube-authorization) | No |
| **F2** (critic): `absent` was read from the adapter's parsed list, which silently drops unparseable items. A returned video could get a final, false outcome. | **Fixed.** `absent` comes from the raw response item ids. A returned but unparseable item is `unusable` and released unchanged. A chunk with an item missing its id yields no `absent` (Decision 6). Test D7 added. | Architect, then Implementer | No |
| **F3** (critic): under amended AC14, one non-quota provider failure makes a run claim and release the whole backlog (about 70,000 membership rows and transactions), and a stop of that run hands them all off. | **Decided 2026-11-11: variant K.** BR-035 AC14 is unchanged and ARS-017 §5.2 stays as specified. The user accepted the churn as a trade-off (Decision 5). Variant S is kept only as a rejected alternative in ARS-017 Appendix A. | User (decided) | No |
| **F4** (critic, pre-existing): a claim rewrites `retry_run_id` on pending and retrying rows, which erases the evidence veto branch 4 reads. An ended version-0 run in `action_execution` whose retry items get reclaimed could then lose its block. | Not caused by this design. For stranded candidates, the branch-4 rows are inactive and are never rewritten (Decision 1). Run 14 is in phase `discovery`, so branch 4 does not apply to it. **Does not apply (2026-11-11).** The production check, relayed in the assignment and not re-run by the architect, found that the version-0 runs in `action_execution` are runs 17 and 21, with 0 open retry rows ([BR-037](../../requirements/requirements/br-037-requeue-stranded-videos.md), Derived from). The *blocked* definition and the claim are unchanged. Revisit only if a version-0 run in `action_execution` gains an active retry row, which current code cannot create. | — | No |
| The video-search design (ARS-013 §1.2) planned to map `failed` + `code=video_unavailable` to `unavailable_on_youtube`. | **This design is current.** The category is the stored `final_outcome`, mapped by identity. `failed`/`video_unavailable` (other retried videos) must stay `failed`. | Search architect | No |
| The Deferred view shows `requeued_by_user` for an item that a later run deferred again for quota. `AcknowledgeRetryDeferralReceiptTx` keeps the item's original reason. Meanwhile the run's outcome says `deferred`/`quota_exhausted`. | **Flagged.** The item reason says why the item was created. The Designer decides whether the row also shows the latest deferral reason (from the video's latest run outcome). If the reason itself must change, that is a Requirements decision (BR-013 AC4) and a change to the acknowledgement. | Designer, Requirements | No |
| **F7** (reviewer assessment `771112e4`, concern `ef7815e7`, handoff `2d76fcfc`): Decision 5 let a resumed Run Now run keep claiming. After its held pass, it could take an unrelated eligible Stop or Discard handoff, or a re-queued item, that BR-035 AC14 says waits for the next new run. The branch at `df91a0c` does this (`internal/pipeline/pipeline.go:416`, `:438`, `:1339–1352`). ARS-015 Q3's test seeds an item that is already a member of the resumed run, so the candidate query excludes it and the test cannot detect the widening. | **Fixed in the architecture (2026-11-23).** Only the creating execution claims (Decision 5, rule 7). ARS-017 §5.2–5.3, B3 and B8 and ARS-015 Q3 are corrected. The implementation and its proof are still open: the coder and reviewer own them (Plan node `rq-gate-claim`). | Architect, then Implementer and Reviewer | Blocks the re-queue confirm until the code conforms and the proof passes |
| Legacy rows with a future `retry_after` could be claimed ahead of rows that became eligible earlier (Decision 5). | One-off read-only count before release. If it is non-zero, revisit the claim order. | Implementer | No |
| User questions on Errors-queue entries, removed videos, the count of committed deferred or failed videos, videos YouTube no longer returns, reserved quota, and paging. | **Closed 2026-11-11.** Realized in Decisions 2, 6, 8 and 9 and in the Summary. | — | No |
| Other retried videos that YouTube no longer returns, and playlist additions refused because the video is gone. | Still the requirements index's open, non-blocking question. They keep existing retention. | User | No |
| A video that becomes available again after `unavailable_on_youtube`. | Final by default; nothing reprocesses it. | User | No |
| Decision 6 applies to every retried video. It spends about 1 unit per 50 retried videos with expired metadata. | Decided: BR-032 AC2–3 forbid the false rejection for all of them. | — | No |
| Rolling back the binary after `unavailable_on_youtube` rows exist is unsafe (Decision 4 release note). | Release note. | Release owner | No |
| Freshly discovered videos still route on empty metadata when it cannot be read. | Outside BR-037; existing behavior. | Requirements / Architect | No |
| Timing targets (phase B under 2 s; preview under 30 s) are estimates. | Test P1 measures them. If they are missed, escalate before release; do not split the transaction. **Superseded 2026-12-11 by Decision 11:** they are quiet-host targets and are reported, not gated. The release-relevant limit is `busy_timeout`. P1 gates the plan, the writer's success when the hold is under 4 s, and the quiet-host ceilings. A missed target alone no longer blocks release. A failed P1 check still does. | Implementer | Only through a failed P1 check |
| Spurious P1 failures (debugger diagnosis, 2026-12-11): phase B is CPU-bound. It costs 1.7–2.1 s on a quiet laptop against a 2 s assertion, and up to 3.2 s on a shared host. In 2 of 24 shared-host runs (load samples about 12), the hold outlasted `busy_timeout` and a concurrent writer got `SQLITE_BUSY`. CPU time also rises up to about 3× under contention. | **Decided: Decision 11, option G.** The test change and the production log line are specified in ARS-017 §4 and §11.9 test 38. | Architect (decided); Implementer and Reviewer (build and proof) | No |
| Whether other user actions may fail, or should wait longer, if a production re-queue holds the lock near `busy_timeout`. | **Open product question, raised only if production evidence shows it** (Decision 11, "For the product owner"). Not raised now, because no production measurement shows a risk. | Product owner | No |
| An uncertain `executed_action` row without its guard cannot arise. | The report follows the veto, and a test seeds the invariant. | — | No |
| `selected_video_count` reflects membership at capture time. | Existing approximation (ARD-010). | Run outcome diagnostics | No |

## Revisions

**2026-12-11, re-queue timing semantics (Decision 11).** After repeated spurious failures of `TestStrandedP1Scale`, the debugger's confirmed diagnosis (CPU-bound phase B, no I/O, a quiet-host cost at the 2 s target, CPU time not stable under contention) led to Decision 11. Changes:

- the timing figures are now quiet-host targets;
- `busy_timeout` is named as the protecting limit;
- P1 gains a deterministic plan check, a writer check that depends on the measured hold, quiet-host ceilings and an always-on report;
- production logs the phase B lock wait and hold.

Decision 3's target sentence, Decision 9's page note, the Summary example, rule 10, the Findings and the revisit triggers were updated. The 2-second phase B trigger was replaced by a production-log trigger. ARS-017 §4, §11.9 test 38 and §12 follow. No requirement changes. The debugger's evidence is in session scratch files that are not kept. Its numbers are quoted in Decision 11.

**2026-11-23, F7 (resumed runs claim nothing new).** Reviewer assessment `771112e4` (concern `ef7815e7`) and the specifier's handoff `2d76fcfc` found that Decision 5's "a resumed run of these types continues the loop" contradicted BR-035 AC14. AC14 says a Run Now press that resumes a run "does not have to claim them, and they wait for the next new run". BR-037 AC11 applies the same boundary to re-queued items. The requirements are unchanged, and this correction makes no new behavior decision. Changes:

- Decision 5: only the creating execution claims beyond its creation claim. A resumed execution (Run Now resume or startup recovery) settles only its exact held claims. This adds an options table, an example and a startup note, and corrects the AC14 check.
- Summary, Satisfies (AC11), rule 7 and Findings (F7) were updated to match.
- ARS-017 §5.2, §5.3, §6.1.3 (R1, S4, S5) and §6.2, and tests B3 and B8, follow it. ARS-015 Q3's fixture now uses an unrelated eligible handoff, and its expected result is unchanged.
- Variant K is unchanged. It applies only inside the creating execution.

**2026-11-12, BR-039.** Decision 10 was added: final videos are closed at the claim, and partly done videos skip the metadata precondition, never get `unavailable_on_youtube`, and continue under their original decision (ADR-028/ARS-018). Rule 6 and Decision 6's scope were narrowed to open videos.

**2026-11-11, requirement amendments.** The specifier amended BR-037 (AC4, AC11, AC13, AC17–19), BR-035 AC14 and BR-032 AC1. Changes:

- Decision 6 now ends a re-queued video that YouTube no longer returns as `unavailable_on_youtube`.
- Decisions 8 and 9 were added.
- Decision 2 gained the Errors sub-count.
- Decision 4 gained the outcome schema step and `run.videos_unavailable`.
- The user questions were closed.

**2026-11-11, critic review `ses_e33a11010ffe4XP0Rmw0ZVtQBs` (CHANGES REQUIRED).**

- **F1:** branch 3 is evaluated at send time with `assume_acted`. V2 runs a real claim, evaluation and send. The question for the send-guard owner is recorded.
- **F2:** `absent` is taken from the raw response ids, and a returned but unparseable item is `unusable` and released. Test D7 was added.
- **F3:** variants K and S were prepared. K stays specified until the user decides. *(Superseded: variant K decided 2026-11-11; see the reconciliation below.)*
- **Minor changes:**
  - The eligible-since order, the ARS-015 handoff amendment and the H1(b) change were withdrawn. The existing created-at order is kept, with a limit and the same-run exclusion, plus a revisit trigger.
  - Migration 026 owns both indexes and lands first.
  - The widening skip is per table, with a no-rollback release note.
  - The `WithRetryTx` wording was corrected.
  - `UnavailableReason` gained `shutting_down`.
  - The stale-reason display was flagged for the Designer.
- **F4** (pre-existing) and the search identity mapping were recorded as findings.

**2026-11-11, reconciliation (Plan revision 19, Loom Action b820f6ca).**

- **F3** is decided as variant K by the user; BR-035 AC14 is unchanged. Decision 5 and Findings are updated. Variant S is kept only as a rejected alternative.
- **F4** does not apply: the production check found 0 open retry rows for version-0 runs 17 and 21.
- **Decision 9** gains page jumps (`page=n`, `page=last`), exact positions and page counts, `queue_total`, and the server-side `reason` filter, as the Designer's paged Deferred view needs. Next and Previous stay keyset.

## Confirmation

[ARS-017](../spec/ars-017-requeue-stranded-videos.md) §11 is the test list. ARS-017 §12 records what is built and its deviations, and §16 the resumed-execution claim correction (F7). The scan, preview, confirm and HTTP gates run on synthetic fixtures shaped like run 14, not on a copy of the production database (ARS-017 §0 step 7). Since 2026-12-11, P1 is the gate described in Decision 11, and Decision 11's own confirmation list says what proves that change.

## Revisit triggers

- Any writer of `run.status`, `playlist_send_guard`, `executed_action`, `route_decision` or `video` processing state that does not hold `productionMu` (rule 4).
- Any code that sets `retry_after` to a future time, makes a row eligible later than its creation, or changes how released items keep their place. Claim order must then follow eligibility, not `created_at` (Decision 5).
- The legacy future-`retry_after` count is non-zero.
- The send-guard owner narrows or changes veto branch 3 (keep `assume_acted` aligned).
- More than one process or writer.
- A production `stranded videos requeued` line with `writer_lock_held_ms` ≥ 2,500 or at WARN, or a P1 ceiling failure on a quiet host (Decision 11). *This replaced "measured phase B over 2 seconds" on 2026-12-11.* Measured metadata spend that is material next to additions.
- A guard released by any path other than `ResolvePlaylistSendTx`.
- A persistently `unusable` video shows up in the logs.
- The requirements change BR-035 AC14 again (F3 was decided as variant K), or the user extends `unavailable_on_youtube` beyond re-queued videos.
- A requirement asks a resumed run, or a startup-recovered run, to claim new work. The F7 rule (only the creating execution claims) then needs a durable per-run claim-authority fact instead of the execution's resume flag.
- The deferred page jump or count (Decision 9) measures over 200 ms at 70,000 items **on a quiet host** (median of repeated reads; clarified 2026-12-11, Decision 11): then add an index on `deferred_item(status, deferral_reason, id)` in a later migration.
