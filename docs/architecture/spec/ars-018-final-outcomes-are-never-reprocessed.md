---
type: specification
title: ARS-018 — Final Outcomes Are Never Reprocessed — Migrations 027–028, Classification, Claim Closing, Main-Loop Filter, Continuation Send, Inspection, Statistics and Tests
description: Exact contract for BR-039. Covers migration 027 (closed_reason) and 028 (immutability triggers, with a down file); the shared final, partly-done and routable predicates; claim results and closing; the single-transaction already-final retry refusal; the production main-loop input filter; the original decision and the status-free decision authority loader; continuation with decisionRunID in the executor, loadActions and ClaimPlaylistSend; continued_actions inspection and run-attributed route statistics; handoff exclusions; the interim hold; delivery order; and the conformance tests.
tags: [architecture, specification, outcomes, lifecycle, retry, deferred-queue, error-queue, send-guard, migration, api, statistics]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted — exact implementation contract; steps 1, 2a, 2b, 3 and 4 (§1, §2–§7) implemented; K6 implemented by `rq-confirm` (§12); K18 implemented by `TestK18_PartlyDoneVideoFinishesAndFinalVideoStaysFinal` (§12); the K-series tests K20 and K21 not yet. It realizes [ADR-028](../decisions/adr-028-final-outcomes-are-never-reprocessed.md) for [BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md). Revised 2026-11-12 after critic review `ses_e2e6c22cfffeEhvwlTXJINOyx1` (see §11). **Amended 2026-12-09 by [ADR-038](../decisions/adr-038-retry-of-failed-video-completes-original-decision.md) for [BR-043](../../requirements/requirements/br-043-no-silent-reevaluation-after-configuration-change.md) AC6–AC7:** a retry of a video that is *failed after decision* continues its original decision like a partly done video (§13). §13 is accepted and **not implemented**; revised the same day after critic review (SOUND WITH CHANGES, F1–F4); the send-guard owner has not yet reviewed its clause change (§13.6). *Update 2026-12-09:* §13 is implemented (`1f11887`, completed in `139f558`, `3e2d312` and `a0d4879`). Every §13.9 test K23–K39 is implemented and passes. The critic's approval of §13.6, given as the send-guard owner's review, was conditional on K31 and K34–K37 passing on real migrated SQLite with the counting provider; that condition is met, and the independent reviewer reran those tests under `-race`. Only the §13.8 release counts on a production copy remain open; the user owns them (§13.10).

It amends:

- [ARS-015](ars-015-stop-run-and-deferred-handoff.md) §2 and §2.1;
- [ARS-017](ars-017-requeue-stranded-videos.md) §5–§6 (ARS-017 §15);
- run video detail and per-run route statistics;
- `ClaimPlaylistSend` in [authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md) (§7.3). The send-guard owner reviewed §7.3 on 2026-11-12 and approved it with the conditions in §7.4.

## What the two sides agree on

- A retry of an entry whose video is final answers `409 {"code":"video_already_final","final_outcome":"<outcome>","entry":{…}}`. The entry is already closed.
- Queue item views carry `closed_reason` (`null` or `"final_outcome"`) and `video_final_outcome` (set when `closed_reason` is set).
- `GET /api/runs/{id}/videos/{videoId}` carries `continued_actions` (an empty array when there are none).
- *(Added 2026-12-11.)* `GET /api/runs/{id}/videos` carries `continued_decision_run_ids` on each video (an empty array when there are none), with the same meaning (§8.1, ARS-008).
- Per-run route statistics count the actions the run itself attempted.

## Derived from

[BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md) AC1–AC12; ADR-028; [BR-035](../../requirements/requirements/br-035-stop-active-run.md) AC8, AC14–15; [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC19; [BR-037](../../requirements/requirements/br-037-requeue-stranded-videos.md) AC11, AC13, AC18.

[ADR-038](../decisions/adr-038-retry-of-failed-video-completes-original-decision.md) and [BR-043](../../requirements/requirements/br-043-no-silent-reevaluation-after-configuration-change.md) AC6–AC7 (§13, added 2026-12-09).

## Satisfies

See ADR-028's Satisfies table. No behavior beyond it.

- [BR-043](../../requirements/requirements/br-043-no-silent-reevaluation-after-configuration-change.md) AC6–AC7 (added 2026-12-09): §13, as ADR-038's Satisfies table states.

## 0. Delivery order

1. Predicates (§2), migration 027 (§1.1) and the vocabulary (§1.3).
2. Claim classification and closing (§3), the retry refusal (§4), the handoff exclusions (§6) and the main-loop filter (§5).
3. Continuation (§7) together with the inspection and statistics projection (§8). This ships in the **same release** as step 2. If it cannot, step 2 ships with the interim hold (§3.4), and step 3 follows.
4. Migration 028 (§1.2), in the same release as step 2 or later. **Never before step 2.**
5. ARS-017 step 6 (batched claiming and the metadata precondition), after step 3.

Before release, take three read-only counts:

- final videos with active queue items;
- partly done videos whose production successes reference more than one run;
- `processing_state='completed'` rows whose `final_outcome` is not final.

## 1. Schema

`ApplyMigrations` runs `m.Up()` first and then the Go schema steps (`internal/store/store.go:91–99`). Migrations 027 and 028 therefore run **before** `widenFinalOutcomeChecks` on a database being upgraded from 025. The triggers do not depend on the CHECK, so this order is harmless.

### 1.1 Migration `027_final_outcome_closing.up.sql`

```sql
ALTER TABLE deferred_item ADD COLUMN closed_reason TEXT
  CHECK (closed_reason IS NULL OR closed_reason = 'final_outcome');
ALTER TABLE error_entry ADD COLUMN closed_reason TEXT
  CHECK (closed_reason IS NULL OR closed_reason = 'final_outcome');
```

### 1.2 Migration `028_final_outcome_triggers.up.sql` and `.down.sql`

Up:

```sql
CREATE TRIGGER video_final_outcome_immutable
BEFORE UPDATE OF final_outcome ON video
WHEN OLD.final_outcome IN ('accepted','rejected','excluded','unavailable_on_youtube')
 AND NEW.final_outcome IS NOT OLD.final_outcome
BEGIN SELECT RAISE(ABORT, 'final outcome is immutable'); END;

CREATE TRIGGER run_video_outcome_final_immutable
BEFORE UPDATE OF final_outcome ON run_video_outcome
WHEN OLD.final_outcome IN ('accepted','rejected','excluded','unavailable_on_youtube')
 AND NEW.final_outcome IS NOT OLD.final_outcome
BEGIN SELECT RAISE(ABORT, 'final outcome is immutable'); END;
```

Down:

```sql
DROP TRIGGER IF EXISTS video_final_outcome_immutable;
DROP TRIGGER IF EXISTS run_video_outcome_final_immutable;
```

**Release note: rollback.** golang-migrate records the database's version in `schema_migrations`. A binary refuses to start when that version is higher than its own newest migration file. It fails with `no migration found for version 28: read down for version 28 .: file does not exist`. Dropping the triggers is therefore not enough. The recorded version must also go down to the target binary's newest migration. The application never runs down migrations itself.

*Roll back to a binary whose newest migration is 027.* Stop the server, back up the database, and run the following in one `sqlite3` transaction:

```sql
BEGIN;
DROP TRIGGER IF EXISTS video_final_outcome_immutable;
DROP TRIGGER IF EXISTS run_video_outcome_final_immutable;
UPDATE schema_migrations SET version = 27, dirty = 0;
COMMIT;
```

Then start the older binary. Without the `DROP TRIGGER` statements, the older binary's unconditional claim reset aborts on a final video, and every run start fails while any final video has an eligible item. To roll forward again, start the new binary. It applies 028 again and recreates both triggers.

*Roll back to a binary older than 027.* Keep 027's two `closed_reason` columns. They are harmless to the older code, which names its insert columns, and the default is NULL. Run the same transaction, but set `version` to that binary's newest migration (for example `26`). Before rolling forward, stop the server and run `UPDATE schema_migrations SET version = 27, dirty = 0;`, because 027's columns are already there. If you skip this, the new binary fails at start with `duplicate column name: closed_reason` and leaves the version at `27` with `dirty = 1`. The same `UPDATE` then repairs it. The new binary applies 028 on its next start.

> **Warning: the triggers can disappear silently.** If you drop the triggers but leave `version = 28`, the older binary refuses to start. If you then deploy the new binary again, it starts without error, because golang-migrate sees nothing to apply. The database then has **no** immutability triggers, and nothing reports it. Always change the version in the same transaction as the `DROP TRIGGER` statements. After any rollback or roll-forward, check that `SELECT name FROM sqlite_master WHERE type='trigger' AND name IN ('video_final_outcome_immutable','run_video_outcome_final_immutable')` returns both names whenever the version is 28 or higher.

Items closed by the new binary stay closed after a rollback: their `status` is `completed` or `resolved`.

### 1.3 Vocabulary

- **Closed items:** a closed deferred item has `status='completed'` and `closed_reason='final_outcome'`. A closed Errors entry has `status='resolved'`, `resolved_at` set, and `closed_reason='final_outcome'`. Nothing else writes `closed_reason`.
- **`queue` package:**
  - `ClosedReasonFinalOutcome = "final_outcome"`;
  - `DeferredItem.ClosedReason` and `ErrorEntry.ClosedReason` (`*string`);
  - `AlreadyFinalError{VideoID, EntryID int64; ErrorQueue bool; Outcome string}`, with `Is(ErrVideoAlreadyFinal)`.
- **`queue` views:** `closed_reason` and `video_final_outcome`, joined from `video` only when `closed_reason` is set.
- **`diag`:** the code `original_decision_unavailable`. It is valid only with phase `action_execution` and operation `load_run`, with no other field.
- **`web/src/types.ts`:** `closed_reason`, `video_final_outcome`, and `RunVideoDetail.continued_actions`.

## 2. Shared predicates (package `state`)

Alias `v` is a `video` row. "Production" means `run_type IN ('manual','scheduled')`.

```go
const FinalOutcomes = `'accepted','rejected','excluded','unavailable_on_youtube'`
const FinalVideo = `(COALESCE(v.final_outcome, '') IN (` + FinalOutcomes + `))` // COALESCE: a NULL outcome is not final, and NOT FinalVideo is never NULL

// productionSuccess(s) — s is an executed_action alias
const prodSuccess = `s.action_type = 'playlist_insert' AND s.outcome = 'succeeded'
  AND EXISTS (SELECT 1 FROM run sr WHERE sr.id = s.run_id AND sr.run_type IN ('manual','scheduled'))`

const PartlyDoneVideo = `(NOT ` + FinalVideo + ` AND EXISTS (SELECT 1 FROM executed_action s
  WHERE s.video_id = v.id AND ` + prodSuccess + `))`

// RoutableByRun: parameter ?run (bind as named or positional by the caller)
const RoutableByRun = `(NOT ` + FinalVideo + `
  AND NOT EXISTS (SELECT 1 FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
      WHERE s.video_id = v.id AND ` + prodSuccess + ` AND srd.run_id <> :run)
  AND NOT EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id
      AND (d.status = 'pending' OR (d.status = 'retrying' AND (d.retry_run_id IS NULL OR d.retry_run_id <> :run))))
  AND NOT EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id
      AND (e.status = 'active' OR (e.status = 'retrying' AND (e.retry_run_id IS NULL OR e.retry_run_id <> :run)))))`

type VideoClass string // "final" | "partly_done" | "open"
func ClassifyVideoTx(ctx context.Context, q Querier, videoID int64) (VideoClass, VideoFinalOutcome, error)
```

*Amended 2026-12-09 (§13.1):* a fourth class, `failed_after_decision`, sits between `partly_done` and `open`, and `RoutableByRun` gains rule 2b. The definitions are `DecisionOfRecordRun` and `FailedAfterDecisionVideo` in §13.1.

**Original decision.**

```go
type OriginalDecision struct{ RunID int64; Matched []RouteDecisionRef } // {RouteDecisionID, RouteID}, by evaluation_order, id
var ErrOriginalDecisionUnavailable = errors.New("original decision unavailable")
func OriginalDecisionTx(ctx context.Context, q Querier, videoID int64) (OriginalDecision, error)
```

1. `SELECT DISTINCT srd.run_id FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id WHERE s.video_id = ? AND <prodSuccess>`. It must return exactly one row; otherwise return unavailable.
2. R0 must be a production run.
3. `Matched` = R0's `decision='matched'` rows for the video. It must not be empty.

Snapshot readability is checked by `decisionAuthority` (§7.1).

*Amended 2026-12-09 (§13.2):* when the video has **no** production success, step 1 no longer returns unavailable: if the video is `failed_after_decision`, the original decision is its decision of record. The partly done rule above is unchanged.

## 3. Claims (package `queue`)

### 3.1 Result

```go
type ClaimResult int // ClaimTaken | ClaimLost | ClaimClosedFinal | ClaimHeld (interim only, §3.4)
```

`claimRetryGroupTx` returns `(RetryGroupReceipt, int64, ClaimResult, error)`. The exported wrappers keep `claimed bool` (`== ClaimTaken`). `ClaimDeferredGroupResultTx` exposes the result.

After the run checks, the entry lookup and `retryOwner`, and before eligibility, membership and updates:

```text
class, outcome := state.ClassifyVideoTx(tx, videoID)
switch class:
case final:
    if owner != 0 && owner != runID: return ClaimLost
    if owner == runID && runOutcome(tx, runID, videoID) == outcome:   // M2
        return ClaimTaken with receipt, no reset, no new membership
    closeFinalFamilyTx(tx, videoID, includeErrors=manual, now); log; return ClaimClosedFinal
case partly_done:
    proceed as today, but the owner==0 reset is:
    UPDATE video SET processing_state='evaluated', final_outcome='not_yet_evaluated',
                     deferred_reason=NULL, error_message=NULL WHERE id=?
case open:
    proceed exactly as today
```

`runOutcome` = `SELECT final_outcome FROM run_video_outcome WHERE run_id=? AND video_id=?`.

*Amended 2026-12-09 (§13.3):* `failed_after_decision` takes the `partly_done` branch: the same reset to `processing_state='evaluated'`, `final_outcome='not_yet_evaluated'`. `open` alone keeps today's reset.

### 3.2 `closeFinalFamilyTx(ctx, tx, videoID, includeErrors bool, now) (int, error)`

```sql
UPDATE deferred_item SET status='completed', closed_reason='final_outcome'
WHERE video_id=? AND (status='pending'
   OR (status='retrying' AND (retry_run_id IS NULL OR retry_run_id IN (SELECT id FROM run WHERE status IN ('failed','stopped')))));
-- includeErrors:
UPDATE error_entry SET status='resolved', resolved_at=?, closed_reason='final_outcome'
WHERE video_id=? AND (status='active'
   OR (status='retrying' AND (retry_run_id IS NULL OR retry_run_id IN (SELECT id FROM run WHERE status IN ('failed','stopped')))));
```

`retry_run_id`, `retry_count` and `created_at` are kept. The log line is `queue item closed: video final` (video id, entry id, outcome, row count).

### 3.3 Callers

`createClaimedRunLocked` and the ARS-017 batch claim treat `ClaimClosedFinal` and `ClaimHeld` like `ClaimLost`. `ListDeferredRetryCandidates` may add `AND NOT <FinalVideo>` as an optimization only.

### 3.4 Interim hold (only if §7 is not in the same release)

`partly_done` → `ClaimHeld`. The item is untouched: no membership, no reset, no status change. A warning is logged: `partly done video held until continuation ships` (video id, entry id). A user retry of such an item answers `409 {"code":"continuation_unavailable"}` and changes nothing. The main-loop filter (§5) already drops such videos.

When §7 ships, `ClaimHeld` and `continuation_unavailable` are removed.

## 4. User retry refusal (`pipeline.RetryQueueEntry`) — one transaction

Under `productionMu`, before `auth.Bind`, one `qs.WithRetryTx` runs:

1. Look up the entry (Errors or deferred) and its video, whatever the entry's status (a missing entry → `ErrNotFound`).
2. `retryOwner`. A live other owner → return as today (lost claim, no run).
3. `ClassifyVideoTx`:
   - `final` → `closeFinalFamilyTx(includeErrors=errorQueue)`; record `alreadyFinal`; return nil (commit). No run is created.
   - `partly_done` under the interim hold → record `held`; return nil (commit). Nothing is written.
   - otherwise → create the receiving run and claim, as today.
4. After the commit: `alreadyFinal` → return `&queue.AlreadyFinalError{…}`; `held` → return `queue.ErrContinuationUnavailable`.

`auth.Bind` moves after this transaction, so a refused retry makes no authorization or provider call.

Handlers (`handleRetryError`, `handleRetryDeferred`):

- `ErrVideoAlreadyFinal` → `409 {"error":"this video already has a final outcome; nothing was retried","code":"video_already_final","final_outcome":"<outcome>","entry":<closed row view>}`;
- `ErrContinuationUnavailable` → `409 {"error":"this video is waiting for a later update; nothing was retried","code":"continuation_unavailable"}`.

Everything else is unchanged.

## 5. Main-loop input filter and `processRetryVideo` dispatch (package `pipeline`)

**Filter.** In `executeHeld`, when `p.isProductionRun(run.RunType)`, the `videos` list is filtered once, immediately after `withoutRetryVideos` and before `captureSelectedCount`:

```sql
SELECT v.id FROM video v WHERE v.id IN (<member ids>) AND <state.RoutableByRun>  -- :run = runID
```

Only the kept ids go on to `phaseExclusion`, `filterExcludedVideos`, `phaseDuplicateDetection`, `phaseRouting`, `completeLegacyEvaluation`, `videosWithMatchedDecisions` and `phaseActionExecution`. For a resume entering at action execution, the filter is applied before `videosWithMatchedDecisions`. Dropped ids are logged at debug, with counts by reason at info.

`runExclusionGate`, `detectVideos`, `routeVideos`, `dryrun.go` and `replay.go` are **unchanged**.

**Backstop.** `executeDecision` reads the class. For a `final` video it returns the stored outcome, with no write and no send.

**`processRetryVideo` dispatch** (first, after the receipt):

- `final`:
  - if `runOutcome(runID, videoID)` equals the video's final outcome → `acknowledgeRetryReceiptTx` (items `completed`/`resolved`, `closed_reason` NULL);
  - otherwise, `ValidateRetryReceiptTx` and close the owned rows with `closed_reason='final_outcome'`.

  Return nil in both cases.
- `partly_done` → §7.2.
- `failed_after_decision` → §7.2, exactly as `partly_done` (*added 2026-12-09*, §13.4).
- `open` → today's path. ARS-017 §6.2's precondition fetches metadata only for `open` videos.

*Amended 2026-12-09 (§13.1):* the filter also drops a `failed_after_decision` video whose decision of record belongs to another run (rule 2b).

## 6. Handoffs and retention (amends ARS-015 §2)

- `unfinishedRunMembersTx`: add `AND NOT <state.FinalVideo>` (alias `v`) to the outer `WHERE`.
- `retainAuthorityFailure`: skip `final` videos (classify inside the retain transaction), replacing the `completed`-only skip.

## 7. Continuation

### 7.1 `decisionAuthority(ctx, db, cs, decisionRunID) ([]router.Route, error)`

This is `productionAuthority` without the run-status gate:

- the run exists and `run_type IN ('manual','scheduled')`;
- `config_version_id` is non-NULL and `cs.Get` succeeds;
- `validateSnapshotRoutes` passes;
- the same route, condition and action ordering, and the same id-uniqueness checks.

Any failure → `ErrOriginalDecisionUnavailable`. `productionAuthority` itself is unchanged.

### 7.2 `continueOriginalDecision(ctx, runID, v, receipt) error`

1. `od, err := state.OriginalDecisionTx(p.db, v.ID)`, then `routes, err := decisionAuthority(…, od.RunID)`. Also check that every `od.Matched` route id is present in `routes` with at least one `playlist_insert` action with a target.
   - On any `ErrOriginalDecisionUnavailable`, in one `WithRetryTx`: `ValidateRetryReceiptTx`, `FinishRetryFailureTx`, and `recordRetryVideoFailureTx` with `diag:v1 phase=action_execution operation=load_run code=original_decision_unavailable`. No send. Return nil.
2. `_, workErr := p.executeDecision(ctx, runID, v, od.RunID, od.Matched)`. `processRetryVideo`'s existing disposition and failure handling apply.

**Live-status gate before continuation (BR-042, amended 2026-11-19).** Before `continueOriginalDecision` sends any missing addition, the receiving run applies `liveGateClaimed` with a `Live`-only requirement ([Live ARS-011](ars-011-live-status-read-classification-and-deferral.md) §5.3). Route inputs are not hydrated, and the gate runs before step 1.

- A final video is still closed before any read (§5).
- Only a recorded `none` for the receiving run continues to step 1.
- `live`, `upcoming` or `unconfirmed` → `liveSkip` (Live ARS-011 §6.1). The video is `deferred` with a live reason, and no guard is prepared. The missing additions stay retained under the original decision, with their exact sources unchanged. No `ErrOriginalDecisionUnavailable` failure is recorded on account of live status.
- After confirmation, only the missing additions are sent, under the original decision. `ClaimPlaylistSend` checks the clearance again (authorization ARS-021, *Live-status clearance at the send*).

### 7.3 Executor and `ClaimPlaylistSend` (amends authorization ARS-021)

**Receipt-at-send clarification (2026-11-18; implementation proof outstanding):** The §7.4 review records the earlier decision-query contract. The sender-ownership clause is now the exact-receipt check in [authorization ARS-021, “Authority at guard preparation and POST admission”](ars-021-authorization-state-dispatch-and-send-guard.md), not the existence of any same-owner row. Check it in the same guard writer, at the authority step before exact-target success, and again at final POST admission. This applies equally when `DecisionRunID` normalizes to 0 and the work is retry-origin. `DecisionRunID` still selects only decision authority; genuine native work needs no queue receipt. This clarification supersedes only the earlier broad sender clause and the claim that same-run **retry** authority is unchanged. C1–C5 otherwise keep their decision, evidence, order and compatibility rules; the typed Stop/removal/ownership outcomes are separate from a missing captured decision. No persisted shape changes.

- **`executeDecision(ctx, runID, v, decisionRunID, matched)`:** `executeVideoActions(ctx, runID, v)` becomes the case `decisionRunID == runID` with matched = this run's decisions, unchanged. When `decisionRunID != runID`, routes for `matchedActionsComplete` come from `decisionAuthority(decisionRunID)`. The `failed` and `completed` reconciliation and the state transitions use the receiving run, as today.
- **`Executor.execute(ctx, runID, decisionRunID, videoID, matches, binding)`:**
  - `run` and the run-level gates (`productionAuthority(runID)`, mutation safety version, binding, `admitLegacy`) use `runID`;
  - `routes` for `loadActions` = `decisionAuthority(decisionRunID)` when `decisionRunID != runID`, else today's routes;
  - `loadActions(ctx, decisionRunID, videoID, matches, routes)`, so its persisted-run check compares with `decisionRunID`;
  - every `PlaylistSendClaim` gets `DecisionRunID: decisionRunID`.

  `ExecuteBound` and `Execute` pass `runID` for both run arguments. `ExecuteBoundDecision` exposes the parameter.
- **`ClaimPlaylistSend`:** with `DecisionRunID` 0 or equal to `RunID`, use the existing same-run decision query plus the receipt rule above. Otherwise use this decision query plus the same receipt rule:

```sql
SELECT 1 FROM route_decision rd
JOIN run dr ON dr.id = rd.run_id
JOIN config_version cv ON cv.id = dr.config_version_id
WHERE rd.id = ? AND rd.run_id = :decisionRun AND rd.video_id = :video AND rd.decision = 'matched'
  AND dr.run_type IN ('manual','scheduled')
  AND EXISTS (SELECT 1 FROM json_each(cv.snapshot,'$.routes') route, json_each(route.value,'$.actions') action
      WHERE CAST(json_extract(route.value,'$.id') AS INTEGER) = rd.route_id
        AND json_extract(action.value,'$.action_type') = 'playlist_insert'
        AND json_extract(action.value,'$.target_playlist_id') = :target)
  AND EXISTS (SELECT 1 FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
      WHERE s.video_id = :video AND <prodSuccess> AND srd.run_id = :decisionRun)
  AND NOT EXISTS (SELECT 1 FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
      WHERE s.video_id = :video AND <prodSuccess> AND srd.run_id <> :decisionRun)
```

*Amended 2026-12-09 (§13.6, send-guard owner review pending):* the condition "a production success under `:decisionRun`" also accepts a `failed_after_decision` video whose decision of record is `:decisionRun`. Every other line is unchanged.

The receiving-run gate includes the Stop check from authorization ARS-021. The success check, `LegacySendVeto` (`receiving_run_id = RunID`, `assume_acted = 0`) and the guard insert are unchanged. The guard and the `executed_action` row get `run_id = RunID` and `route_decision_id` = the R0 decision.

### 7.4 Send-guard owner review (2026-11-12, task b39-sendguard-review, Plan revision 20)

**Verdict: APPROVED with conditions C1–C5.** The conditions are part of this contract. Checked against [authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md) §"Claim request" and the code at `a83ab51`: `internal/state/playlist_guard.go:79–146, 189–215` and `internal/state/send_predicates.go`.

| Point | Finding |
|---|---|
| **Equivalence at `DecisionRunID = 0`** | Safe. With 0, or a value equal to `RunID`, the run gate, the authority query (`rd.run_id = RunID`, the target in the sending run's snapshot), the exact-target success check, `legacyClaimVetoQuery` and the guard insert are byte-for-byte today's. C1 makes this a closed rule, not an implementation choice. |
| **Decision-run authority** | Sound. It requires: `rd` is matched, belongs to `DecisionRunID` and the video; `dr` is a production run; and the target is a `playlist_insert` action of `rd.route_id` in the decision run's snapshot. There is deliberately no status gate on `dr`. Run-level gates (`running`, authority 1, mutation safety 1) stay on `RunID`. A version-0 decision run is still refused by the veto (below), so no authority or mutation-safety check is needed on `dr`. |
| **No success under any other run** | Sound and necessary: it makes the uniqueness of `OriginalDecisionTx` a database-checked fact at send time. It reads production successes over **all** targets (`prodSuccess`), including the receiving run's own decisions. That is conservative, and it can hold only for continuation. It runs inside the claim transaction, so the claim and the success it reads are serialized like today's checks. |
| **Sender holds the retry claim** | Sound. A `retrying` deferred or Errors row with `retry_run_id = RunID` for the video ties a cross-run send to the queue path. Only one live owner can exist (`retryOwner`). A resumed or other run without the claim cannot use `DecisionRunID`. |
| **Veto interplay** | Unchanged and still effective. `legacyClaimVetoQuery` runs with `receiving_run_id = RunID` and `assume_acted = 0`. `old_run.id <> RunID` therefore still includes the decision run: a version-0 decision run with an unresolved matched target (branch 1) or action (branch 2) refuses, as today. A version-1 decision run is outside the veto by design: its uncertainty lives in guards, which the key protects. |
| **Guard key uniqueness** | Unchanged. The key is `(video_id, target_playlist_id, action_type)` and does not include the run. A guard left by the decision run, or by any run, for the same target makes the `ON CONFLICT DO NOTHING` insert affect 0 rows, so the claim returns `uncertain_blocked`. Two runs can never hold a send for one target. |
| **Receipt fields** | Acceptable with C3. `PlaylistSendGuard` embeds `PlaylistSendClaim`, so the in-process receipt carries `DecisionRunID`. The persisted guard row is not extended. It stores `run_id = RunID` (the sender) and `route_decision_id` (a decision-run decision), and the decision run is derivable as `route_decision.run_id`. `ResolvePlaylistSendTx` deletes by the full row tuple and gates on `g.RunID` being `running`, so it works unchanged. Its `executed_action` upsert writes `run_id = RunID` and the decision-run `route_decision_id`, which is what `OriginalDecisionTx`, `continued_actions` and the run-attributed statistics read. `ListUnresolvedMutations` is scoped by guard `run_id`, so a continuation guard appears in the **sending** run's inspection (BR-035 AC8). |

**Conditions (exact changes).**

- **C1 Validation.** The claim validation (`playlist_guard.go:80`) also rejects `DecisionRunID < 0` as `state: invalid playlist send claim`. `DecisionRunID == RunID` is normalized to 0 before any query, so only one code path exists for same-run sends.
- **C2 One authority statement, one error.** When `DecisionRunID ≠ 0`, the §7.3 query **replaces** the same-run authority query; it is not run in addition. If it returns no row, the claim fails with the existing error `state: playlist claim lacks captured run-owned action authority`. There is no new `PlaylistClaimResult` value. The caller treats it like today's authority failure. That fails closed: nothing is sent, and the executor's existing error path applies.
- **C3 Persisted shape unchanged.** No column is added to `playlist_send_guard` or `executed_action`. `ResolvePlaylistSendTx` and its callers must not read `DecisionRunID` for any decision. It is carried only so callers can log it. Any reader that needs the decision run joins `route_decision`.
- **C4 Order inside the transaction.** The order stays: run gate → authority (same-run or §7.3) → exact-target success → legacy veto → guard insert. The §7.3 conditions "no success under another run" and "sender holds the claim" are part of the authority statement, so they are evaluated before the success check, and refuse even when the target is already complete.
- **C5 Tests**, added to K12:
  - `DecisionRunID = -1` → invalid claim, no write;
  - `DecisionRunID = RunID` gives results identical to `0` on the full V1 suite;
  - a guard already held by the decision run for the missing target → `uncertain_blocked`, zero sends;
  - a version-0 decision run with an unresolved matched target → `uncertain_blocked` through branch 1;
  - after a successful continuation send, `ResolvePlaylistSendTx` removes exactly that guard, and the `executed_action` row has `run_id = RunID` and the decision-run `route_decision_id`;
  - a run without the retry claim, or with a success under a third run → authority error, no guard row.

**Not changed by this review:** the exact-target success check (it still counts every run's success, which is conservative), quota and authorization dispatch, and the uncertainty rules of ARS-021.

## 8. Inspection and statistics

### 8.1 Run video detail (`GET /api/runs/{id}/videos/{videoId}`, `buildVideoDetail`)

It adds `continued_actions`:

```sql
SELECT ea.id, ea.route_decision_id, rd.run_id AS decision_run_id, rd.route_id,
       ea.target_playlist_id, ea.outcome, ea.outcome_reason, ea.error_message, ea.executed_at
FROM executed_action ea JOIN route_decision rd ON rd.id = ea.route_decision_id
WHERE ea.run_id = :run AND ea.video_id = :video AND rd.run_id <> :run
ORDER BY ea.id
```

Each item is `{action fields as in the existing action projection, "decision_run_id", "route_decision_id", "route_id", "route_name"}`. `route_name` comes from the decision run's snapshot, and is null if it cannot be read. Reasons use the existing `safeDispositionReason`. The existing `unresolved_mutations` already lists this run's continuation guards. No other field changes.

**List counterpart (added 2026-12-11).** `GET /api/runs/{id}/videos` now carries, on each video item, `continued_decision_run_ids`: the distinct `decision_run_id` values this detail query would return for the same run and video, ascending, `[]` when none, whatever the action outcome. It is read in one batched query per page with the list's per-route `action_counts`, and continued actions are never counted in those. The simplified haul list uses it for “continues haul {N}'s decision” without a detail request per row. The exact contract, derivation, query and tests are in [ARS-008, “Run-video list: action facts for compact rows”](ars-008-causal-exclusion-capture-and-inspection.md#run-video-list-action-facts-for-compact-rows-2026-12-11). This detail contract is unchanged.

### 8.2 Per-run route statistics (`internal/stats/store.go:288–293`)

The action-outcome query becomes:

```sql
SELECT … FROM executed_action ea JOIN route_decision rd ON rd.id = ea.route_decision_id
WHERE ea.run_id = ? AND rd.route_id = ? AND rd.decision = 'matched'
```

The sums are unchanged. Attempts count for the run that made them, under the decision's route. Decision counts are unchanged. Existing data has `ea.run_id = rd.run_id` throughout, so stored numbers do not change (test K21).

### 8.3 Designer items

- The label "Continues run N's decision" on `continued_actions`.
- A route-statistics note that attempts may continue an earlier run's decision.
- Copy for `video_already_final`, for `continuation_unavailable` (interim), for closed rows, and for `original_decision_unavailable` (the user can only dismiss it).

## 9. Invariants

1. A final `final_outcome` never changes, on `video` or on `run_video_outcome` (after 028: also enforced by the database).
2. A claim of a final video, other than the M2 case, writes no membership and closes exactly its family with `closed_reason`.
3. A production main loop processes only `RoutableByRun` members.
4. A partly done video gets no production `route_decision` after its first success. Every send for it uses an R0 decision, is made by the run holding its claim, and is shown in that run's `continued_actions`.
5. The count of production `succeeded` rows for a video never decreases.
6. A refused user retry creates no run and makes no authorization or provider call.
7. Migration 028 is never applied while the claim reset is unconditional.
8. *(Added 2026-12-09, §13.)* A `failed_after_decision` video gets no production `route_decision`, exclusion decision, condition audit, duplicate match or metadata hydration while it is not final. Every send for it uses its decision of record, by the run holding its claim.

## 10. Verification — the test list

Real migrated SQLite and the counting controlled provider unless marked *unit*. "Snapshot" means every row of `video`, `run_video_outcome`, `route_decision`, `executed_action`, `playlist_send_guard`, `deferred_item` and `error_entry`.

### 10.1 Schema and predicates

1. **F1 migration 027:** both columns exist, NULL on every existing row; an unknown `closed_reason` aborts.
2. **F2 migration 028:**
   - for each final outcome, changing `video.final_outcome` aborts; changing `processing_state` alone does not;
   - deferred → accepted, NULL → rejected and not_yet_evaluated → excluded succeed;
   - on `run_video_outcome`, NULL → accepted and deferred → accepted succeed, and accepted → deferred aborts;
   - the down file removes both triggers, and the old reset statement then succeeds on a final video.
3. **F3 classification (SQL):**
   - each final outcome → final;
   - `completed` with `not_yet_evaluated` → not final;
   - deferred, failed or evaluated with a production success → partly done;
   - a success in a simulation run only → open;
   - no success → open.
4. **F4 original decision and authority:**
   - one production run → its matched decisions;
   - two runs → unavailable;
   - R0 not production → unavailable;
   - **R0 `completed`, `failed` or `stopped` → `decisionAuthority` returns routes (critic F1)**;
   - config row missing, snapshot invalid, matched route absent, or action without a target → unavailable.
5. **F5 `RoutableByRun` (SQL):** one seed per rule, plus a video held only by the run's own `retrying` row (kept).

### 10.2 Final videos (AC1–4)

6. **K1 run claims:**
   - **Seeds:** one video per final outcome, each with a pending deferred item; accepted and rejected videos with active Errors entries. Routes are changed so every seed would get a different outcome.
   - **Run:** a new scheduled run and a new Run Now run.
   - **Assert:**
     - zero requests for the seeds;
     - each deferred item is `completed` with `closed_reason='final_outcome'`, and its history fields are unchanged;
     - no membership row and no counts for the seeds;
     - outcomes are unchanged everywhere;
     - Errors entries are untouched;
     - the runs start and claim the other items.
7. **K2 user retries:**
   - `POST /api/errors/{id}/retry` and `/api/deferred/{id}/retry` → `409 video_already_final`. The family is closed, no run row exists, the provider and the authorization `Bind` are not called, and `runWG` is balanced.
   - A second retry → the same 409, with nothing changed.
8. **K3 counts (AC3):** run counters and `GET /api/runs/{id}/videos` totals equal those of a run without the seeds.
9. **K4 handoffs and retention:** stop, discard, a run-stopping failure and an authority failure of a run whose members include a video another run finalized. No new item or entry for that video.
10. **K5 resume and startup recovery:** an interrupted run whose members include a final video, resumed by Run Now and by startup recovery. No transition, decision, outcome or request for it.
11. **K6 re-queue:** the BR-037 preview counts and the confirm inserts no final video.
12. **K7 both directions (AC2):** an accepted video under routes that would reject it, and a rejected video under routes that would accept it. Unchanged through K1–K5.
13. **K8 races:** 100 iterations under `-race`. A scheduled run commits `rejected` for X while a user retry of X's Errors entry and a Run Now press arrive. Every result is one serial order, and no trigger aborts.
14. **K8a own final (M2):** a run commits `accepted` for a claimed video and is killed before acknowledging. On resume, its claim is acknowledged (`completed`, `closed_reason` NULL), and the outcome and counts are unchanged.

### 10.3 Partly done (AC6–10)

15. **K9 example V:**
    - **Seed:** run 40 (then `completed`) matched V to "Lofi" (`succeeded`) and "Study" (deferred, pending item). Routes are then edited so V matches nothing.
    - **Run:** run 41.
    - **Assert:**
      - zero run-41 decisions for V and no metadata fetch;
      - exactly one insert, to "Study", with `route_decision_id` = run 40's "Study" decision and `run_id` = 41;
      - "Lofi" has an `already_completed` row in run 41, and its success is unchanged;
      - V and run 41's outcome are `accepted`;
      - run 41's video detail lists the "Study" action under `continued_actions` with `decision_run_id=40`;
      - run 41's route statistics count one attempt, and run 40's do not change.
16. **K10 still partly done:**
    - **Non-quota rejection:** "Study" is rejected for a reason other than quota → V is `failed` with an Errors entry, and "Lofi" stays `succeeded`. The "Study" send guard stays as possibly applied ([authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md): only a success or a quota `not_applied` releases it), listed under the original sending run's `unresolved_mutations`. A user retry sends nothing, records "Study" as `not_attempted` with `mutation_application_uncertain`, and keeps V in the Errors queue (one active entry).
    - **Quota deferral:** "Study" deferred for quota → the next run, and separately a user retry, each send only "Study".
17. **K11 send safety:** a held guard on "Study" → `uncertain_blocked`, zero inserts, and the guard is listed in run 41's `unresolved_mutations`. A version-0 R0 → the legacy veto refuses, and nothing is sent.
18. **K12 authority clause:**
    - `DecisionRunID=40` without a run-40 success → refused;
    - with run-40 and run-55 successes → refused;
    - with the receiving run not holding the video's claim → refused;
    - with every condition met → claimed;
    - `DecisionRunID=0` → V1 regression.
19. **K13 unreadable (AC10):** run 40's config row is removed; separately, V has successes under two runs. Zero sends and zero decisions. V is `failed` with `original_decision_unavailable` and one Errors entry. A user retry gives the same result.
20. **K14 crash mid-continuation:** kill the process after the "Study" guard claim. On restart (recovery and resume), V is continued under run 40 and nothing is resent (uncertain).
21. **K15 open (AC6):** a deferred video with decisions and no success is evaluated under the receiving run (ARS-017 regression). *(2026-12-09: holds only when the decision has no failure evidence (§13.1); a failed video's retry is §13, tests K23–K39. A quota deferral records only `deferred` rows, so K15 is unchanged.)*
22. **K16 no reversal audit:** every SQL statement that writes `executed_action` (a grep-maintained list) cannot change a `succeeded` row.
23. **K19 resume after another run took over (critic F2), exact sequence:**
    1. Run R (scheduled) matches V to targets A and B. Both are deferred for quota (pending item, `run_id=R`). R is then interrupted (`time_limit` or a kill).
    2. A new scheduled run R2 claims V. V is open, so R2 evaluates it, inserts A (success) and defers B. V is partly done with R0=R2.
    3. R is resumed: (a) by Run Now; (b) separately, by startup recovery.

    **Assert:** R's main loop drops V (rule 3: V has a pending item that R does not hold; rule 2 also applies). R sends nothing for V and writes no transition or outcome for it. V keeps one production success, under R2's decision. The next new run continues V under R2 and sends only B.

    Repeat with R2's pending item dismissed by the user (no active item): rule 2 alone drops V in R. The BR-037 preview later lists V as stranded, and continuation sends only B.

### 10.4 Simulations, statistics and composition

24. **K17 simulations (AC12, M1):** a dry run and a backtest over the K1 and K9 seeds report simulated results. `runExclusionGate` evaluates final videos as before, and the snapshot is unchanged.
25. **K20 interim hold (only if shipped):** with §7 absent, a partly done video's item is not claimed, membership and state are unchanged, and a user retry → `409 continuation_unavailable`. The run does not fail.
26. **K21 statistics regression:** on a fixture of existing runs, per-run route statistics are identical before and after §8.2.
27. **K22 rollback:** apply 028, then its down file, then run the pre-BR-039 claim code against a final video. The start succeeds (the reset is the old behavior). The full §1.2 procedure goes through golang-migrate. A source that ends at 027 fails on a database at version 28. After the rollback transaction, that source starts. The full source then recreates both triggers. Dropping the triggers without the version change leaves a database at version 28 with no triggers, and the full source starts on it without error. A source that ends at 026, with the version set to 26, starts too. Rolling forward without first setting version 27 fails with `duplicate column name` and leaves the database dirty. With version 27 set, the roll-forward succeeds.
28. **K18 journey** (`-tags=integration`, in `cmd/server`; reconciled 2026-11-24 from `./e2e`, see §12): seed the BR-039 example's V and W; restart; run a scheduled run; retry W as the user; take the re-queue preview. Provider inserts = 1 ("Study"). W stays rejected, its item is closed with the reason, and run detail shows the continued action.

## 11. Revisions

**2026-11-12, critic review `ses_e2e6c22cfffeEhvwlTXJINOyx1` (CHANGES REQUIRED):**

- **F1:** §7.1 `decisionAuthority`; `loadActions` gets `decisionRunID`; run-level gates stay on the receiving run; F4 tests ended runs.
- **F2:** §2 `RoutableByRun` and the §5 single main-loop filter; test K19.
- **F3:** triggers split into migration 028 with a down file and release note; §0 order (continuation with the classification, or the §3.4 interim hold; ARS-017 step 6 last); K20 and K22.
- **F4:** §8 `continued_actions` and run-attributed route statistics; K21; Designer label.
- **M1:** the filter is production-only, and the per-function checks are removed.
- **M2:** the own-outcome acknowledgement (§3.1, §5, K8a).
- **M3:** the §1 ordering sentence corrected.
- **M4:** `completed` dropped from `FinalVideo`; third count added.
- **M5:** production-only successes.
- **Simplifications:** one retry transaction (§4); one input filter (§5); the advisory clause conditions adopted (§7.3).
- **Test numbering:** the K-series is no longer contiguous.

**2026-11-12, send-guard owner review (task b39-sendguard-review):** §7.3 approved with conditions C1–C5 (§7.4). C5 adds six cases to test K12. No other section changes.

**2026-11-18, gate b39-gate-iii MAJOR-1 (reviewer `ses_e108def55ffel6JlGSIwaKar9U`, HEAD `b7e4a75`):** the §1.2 rollback note was wrong. Dropping the triggers left `schema_migrations` at 28, so the older binary refused to start. Deploying the new binary again then started with no triggers. §1.2 now sets the recorded version in the same transaction, warns about the silent loss of the triggers, and gives the extra version step needed to roll back past 027 and forward again. The old claim that 027 "needs no rollback" ignored the version. K22 is extended to match. The architect checked each step with golang-migrate on 2026-11-18, in a throwaway copy of the repository, with migration sources capped at 027 and 026.

**2026-12-09, BR-043 AC6–AC7 (user decisions 2026-12-09; [ADR-038](../decisions/adr-038-retry-of-failed-video-completes-original-decision.md)):** new §13 (the `failed_after_decision` class, its original decision, claim reset, dispatch, main-loop rule 2b, the send-clause branch, release counts and tests K23–K33); dated pointers in §2, §3.1, §5, §7.3, §9 and K15. No migration. The send-guard owner reviews §13.6 before the implementation merges.

**2026-12-09, critic review of §13 (SOUND WITH CHANGES).** F1 (major): the class required an Errors entry from the decision run, but a Stop during or just after a send, a run-stopping fault after a failed action in a retry run, and an admission writer fault leave none. §13.1 now accepts failure evidence (a)–(d) in one definition, and tests K34–K37 are added. F2: `RetainAuthorizationPendingTx` is unreachable today; a K23 case pins the reused-origin boundary. F3: normalization at dispatch for claims in flight at the upgrade, test K38 and release count 4. F4: ADR-038's findings rows on the BR-035/BR-037 notes are closed. Advisories: `DecisionOfRecordRun` aliases renamed (`dor_d`, `dor_r`); rule 2b stays in the main-loop filter only.

**2026-12-09, ruling on the implementation deviation (§13.10).** §13.4 is amended: a `failed_after_decision` video whose decision of record is the receiving run itself keeps the ARS-017 §6.2 saved-decision path at dispatch and at both readiness sites. This is decided by one helper, `continuesAnotherRunsDecision`. The prefix difference reported with the deviation cannot occur while the receiving run holds the receipt, because evidence (b)–(d) under its own decision is written only after its evaluation finished. A fail-closed backstop is required anyway (the branch never evaluates), with test K39. §13.6 is unchanged.

**2026-12-09, ruling on K39 (a).** Item 45 (a) said that on resume "Study" is sent once. That was a specification error. The decision's actions run in order, and one executor pass returns at its first failure, recording the rest `not_attempted` with `prior_action_failed` (`internal/pipeline/executor.go:395–434`). ADR-038 §1 relies on that rule to keep K15 valid, and K10 and K30 (a) already expect it. "Lofi" is first and vetoed by its guard, so "Study" is not attempted. This conforms to BR-043 AC6–AC7, which limit a retry to additions without a recorded success under the send-safety rules but do not require every one to be attempted in one pass. It also conforms to BR-039 AC9: a missing addition fails, so the video stays without a final outcome and is retained. Item 45 (a) is amended; the behavior and the test are unchanged.

**2026-12-11, list counterpart of `continued_actions`.** For the simplified haul list, `GET /api/runs/{id}/videos` gains `continued_decision_run_ids` per video, with §8.1's predicate. §8.1 and “What the two sides agree on” carry dated pointers; the contract and tests are in ARS-008. The detail endpoint and every other section are unchanged.

## 12. Implementation record and deviations

**Step 1 (foundation) — implemented 2026-11-12**, with tests F1, F3, F5 and the OriginalDecisionTx parts of F4:

- §1.1 migration 027 (`internal/store/migrations/027_final_outcome_closing.up.sql`, no triggers);
- §1.3 vocabulary: `queue.ClosedReasonFinalOutcome`, `ErrVideoAlreadyFinal`, `AlreadyFinalError`, `ClosedReason` and `VideoFinalOutcome` on `ErrorEntry` and `DeferredItem` (read by every queue select, `video_final_outcome` only when `closed_reason` is set), the queue JSON views, the `diag` code `original_decision_unavailable`, and `ClosedReason`, `VideoFinalOutcome`, `RunVideoDetail.continued_actions` in `web/src/types.ts`;
- §2 `state.FinalVideo`, `PartlyDoneVideo`, `RoutableByRun`, `ClassifyVideoTx`, `OriginalDecisionTx` (`internal/state/final_outcome.go`).

**Steps 2a and 2b — implemented 2026-11-16** (commits 07c6429 and the main-loop filter commit):

- 2a, §3–§4: claim classification and closing, the `ClaimResult`, `closeFinalFamilyTx`, the one-transaction user-retry refusal and the `409 video_already_final` answer (tests K1, K2, K8a parts).
- 2b, §5–§6:
  - `Pipeline.withoutUnroutableVideos` (`internal/pipeline/routable_filter.go`) applies `state.RoutableByRun` once, right after `withoutRetryVideos`, only when `isProductionRun`. It runs for every start phase. Dropped ids are logged at debug, and counts by reason (`final`, `held_elsewhere`) at info. No per-function final check exists in exclusion, duplicate detection or routing, so none was removed.
  - `processRetryVideo` classifies first: a `final` video is settled by `settleFinalRetryVideo`. When the run's own `run_video_outcome` equals the video's outcome, the receipt is acknowledged (items `completed`, `closed_reason` NULL). Otherwise `queue.Store.CloseRetryReceiptFinalTx` closes the owned rows with `closed_reason='final_outcome'`. Rows an operator removed leave nothing to settle.
  - `unfinishedRunMembersTx` adds `AND NOT state.FinalVideo`. It is the single source for the stop, discard and failure-sweep handoffs. `retainAuthorityFailure` classifies inside its retention transaction and skips `final` videos.
  - Tests: K3, K4, K5, K17, K19 and the final retry dispatch (`final_filter_test.go`, `final_filter_integration_test.go`).

**Step 3 (continuation) — implemented 2026-11-16**, fixing gate b39-gate-ii D1 (a claimed partly done video committed no outcome, so every production run failed and a user retry answered 500) and D4:

- §7.1 `decisionAuthority` (`internal/pipeline/authority.go`) shares `snapshotRoutes` with `productionAuthority` and has no run-status gate. Every failure wraps `state.ErrOriginalDecisionUnavailable`.
- §7.2 `Pipeline.continueOriginalDecision` (`retry.go`): `processRetryVideo` dispatches a `partly_done` video to it before any evaluation. It reads `state.OriginalDecisionTx` and `decisionAuthority`, and checks that every matched route still has a `playlist_insert` target. If any step is unavailable, nothing is sent and the error carries `original_decision_unavailable` (`diag.WithCode` now accepts that code), so the existing failure transaction retains the video in Errors. Other read errors take the same failure path without that code.
- §7.3 `Pipeline.executeDecision(ctx, runID, v, decisionRunID, matched)`; `executeVideoActions` is its `decisionRunID == runID` case. A continuation uses `Executor.ExecuteBoundDecision`; it fails closed if the executor lacks it or no execution binding exists. `Executor.execute` keeps the run-level gates on the receiving run, takes routes for `loadActions` and `matchedActionsComplete` from `decisionAuthority`, and `loadActions` compares persisted decisions with `decisionRunID`. Each `action` carries `DecisionRunID` into `PlaylistSendClaim`. The send-claim clause itself shipped in e159c72.
- §5 backstop: `executeDecision` classifies first and returns the stored outcome for a `final` video, with no write or send.
- D4: in `executeHeld`, `withoutRetryVideos` runs first, then `withoutUnroutableVideos`, then `captureSelectedCount`. The captured count is the kept members plus the claimed retry members, so unroutable videos are not counted and claimed work still is. `listRunVideos` now treats any queue row with `retry_run_id = run` as claimed work, whatever its status, as `withoutRetryVideos` already did. Without that, a continued video (which gets no decision of its own) left the run's input set once acknowledged.
- Tests: K9, K10, K11, K13, K14, K15, K16, the D1 regression (`continuation_integration_test.go`, `executed_action_writers_test.go`), and K19's final clause (`final_filter_integration_test.go`).

**Provider failures other than quota leave the send guard** (authorization ARS-021: the application state is unknown). K10's "permanent failure" case therefore asserts that V stays partly done and that a retry is refused at the claim, with nothing resent. The retry that sends only the missing target is asserted after a quota deferral, by the next run and by a user retry.

**Fixtures changed because BR-039 forbids their old expectation (a re-evaluation of a partly done video):**

- `TestV2_ScanAndSendTimeVetoAgree`: the seeds `branch4_target_a_succeeded` and `guard_on_succeeded_target` hold a production success under a decision that matched nothing. They have no original decision to continue, so the run now sends nothing for them and retains them with `original_decision_unavailable`. The scan-side assertions are unchanged.
- `TestComposition_ActionOutcomesThroughHTTP`: the retry run has no decision for V1 and its sends are read as `continued_actions` of run 1's decision.

**Deviation (K19).** Run Now resumes only a manual `run_now` run interrupted by `time_limit`. The Run Now variant of K19 therefore uses a manual `run_now` run for R; the startup-recovery variant uses a scheduled run. R's two targets are deferred through a quota limit with no room, because the pre-flight prices a video's whole action batch. R2 sends A and defers B through a provider `quotaExceeded` on B. The final clause (the next new run continues V under R2 and sends only B) is asserted in the two pending-item variants. In the dismissed variants no queue row claims V; the BR-037 re-queue (ARS-017 step 6) is what lists it as stranded, and it is not implemented. (Update 2026-12-09: the BR-037 re-queue shipped in v1.3.0 (PR #10); `GET /api/stranded-videos` and `POST /api/stranded-videos/requeue` first appear in the `v1.3.0` tree. The sentence above is kept as written.)

**Continuation-pending tests.** The six integration tests that failed at 07c6429 (`TestV2_ScanAndSendTimeVetoAgree`, `TestRetryRecovery_CompletedTargetSurvivesFreshEvaluation`, `TestEndLegacyRunChangesOnlyStatusAndReason`, `TestEndedRunsAreOutsideStartupClassification`, `TestEndedRunNeverResumedAndNeverBlocks`, `TestEndableReadAndStaleTrue`) pass after step 3, with the `TestV2` fixture change above.

**Step 4 (migration 028) — implemented 2026-11-18**, after the claim reset became conditional on the video class (invariant 7, step 2a):

- §1.2 `internal/store/migrations/028_final_outcome_triggers.up.sql` and `.down.sql`, as specified: `video_final_outcome_immutable` and `run_video_outcome_final_immutable`. They fire on `UPDATE OF final_outcome`, so an `ON CONFLICT DO UPDATE` upsert is covered too. Writing the same value passes. The existing suites ran with the triggers on and found no production writer that changes a final outcome.
- Tests (`internal/store/final_outcome_triggers_migration_test.go`):
  - **F2:** every final outcome refuses every other value (including NULL) on `video`, and `not_yet_evaluated` on `run_video_outcome`; the same value and `processing_state` alone pass; deferred → accepted, NULL → rejected, not_yet_evaluated → excluded, and (on `run_video_outcome`) NULL → accepted and deferred → accepted succeed; accepted → deferred aborts; an upsert over a final run outcome aborts; the down file removes both triggers.
  - **K22:** with 028 applied, the pre-BR-039 unconditional reset aborts on a final video; after the down file it succeeds.
  - Two more: `Steps(-1)` and `Steps(1)` through golang-migrate use the embedded down file, and an upgrade from 027 with a final video keeps its row and gains the triggers.
- Schema version assertions moved from 27 to 28 (`store_test.go`, `exclusion_reference_migration_test.go`, `route_identity_test.go`). The outcome-site inventory (`internal/state/outcome_inventory_test.go`) lists 028's outcome list as handled.

**Existing tests changed by 028:**

- `TestRunStatusCheckWidenedByWritableSchemaStep`: the trigger count is 10, because `run_video_outcome_final_immutable` also matches `LIKE 'run_%'`.
- `TestRunStatusCheckStepIsIdempotent`: it now migrates to 28 before it measures the widening steps, since 028 bumps `schema_version` too.
- `TestWidenFinalOutcomeChecksAcceptsAndRejects`: the "bogus outcome" CHECK probe uses a non-final video, because the BEFORE trigger fires ahead of the CHECK on a final one.

**Deviation (K22).** K22 runs the pre-BR-039 claim reset statement, copied verbatim, against the migrated schema. It does not check out and run the old binary. The statement is the only part of the old claim code that touches the trigger.

K6 (the BR-037 preview counts and the confirm inserts no final video) is implemented by `TestRequeueFinalVideosGetNoItem` and `TestRequeueConfirmWritesOnlyTheStrandedItems` (`internal/pipeline/requeue_confirm_integration_test.go`; ARS-017 §12).

K18 (the BR-039 example through restart, run, retry and re-queue preview) is implemented by `TestK18_PartlyDoneVideoFinishesAndFinalVideoStaysFinal` (`cmd/server/final_outcomes_journey_integration_test.go`, `-tags=integration`, Plan node `b39-journey`). **Placement and CI:** §10.4 names `./e2e`; the real-process harness lives in package `main`, which `./e2e` cannot import, so the test sits beside J1 and G2. The `verify-go` job of `.github/workflows/release.yml` runs it with them in one invocation, `go test -tags=integration -count=1 -timeout 10m -run '^Test(J1|G2|K18)_' ./cmd/server` ([ARS-017](ars-017-requeue-stranded-videos.md) §11.9 test 42, §12); that step has not run in real CI. Alone: `go test -tags=integration -count=1 -run '^TestK18' ./cmd/server`. It re-executes the test binary into the real `main()`, so migrations, HTTP routes, scheduler, pipeline, send guard and YouTube adapter are the shipped ones; only YouTube is a loopback fake behind a small proxy that refuses inserts into "Study" for quota while a flag is set. **What the product produces:** Run Now matches V to "Lofi" and "Study", sends "Lofi", the provider refuses "Study" (V is partly done, its "Study" addition pending), and the same run rejects W. **Prerequisites the test writes:** the user's route edit (every route disabled over `PUT /api/routes/{id}`, so a fresh evaluation of V would match nothing), the stale pending deferred item for the already rejected W, a schedule, and one unfinished video S in a legacy run so that the preview counts something. **Asserted:** the restart changes none of V's or W's decisions, actions, outcomes or queue rows and run 40 still shows its decisions; the next scheduled run, on the first scheduler check after the restart, sends exactly one insertion, to "Study", with no metadata request for V or W and no route evaluation for either; the "Study" send carries run 40's "Study" `route_decision_id`; "Lofi" has one success and an `already_completed` row in run 41; V and run 41's outcome for V are `accepted`; W stays `rejected`, run 41 holds no outcome for W and does not count it, and W's item is `completed` with `closed_reason='final_outcome'` and kept; the Errors queue stays empty; run 41's video detail for V lists the "Study" and "Lofi" actions under `continued_actions` with `decision_run_id` = run 40 and no decision of its own, and run 40's detail lists none; a user retry of W's item answers `409 video_already_final` with `final_outcome: "rejected"` and starts no run, makes no provider request and changes no row; after S's run is ended, the preview is available, counts exactly one video to re-queue (S), lists no blocked or already queued video and names neither V nor W. **Limits.** (1) The preview is not followed by a confirm: that is K6. (2) One scheduled-run wait of about one minute; the test depends on the real scheduler's first check after a start. (3) Quota-day rollover is not exercised; the refusal is a provider `quotaExceeded` on one playlist and the second process keeps the default daily budget. (4) Mutants that failed the test: partly done classified as open (no "Study" insertion), `continued_actions` always empty. Two others (final classified as open, the final-closing update disabled) were stopped by timeouts, which are not assertion kills. (5) Not independently reviewed. **Not implemented:** K20, which applies only if the interim hold ships, and it did not. K21 (statistics regression) is also not written.

*Note 2026-12-11 (BR-016 AC4).* "The next scheduled run, on the first scheduler check after the restart" now holds as a catch-up: under the owner's decision a start runs nothing unless a scheduled time was missed while the process was down. Before the restart the test moves run 40's start 48 hours back (`backdateForCatchUp`), so the `@every 24h` schedule has a missed time; the run is asserted to be logged with cause `catch_up`. Limit (2) now reads: the test depends on the real scheduler's first check after a start running a catch-up. What K18 proves about run 41 is unchanged.

**Deviation.** `FinalVideo` wraps the column in `COALESCE(v.final_outcome, '')`. `video.final_outcome` is nullable, and without it a NULL outcome makes `FinalVideo`, `NOT FinalVideo` and `PartlyDoneVideo` NULL, so `RoutableByRun` would drop every video with a NULL outcome. Classification is otherwise as specified.

`ClassifyVideoTx` returns the stored `final_outcome` as its second value for every class (`""` when NULL), not only for `final`.

## 13. Failed after decision — a retry completes the original decision (BR-043 AC6–AC7, added 2026-12-09)

**Status of this section:** accepted; implemented in `1f11887` (2026-12-09). *Updated 2026-12-09:* verification is complete (all K23–K39 pass; send-guard review closed) except the §13.8 release counts on a production copy, which the user owns; see §13.10. Decision: [ADR-038](../decisions/adr-038-retry-of-failed-video-completes-original-decision.md). It adds no migration, no column, no receipt field, no API field and no `ClaimResult` value.

**What changes.** Today a retry routes a failed video again under the receiving run's configuration unless it is partly done (`internal/queue/retry.go:519–528`, `internal/pipeline/retry.go:303–351`). After this section, a video that is *failed after decision* (§13.1) is continued under its original decision exactly like a partly done video, whichever queue path delivers it: the user's Errors-queue retry, the user's deferred-queue retry, an automatic claim (batch claim or new-run claim), resume or startup recovery. Final videos, partly done videos and every other open video keep their current behavior.

**Example.** Run 60 matched V to "Lofi" and "Study"; both additions failed, and V has an Errors entry with `run_id=60`. The user edits the routes so V would match nothing, then retries V. Run 61 claims V, classifies it `failed_after_decision` with decision run 60, writes no decision and fetches no metadata, and sends both additions under run 60's decisions. V becomes `accepted`.

### 13.1 Predicates (package `state`, `internal/state/final_outcome.go`)

```go
// DecisionOfRecordRun is a scalar subquery over alias v: the production run
// that wrote v's newest route_decision row (by id), or NULL when none exists.
// Its aliases (dor_d, dor_r) are distinct from every alias of
// continuedAuthorityQuery and RoutableByRun.
const DecisionOfRecordRun = `(SELECT dor_d.run_id FROM route_decision dor_d JOIN run dor_r ON dor_r.id = dor_d.run_id
  WHERE dor_d.video_id = v.id AND dor_r.run_type IN ('manual','scheduled')
  ORDER BY dor_d.id DESC LIMIT 1)`

// decisionFailureEvidence: durable evidence that the decision of record
// failed. (a) an Errors entry from the decision run, any status; (b) a failed
// action row under one of its decisions, written by any run; (c) a send
// refused as possibly already applied under one of its decisions; (d) a send
// guard still held under one of its decisions.
const decisionFailureEvidence = `(
  EXISTS (SELECT 1 FROM error_entry fe WHERE fe.video_id = v.id
      AND fe.run_id = ` + DecisionOfRecordRun + `)
  OR EXISTS (SELECT 1 FROM executed_action fa JOIN route_decision fd ON fd.id = fa.route_decision_id
      WHERE fa.video_id = v.id AND fd.video_id = v.id AND fd.run_id = ` + DecisionOfRecordRun + `
        AND (fa.outcome = 'failed'
          OR (fa.outcome = 'not_attempted' AND fa.outcome_reason = 'mutation_application_uncertain')))
  OR EXISTS (SELECT 1 FROM playlist_send_guard fg JOIN route_decision gd ON gd.id = fg.route_decision_id
      WHERE fg.video_id = v.id AND gd.run_id = ` + DecisionOfRecordRun + `))`

// FailedAfterDecisionVideo: not final, no production success, the decision
// of record matched at least one route, and that decision has failure
// evidence. This is the single definition of the class.
const FailedAfterDecisionVideo = `(NOT ` + FinalVideo + ` AND NOT ` + PartlyDoneVideo + `
  AND EXISTS (SELECT 1 FROM route_decision fm WHERE fm.video_id = v.id
      AND fm.decision = 'matched' AND fm.run_id = ` + DecisionOfRecordRun + `)
  AND ` + decisionFailureEvidence + `)`

const VideoClassFailedAfterDecision VideoClass = "failed_after_decision"

// ContinuesOriginalDecision is true for partly_done and failed_after_decision.
func (c VideoClass) ContinuesOriginalDecision() bool
```

- `ClassifyVideoTx` precedence: `final`, then `partly_done`, then `failed_after_decision`, then `open`. The second return value is unchanged.
- `decisionFailureEvidence` is unexported; only `FailedAfterDecisionVideo` is used by callers.
- The subqueries use the existing indexes `idx_route_decision_video_id`, `error_entry_video_status`, `idx_executed_action_video_id` and the `playlist_send_guard` primary key, whose first column is `video_id`.
- The predicate reads `route_decision`, `run`, `error_entry`, `executed_action`, `playlist_send_guard` and `video.final_outcome` (through `FinalVideo`). The claim reset changes none of these rows. A guard row is deleted only by `ResolvePlaylistSendTx`, which writes the action row in the same transaction, and a guard that outlives its invocation blocks every later send to its target. So a video keeps its class through the claim, its own continuation, a stop handoff, a quota deferral, a restart and every later retry, until it becomes partly done or final.

**What is and is not evidence, and why (ADR-038 §1).** Errors entries alone are not enough: a Stop during or just after an attempted send (`executor.go:410–413`, `:983–998`), a run-stopping fault after a failed action in a retry run (`executor.go:422–426`, `retry.go:381–386`, `authority.go:375–381`), and an admission writer fault that keeps its guard leave no Errors entry from the decision run, only (b) or (d). Not evidence: `deferred` rows (quota and authorization refusals, `executor.go:514–585`, `:879–898`), and `not_attempted` with a NULL reason. That NULL row is written both by a Stop that cancels a prepared send before admission and by a released admission writer fault (`executor.go:1040–1058`, `:1143–1167`); BR-035 AC14 requires the Stop case to be evaluated. One execution pass returns at its first failure, so a quota-deferred decision never carries (b)–(d), and K15 stays valid. `RetainAuthorizationPendingTx` in the executor (`executor.go:924–948`) is unreachable at `3023061` (the branch's `outcome` is always `deferred`), so authorization holds are deferrals and stay `open`.

**`RoutableByRun` rule 2b.** Append to `RoutableByRun`:

```sql
  AND NOT (<FailedAfterDecisionVideo> AND <DecisionOfRecordRun> <> :run)
```

A production main loop therefore never acts on a `failed_after_decision` video under a decision other than its decision of record. Rule 3 already drops the video while it has an active queue row the run does not hold. Rule 2b covers the case where the user dismissed every row and an older run with its own decision for the video resumes.

### 13.2 The original decision

`state.OriginalDecisionTx` keeps the §2 steps for a video with production successes. Replace "zero rows → unavailable" with:

1. Read `SELECT <FailedAfterDecisionVideo>, <DecisionOfRecordRun> FROM video v WHERE v.id = ?`. If the predicate is false, return `ErrOriginalDecisionUnavailable`.
2. `RunID` = the decision run. The existing production-run check applies.
3. `Matched` = the decision run's `decision='matched'` rows for the video, ordered by `evaluation_order, id`. Empty → unavailable.
4. Set `OriginalDecision.FromFailure = true` (a new field; `false` on the partly done branch).

`Pipeline.originalDecision` keeps its checks: `decisionAuthority(RunID)` and a `playlist_insert` target for every matched route. When `FromFailure` is true it also checks **completeness**: for every route in the `decisionAuthority` result, a `route_decision` row exists with `run_id = RunID`, `video_id = v.ID` and that `route_id`. A missing row (an interrupted evaluation that left a prefix) wraps `ErrOriginalDecisionUnavailable` with the run and route ids. The partly done branch does not run this check: a recorded success already proves that the decision reached action execution.

Any unavailable result follows the existing path (§7.2 step 1 and `continueOriginalDecision`): nothing is sent, nothing is evaluated, and the retry-failure transaction retains the video as `failed` with `diag:v1 phase=action_execution operation=load_run code=original_decision_unavailable` and one active Errors entry.

### 13.3 Claims (`internal/queue/retry.go`, `claimRetryGroupTx`)

The reset at the end of the claim becomes:

```text
if class.ContinuesOriginalDecision():
    UPDATE video SET processing_state='evaluated', final_outcome='not_yet_evaluated',
                     deferred_reason=NULL, error_message=NULL WHERE id=?
else:  // open
    today's reset to not_yet_evaluated
```

Everything else in §3 and §4 is unchanged: final videos are still closed, a user retry of a non-final video still creates a run and claims, and the receipt and `retry_claim_provenance` keep their shape.

**Normalization at dispatch (claims in flight at the upgrade).** A claim made by the old code reset the video to `not_yet_evaluated`, and same-owner recovery returns the stored receipt without resetting again (`internal/queue/retry.go:445–461`). The continuation's `evaluated → acted` transition would then be refused (`internal/state/machine.go:205–207`). So `processRetryVideo`, after classifying and before `continueOriginalDecision`, does this for a class with `ContinuesOriginalDecision()` whose `processing_state` is `not_yet_evaluated` or `evaluating`, in one `WithRetryTx`:

1. `ValidateRetryReceiptTx(receipt)`; on any error, return it through the existing refusal handling, with nothing written;
2. `UPDATE video SET processing_state='evaluated', final_outcome='not_yet_evaluated', deferred_reason=NULL, error_message=NULL WHERE id=? AND processing_state IN ('not_yet_evaluated','evaluating')`;
3. log at info `continuation state normalized` (run id, video id, previous state).

It then re-reads the video. Any other state is left as it is. This is the claim's continuing reset, applied late; it writes no outcome, decision or action.

*Note 2026-12-09 (`a0d4879`):* normalization applies only when the receipt continues **another** run's decision (`continuesAnotherRunsDecision`, §13.4). A `failed_after_decision` video whose decision of record is the receiving run itself skips normalization; if it is at `not_yet_evaluated` or `evaluating`, its decision is not saved and it reaches the §13.4 fail-closed backstop (`original_decision_unavailable`; test `TestOwnDecisionLeftUnevaluatedIsNotNormalized`).

### 13.4 Dispatch and the other partly done sites (package `pipeline`)

*Amended 2026-12-09 (architect's ruling on the implementation deviation in §13.10).* Dispatch is decided by **whose decision the receipt continues**, not by the class alone. One helper, `continuesAnotherRunsDecision(class, video, receivingRun)`, makes the choice at all three sites (dispatch, `retry_readiness.go:382`, `:534`):

- `partly_done` → **another run's decision**: the continuation path, as below. This is unchanged.
- `failed_after_decision` whose decision of record is **another run** → the continuation path, as below.
- `failed_after_decision` whose decision of record is **the receiving run itself** → the receiving run's own saved decision, governed by [ARS-017](ars-017-requeue-stranded-videos.md) §6.2. It takes `receivingDecisionSaved` and `executeVideoActions` at dispatch. It is treated as an open receipt with a saved decision at `:382`, where a saved decision needs no input read, and at `:534`, where it settles `authorization_pending` locally with no request and its guard is left alone. Nothing is evaluated: the saved-decision path writes no new decision.
- `open` → unchanged.

**Why the own-decision case is not a continuation.** The receiving run is resuming its own interrupted send (same-owner recovery), which ARS-017 §6.2 already governs without re-evaluation. Sending it down the cross-run path instead took it out of the authorization-stop settlement, so a guard veto ended the run. That broke five accepted ARS-017 tests (§13.10). It also gains nothing: with `DecisionRunID = RunID` the send uses the unchanged same-run authority (C1), not the §13.6 branch.

**Why no completeness check is needed there.** Evidence (b)–(d) for the receiving run's own decision is written only by the executor, which `processRetryVideo` reaches only after that run's evaluation of the video finished (`processing_state` `evaluated` or `acted`). A per-video failure writes evidence (a) and then resolves the receipt in the same transaction, so the run no longer holds it. A run fault re-queues the claim, and the next claim is made by another run. Its decision is then another run's, and §13.2's completeness check applies. So while the receiving run still holds the receipt, its own failed-after-decision decision is always complete. The "prefix" difference recorded in §13.10 cannot occur.

**Required backstop (fail closed).** If the own-decision branch ever finds `receivingDecisionSaved` false (for example, a receiving run with `action_authority_version = 0`, for which `evaluationFinished` is false), it must not evaluate. It sends nothing and returns `ErrOriginalDecisionUnavailable` with the `original_decision_unavailable` code through the existing retry-failure path. Test K39 (c) covers it.

The table below applies to continuations of another run's decision. At `b0873b3` these sites are:

| Site | Change |
|---|---|
| `internal/pipeline/retry.go:306` (input requirement for the readiness backstop) | Only `open` videos get it: use `!class.ContinuesOriginalDecision()`. |
| `internal/pipeline/retry.go:316–326` (`receivingDecisionSaved` and the dispatch switch) | `failed_after_decision` → `continueOriginalDecision`; no `receivingDecisionSaved`, no `runExclusionGate`, `detectVideos` or `routeVideos`. Update the function comment, which says the originating run's matches are never replayed. |
| `internal/pipeline/retry_readiness.go:534` (authorization-stop settlement) | Excluded from `settle` like `partly_done`. |
| `internal/pipeline/retry_readiness.go:382` (receiving metadata precondition) | Already skips every non-`open` class; no change. |
| `internal/queue/retry.go:523` (claim reset) | §13.3. |
| `internal/pipeline/retry.go`, before `continueOriginalDecision` | Normalization at dispatch (§13.3). |

The coder searches for further uses of `VideoClassPartlyDone` and `VideoClassOpen` before merging and lists any extra site in §13.10. The live-status gate before continuation (§7.2, amended 2026-11-19, not implemented) applies to this class exactly as to `partly_done`.

### 13.5 Disposition

Unchanged from §7.2 step 2 and `processRetryVideo`:

- every missing addition succeeds → `accepted` (BR-039 AC9);
- quota refusal → the guarded deferral handoff; the video is `deferred` with a pending item, and its class still holds for the next claim;
- any other failure → `FinishRetryFailureTx` and `recordRetryVideoFailureTx`; the new Errors entry has the receiving run as origin, and the decision run's entry still holds the class;
- an addition the send-safety rules refuse (a held guard, the legacy veto) is not sent, as today.

After the first recorded success the video is `partly_done`. Its original run is still the decision run, because continuation sends record the decision run's `route_decision_id`.

### 13.6 `ClaimPlaylistSend` cross-run clause (amends §7.3 and [authorization ARS-021](ars-021-authorization-state-dispatch-and-send-guard.md))

In `continuedAuthorityQuery` (`internal/state/playlist_guard.go`), replace

```sql
  AND EXISTS (SELECT 1 FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
      WHERE s.video_id = :video AND <prodSuccess> AND srd.run_id = :decisionRun)
```

with

```sql
  AND (EXISTS (SELECT 1 FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
         WHERE s.video_id = :video AND <prodSuccess> AND srd.run_id = :decisionRun)
    OR EXISTS (SELECT 1 FROM video v WHERE v.id = :video
         AND <state.FailedAfterDecisionVideo> AND <state.DecisionOfRecordRun> = :decisionRun))
```

Unchanged: the decision, snapshot-target and production checks on `rd`; "no production success under any other run"; the exact-receipt rule; C1 (validation and normalization), C2 (one authority statement, the existing authority error, no new result), C3 (no persisted change), C4 (authority before the exact-target success check, the legacy veto and the guard insert) and every C5 case. Both constants live in package `state`, so there is no new import.

**Review condition.** The send-guard owner reviews this clause before the implementation is merged and records the verdict in §13.10, as §7.4 did for the original clause.

### 13.7 What does not change

- Inspection and statistics: continuation sends appear in the receiving run's `continued_actions` and count in its route statistics (§8). The existing Designer label "Continues run N's decision" and the `original_decision_unavailable` copy apply unchanged.
- Schema and migrations: none. `retry_claim_provenance`, `RetryGroupReceipt`, the `409` answers and the queue views are unchanged.
- Final videos, partly done videos, simulations and handoffs (§3–§6) are unchanged, apart from §13.1 rule 2b.

### 13.8 Release counts (read-only, before release; report the results to the user)

Take these on a copy of the production database:

Substitute the §13.1 constants for `<FailedAfterDecisionVideo>` and `<DecisionOfRecordRun>`.

1. Videos that are `failed_after_decision` and have an active Errors entry or a `pending` or `retrying` deferred item:

   ```sql
   SELECT COUNT(*) FROM video v WHERE <FailedAfterDecisionVideo>
     AND (EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id AND e.status IN ('active','retrying'))
       OR EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id AND d.status IN ('pending','retrying')));
   ```

2. Of those, the videos whose original decision is unavailable under §13.2, by reason (unreadable snapshot or missing configuration, incomplete decision, matched route without a target). Run the §13.2 Go checks read-only against the copy. These videos will stay in Errors with `original_decision_unavailable` on retry instead of being routed again, as BR-043 AC6 requires.
3. Videos with live queue work that stay `open` although their decision of record matched: they will still be evaluated on their next claim. Report them split by whether their newest outcome is `failed` (failed before deciding, or a released writer fault in a retry run) or `deferred`:

   ```sql
   SELECT v.final_outcome, COUNT(*) FROM video v
   WHERE NOT <FailedAfterDecisionVideo> AND NOT <FinalVideo> AND NOT <PartlyDoneVideo>
     AND EXISTS (SELECT 1 FROM route_decision m WHERE m.video_id = v.id AND m.decision = 'matched'
                 AND m.run_id = <DecisionOfRecordRun>)
     AND (EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id AND e.status IN ('active','retrying'))
       OR EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id AND d.status IN ('pending','retrying')))
   GROUP BY v.final_outcome;
   ```

4. Retries in flight that the normalization (§13.3) will repair: videos in a continuing class with `processing_state IN ('not_yet_evaluated','evaluating')` and a `retrying` queue row:

   ```sql
   SELECT COUNT(*) FROM video v
   WHERE (<FailedAfterDecisionVideo> OR <PartlyDoneVideo>)
     AND v.processing_state IN ('not_yet_evaluated','evaluating')
     AND (EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id AND e.status = 'retrying')
       OR EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id AND d.status = 'retrying'));
   ```

### 13.9 Tests

Real migrated SQLite and the counting controlled provider unless marked *unit*. **"No evaluation"** means that the receiving run writes no `route_decision`, `condition_audit` or `duplicate_match` row for the video and makes no metadata request for it. Concurrency tests run under `-race`.

29. **K23 classification (unit, SQL and `ClassifyVideoTx`):**
    - decision run R matched V and an `error_entry(V, R)` exists, in each of `active`, `resolved` and `dismissed` → `failed_after_decision` (evidence a);
    - no Errors entry from R, but an `executed_action` row `failed` under one of R's decisions, written by R and, separately, by a later continuation run → `failed_after_decision` (b);
    - only a `not_attempted` row with `mutation_application_uncertain` under R's decision → `failed_after_decision` (c);
    - only a `playlist_send_guard` row under R's decision → `failed_after_decision` (d);
    - only `deferred` rows under R's decisions (reason `quota_exhausted`, and separately `authorization_pending`) → `open`;
    - only a `not_attempted` row with a NULL reason under R's decision → `open`;
    - a `failed` row or guard under an older run's decision, with R newer and without evidence → `open`;
    - an authorization Errors entry whose `run_id` is an older run R1, with R the decision run and no other evidence → `open` (pins F2: an origin reused from an older entry is not evidence for R);
    - the same plus a production success → `partly_done`; each final outcome → `final`;
    - R matched V and V was deferred for quota, with no Errors entry from R → `open`;
    - an Errors entry but no production decision (failed before evaluation) → `open`;
    - R matched V and deferred it; a later run R2 failed V before writing any decision (Errors entry from R2 only) → `open`;
    - R's decisions for V all `not_matched` or `skipped`, with an Errors entry from R → `open`;
    - a matched decision and an Errors entry only in a dry-run or backtest run → `open`;
    - the decision of record is chosen by `route_decision.id`: a run with a lower id that wrote V's newest decision is the decision run;
    - the class is unchanged by the claim reset and by moving `video.final_outcome` between `failed`, `deferred` and `not_yet_evaluated`.
30. **K24 original decision:** for the failure branch, `OriginalDecisionTx` returns the decision run and its matched decisions in `evaluation_order, id` order, with `FromFailure`. The decision run may be `completed`, `failed` or `stopped`. Each of these makes it unavailable: the predicate is false; the configuration row is missing; the snapshot is invalid; a snapshot route has no decision row for the video (a prefix); a matched route has no `playlist_insert` target. The partly done results of F4 are unchanged.
31. **K25 claim reset:** through `ClaimErrorGroupReceiptTx` and `ClaimDeferredBatchTx`, a `failed_after_decision` video becomes `processing_state='evaluated'`, `final_outcome='not_yet_evaluated'`. `open` and `partly_done` resets are unchanged, and the receipt and stored provenance have the same shape as before.
32. **K26 BR-043 AC6–AC7, both retry paths:**
    - **Seed:** run R (`completed`) matched V to route A (target "Lofi") and route B (target "Study"). Then the routes are edited so V matches nothing, and an exclusion is added that would exclude V's channel. Case (a): "Lofi" failed with a failure the send-safety rules treat as not applied, and "Study" is `not_attempted` with `prior_action_failed`. Case (b): both failed as not applied. Before the retry, assert that no `playlist_send_guard` row exists for V and that V is `failed` with an active Errors entry from R.
    - **Paths:** (i) the user's retry through `POST /api/errors/{id}/retry` on the real HTTP handler; (ii) an automatic retry: the user's retry is stopped before it sends (K28 b), and a new scheduled run claims the handed-off item.
    - **Assert, for each case and path:** no evaluation; the provider records exactly one insert each for "Lofi" and "Study"; each `executed_action` row has `run_id` = the receiving run and `route_decision_id` = R's decision for that route; V and the receiving run's outcome for V are `accepted`; V has no active queue row; the receiving run's video detail lists both actions under `continued_actions` with `decision_run_id` = R and no decision of its own; R's detail is unchanged; the receiving run's route statistics count both attempts and R's do not change.
33. **K27 one addition already succeeded:** "Lofi" succeeded in R and "Study" failed as not applied. This is the existing partly done path: only "Study" is sent, with the K26 assertions (regression).
34. **K28 the class survives later retries:**
    - (a) The user's retry sends "Lofi"; "Study" is refused for quota. V is `deferred` with a pending item. The next new scheduled run sends only "Study" under R's decision, with no evaluation; V becomes `accepted`.
    - (b) The user's retry is stopped (BR-035) after the claim and before any send. The claimed Errors entry is resolved and a `stopped_by_user` item is pending. The next new run continues under R.
    - (c) The process is killed after the claim and after a guard claim for "Lofi". On restart (startup recovery, then resume) V is still continued under R; "Lofi" is not sent again (uncertain), as in K14.
35. **K29 unreadable decision (AC6, last sentences):** separately, R's configuration row is removed; one of R's snapshot routes has no decision row for V; a matched route's action has no target. For both K26 paths: zero sends, no evaluation, V is `failed` with `original_decision_unavailable` and exactly one active Errors entry. A second user retry gives the same result.
36. **K30 send safety:** (a) R's failed "Lofi" attempt left its send guard (a provider failure other than quota). A user retry sends nothing for "Lofi" and records it `not_attempted` with `mutation_application_uncertain`; "Study" follows the existing executor order; V stays `failed` in Errors with no evaluation (the BR-039 K10 shape). (b) A version-0 R with an unresolved matched target: the legacy veto refuses and nothing is sent.
37. **K31 send clause (unit, package `state`):**
    - `DecisionRunID` = the decision run, no success, class true, exact receipt held → claimed;
    - `DecisionRunID` = an older production run that also has a matched decision for V but is not its decision of record → authority error, no guard row;
    - class false because R has no Errors entry for V → authority error;
    - a success under a third run → refused; the receiving run without the exact receipt → refused;
    - after the first target succeeds, the second target is authorized through the success branch;
    - `DecisionRunID` 0 and equal to `RunID`, and every C5 case: unchanged results.
38. **K32 open regressions:** K15 still passes; a video that failed before any decision (for example, metadata absent) is evaluated on a user retry; the K23 "deferred, then a failure before deciding" video is evaluated on retry; K1 and K2 (final videos) still pass.
39. **K33 main-loop rule 2b:** an older run R′ has its own matched decision for V and is interrupted. V later becomes `failed_after_decision` with a newer decision run R. The user dismisses V's Errors entry. R′ resumes, by Run Now and separately by startup recovery (the K19 variants): V is dropped, with no transition, outcome or provider request. A resumed R keeps V, because the decision of record is its own.

40. **K34 Stop during an in-flight send (F1):** the provider holds the "Lofi" insert open; the user stops the run after admission. Assert a `failed` row with `mutation_application_uncertain`, the guard kept, no Errors entry, and a `stopped_by_user` deferred item. Do it (i) in a normal run that just evaluated V and (ii) in a retry run continuing R. The next new run classifies V `failed_after_decision` with decision run R, evaluates nothing, sends nothing to "Lofi" (guard veto: `not_attempted`, `mutation_application_uncertain`), and V stays retained without a final outcome. Variant: make the uncertain record fail after cancellation (fault injection on that write). Only the guard remains, and the result is the same (evidence d).
41. **K35 Stop just after a failed send (F1):** "Lofi" fails with a provider error and its failed row commits; the Stop lands before the per-video failure sink. Normal and retry runs, as in K34. The next new run continues under R with no evaluation.
42. **K36 Stop before any send reaches admission:** (i) a Stop after the decision and before guard preparation; (ii) a Stop that cancels a prepared guard before admission (`not_attempted`, NULL reason). Both leave no evidence. The next new run evaluates V under its own configuration (BR-035 AC14), and a quota-only deferral of the same decision (K15) is likewise evaluated.
43. **K37 run faults (F1):**
    - (a) In a retry run continuing R, "Lofi" fails and the `prior_action_failed` write for "Study" fails, so the error is run-stopping. The sweep re-queues the claimed rows with no Errors entry. The next claim continues under R; "Study" is sent and "Lofi" is handled by its evidence (guard veto if kept).
    - (b) An admission writer fault whose release fails (guard kept): the next claim continues under R.
    - (c) An admission writer fault whose release succeeds, in a fresh run: the sweep writes an Errors entry from R; the next retry continues under R.
    - (d) The same in a retry run whose own evaluation made the decision: no evidence; the next claim evaluates V again (permitted, ADR-038 §1 table).
    - (e) A fresh run that decided V and then hit a run fault before any action: the sweep writes an Errors entry; the next retry continues.
44. **K38 claim in flight at the upgrade (F3):** seed a receiving run that owns V's claim with V at `processing_state='not_yet_evaluated'` (the old reset) and V `failed_after_decision` under R; resume the run (startup recovery and Run Now variants). The normalization moves V to `evaluated` under the exact receipt and the continuation sends under R with no evaluation, no `ErrInvalidTransition` and no new Errors entry. Variant `evaluating`. Variant: the receipt was removed by the user before the resume. Nothing is normalized or sent.

45. **K39 the receiving run's own decision (§13.4 amendment):**
    - (a) A retry run R2 claims open V, evaluates it (matching "Lofi" and "Study") and is killed after the "Lofi" guard claim; startup recovery and, separately, Run Now resume R2. V is `failed_after_decision` with decision of record R2. R2 takes the saved-decision path. It writes no route decision, condition audit or duplicate match and makes no metadata request. "Lofi" is vetoed by its guard and recorded `not_attempted` with `mutation_application_uncertain`. The executor takes the decision's actions in order and one pass returns at its first failure, so "Study", which comes after "Lofi", is recorded `not_attempted` with `prior_action_failed` and is **not** sent in that pass. Neither target is sent. V stays without a final outcome and is retained with an Errors entry, still `failed_after_decision` (BR-039 AC9). *Amended 2026-12-09: this item first said "Study" is sent once, which contradicted the executor's stop-at-first-failure rule; see §11.*
    - (b) The same receipt under an authorization stop, bound and without a binding: it settles `authorization_pending` locally with no provider request, the guard stays, the stop is stored, and peer receipts are not blocked. The five ARS-017 tests named in §13.10 cover this.
    - (c) The backstop: the own-decision branch with `receivingDecisionSaved` false (seed a receiving run with `action_authority_version = 0`, or stub `evaluationFinished`). Nothing is sent, no route decision is written, and V is retained with `original_decision_unavailable`.
    - (d) After (b), the next new run claims V's deferred item. V's decision of record is now another run, so it continues under R2 through the cross-run path, with no evaluation.

**Done for implementation** when K23–K39 pass, the §13.8 counts have been taken and reported, the send-guard owner has reviewed §13.6, §13.10 records the result, and the coder has updated BR-043's *Implementation status* note. That note must say that an automatic retry reaches a failed video through a deferred item; the automatic claim does not claim Errors rows (`internal/queue/retry.go:488–492`).

### 13.10 Implementation record

**Implemented 2026-12-09 in `1f11887`** (branch `fix/retry-original-decision`, from `b0873b3`). No schema, migration, receipt, `ClaimResult` or API change.

**Code, as specified:**

- `internal/state/final_outcome.go`: `DecisionOfRecordRun` (aliases `dor_d`, `dor_r`), unexported `decisionFailureEvidence`, `FailedAfterDecisionVideo`, `VideoClassFailedAfterDecision`, `VideoClass.ContinuesOriginalDecision()`; `ClassifyVideoTx` precedence final → partly done → failed after decision → open; `RoutableByRun` rule 2b; `OriginalDecisionTx` failure branch with `OriginalDecision.FromFailure`.
- `internal/state/playlist_guard.go`: the §13.6 branch, isolated in one constant `continuedDecisionClause` that `continuedAuthorityQuery` uses in place of the old success-only condition.
- `internal/queue/retry.go` (`claimRetryGroupTx`): the continuing reset for every class with `ContinuesOriginalDecision()`.
- `internal/pipeline/retry.go`: `processRetryVideo` normalizes (§13.3, `normalizeContinuation`: one `WithRetryTx` that first runs `ValidateRetryReceiptTx`; a refusal goes through the existing `retryAdmissionRefusal` handling with nothing written; info log `continuation state normalized`), then dispatches every continuation of another run's decision to `continueOriginalDecision` with no input requirement, no `receivingDecisionSaved` and no exclusion gate, detection or routing (see *Deviation* below for a decision of record that is the receiving run itself). `originalDecision` runs the completeness check (`decisionComplete`) only when `FromFailure`. The function comment no longer says the originating run's matches are never replayed.
- `internal/pipeline/retry_readiness.go`: continuations of another run's decision are excluded from the authorization-stop settlement (`:534`) and from the receiving metadata precondition (`:382`), through one helper, `continuesAnotherRunsDecision`.

**Deviation from §13.4 — confirmed by the architect 2026-12-09; §13.4 amended to match, with a required fail-closed backstop and test K39.** A `failed_after_decision` video whose decision of record is the **receiving run itself** is not dispatched as a continuation. It takes the receiving run's saved-decision path (ARS-017 §6.2: `receivingDecisionSaved`, then `executeVideoActions`), and the two readiness sites above treat it like an open receipt with a saved decision. Partly done videos and continuations of another run are handled exactly as §13.4 says. *Why:* that video is a run's own saved decision whose send was interrupted (for example, a guard held after the process died). Evidence (d) now classifies it `failed_after_decision` with the receiving run as decision of record. Under §13.4 as written, it left the authorization-stop settlement and the metadata precondition and went to `continueOriginalDecision`, where the executor's guard veto ended the run. That broke five accepted ARS-017 tests, which passed at `2af597c`: `TestReceivingBoundPureGuardVetoDoesNotRaiseTheIntegrityStop`, `TestReceivingNoBindingGuardedReceiptDoesNotBlockItsPeers`, `TestReceivingNoBindingOnlyGuardedReceiptStillStoresTheStop`, `TestReceivingNoBindingLeavesAnUnresolvedGuardAlone` (`internal/pipeline`) and `TestStartupRecoveryGuardedReceiptDoesNotBlockItsPeerFromAuthorizationSettlement` (`cmd/server`, `-tags integration`). With the narrower rule they pass. The saved-decision path writes no new decision when the run's decision is saved, so BR-043 AC6–AC7 hold: nothing is evaluated under another configuration. *Residual difference:* if such a run's own decision were incomplete (a prefix), the run would resume its own evaluation under its own snapshot, where §13.2 would have failed closed. That needs a storage failure during routing and later failure evidence in the same run.

**Change beyond the section (critic advisory, 2026-12-09).** When the decision of record is the receiving run itself (a retry run whose own decision failed and that is resumed), `continueOriginalDecision` passes no matches to `executeDecision`, which loads the run's own matched decisions in its `decisionRunID == runID` branch. Before, the list held every match twice and only `loadActions`'s per-route map removed the duplicates. Partly done videos take the same path; their behavior is unchanged (K9–K15, D1 pass).

**Call sites (§13.4 search, at the implementation commit).** Every use of `VideoClassPartlyDone`, `VideoClassOpen` and `ClassifyVideoTx` outside tests:

| Site | Disposition |
|---|---|
| `internal/pipeline/retry.go` (input requirement, dispatch switch) | Changed: continuations of another run's decision (`continuesAnotherRunsDecision`) skip the input requirement and `receivingDecisionSaved` and go to `continueOriginalDecision`; everything else, including a run's own `failed_after_decision` video, keeps the open path (*Deviation*). |
| `internal/pipeline/retry_readiness.go:382` (receiving metadata precondition) | Changed (*Deviation*): skips final videos and continuations of another run's decision; §13.4 expected no change. |
| `internal/pipeline/retry_readiness.go:534` (authorization-stop settlement) | Changed: continuations of another run's decision are excluded. |
| `internal/queue/retry.go:523` (claim reset) | Changed (§13.3). |
| `internal/queue/retry.go:370`, `:421`; `internal/pipeline/authority.go:288`; `internal/pipeline/pipeline.go:950` | Unchanged: they test only `VideoClassFinal`. |
| `internal/pipeline/routable_filter.go` (main-loop filter) | No edit: it embeds `state.RoutableByRun`, so rule 2b applies there. |

No other site was found. Existing tests changed by the new class: `TestClassifyVideoTx` (a production `failed` attempt with no success is now `failed_after_decision`, evidence b), `TestErrorOnlyRetryAuthorizationPendingHandoff` (its fixture's source is a matched decision with an Errors entry from the same run, so the claim now leaves it `evaluated`; the test asserts that instead of driving `not_yet_evaluated → evaluated` itself), and the outcome-site inventory (`internal/state/outcome_inventory_test.go`) lists the normalization statement as not applicable.

**Tests.** Real migrated SQLite; the pipeline tests use the real pipeline, executor and send guard with `contEnv`'s counting local provider (`-tags integration`).

| Test | Implemented by | Notes |
|---|---|---|
| K23 | `TestK23_FailedAfterDecisionClassification`, `TestRoutableByRunRule2b` (`internal/state/failed_after_decision_test.go`) | All listed cases. |
| K24 | `TestK24_OriginalDecisionFromFailure` (state); unavailable cases through the pipeline in K29 | A decision run that is `completed`, `failed` or `stopped`; order by `evaluation_order, id`; `FromFailure`; predicate false → unavailable; partly done keeps `FromFailure=false`. An invalid snapshot is not tested separately for this class (the shared `decisionAuthority` path is covered by K13). |
| K25 | `TestK25_ClaimResetForFailedAfterDecision` (`internal/queue`) | Errors claim, deferred claim and batch claim × failed after decision, partly done, open. |
| K26 | `TestK26_RetryCompletesOriginalDecision` (`internal/pipeline/failed_after_decision_integration_test.go`) | Cases (a) and (b) × both paths, with every listed assertion. **Deviations:** path (i) calls `Pipeline.RetryQueueEntry`, the method behind `POST /api/errors/{id}/retry`, not the HTTP handler. Path (ii) reaches the automatic claim through the quota deferral of the user's continuation (the first send refused for quota, so the video has no success and keeps the class), not through a stopped retry (K28 b, not written). The product keeps the send guard for every non-quota provider failure, so the "not applied" seeds release R's guard and clear the uncertain reason after R ran; the precondition (no guard, an active Errors entry from R) is asserted. |
| K27 | Existing `TestContinuationSendsOnlyMissingTargetK9`, `TestContinuationStillPartlyDoneK10`, `TestContinuationAfterTakeoverD1` | Regression only. |
| K28 | (a) `TestK28a_QuotaAfterFirstSendThenNextRunCompletes`; (b) `TestK28b_StoppedUserRetryHandsOverAndNextRunContinues`; (c) `TestK28c_KilledAfterGuardClaimContinuesUnderR` (`internal/pipeline/failed_after_decision_stop_integration_test.go`) | (b): the Stop is requested from the executor's `beforePlaylistClaim` test seam, after the claim and before any guard exists; the Errors entry is resolved, a `stopped_by_user` item is pending, and the next new run continues under R and completes. (c): a real guard claim under R's decision by the receiving run, then the run is interrupted; startup recovery continues under R, does not resend "Lofi" (`not_attempted`, `mutation_application_uncertain`), evaluates nothing. |
| K29 | `TestK29_UnreadableOriginalDecision` | Configuration row removed; a prefix (a third, not matched snapshot route without its decision row); a matched route without a target. User retry twice. The automatic path is not run separately. |
| K30 | `TestK30_SendSafety` | (a) the product shape (R's 404 keeps the guard); (b) version-0 R. |
| K31 | `TestK31_ContinuedSendClauseForFailedAfterDecision` (`internal/state`) | All listed cases; `DecisionRunID` 0, equal to `RunID`, and C5 are the unchanged K12 tests in `playlist_guard_test.go`. |
| K32 | `TestK32_OpenVideosAreEvaluatedOnUserRetry` (`internal/pipeline/failed_after_decision_open_resume_integration_test.go`); existing K15, K1, K2 | Two cases through the user's retry, where a SQLite trigger fails every route-decision write so the run fails V before deciding: (1) V failed before any production decision; (2) R deferred V for quota, then R2 failed it before deciding (Errors entry from R2 only). Both stay `open`, and the next retry evaluates V under the receiving run, continues nothing and completes. Mutants: failure evidence ignored (every matched decision of record continued) fails case 2; open videos dispatched as continuations fails both. |
| K33 | `TestK33_MainLoopFilterDropsFailedAfterDecisionOfAnotherRun` (filter level); `TestK33_ResumedOlderRunDropsFailedAfterDecisionVideo` (Run Now resume and startup recovery) | R′ matches V and is interrupted after deciding and before acting. V reaches R2 through a `requeued_by_user` item; this row is **seeded**, because the BR-037 re-queue that writes it needs R′ ended, which would make R′ unresumable. R2 is the user's retry: it evaluates V, "Lofi" fails, and V is `failed_after_decision` under R2. The user dismisses the Errors entry. On resume, R′ completes and writes nothing for V (the video's rows are unchanged), with no provider request. *A resumed R keeps V* is checked only at the filter level, because R2 completes and cannot be resumed. Mutant: rule 2b removed fails both resume variants and the filter test. (In an earlier draft, where R′ also deferred V, the mutant survived: the filter's own-deferral clause dropped V anyway.) |
| K34 | (i) `TestK34i_StopDuringInFlightSendInNormalRun` (both variants); (ii) `TestK34_StopDuringInFlightContinuationSend` | (i): a scheduled run that just evaluated V, the provider holds the "Lofi" POST, `StopRun` after admission. Variant: a SQLite trigger makes the uncertain `failed` record fail, so only the guard remains (evidence d). In both, the next new run continues under R: no evaluation, "Lofi" vetoed. |
| K35 | `TestK35_StopJustAfterFailedSend` (normal run; retry run continuing R) | The Stop is requested from the `afterFailedAction` seam, after "Lofi"'s failed row committed and before the failure tail and sink. No sink and no `prior_action_failed` row from the stopped run; the next new run continues under R with no evaluation. |
| K36 | `TestK36_StopBeforeAdmissionLeavesVideoOpen` | (i) Stop from `beforePlaylistClaim`; (ii) Stop from `beforeAdmissionWriter`, which cancels the prepared guard before admission (`not_attempted`, NULL reason). Neither leaves evidence; V stays `open` and the next new run evaluates it and completes. The quota-only case is K15. |
| K37 | (a) `TestK37a_RunStoppingFaultInContinuation`; (b) `TestK37b_WriterFaultGuardKeptContinues`; (c) `TestK37c_WriterFaultReleasedInFreshRunContinues`; (d) `TestK37d_WriterFaultReleasedInRetryRunEvaluates`; (e) `TestK37e_RunFaultBeforeAnyActionContinues` | (b)–(d) hold the SQLite writer at final admission through the existing seams (`beforeAdmissionWriter`, `onAdmissionWriterUnavailable`) with a 200 ms admission bound: (b) holds it past the release transaction's 5 s bound, so the guard is kept under R's decision; (c), (d) release it first. (e) a trigger fails the guard insert, so no action is attempted; the run's sink writes the Errors entry from R. |
| K38 | `TestK38_ClaimInFlightAtUpgrade`; `TestK38_RunNowResumeNormalizesAndContinues` | Startup recovery (`not_yet_evaluated`, `evaluating`, receipt removed) and Run Now resume (a Run Now run that claimed V's deferred item, left at `not_yet_evaluated`, interrupted at its time limit). |
| K39 | (a) `TestK39a_OwnDecisionResumeTakesSavedDecisionPath` (startup and Run Now); (b) the five ARS-017 tests named in *Deviation*; (c) `TestK39c_OwnDecisionNotSavedFailsClosed`; (d) `TestK39d_NextRunContinuesAfterOwnReceiptSettled` | (a) R2 claims open V, evaluates it, makes a real "Lofi" guard claim and is interrupted. On resume: no route decision, condition audit, duplicate match or metadata request; "Lofi" `not_attempted`, `mutation_application_uncertain` under R2's own decision. **Conforms to item 45 (a) as amended 2026-12-09:** "Study" is not sent in that pass. The executor takes "Lofi" first and one pass returns at its first failure, so "Study" is recorded `not_attempted`, `prior_action_failed`. Neither target is sent. (c) startup recovery and Run Now both refuse a run at `action_authority_version = 0` before dispatch ("failed check authority"), so the test calls `processRetryVideo` directly on the running R2 with its exact receipt. (d) R2 with a stored authorization stop, resumed bound: no request, the guard stays, V is queued again; the next new run continues under R2 through the cross-run path with no evaluation. |

**Mutants killed (second pass, `139f558`):** the backstop removed fails K39 (c); the own decision dispatched as a continuation fails K39 (c) and the five ARS-017 tests; the decision of record taken as the oldest decision fails K39 (a), (c), (d); evidence (d) dropped fails K34 (i) and K39 (a), (c), (d); evidence (a) dropped fails K37 (c), (e); a `not_attempted` row with a NULL reason counted as evidence fails K36 and K37 (d). Evidence (b) dropped survives these integration tests, because every case also has (a) or (d); K23's unit case "(b) failed action written by R" kills it.

**Mutants killed (first pass):** the class not continued (`ContinuesOriginalDecision` = partly done only) fails K26, K28a, K29, K30, K34, K37a and K38; normalization disabled fails K38; the completeness check disabled fails K29's prefix case; the send clause without the decision-of-record condition fails K31.

**Send-guard review (§13.6).** A critic rechecked the design at `2af597c` on 2026-12-09 and found it SOUND with no contract change. It approved §13.6 as written at `2af597c`, **on the condition that K31 and K34–K37 pass against real migrated SQLite with the counting controlled provider.** At `1f11887`, K31, K34 (ii) and K37 (a) passed in that setup; K34 (i), K35, K36 and K37 (b)–(e) were not written. **At `139f558` the condition is met:** K31 (`internal/state`) and every part of K34–K37 above pass against real migrated SQLite with contEnv's counting local provider.

**Release counts (§13.8): not taken; the tool exists (`139f558`).** No copy of the production database is in the repository or its documented tooling. `cmd/retrycounts` prints counts 1–4 together: `go run ./cmd/retrycounts --db=/path/to/copy/yuhaul.db` (add `--immutable` only for a checkpointed copy without a `-wal` file). It opens the file with `mode=ro` and `query_only(1)`, so the database contents never change. Without `--immutable`, SQLite's normal WAL read-only open creates `yuhaul.db-shm` and an empty `yuhaul.db-wal` beside the copy if they are missing; these are coordination files, not database content. With `--immutable`, no file is created. Count 2 runs the same §13.2 checks the retry runs (`originalDecisionChecked` in `internal/pipeline/retry.go`, through `pipeline.CountRetryRelease`) and splits the unavailable videos by reason: `not_identified`, `configuration`, `incomplete_decision`, `matched_route_no_target`. `cmd/retrycounts/main_test.go` checks the exact output on a seeded migrated copy, compares the full directory listing before and after (with `--immutable` nothing is new; without it only `-shm` and an empty `-wal` may appear, and `yuhaul.db` is byte-identical), and checks that a write through the same DSN fails. Owner of the counts: the user.

**Fail-closed backstop (§13.4 amendment), `139f558`.** In `processRetryVideo`, a `failed_after_decision` video on the own-decision branch whose `receivingDecisionSaved` is false sends nothing and evaluates nothing. It returns `ErrOriginalDecisionUnavailable` with the `original_decision_unavailable` code through the existing retry-failure path (K39 c).

**Test seams added (`139f558`).** Two unexported `Executor` fields, in the style of the existing `beforeAdmissionWriter`: `beforePlaylistClaim` (before an action's guard is prepared) and `afterFailedAction` (after an action returned an error, before the failure tail and sink). Both are nil in production.

**Advisory applied after independent review (`a0d4879`).** `processRetryVideo` now normalizes (§13.3) only a continuation of another run's decision. Before, normalization ran for every continuing class before the own-decision check. So an own-decision `failed_after_decision` video left at `not_yet_evaluated` or `evaluating` was moved to `evaluated` and took the saved-decision path, bypassing the §13.4 backstop. `TestOwnDecisionLeftUnevaluatedIsNotNormalized` (both states, seeded as the pre-§13 claim reset leaves them) shows that it now fails closed: nothing is sent or evaluated, and the video is retained with `original_decision_unavailable`. Restoring the old order fails both subtests.

**Done for implementation (§13.9):** every K23–K39 test is implemented and passes (`3e2d312` closed K32 and K33). The send-guard owner's review of §13.6 is closed: the critic approved it conditionally, the condition is met, and the independent reviewer reran K31 and K34–K37 under `-race`. **The only open item is the §13.8 release counts on a production copy, owned by the user** (`cmd/retrycounts`).
