---
type: specification
title: ARS-013 — Run Initiation Schema and API — Run Now Resume and Published-Date Range
description: Exact migration 024, pipeline interfaces, HTTP contracts, failure responses and conformance tests for resuming a time-limit-interrupted Run Now run and for filtering Backtest/Replay by YouTube published date.
tags: [architecture, specification, runs, manual, recovery, backtest, replay, date-range, migration, api]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted — exact implementation contract. Deviations from the text below are listed in [§10](#10-implementation-record-and-deviations). It realizes [ADR-022](../decisions/adr-022-run-now-resumes-time-limit-interrupted-manual-run.md) and [ADR-023](../decisions/adr-023-backtest-replay-published-date-range.md). **Amended 2026-12-11 by [ADR-045](../decisions/adr-045-admission-waits-briefly-for-an-ended-haul.md) (implemented 2026-12-11, see §10; revised the same day after critic review: the ended mark fires at the terminal commit through a `state` commit observer, plus the control lifecycle invariant, `executing`/`EndableRuns` effects and test changes):** §2.2 step 2 and the new §2.2.1 (production gate and the ending wait), the §4 invariant 2 note, tests A12–A21 and the end-to-end load runs in §8.3, and a §9 finding.

## What the two sides agree on

**Run Now.** The browser sends `POST /api/runs` with no body, as it does today. The server either resumes the oldest Run Now run stopped by its time limit, starts a new run, or refuses with a reason. The response says which of the three happened. Example: run 30 stopped at its time limit, so the press returns `202 {"run_id":30,"status":"running","admission":"resumed"}`. If run 30's snapshot is missing, the press instead returns `409 {"code":"resume_unavailable","run_id":30,"reason":"snapshot_unavailable",…}`; no run is started and run 30 is unchanged.

**Date range.** The Backtest view sends `published_from`/`published_to` as `"YYYY-MM-DD"` or `null`, or omits them, on both `POST /api/backtest` and `POST /api/runs/replay`. The server rejects a bad range with `400` before anything exists. Every run read returns the saved range. Example: `{"published_from":"2026-11-02","published_to":"2026-11-01"}` returns `400 {"code":"invalid_date_range","error":"invalid date range: the start day must not be after the end day"}`, and the run list is unchanged.

## Derived from

- [BR-017 AC7–12](../../requirements/requirements/br-017-manual-run-initiation.md) and [BR-027 AC8–13](../../requirements/requirements/br-027-historical-backtesting.md), both accepted 2026-11-10.
- ADR-022 and ADR-023 (run initiation); authorization [ADR-034](../decisions/adr-034-startup-recovery-for-guarded-production-runs.md)/[ADR-036](../decisions/adr-036-asynchronous-startup-resume-and-shutdown-interruption.md) for startup classification and the producer gate; [run-diagnostics ARD-010](../design/ard-010-durable-run-diagnostics-and-input-visibility.md) for the write-once selected count; [decision-evidence ARS-007](ars-007-current-local-run-video-metadata.md) for the local-metadata release rule.

## Satisfies

See the Satisfies tables in ADR-022 (BR-017 AC5–12, BR-033) and ADR-023 (BR-027 AC4, AC7–13, BR-015 AC7). This specification adds no behavior beyond them.

## Scope

In scope: migration 024; the `state` and `pipeline` interfaces named below; `POST /api/runs`, `POST /api/backtest`, `POST /api/runs/replay`, `GET /api/runs` and `GET /api/runs/{id}`; the SPA request/response handling these contracts require. Out of scope: copy and layout (Designer), the scheduler path, queue retry semantics, dry-run, startup recovery behavior, and the time-limit duration.

## 1. Schema — migration `024_run_initiation_and_published_range.up.sql`

Forward-only, like 019–023. Existing rows get `NULL` in every new column and are not backfilled.

```sql
ALTER TABLE run ADD COLUMN initiated_by TEXT;      -- 'run_now' | 'schedule' | 'queue_retry' | NULL
ALTER TABLE run ADD COLUMN interrupt_cause TEXT;   -- 'time_limit' | 'shutdown' | NULL
ALTER TABLE run ADD COLUMN published_from TEXT;    -- 'YYYY-MM-DD' | NULL
ALTER TABLE run ADD COLUMN published_to TEXT;      -- 'YYYY-MM-DD' | NULL
```

Triggers, following the repository's trigger-guard pattern (migrations 021/022). Each `RAISE(ABORT, …)` message is fixed text.

| Trigger | Fires | Rejects when |
|---|---|---|
| `run_initiated_by_insert` | `BEFORE INSERT ON run` | `NEW.initiated_by IS NOT NULL AND NOT ((NEW.initiated_by IN ('run_now','queue_retry') AND NEW.run_type = 'manual') OR (NEW.initiated_by = 'schedule' AND NEW.run_type = 'scheduled'))` |
| `run_initiated_by_immutable` | `BEFORE UPDATE OF initiated_by ON run` | `OLD.initiated_by IS NOT NEW.initiated_by` |
| `run_interrupt_cause_check` | `BEFORE INSERT ON run` and `BEFORE UPDATE OF interrupt_cause ON run` (two triggers) | `NEW.interrupt_cause IS NOT NULL AND (NEW.interrupt_cause NOT IN ('time_limit','shutdown') OR NEW.status <> 'interrupted')` |
| `run_published_range_insert` | `BEFORE INSERT ON run` | either bound is non-NULL and any of: `NEW.run_type NOT IN ('backtest','replay')`; a non-NULL bound fails `typeof(x)='text' AND length(x)=10 AND x GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND IFNULL(date(x) = x, 0)`; both non-NULL and `NEW.published_from > NEW.published_to` |
| `run_published_range_immutable` | `BEFORE UPDATE OF published_from, published_to ON run` | `OLD.published_from IS NOT NEW.published_from OR OLD.published_to IS NOT NEW.published_to` |

`date(x) = x` is a secondary guard. The Go parser (§3.1) is authoritative for calendar validity. SQLite's `date()` rejects `2026-02-30` (verified at implementation; the trigger aborts). The migration test records that behavior, and the application still never depends on it. Note that `run_interrupt_cause_check` fires only when `interrupt_cause` is written. A later status change (for example `FailRun` on an interrupted row) may leave a stale cause on a non-interrupted row; it is harmless because eligibility also requires `status='interrupted'` (§2.2).

### 1.1 `state.Run` fields

```go
InitiatedBy    *string `json:"-"`                // internal; closed values above
InterruptCause *string `json:"-"`                // internal; closed values above
PublishedFrom  *string `json:"-"`                // projected through PublishedRange below
PublishedTo    *string `json:"-"`
```

`createRunWithGuard`'s `INSERT` writes all four columns. `ListRuns`, `GetRun` and `scanRun` read them. `MarshalJSON` adds `published_range` (§4.4). `initiated_by` and `interrupt_cause` are not part of the public JSON.

### 1.2 Writers

| Writer | Change |
|---|---|
| `StartRun(ctx, manual)` and the new-run branch of `AdmitRunNow` | `initiated_by='run_now'` |
| `StartRun(ctx, scheduled)` | `initiated_by='schedule'` |
| `RetryQueueEntry` | `initiated_by='queue_retry'` |
| `Replay`, `Backtest`, `DryRun` | `initiated_by=NULL`; Replay/Backtest write the validated range |
| New `Store.InterruptRunWithCause(ctx, id, reason string, cause string)` | `UPDATE run SET status='interrupted', interrupt_reason=?, interrupt_cause=? WHERE id=?`, with `diag.GuardErrorText` on the reason, exactly like `InterruptRun` |
| `Store.InterruptRun` (existing) | Also sets `interrupt_cause = NULL` |
| `Store.ResumeRun` (existing) | Also sets `interrupt_cause = NULL` |
| Startup reclassification `UPDATE` (`startup_recovery.go:148`) | Also sets `interrupt_cause = NULL`; otherwise unchanged |
| `failRun` ended-context branch (`pipeline.go:531–537`) | Computes `cause := interruptCauseFor(ctx)` and calls `InterruptRunWithCause` when the cause is non-empty, otherwise `InterruptRun`. `interruptCauseFor` returns `"time_limit"` iff `errors.Is(context.Cause(ctx), ErrRunTimeLimit)`, `"shutdown"` iff `errors.Is(ctx.Err(), context.Canceled)`, else `""`. Both writes use `runFinalizationContext`, as `interruptAuthorityRun` does today. |

No other path writes `interrupt_cause`.

## 2. Pipeline interfaces

### 2.1 Sentinels and errors (package `pipeline`)

```go
var ErrRunTimeLimit = errors.New("run execution time limit reached")   // context cause only; never stored as text
var ErrProductionRunActive = errors.New("a production run is already active")
var ErrInvalidDateRange = errors.New("invalid date range")

type ResumeUnavailableError struct {
    RunID  int64
    Reason string // closed: snapshot_unavailable | snapshot_unreadable | snapshot_inadmissible |
                  //         checkpoint_unrecognized | terminal_timestamp_contradiction | recheck_at_write
}
func (e *ResumeUnavailableError) Error() string // fixed: "run %d cannot be resumed: %s"
```

### 2.2 Run Now admission

```go
type RunNowAdmission struct { /* unexported: runID, resumed bool, held lock, pipeline */ }
func (a *RunNowAdmission) RunID() int64
func (a *RunNowAdmission) Resumed() bool
func (a *RunNowAdmission) Execute(ctx context.Context) // runs executeHeld, then releases the lock exactly once
func (a *RunNowAdmission) Release()                    // releases without executing; no-op after Execute/Release

func (p *Pipeline) AdmitRunNow(ctx context.Context) (*RunNowAdmission, error)
```

`AdmitRunNow` algorithm, in order. **Amended by [ARS-014](ars-014-discard-unusable-time-limit-run.md) §2.3:** after step 1, take `initiationMu` with a blocking `Lock()` and release it before returning, so a press made during a discard waits for that discard instead of failing; the candidate `SELECT` in step 3 is extracted into `selectRunNowCandidateTx`, which the discard also uses.

1. `refuseWhileRecovering()` → `ErrStartupRecoveryActive`.
2. `if !p.productionMu.TryLock() { return nil, ErrProductionRunActive }`. *(Superseded 2026-12-11 by ADR-045: see the amendment after step 5 and §2.2.1.)*
3. Begin one SQLite transaction (`queue.Store.WithRetryTx` or equivalent single writer transaction). Read the candidate:

   ```sql
   SELECT r.id, r.completed_at, r.current_phase, r.config_version_id, c.snapshot
   FROM run r LEFT JOIN config_version c ON c.id = r.config_version_id
   WHERE r.run_type = 'manual' AND r.initiated_by = 'run_now'
     AND r.status = 'interrupted' AND r.interrupt_cause = 'time_limit'
     AND r.mutation_safety_version = 1 AND r.action_authority_version = 1
   ORDER BY r.started_at ASC, r.id ASC
   LIMIT 1
   ```

4. **Candidate found:** validate it with `validateResumableRow(completedAt, phase, configVersionID, snapshot) (reason string)`. This function is extracted from `classifyStartupRuns` and used by both. Mapping, checked in this order:
   - `completed_at` not NULL → `terminal_timestamp_contradiction`;
   - `config_version_id` NULL or snapshot NULL → `snapshot_unavailable`;
   - snapshot is not a JSON object, or fails to decode → `snapshot_unreadable`;
   - `validateSnapshotRoutes` fails → `snapshot_inadmissible`;
   - `current_phase` is non-NULL and not one of `discovery`, `exclusion`, `duplicate_detection`, `routing`, `action_execution` → `checkpoint_unrecognized`. A NULL phase is a recognized "not yet started" checkpoint, as at startup.

   Startup maps these to its existing check names (`terminal_timestamp_contradiction`, `authority`, `snapshot_readable`, `snapshot_admissible`, `checkpoint`), so its observable behavior is unchanged.

   On a non-empty reason: roll back, unlock, and return `&ResumeUnavailableError{id, reason}`. Otherwise run `UPDATE run SET status='running', interrupt_reason=NULL, interrupt_cause=NULL WHERE id=? AND status='interrupted' AND interrupt_cause='time_limit' AND initiated_by='run_now' AND completed_at IS NULL`. If `RowsAffected != 1`: roll back, unlock, and return reason `recheck_at_write`. Commit. A commit error unlocks and is returned as an ordinary error (HTTP 500). Return `{runID, resumed:true}`.

5. **No candidate:** commit or roll back the read-only transaction. Then run the existing `StartRun` body (`prepareProductionRun(manual)`, `CreateGuardedMutationRunTx` with `initiated_by='run_now'`, deferred-group claims) **without** taking `productionMu` again. Broadcast `EventRunStarted` as today. Return `{runID, resumed:false}`. On error, unlock and return the error.

`executeHeld(ctx, runID, resumeAdmitted bool)` is the current `Execute` body without `productionMu.Lock/Unlock`. `Execute(ctx, id)` becomes `Lock(); defer Unlock(); executeHeld(ctx, id, false)`. In `executeHeld`, `isResume := run.Status == interrupted || resumeAdmitted`. The `ResumeRun` call runs only when the status is `interrupted`. When `isResume` is true, `startPhase` comes from `current_phase` (NULL → `discovery`). No other change to `Execute`.

`StartRun` keeps its signature and blocking behavior for the scheduler. The server no longer calls it for Run Now.

**Amended 2026-12-11 by [ADR-045](../decisions/adr-045-admission-waits-briefly-for-an-ended-haul.md) (implemented 2026-12-11; see §10):** step 2's `TryLock` refusal becomes `p.acquireForAdmission(ctx, "run_now")` (§2.2.1). The press is still refused at once while a haul is working. When the gate's holder is a production run whose terminal state is already committed, the press waits for the gate instead of refusing ([BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23). On success, before returning the admission, `AdmitRunNow` calls `gate.SetHolderRun(admittedRunID)`. *Previous step 2, kept for history: “`if !p.productionMu.TryLock() { return nil, ErrProductionRunActive }`.”* `productionMu` is replaced by the gate in §2.2.1 throughout this specification.

### 2.2.1 Production gate and the ending wait (added 2026-12-11, ADR-045)

**What the two sides agree on.** An admission (Run Now, Discard, Mark as ended, Requeue) and the run that holds production execution agree on one fact: whether that run's terminal state is already committed. The holder publishes the fact at its terminal commit, the moment the terminal row is visible, before any further read or write. The admission reads it together with the gate's state:

- **Holder ended:** the admission waits for the gate's release, or until its own context ends. It is never refused on account of the ended run (BR-017 AC23); a wait longer than 2 s is logged.
- **Anything else:** the admission refuses as before.

Example: run 52's terminal `UPDATE` commits `completed`, and run 52 is still reading the row back. A press reads `held=true, holderRun=52, holderEnded=true`. It waits about 200 µs for the release and starts run 53. A press during run 52's routing reads `holderEnded=false` and gets `ErrProductionRunActive` at once.

**Gate (package `pipeline`, unexported; replaces `productionMu sync.Mutex`):**

```go
type productionGate struct {
    mu          sync.Mutex    // leaf lock: never held while taking another lock
    held        bool
    holderRun   int64         // 0: the holder has no registered production run (yet)
    holderEnded bool          // the holder run's terminal state is committed
    released    chan struct{} // made on each acquisition; closed by Unlock
}
func (g *productionGate) Lock(holderRun int64)        // blocks until acquired (scheduler Execute, StartRun, RetryQueueEntry)
func (g *productionGate) TryLock(holderRun int64) bool
func (g *productionGate) SetHolderRun(runID int64)   // caller holds the gate; sets holderRun, clears holderEnded
func (g *productionGate) MarkEnded(runID int64)      // sets holderEnded only if held && holderRun == runID
func (g *productionGate) Unlock()                     // panics if not held; clears holder fields; closes released
func (g *productionGate) state() (held bool, holderRun int64, holderEnded bool, released <-chan struct{})
```

- Acquisition sets `held`, `holderRun` (the argument), `holderEnded=false` and a fresh `released`, all in one critical section.
- `Lock` loops: if the gate is free it acquires; otherwise it waits on the current `released`.
- `state` returns the four values from one critical section. A waiter that then waits on `released` cannot miss the release: that channel belongs to the acquisition it observed, and it is closed whether that holder releases before or after the wait begins.
- Lock order is unchanged: the initiation section (formerly `initiationMu`; see below), then the gate, then `runsMu`, then `runControl.mu`. `gate.mu` is a leaf lock.

**Holder run by entry point:**

| Entry point | Holder run |
|---|---|
| `Execute(ctx, runID)` | `Lock(runID)` |
| `AdmitRunNow` | `acquireForAdmission` (0), then `SetHolderRun(admitted)` before returning the admission. `RunNowAdmission.Execute` and `Release` call `Unlock`. |
| `RetryQueueEntry` | `Lock(0)`, then `SetHolderRun(run.ID)` right after the creating transaction commits |
| `StartRun` | `Lock(0)` |
| `DiscardRun`, `EndLegacyRun`, `RequeueStranded` | `acquireForAdmission` (0) |

**Ended mark (revised 2026-12-11 after critic review; set at the terminal commit).** `func (p *Pipeline) markRunEnded(runID int64)`:

- closes `runControl.ended`, a channel made in `registerRun`, if the run is registered. The close goes through a `sync.Once` on the control (`endOnce`), so calling `markRunEnded` twice for the same run is a no-op, not a panic. `gate.MarkEnded` is idempotent as well;
- then calls `p.gate.MarkEnded(runID)`. It never holds `runsMu` or `ctl.mu` while calling the gate. It never blocks and never touches the database. It calls the test hook `afterRunEnded` last.

The mark must be set the moment the terminal row is visible to other readers, before any further read or write by the holder. It is never set before a commit or when the `UPDATE` affected no row. Two mechanisms do this:

1. **Commit observer (package `state`):**

   ```go
   type TerminalCommitFunc func(runID int64, status RunStatus)
   func WithTerminalCommit(ctx context.Context, fn TerminalCommitFunc) context.Context
   ```

   `Store.CompleteRun`, `Store.FailRunWithScanOutcome` (and so `Store.FailRun`), `Store.InterruptRun` and `Store.InterruptRunWithCause` call the observer from `ctx` when three things hold: `ExecContext` returned no error, `RowsAffected()` returned no error, and it returned exactly 1. An error from `RowsAffected()` means **no mark**, even though the statement may have committed: the writer cannot prove it changed the row. The writer's existing error return is unchanged. The mark then comes from a later writer call that proves it, or the press is refused as for a working haul, which fails safe. They call it before returning, and before the `Machine` method continues with `GetRun` or `RecomputeRunCounters`. These are autocommit statements, so the row is committed at that point. Transactional writers (`StopRunTx`, the Discard and Mark-as-ended transactions) never call it; their callers mark after commit where needed.

   The pipeline installs `WithTerminalCommit(ctx, func(id int64, _ state.RunStatus) { p.markRunEnded(id) })` once, at the top of `executeHeld` and of `RetryQueueEntry`, before any other derivation of `ctx`. `runFinalizationContext` uses `context.WithoutCancel`, which keeps values, so every finalization write in those executions carries the observer. Simulations, startup recovery and HTTP handlers do not install it.
2. **Stop settlement:** `settleStopProtecting` calls `markRunEnded` right after its stop transaction commits, before logging and broadcasting. This covers `settleStop` and `settleRefusedRetry` with a marked stop.

Endings covered:

| Ending | Marked by |
|---|---|
| `completed` | `completeRun` → `machine.CompleteRun` → `Store.CompleteRun`, on either attempt |
| `failed` | `retainThenFail` → `machine.FailRunWithScanOutcome`, and `finalizeFailedRun` → `machine.FailRun`; both reach `Store.FailRunWithScanOutcome` |
| `interrupted` | `interruptRunWithCause` → `Store.InterruptRun` or `Store.InterruptRunWithCause` (`time_limit`, `shutdown`, no cause) |
| `stopped` | `settleStopProtecting`, explicit |

If the writer later fails, for example `GetRun` or `RecomputeRunCounters` after the commit, the mark stays set, because the row is terminal. *(Until this revision, the mark was set by the caller after `machine.CompleteRun` or `FailRunWithScanOutcome` returned. That was about 270 µs (median, 214–451 µs) after the row became visible, and closed only about 6 % of the window.)*

**Control lifecycle invariant.** A run's control is unregistered before the gate is released:

- `finishRun` runs as a defer inside `executeHeld` and `RetryQueueEntry`, before their callers' deferred `Unlock`;
- `RunNowAdmission.Release` unregisters before unlocking.

`registerRun` that finds an existing control whose `ended` is closed replaces it with a fresh control, logging WARN `run control replaced after end` with `run_id`. With the unexported test flag `strictControls` set, it panics instead; the pipeline test suites set the flag.

`func (c *runControl) hasEnded() bool` is a non-blocking read of `ended`.

**Admission helper.**

```go
const (
    endingWaitWarnAfter = 2 * time.Second  // p.endingWarnAfter overrides it in tests only
    endingWaitBound     = 30 * time.Second // p.endingBound overrides it in tests only
)
var ErrProductionEndingStalled = errors.New("the previous haul is still finishing")
func (p *Pipeline) acquireForAdmission(ctx context.Context, action string) error
```

It returns one of:

- `nil`, with the gate held (`holderRun` 0);
- `ErrProductionRunActive`, only for a holder that has not ended or has no run;
- `ErrProductionEndingStalled`, only when an ended holder has not released the gate within `endingWaitBound`;
- an error for which `errors.Is(err, ctx.Err())` holds.

It never returns `ErrProductionRunActive` because of an ended holder. In order:

1. If `TryLock(0)` succeeds, return `nil`.
2. Start two timers, `warn` for `p.endingWarnAfter` (default 2 s) and `bound` for `p.endingBound` (default 30 s), and stop both on return. Record the start time.
3. Loop:
   1. Read `held, holderRun, holderEnded, released := gate.state()`.
   2. If `!held`, try `TryLock(0)`. On success, return `nil`, logging *waited* if the admission had waited. On failure, continue the loop.
   3. If `holderRun == 0 || !holderEnded`, log *refused* and return `ErrProductionRunActive`.
   4. Otherwise `select`:
      - `<-released`: continue the loop. A new holder is judged afresh, so a working holder that won the gate means refusal.
      - `<-ctx.Done()`: log *abandoned* and return the context error.
      - `warn`: log *still waiting* once, set that channel to nil so it does not fire again, and continue the `select` with the same `released` and `ctx`. *(Until the 2026-12-11 AC23 alignment this branch returned `ErrProductionRunActive`.)*
      - `bound` *(added 2026-12-11, critic recheck)*: log *stalled* (ERROR) and return `ErrProductionEndingStalled`. The admission never took the gate, so the stalled holder keeps it alone; nothing is read, written or started.

**Why 30 s.** The legitimate worst case after a terminal commit is about 10–15 s. It is made of a 5-second finalization context per write (`runFinalizationContext`), SQLite's 5-second `busy_timeout` on the failed run's counter recompute, and the `completeRun` retry or the `interruptAuthorityRun` fallback. 30 s is about 2–3 times that. A holder still holding the gate after 30 s is a defect, and the answer says so as a server fault, not as a concurrent run.

`AdmitRunNow` calls it inside the initiation section (below), after `refuseWhileRecovering`. The refusal order of §3.1 is unchanged. HTTP mapping:

- `ErrProductionRunActive` is still `409 production_run_active`.
- `ErrProductionEndingStalled` *(added 2026-12-11)* is `503` with code `production_ending_stalled` and the message `The previous haul is still finishing. Try again in a moment.` It applies on all four endpoints. Discard and Mark as ended add `"run_id": <target>` to the body, as their other refusals do. The pipeline has already logged the ERROR, so the handler does not log again. The answer is never `409`. It satisfies BR-017 AC23 because it reports a server fault, not a concurrent-run refusal.
- A context error is handled as a client abort through the server's existing abort handling, with no ERROR log, never 409 and never 500.

**Context-aware initiation section (added 2026-12-11, critic recheck).** `initiationMu sync.Mutex` becomes `initiation chan struct{}` with capacity 1, created in `NewPipeline`:

```go
func (p *Pipeline) acquireInitiation(ctx context.Context) error // select { case p.initiation <- struct{}{}: return nil; case <-ctx.Done(): return ctx error }
func (p *Pipeline) releaseInitiation()                          // <-p.initiation; panics if not held (select with default)
```

- `AdmitRunNow`, `DiscardRun`, `EndLegacyRun` and `RequeueStranded` replace `initiationMu.Lock(); defer Unlock()` with `if err := p.acquireInitiation(ctx); err != nil { return nil, err }; defer p.releaseInitiation()`.
- An admission queued behind a waiting one therefore returns when its client disconnects, with the same client-abort handling, and never takes the section.
- Lock order is unchanged: initiation, then the gate, then `runsMu`, then `runControl.mu`. `StopRun` still takes neither.

`RequeueStranded` receives the detached 2-minute context its handler already supplies (`requeueDeadline`). The 30-second bound applies inside it, so a stalled ended holder gives Requeue the same `503 production_ending_stalled`. A context end, which can only come from waiting more than 2 minutes in the initiation section, maps to Requeue's existing not-applied response, never to `production_run_active`. For the request-bound admissions (Run Now, Discard, Mark as ended), a context end is a client abort.

**"Genuinely working", one definition:**

- `ProductionRunActive()` returns `held && !(holderRun != 0 && holderEnded)`. It is used by the scheduler's catch-up check.
- `registeredRunIDs()`, and therefore `productionRegistered` in Mark as ended (ARS-016 step 3), Requeue (ARS-017 §4 step 4) and `PreviewStranded`, skips registered controls whose `hasEnded()` is true.
- `ExecutingRuns()` (`end_legacy.go`) also reads `registeredRunIDs()`. So the `executing` field of every run read (`GET /api/runs`, `GET /api/runs/{id}`, `last_run` in `GET /api/overview`, through `run_control.go`'s `runReadView`) becomes `false` once the run's terminal row is committed. **Decided:** this is intended. `executing` means that this process is still doing work on the run the owner can act on. `canOfferStop` already requires a saved `running` status, and a terminal row with `executing: true` would contradict itself.
- `EndableRuns()` (`end_legacy.go`) goes through `productionRegistered`, so an ended production run no longer hides an endable legacy run.
- Nothing else changes: a registered run that has not ended still refuses, including the scheduled run created by `StartRun` before its `Execute` takes the gate.

**Observability.** Use `slog` with closed fields only and no error text:

| Event | Level | Message | Attributes |
|---|---|---|---|
| Admitted after waiting | INFO, or WARN if the *still waiting* line was logged | `production admission waited for an ended run` | `action`, `ended_run_id`, `waited_us` |
| Bound reached (30 s); `ErrProductionEndingStalled` | ERROR | `production admission ended-run wait exceeded its bound` | `action`, `ended_run_id`, `waited_us`, `bound_ms` |
| Wait passes the threshold (2 s), still waiting | WARN | `production admission still waiting for an ended run` | `action`, `ended_run_id`, `waited_us`, `warn_after_ms` |
| Genuine refusal | INFO | `production admission refused` | `action`, `holder_run_id` (0 when the holder has no run) |
| Context ended while waiting | INFO | `production admission abandoned` | `action`, `ended_run_id`, `waited_us` |

`action` is one of `run_now`, `discard`, `end_legacy`, `requeue`. An immediate admission (step 1) logs nothing new.

**Coder work list** (one change; sequencing is the coder's):

1. `internal/pipeline/gate.go`: `productionGate` and its unit tests (A20).
2. `pipeline.go`, `run_now.go`, `retry.go`, `discard.go`, `end_legacy.go`, `requeue.go`: replace `productionMu` in the ten functions, with the holder runs above. `RunNowAdmission.Execute` and `Release` unlock the gate.
3. `stop.go`: `runControl.ended`, `hasEnded`, `markRunEnded`, the `registerRun` replacement and `strictControls`. In `internal/state`: `TerminalCommitFunc`, `WithTerminalCommit`, and the observer call in the four autocommit terminal writers of `store.go`. In `pipeline.go` and `retry.go`, install the observer at the top of `executeHeld` and `RetryQueueEntry`. In `stop.go`, call `markRunEnded` explicitly after `settleStopProtecting`'s commit.
4. `acquireForAdmission` and its four callers. `ProductionRunActive`, and the `registeredRunIDs` filter, which also changes `ExecutingRuns` and `EndableRuns` as stated above.
5. Server: map a context error from the four admissions as a client abort, and `ErrProductionEndingStalled` as `503 production_ending_stalled` (`server.go` `handleStartRun`, `run_control.go` Discard and Mark as ended, `stranded_handlers.go` `writeRequeueRefusal`). Add the code to the server's closed code list and the SPA's error types; the copy is the designer's.
5a. `initiationMu` → the `initiation` semaphore with `acquireInitiation(ctx)`/`releaseInitiation()` in the four admissions, and migrate the 4 test references to `initiationMu` (`end_legacy_integration_test.go` 2, `requeue_confirm_integration_test.go` 2).
6. Migrate the 21 existing test references to `productionMu` to the gate API: `run_now_test.go` (6), `stop_integration_test.go` (5), `discard_integration_test.go` (4), `end_legacy_integration_test.go` (4), `requeue_confirm_integration_test.go` (2), all in `internal/pipeline`. Keep each test's meaning: a test that held `productionMu` to simulate a working holder now holds the gate with a run that has not ended.
7. Tests A12–A21 and the end-to-end load runs (§8.3). Promote the debugger's `TestDbgRunNowAfterCompletedCommit` into A21. Update §10 with the realization.

### 2.3 Date range (package `state`)

```go
type PublishedRange struct {
    From *string // canonical "YYYY-MM-DD" or nil
    To   *string
}
func ParsePublishedRange(from, to *string) (PublishedRange, *RangeError)
type RangeError struct { Field string; Kind string } // Field: "published_from"|"published_to"|""; Kind: "invalid_date"|"reversed"
func (r PublishedRange) IsSet() bool
func (r PublishedRange) Bounds() (lower, upper *time.Time) // lower = From 00:00Z; upper = To+1day 00:00Z (exclusive)
func (r PublishedRange) Contains(t time.Time) bool         // uses t.UTC(); only present bounds apply
```

`ParsePublishedRange` uses `time.Parse("2006-01-02", s)` in UTC. It then requires `parsed.Format("2006-01-02") == s`, which rejects non-canonical forms such as `2026-1-05`. It checks `From` before `To`, and the order only when both are valid.

Pipeline signatures change:

```go
Replay(ctx context.Context, configVersionID *int64, rng state.PublishedRange) (*state.Run, error)
Backtest(ctx context.Context, proposed *config.ProposalSnapshot, rng state.PublishedRange) (*state.Run, error)
```

Each re-validates `rng` first and returns an error wrapping `ErrInvalidDateRange` before calling `resolveReplayConfig`, `ingestProposalRun` or `CreateRun`. The run struct carries the range into the same `INSERT`.

### 2.4 Selection

New store read: `ListRetainedVideosWithPublishedLocal(ctx) ([]RetainedVideo, error)`, where `RetainedVideo` is a `Video` plus raw `PublishedAt`, `ExpiresAt` and `ExpiredAt` as `sql.NullString` and `IsActive sql.NullInt64`:

```sql
SELECT v.id, v.video_id, v.channel_id, v.discovered_at, v.discovered_in_run_id,
       v.processing_state, v.final_outcome, v.deferred_reason, v.error_message, v.completed_at,
       CAST(tm.published_at AS TEXT), tm.is_active, CAST(tm.expires_at AS TEXT), CAST(tm.expired_at AS TEXT)
FROM video v LEFT JOIN transient_metadata tm ON tm.video_id = v.video_id
ORDER BY v.discovered_at
```

In `executeHistorical`, replace the `ListRetainedVideos` call:

- If `!rng.IsSet()`: keep `ListRetainedVideos` exactly as today.
- Else: read the rows above; `cutoff := time.Now().UTC()`, taken once; keep a row iff `IsActive=1 AND ExpiredAt IS NULL AND decode(ExpiresAt) ok AND decoded.After(cutoff) AND decode(PublishedAt) ok AND rng.Contains(decoded)`. `decode` tries, in order: `time.RFC3339Nano`; `"2006-01-02 15:04:05.999999999 -0700 MST"`; `"2006-01-02 15:04:05.999999999 -0700 -0700"` (added at implementation, see §10); `"2006-01-02 15:04:05.999999999-07:00"`; `"2006-01-02 15:04:05"` (as UTC). A failure means "no date"; it is never an error.
- In both branches, `captureSelectedCount(ctx, runID, len(selected))` runs before evaluation. A read error calls `failHistoricalRun` before capture, as today.

No call to `p.meta`, `metadata.Manager`, any refresh or any provider client may be made by selection.

## 3. HTTP contracts

All error bodies keep the existing `{"error": "<message>"}` field and add `"code"` where shown. Add a `writeErrorCode(w, status, code, message, extra map[string]any)` helper; other handlers are unchanged.

### 3.1 `POST /api/runs` (Run Now)

The request body is ignored, as today. The handler order is: `trackRun()` → `AdmitRunNow(r.Context())` → goroutine `{ defer runWG.Done(); ctx, cancel := context.WithTimeoutCause(s.runBase, 30*time.Minute, pipeline.ErrRunTimeLimit); defer cancel(); admission.Execute(ctx) }`. On any admission error, call `runWG.Done()` before responding.

| Outcome | Status | Body |
|---|---|---|
| New run | `202` | `{"run_id": <new>, "status": "running", "admission": "started"}` |
| Resumed | `202` | `{"run_id": <resumed>, "status": "running", "admission": "resumed"}` |
| Shutting down | `503` | `{"error": "server is shutting down"}` (unchanged) |
| Startup recovery | `503` | `{"error": "<ErrStartupRecoveryActive text>"}` (unchanged) |
| Production active | `409` | `{"error": "a production run is already active", "code": "production_run_active"}` |
| Previous haul ended but still holding production after 30 s *(added 2026-12-11, ADR-045)* | `503` | `{"error": "The previous haul is still finishing. Try again in a moment.", "code": "production_ending_stalled"}` |
| Candidate unusable | `409` | `{"error": "run <id> stopped at its time limit but cannot be resumed safely; no new run was started", "code": "resume_unavailable", "run_id": <id>, "reason": "<closed reason>"}` |
| Other | `500` | `{"error": "failed to start run"}` (unchanged) |

The `admission` field is new; older clients that ignore it keep working. For a refusal, the server logs only the closed code, run ID and reason, never raw errors (run-diagnostics ARS-019).

### 3.2 `POST /api/backtest`

The body adds two optional members next to `proposed_configuration`:

```json
{ "proposed_configuration": { … }, "published_from": "2026-10-01", "published_to": null }
```

Each member may be absent, `null` or a string. Any other JSON type, or a string that fails `ParsePublishedRange`, is invalid. An empty string is invalid; the SPA omits an empty control. Validation runs right after body decode and before `req.snapshot()`, threshold and action checks.

| Outcome | Status | Body |
|---|---|---|
| Accepted | `202` | existing body (`run_id`, `run_type`, `status`) |
| Reversed range | `400` | `{"error": "invalid date range: the start day must not be after the end day", "code": "invalid_date_range", "field": null}` |
| Invalid day | `400` | `{"error": "invalid date range: <field> must be a valid calendar date (YYYY-MM-DD)", "code": "invalid_date_range", "field": "<field>"}` |

Existing errors are unchanged.

### 3.3 `POST /api/runs/replay`

The range is read **only** from the JSON body (`published_from`, `published_to`), with the same rules as §3.2. The handler now decodes the body even when `config_version_id` is given as a query parameter; an empty body (`EOF`) means no range. If `published_from` or `published_to` appears as a **query** parameter, the handler returns `400 invalid_date_range` with `"error": "invalid date range: send published_from/published_to in the request body"`, so a range is never silently ignored. Range validation runs before `Replay`, so no config lookup or run creation happens for an invalid range.

### 3.4 Run projection (`GET /api/runs`, `GET /api/runs/{id}`, `last_run` in `GET /api/overview`)

`Run.MarshalJSON` adds:

- For `run_type` `backtest` or `replay`: `"published_range": {"from": "<YYYY-MM-DD>|null", "to": "<YYYY-MM-DD>|null"}`. Both `null` means no date filter was applied; this is also true for every pre-024 Backtest/Replay run, which selected all retained videos.
- For every other run type: `"published_range": null`.

A stored value that is not canonical (impossible past the triggers) is projected as `null` for that bound and logged as a closed integrity code, never echoed raw.

### 3.5 SPA obligations (behavior only; Designer owns copy and layout)

- `startRun()` returns `{run_id, status, admission}`. A `409` exposes `code`, `run_id` and `reason` to the view. Progress follows `run_id` in both `202` cases.
- `BacktestView` sends `published_from`/`published_to` from the date inputs' `value` strings unchanged (they are already `YYYY-MM-DD`). It omits empty inputs and never builds a `Date`. In both modes it shows the `400` message and starts nothing.
- Run inspection shows `published_range` for Backtest/Replay, including the "no date filter" state when both bounds are `null`.

## 4. Invariants

1. **One press, one admission.** An accepted press either resumes exactly one eligible run or creates exactly one new run, never both. A refused press changes no row.
2. **No overlap.** The admission holds `productionMu` from `TryLock` until `admission.Execute` returns or `Release` is called. Every production execution (`Execute`, `RetryQueueEntry`, `StartRun`'s creation) takes the same mutex. *(2026-12-11, ADR-045: read “the production gate” for `productionMu`, and “acquisition through `acquireForAdmission`” for `TryLock`. The invariant is unchanged: one holder at a time, and a waiting admission takes the gate only after the ended holder releases it.)*
3. **Resume is the same run.** A resumed run keeps `id`, `config_version_id`, `current_phase`, `selected_video_count`, its decisions, actions, send guards and queue ownership. Nothing is inserted into `run` or `config_version` by a resume.
4. **Cause integrity.** `interrupt_cause` is non-NULL only if it was written together with `status='interrupted'`. It is cleared by every write that clears `interrupt_reason`.
5. **Range immutability.** `published_from`/`published_to` are fixed at insert and are only present on Backtest/Replay rows.
6. **Selection locality.** Ranged selection reads only `video` and `transient_metadata`. With no range, selection is byte-for-byte today's behavior.

## 5. Failure behavior

- A crash after the admission commits leaves `status='running'` with the checkpoint kept. Startup classification reclassifies it (`interrupt_cause=NULL`) and resumes it before producers open (unchanged ADR-034/036 behavior).
- If `admission.Execute`'s auth binding or authority check fails, the existing `failRun`/`retainAuthorityFailure` paths apply unchanged.
- If the time limit expires again, `failRun` writes `interrupt_cause='time_limit'` again. The run becomes the eligible candidate again, ordered by its original `started_at`.
- Shutdown during a resumed run → `interrupt_cause='shutdown'` → not eligible for Run Now; startup resumes it.
- A selection read failure in a ranged Backtest/Replay → `failed` through `failHistoricalRun`; `selected_video_count` stays NULL.

## 6. Compatibility and evolution

- Readers must accept NULL in all four new columns. Pre-024 rows never become eligible for resume and project `published_range` as both bounds `null` for Backtest/Replay.
- Rolling back the binary to one without migration 024 is not supported once 024 has run. This matches the existing forward-only 017–023 policy. Old binaries would not write `initiated_by`, so their new manual runs would be ineligible, which fails closed.
- New `initiated_by` or `interrupt_cause` values require a new migration that replaces the triggers, plus an update to this specification.

## 7. Security surface

Nothing new crosses a trust boundary. The range strings are validated before persistence and are echoed only in canonical form. Refusal bodies contain only a run ID and a closed reason. No provider data or error text is added to any response or log.

## 8. Verification — tests the implementation must pass

Each test uses real migrated SQLite (`store.ApplyMigrations`) unless marked *unit*. "Controlled provider" means the existing local `httptest` YouTube seam with request counting (see `e2e/invariants_test.go`). Package names are suggestions.

### 8.1 Migration and store (`internal/store`, `internal/state`)

1. **M1 upgrade:** a database at 023 with manual, scheduled, retry-shaped, backtest and replay rows migrates to 024. All four columns are NULL, no row changes otherwise, and close/reopen succeeds.
2. **M2 initiator guard:** an insert with `initiated_by='run_now'` on a scheduled run, `'schedule'` on a manual run, or an unknown value aborts. Any update of `initiated_by` aborts.
3. **M3 cause guard:** inserting or updating `interrupt_cause` to a value outside the set, or together with a status other than `interrupted`, aborts. `InterruptRunWithCause` succeeds. `ResumeRun` and `InterruptRun` leave the cause NULL.
4. **M4 range guard:** a range on manual/scheduled/dry_run aborts. `2026-1-05` and `2026-11-02 > 2026-11-01` abort. Assert and record what `2026-02-30` does under the trigger ([unverified] SQLite `date()` behavior). Any update of either bound aborts, including NULL→value.
5. **M5 projection:** `GetRun`/`ListRuns` round-trip all four fields. Backtest/replay JSON carries `published_range`; other types carry `null`.

### 8.2 Interruption cause (`internal/pipeline`)

6. **C1 time limit:** `Execute` under `WithTimeoutCause(…, ErrRunTimeLimit)` with a controlled provider that blocks in action execution past a short deadline. The row is `interrupted`, `interrupt_cause='time_limit'`, the phase is kept and the reason is `code=timeout`.
7. **C2 shutdown:** cancel the parent context instead → `interrupt_cause='shutdown'`.
8. **C3 non-limit timeout:** a provider `net.Error` timeout whose retention then fails, ending in the `interrupted` fallback → `interrupt_cause` NULL even though the reason says `code=timeout`.
9. **C4 plain deadline:** a `context.WithTimeout` without the cause (for example the queue-retry wrapper) → cause NULL.

### 8.3 Admission (`internal/pipeline`)

10. **A1 resume:** seed one eligible run with `current_phase='action_execution'`, a recorded success for target X and a retained send guard for target Y. `AdmitRunNow` returns `Resumed()==true` with that ID, and status is `running` before `Execute`. The `run` and `config_version` row counts are unchanged, the versioner/config-store capture is not called, and no deferred group is claimed. After `Execute`, the provider received zero inserts for X and Y, and Y's guard still exists and is unresolved.
11. **A2 original rules:** edit the active configuration after the interruption; the resumed run evaluates with its original snapshot (decision route IDs and labels come from the original).
12. **A3 ordering:** three eligible runs, two with an identical `started_at`. Successive admissions (each executed to completion) resume oldest-first, with the lower ID first on the tie, one per admission. The next admission after the last one creates a new run.
13. **A4 exclusions:** seed version-0, `action_authority_version=0`, NULL-initiator (pre-024), `queue_retry`, `schedule`, `shutdown`-cause, NULL-cause, `failed`, `completed`, `dry_run`, `replay` and `backtest` rows. The admission creates a new run and every seeded row is byte-for-byte unchanged.
14. **A5 unusable candidate:** for each reason (snapshot row deleted → `snapshot_unavailable`, non-JSON snapshot → `snapshot_unreadable`, inadmissible routes → `snapshot_inadmissible`, `current_phase='bogus'` → `checkpoint_unrecognized`, `completed_at` set → `terminal_timestamp_contradiction`): the result is `ResumeUnavailableError` with that ID and reason, no run is inserted, the row is unchanged, the lock is free afterwards, and the provider received zero requests. A younger valid candidate is **not** chosen.
15. **A6 busy:** while `Execute` of another run holds the lock, `AdmitRunNow` returns `ErrProductionRunActive` immediately (bounded wait in test) and changes nothing.
16. **A7 gate:** with the startup gate closed → `ErrStartupRecoveryActive`, with no lock attempt and no change.
17. **A8 concurrent presses:** two goroutines call `AdmitRunNow` at once with one eligible run. Exactly one succeeds; the other gets `ErrProductionRunActive`. The run is resumed once.
18. **A9 re-limit:** the resumed run hits the limit again → eligible again, with prior decisions and actions kept and `selected_video_count` unchanged.
19. **A10 crash after admission:** commit the admission, then simulate process loss (do not execute). `classifyStartupRuns` reclassifies the row (`interrupt_cause` NULL) and `ResumeRecovered` resumes it from the saved phase.
20. **A11 startup unchanged:** the existing `startup_recovery_test.go` and `startup_*_integration_test.go` suites pass unmodified against the shared validator.

*Added 2026-12-11 by [ADR-045](../decisions/adr-045-admission-waits-briefly-for-an-ended-haul.md) (§2.2.1). These run with `-race` on real migrated SQLite. An unexported test hook `afterRunEnded func(runID int64)`, nil in production, is called by `markRunEnded` after it marks the run. Because the commit observer calls `markRunEnded` (§2.2.1), the hook runs at the terminal commit itself, before `GetRun` or `RecomputeRunCounters`. A test blocks the holder there. A6 and A8 are unchanged and stay green.*

- **A12 ending matrix.** Block the holder in `afterRunEnded` for each ending, then press `AdmitRunNow` from another goroutine:
   - (a) `completed` through `Execute`;
   - (b) `completed` through `RetryQueueEntry`;
   - (c) `failed` through `retainThenFail`;
   - (d) `failed` through `finalizeFailedRun`;
   - (e) `interrupted` with `interrupt_cause='time_limit'`;
   - (f) `interrupted` with no cause (`interruptAuthorityRun`);
   - (g) `stopped` through `settleStop`;
   - (h) `stopped` through `settleRefusedRetry` with a marked stop.

   In every case:
   - from inside the hook, a read on a separate connection sees the terminal status. The hook fires at the commit point, before the writer's read-back or recompute;
   - the row reads terminal when the press is made;
   - the press has not returned 50 ms later, so the gate is not shared;
   - after the hook returns, the press is admitted, never with `ErrProductionRunActive`. In (e) it resumes the same run ID (`Resumed()==true`); in the others it starts a new run;
   - exactly one INFO `production admission waited for an ended run` is logged, with `action=run_now` and the ended run's ID.
- **A13 genuine refusal.** A holder in discovery, with no mark, gives `ErrProductionRunActive` within 50 ms. It logs `production admission refused` with the holder run ID, and no *waited* line.
- **A14 holders without a run.** Each of the following gives an immediate refusal with `holder_run_id=0`:
   - Discard, Mark as ended and Requeue, each paused in its transaction seam;
   - `StartRun` paused after it takes the gate;
   - `RetryQueueEntry` paused before its creating transaction commits.
- **A15 long wait (revised 2026-12-11 for BR-017 AC23).** Set `p.endingWarnAfter = 100ms` and block the hook for 1 s. The press is still waiting at 500 ms. It has logged WARN `production admission still waiting for an ended run` exactly once (not `refused`). After the hook returns, it is admitted with no `ErrProductionRunActive`, and its final line is WARN `production admission waited for an ended run` with `waited_us` ≥ 1 s. No upper time bound is asserted beyond the test timeout, which tolerates `-race` and a loaded host. *(It first asserted a 409 under 250 ms, then a 409 under 3 s; both are withdrawn.)*
- **A16 cancellation.** Cancel the press context while it waits. The error satisfies `errors.Is(err, context.Canceled)`, no run is created, the press never holds the gate, and the log says `abandoned`. Through `POST /api/runs`, a client that disconnects produces neither a 409 nor an ERROR log.
- **A17 no mark without a commit.**
   - (a) Make the terminal `UPDATE` fail on both `CompleteRun` attempts. No mark is set, the row stays `running`, and a press is refused at once.
   - (b) Make it affect zero rows, for example with a stop marker present. No mark is set.
   - (c) Make `GetRun` fail after the `UPDATE` commits. The mark is set, the row is `completed`, and a press waits and is admitted. Then `completeRun`'s retry runs `CompleteRun` again, its `UPDATE` matches again, and the observer fires a **second** time for the same run. Assert two observer calls, one closed `ended` channel, no panic, and an unchanged gate state.
   - (d) Make `FailRunWithScanOutcome`'s `RecomputeRunCounters` fail after its `UPDATE` commits. The observer fires for `failed`. `retainThenFail` then calls `interruptAuthorityRun`, whose `InterruptRun` matches and fires the observer again for `interrupted` (the pre-existing overwrite recorded in ADR-045's Findings). Assert two calls, no panic, and the press admitted after release.
   - (e) Make `RowsAffected()` return an error through a driver seam. The observer does not fire and no mark is set.
- **A15b stalled holder (added 2026-12-11, critic recheck).** Set `p.endingWarnAfter = 50ms` and `p.endingBound = 300ms`, then block the hook until the test ends. The press returns `ErrProductionEndingStalled` after at least 300 ms, never `ErrProductionRunActive`. It logged WARN *still waiting* once and then ERROR `production admission ended-run wait exceeded its bound`. The press never held the gate: the holder-count assertion stays at 1, and no run, decision or claim was written. Through `POST /api/runs`, `POST /api/runs/{id}/discard`, `POST /api/runs/{id}/end` and `POST /api/stranded-videos/requeue`, the response is `503` with `"code":"production_ending_stalled"` and the exact message, and never `409`. After the hook is released, a new press is admitted.
- **A16b queued admission cancels.** Hold the initiation section with a press waiting on an ended holder. A second admission (Run Now, then Discard) queues on `acquireInitiation`. Cancel its context: it returns promptly with an error satisfying `errors.Is(err, context.Canceled)`, never takes the section, and changes nothing. The first press still completes normally.
- **A18 contender.** With the holder ended and blocked, start a scheduler `Execute(runB)` blocked in `Lock`, and the press. Release the holder. Repeat 200 times. Every iteration is either {press admitted, `runB` executes after it} or {`runB` wins, press `ErrProductionRunActive` with `holder_run_id=runB`}. An atomic counter of current holders, incremented and decremented inside every entry point, never exceeds 1.
- **A19 shared definition.** With the A12 (a) seam:
   - `DiscardRun`, `EndLegacyRun` and `RequeueStranded` wait and then proceed, each with its own `action` value in the log;
   - during the hook, `ProductionRunActive()` is false and `PreviewStranded` does not report `production_run_active`;
   - during the hook, `GET /api/runs/{id}` for the ended run reports `executing: false`, and `EndableRuns` lists a seeded endable legacy run L14. While the holder is in discovery, the same read reports `executing: true` and `EndableRuns` is empty;
   - while a holder is in discovery, all of these refuse or report as before (ARS-014 P10 (c), ARS-016 P8 and R2, ARS-017 §11 tests unchanged).
- **A20 gate unit tests.**
   - `Lock`, `TryLock` and `Unlock` give exclusion;
   - `Unlock` of a free gate panics;
   - `released` is closed exactly once per acquisition;
   - acquisition and `SetHolderRun` clear `holderEnded`;
   - `MarkEnded` for a run that does not hold the gate changes nothing;
   - a waiter that reads `state` just before `Unlock` still wakes;
   - `goleak` shows no goroutine or timer left after the timeout and cancellation paths;
   - `registerRun` over an ended control replaces it (WARN logged), and panics under `strictControls`;
   - the observer fires exactly once per successful autocommit terminal `UPDATE`, never for zero rows, never for a transactional writer, and not at all when the context does not carry it.
- **A21 regression.** Keep the debugger's deterministic test (`TestDbgRunNowAfterCompletedCommit`) as a named regression test, with its hook at `afterRunEnded`, which is now the commit point. From inside the hook it asserts:
   - that a separate connection reads `completed`;
   - that a press started from the hook is not refused: it is still waiting while the hook blocks, and it is admitted after the hook returns.

   It must fail on today's code and pass with this change. Also keep the critic's probe as a measurement test that logs, but does not assert, the time from the commit to the gate's release (`gap_probe_test.go.txt`).

**End-to-end under load (ADR-045 confirmation).** Run each of these with a CPU load running on the same host, for example `stress-ng --cpu "$(nproc)"`:

```
go test -tags integration -race -count=50 -run TestE2E_CompletedProductionImmediatelyAcceptsProposal ./e2e
go test -tags integration -race -count=50 -run TestRequeueStrandedJourneyOverHTTP ./cmd/server
```

Both must show zero `409` responses. Record the host, the load and the counts in §10. Before the change, show that the same command reproduces at least one 409, or say that it did not.

### 8.4 Run Now HTTP (`internal/server`)

21. **H1 contract:** registered `POST /api/runs` returns `202 admission=started` with no candidate, `202 admission=resumed` with the candidate's ID, `409 production_run_active`, `409 resume_unavailable` (with `run_id` and `reason`), and the unchanged 503 bodies for shutdown and recovery. `runWG` is balanced in every branch (WaitRuns returns).
22. **H2 time-limit context:** the handler's execution context carries `ErrRunTimeLimit` as its cause (inject a short limit through a test seam). The schedule's next fire time is unchanged after a resume (AC5).

### 8.5 Date range (`internal/state`, `internal/pipeline`, `internal/server`)

23. **D1 parse (*unit*):** valid days; leap day `2028-02-29` ok, `2026-02-29` invalid; `2026-1-05` invalid; empty string invalid; reversed reported with an empty field; S=E valid.
24. **D2 boundaries:** real `transient_metadata` rows written through the **real discovery upsert path** (so the driver's stored format is exercised) for S−1 23:59:59Z, S 00:00:00Z, E 23:59:59Z and E+1 00:00:00Z, plus a `+02:00` offset value near midnight. The backtest selects exactly the middle two (and the offset value by its UTC instant). `selected_video_count` is 2 and only those two have decisions.
25. **D3 no range and one bound:** no range selects every retained video, including one with no metadata row and one with an expired row (the same as today's set). Start-only and end-only apply only their bound.
26. **D4 ineligible dates:** with a range, videos with no row, `is_active=0`, `expired_at` set, `expires_at` ≤ cutoff, NULL `published_at` or undecodable `published_at` are not selected, have no decision and are in no count or outcome filter. The controlled provider records zero requests, and `metadata.Manager` methods are not called (spy).
27. **D5 invalid range HTTP:** for Backtest and Replay, a reversed range, `2026-02-30`, a non-string type, an empty string and (Replay) a query-parameter range each return `400 invalid_date_range`. Run, config_version and identity-anchor row counts are unchanged, and the proposal ingest/config store are not called.
28. **D6 zero match:** a valid range matching nothing completes with `selected_video_count=0`, status `completed`.
29. **D7 persistence:** start a ranged backtest, close/reopen SQLite (restart), and `GET /api/runs/{id}` shows the same `published_range`. A direct `UPDATE` of a bound aborts. A no-range Backtest shows both bounds `null`; a production run shows `published_range: null`.
30. **D8 replay parity:** the D2 boundary set through `POST /api/runs/replay` with a `config_version_id` both in the query and in the body.

### 8.6 Composition and browser

31. **E1 resume journey (`-tags=integration ./e2e`):** real binary path (registered handler, real pipeline/executor/auth store, migrated SQLite, controlled provider). Shorten the limit through a test-only seam that keeps `WithTimeoutCause(…, ErrRunTimeLimit)`. The first Run Now times out mid-actions; the second Run Now returns the same `run_id` with `admission=resumed`; the run completes; the provider insert count equals the remaining unsent targets only; the run count increased by exactly one in total.
32. **E2 date journey:** real-client SPA build against the real binary, in a browser with `TZ` set to a non-UTC zone (for example `Pacific/Kiritimati`). Set the range, run in both Backtest modes, confirm the selected/evaluated counts match D2, restart the server, reopen run detail and confirm the saved range is shown; an invalid range shows the message and no run appears in the list.
33. **E3 SPA unit (`web/`):** `startRun` maps the `admission`/`409` fields; `BacktestView` sends the exact input strings, omits empty ones and never constructs a `Date` for them; run detail renders all three `published_range` states.

## 9. Open questions and findings

| Finding | Disposition | Owner | Blocks? |
|---|---|---|---|
| Ranged selection excludes videos whose local metadata has expired (30-day lifecycle unless refreshed), so ranges over older periods may select few or none. | Follows accepted INV-9 and the decision-evidence release rule; reported, not escalated. Revisit if compliance establishes that `published_at` may be kept and used after expiry. | Product owner (awareness); compliance for any widening | No |
| Run Now during an active production run changes from "request waits" to `409 production_run_active`. | Decided in ADR-022 within BR-017 AC6 ("prevented"). Designer to supply the refusal copy. | Designer | No |
| *(2026-12-11)* A press after a haul's terminal commit and before the lock is released was refused `409`. The window is about 0.23–0.48 ms on an idle host and longer under load: the writer's read-back and recompute take about 270 µs median (critic probe), then the broadcast and `finishRun` about 10–25 µs (debugger). | Fixed in design by [ADR-045](../decisions/adr-045-admission-waits-briefly-for-an-ended-haul.md) and §2.2.1: wait for an ended holder, never refusing on its account (BR-017 AC23). Implemented 2026-12-11 (§10). The owner's rule is [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23 (recorded 2026-12-11), and the wait never ends in a refusal on account of the ended run. | Coder (implementation) | No |
| *(2026-12-11, critic)* `machine.FailRunWithScanOutcome` can return an error after `failed` is committed. `retainThenFail` then calls `interruptAuthorityRun`, and `Store.InterruptRun` (`store.go:287–299`, guarded only by `stop_requested_at IS NULL`) overwrites `failed` with `interrupted`, which startup recovery can resume. | Pre-existing; separate from ADR-045. Recorded in ADR-045's Findings for a follow-up decision. | Architect (follow-up) | No |
| Pre-024 time-limit-interrupted manual runs cannot be proven Run Now/time-limit runs. | Fail closed: not eligible for Run Now; still resumed by startup recovery. | — | No |
| An unusable oldest candidate blocks every Run Now press until it is repaired. The next process start also blocks on it in startup classification (existing ADR-034 behavior). | Required by BR-017 AC11 (fail closed, no skip). **Updated 2026-11-10:** BR-017 AC13–21 add a user Discard, realized in [ADR-024](../decisions/adr-024-discard-unusable-time-limit-run.md)/[ARS-014](ars-014-discard-unusable-time-limit-run.md). The startup block remains and makes Discard unreachable after a restart; escalated in ADR-024 Findings. | Product owner (startup behavior) | No |
| Replay applying the range (BR-027 index open question). | Realized for both modes, per the accepted design (US-012). Narrow the trigger and handler if the owner decides otherwise. | Product owner | No |
| SQLite `date()` normalization for impossible days. | Verified: the trigger rejects `2026-02-30`. The Go parser stays authoritative. | — | No |

## 10. Implementation record and deviations

This section records where the code differs from §1–§9. The Run Now UI tells the user that a press resumed a run (BR-017 AC12) by passing `admission` to Run Detail (`web/src/views/Overview.tsx`).

| # | Deviation | Owner | Effect |
|---|---|---|---|
| 1 | **Migration split.** `024_run_initiation.up.sql` (not `024_run_initiation_and_published_range.up.sql`) holds `initiated_by` and `interrupt_cause`, and the `published_from`/`published_to` columns with their two triggers. The interrupt-cause guard is two triggers, `run_interrupt_cause_insert` and `run_interrupt_cause_update`, not `run_interrupt_cause_check`. | Run Now / date range | One migration file overall. |
| 2 | **Validator order.** `validateResumableRow(completedAt, phase, snapshot)` checks terminal timestamp, missing snapshot, checkpoint, readable snapshot, then admissible routes. §2.2 listed checkpoint last, and passed `config_version_id`. The code keeps startup classification's existing order so its behavior is unchanged (test A11). A NULL `config_version_id` yields a NULL joined snapshot, so it is reported as `snapshot_unavailable`. | Run Now | A row failing two checks can report a different reason than §2.2 predicts. Which rows are refused is the same. |
| 3 | **Quota legacy stub.** `internal/quota/quota_test.go` creates a minimal `run` table (`id, run_type, status`) for its fixture, because migration 024 alters `run` and the old fixture had no such table. | Run Now | Test fixture only; no production effect. |
| 4 | **Extra timestamp layout.** The ranged selector also decodes `2006-01-02 15:04:05.999999999 -0700 -0700`, the driver's form for a numeric-only zone (`+0200 +0200`). Without it, videos stored with a non-UTC offset would be silently left out. | Date range | §2.4's list is amended above. |
| 5 | **`date()` behavior.** SQLite `date()` rejects `2026-02-30`, so the range trigger aborts for it. | Date range | None; recorded in the M4 test log. |
| 6 | **Selector location.** The ranged read and filter are one method, `state.Store.ListRetainedVideosPublishedIn(ctx, rng, cutoff)`, instead of a separate read plus a pipeline-side filter. The pipeline reads the range from the run row. | Date range | Same behavior; the filter cannot be bypassed by a caller. |

Test realization:

- **E2** (real browser in a non-UTC zone) has no test in the repository. It was checked once by a reviewer, with headless Chromium in `timezoneId` `Pacific/Kiritimati` (UTC+14) on an SPA built with `VITE_USE_MOCK=false` against the real binary.
- **D4** cannot use a `metadata.Manager` spy, because the selector lives in `state` and cannot reach the manager.
- **D8** is not run through a real pipeline: it is a handler-level test with a fake (`internal/server/date_range_handler_test.go:114`) plus a direct `Replay` call (`internal/pipeline/replay_range_test.go`).

### 10.1 ADR-045 realization (2026-12-11, branch `fix/run-now-after-ending-impl`)

The production gate, the terminal-commit observer and the ending wait of §2.2.1 are implemented in `internal/pipeline/gate.go`, `internal/pipeline/admission.go` and `internal/state/terminal_commit.go`. The server maps `ErrProductionEndingStalled` to `503 production_ending_stalled` and a context error from the four admissions to a client abort. The web app shows the designer's copy for the new 503 on all four actions (admin interface design, `aec209e`): Haul Now is enabled again with a "View hauls" link, the three dialogs stay open for a retry, nothing retries automatically and Yu's mood is unchanged. It branches on the code, never on the server's message.

| # | Deviation | Effect |
|---|---|---|
| 7 | **Initiation semaphore created lazily.** `initiation` is made on first use through `initiationSem()` (`sync.Once`), not in `NewPipeline`, because many tests build `&Pipeline{}` literals. | Same behavior; a zero-value `Pipeline` also has a working section. `acquireInitiation` first takes a free section without looking at the context, then waits with `select` on `ctx.Done()` only when the section is busy. A single `select` chose at random when both were ready, so a Requeue with an ended context failed at different points (`TestRequeueFailureLinesCarryTheTimingsTheyReached`). |
| 8 | **Context error, not cause.** `acquireInitiation` and `acquireForAdmission` return `ctx.Err()`, so `errors.Is(err, ctx.Err())` always holds even when the context carries a cause such as `ErrRunTimeLimit`. | As specified in §2.2.1's return list. |
| 9 | **A12 (c), (d), (f) drive the finalizer directly.** These endings call `retainThenFail`, `finalizeFailedRun` and `interruptAuthorityRun` on a real run that holds the gate, is registered and carries the observer exactly as `executeHeld` installs it (`holdAsExecuting`). (a), (b), (e) and (g) go through the real entry points. (h) `settleRefusedRetry` with a marked stop is not covered separately: it ends in the same `settleStopProtecting` mark as (g). | The observer installation at the entry points is proven by (a), (b), (e) and (g); the writers by the state unit tests. |
| 10 | **A17 seams.** (a) and (d) use SQLite triggers that abort the terminal `UPDATE` or the counter recompute; (c) cancels the execution context from the observer so the first `GetRun` fails. (e) is a unit test of `notifyTerminalCommit` with a `sql.Result` whose `RowsAffected` errors (`internal/state/terminal_commit_test.go`), not a driver seam. | Real writers and real SQLite in (a)–(d). |
| 11 | **A13 and A18 bounds.** A13 asserts the refusal within 1 s, not 50 ms, so it holds under `-race` on a loaded host. A18 runs 30 iterations, not 200, and checks the outcome per iteration ({press admitted and `runB` still blocked} or {refused with `holder_run_id=runB`}); exclusion itself is the gate's (A20). No holder counter was added to production code. | Weaker repetition count; same property checked. |
| 12 | **A20 leaks.** `goleak` is not a dependency; it was not added. The gate unit tests run with `-race`; the timers in `acquireForAdmission` are stopped by `defer`. | No goroutine-leak assertion. |
| 13 | **A14 holders.** Covered: the gate held with no run, and a Discard paused in its transaction seam. Not separately covered: `StartRun` paused after taking the gate, `RetryQueueEntry` before its commit, and Mark as ended or Requeue in their seams. All take the gate with holder 0 through the same `Lock(0)`/`acquireForAdmission` path. | Same code path, fewer cases. |
| 14 | **A15b, A16 HTTP parts.** The 503 bodies on all four endpoints and the client-abort handling are proven by handler tests with a fake pipeline (`run_now_handler_test.go`, `run_control_test.go`, `stranded_handlers_test.go`, `client_abort_test.go`), not through the real binary. | Mapping proven; composition covered by the end-to-end runs below. |

End-to-end under load (§8.3): host with 8 CPUs, `go test -tags integration -race -count=50`, one busy-loop shell process per CPU running throughout. The shared `/tmp` tmpfs was nearly full, which caused some `disk I/O error` failures unrelated to admission.

| Test | Code | Result |
|---|---|---|
| `TestRequeueStrandedJourneyOverHTTP` (`./cmd/server`) | before (`680527b`, design-only branch) | 43 of 50 runs failed with `409 production_run_active` at the Requeue press right after the run ended (`requeue_stranded_composition_integration_test.go:150`). 4 more failed with `disk I/O error` from the full `/tmp`. |
| same | after, pre-rebase | `ok`, 50 of 50 passed, no 409. |
| same | after, an intermediate rebase (`bae1f51`, superseded by later rebases) | `ok`, 50 of 50 passed, no 409 (1092 s). |
| same | after, reviewer's run on `21ef4d9` (`-race`, CPU load) | 20 of 20 passed, no 409. |
| `TestE2E_CompletedProductionImmediatelyAcceptsProposal` (`./e2e`) | before | Timed out at the 60-minute limit with no completed iteration reported. Not rerun. |
| same | after, pre-rebase, `-timeout 4h` | 44 of 50 runs completed and passed (each: 4 subtests × 25 presses right after `completed`), no 409. The 45th run was cut off by the 4-hour timeout. |
| same | after, reviewer's run on `21ef4d9`, `-count=3` | passed: 300 presses right after `completed`, no 409. |


The reviewer also ran A12–A21 at `-count=10` on `21ef4d9` (A18: 210 iterations), all passing except load-induced failures of the 4 s fixture limit, which also occur on `main` (the A14 Discard subtest failed that way under load), and caught all 8 mutations it tried.

On `main`, PR #42 also saw `TestRequeueStrandedJourneyOverHTTP` fail 1 of 20 with `409 production_run_active`; that is this race.

