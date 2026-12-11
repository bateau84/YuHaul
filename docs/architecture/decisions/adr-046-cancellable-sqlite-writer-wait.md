---
type: decision
title: ADR-046 — Cancellable SQLite Writer Wait for Write-Lock-First Transactions
description: Every write-lock-first transaction takes SQLite's writer through one store helper that polls with busy_timeout 0 on a dedicated connection, so a cancelled context or a caller's bound ends the wait within one short pause instead of after the 5-second busy_timeout; store.BusyTimeout stays the limit on the total wait, and the connection's busy_timeout is restored before it is used or pooled.
tags: [architecture, decision, sqlite, concurrency, cancellation, shutdown, stop, admission]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-11. Not implemented. It corrects a confirmed defect: the documented cancellation and bound of `queue.WithAdmissionTx` (ARS-021) are not honoured while SQLite waits for the writer. No requirement changes. Independent critique is recommended before the implementation is relied on.

## Decision

Every transaction that takes SQLite's write lock before it reads ("write-lock-first") gets the lock through one helper in `internal/store`. The helper borrows a dedicated connection, sets that connection's `busy_timeout` to 0, and tries to take the lock. If another connection holds it, the attempt fails at once with `SQLITE_BUSY`; the helper then pauses in Go for a few milliseconds while watching the caller's context, and tries again. So a cancel or a caller's bound ends the wait within one pause (at most 25 ms), not after SQLite's 5-second `busy_timeout`. `store.BusyTimeout` (5 s) stays the limit on the whole wait, so a writer still gives up after 5 s exactly as before (ADR-027 Decision 11). As soon as the lock is held, the helper restores the connection's normal `busy_timeout`, so everything after acquisition behaves as today.

The price is one small shared helper, two extra `PRAGMA` statements per write-lock-first transaction, and a connection setting that must be restored on every exit. A connection that cannot be confirmed restored is discarded, never pooled.

**Example.** Run 60 is in its admission scope (`WithAdmissionTx`, bound 5 s) while a search-index reconcile holds the writer. The user presses Stop 300 ms into the wait. Today the admission returns at about 5.0 s, when SQLite's busy handler gives up. With this decision the helper sees the cancelled context at its next pause, at most one pause (25 ms) after the cancel, releases its connection and returns the cancellation. The admission reports cancellation, not `ErrAdmissionWriterUnavailable`, and Stop settles without the 5-second delay. The log has one INFO line: `sqlite writer wait ended by cancellation` with `op=queue_admission waited_ms=301 attempts=16 cause=canceled`.

## Problem

`queue.WithAdmissionTx` documents that a cancelled request ends the wait for the writer and that `bound` limits the wait (ARS-021, [Writer not acquired at final admission](../spec/ars-021-authorization-state-dispatch-and-send-guard.md#writer-not-acquired-at-final-admission)). Neither holds while the writer is contended. A debugger probe on a file-backed database with a held writer measured:

- cancel at 300 ms → `WithAdmissionTx` returned at 5.01 s;
- `bound` 100 ms → returned at 5.03 s.

**Cause (confirmed).** The modernc driver applies the DSN's `_busy_timeout` as `PRAGMA busy_timeout` (`modernc.org/sqlite@v1.58.0/sqlite.go:417–418`). On context cancellation the driver calls `sqlite3_interrupt` (`conn.go:729–735`). SQLite's default busy handler sleeps in a loop and does not check the interrupt flag, so the interrupt is seen only after the busy handler gives up at `busy_timeout`. The test goroutine dump in the debugger evidence shows the waiter inside `_sqlite3OsSleep` → `nanosleep`.

**Effect.** Every write-lock-first wait ignores its context for up to 5 s:

- Stop and shutdown can be delayed by up to 5 s per contended writer wait. ADR-036 §3 rule 5 gives the drain of active runs 15 s in total.
- Any caller bound under 5 s is not honoured. The admission bound happens to equal `busy_timeout` today, so the admission's own figure was not visibly wrong, but its cancellation was.
- The Haul Now gate (ADR-045, on branch `fix/run-now-after-ending-impl`, not merged here) relies on runs ending promptly once their context is cancelled; a holder stuck in a writer wait keeps the gate longer.

The same driver behaviour applies to every write-lock-first site in the code (read on `origin/main` at `96d8dbd`):

| Site | How it takes the writer today |
|---|---|
| `queue.Store.WithAdmissionTx` (`internal/queue/retry.go`) | `BeginTx` + `UPDATE run SET id = id WHERE id = -1` |
| `queue.Store.WithRetryTx` (same file; about 30 callers in `internal/pipeline`) | same |
| `discovery.Engine.beginWriteTx` (`internal/discovery/engine.go`) | `BeginTx` + `UPDATE channel … WHERE 0` |
| `scheduler.Store.beginWriteTx` (`internal/scheduler/settings.go`) | `BeginTx` + `UPDATE scheduler_settings … WHERE 0` |
| proposal ingest (`internal/pipeline/proposal.go`) | `BeginTx` + `UPDATE run SET id = id WHERE 0` |
| `state` `reserveWriter` (`internal/state/playlist_guard.go`, two callers) | caller's `BeginTx` + `UPDATE run … WHERE id = -1` |
| `metadata.inWriteTxHeld` (`internal/metadata/searchindex.go`; reconcile, optimize, `Expire`, `Refresh`, `Upsert`) | dedicated `*sql.Conn` + `BEGIN IMMEDIATE` |
| `store.RecreateSearchIndex` (`internal/store/searchindex.go`) | dedicated `*sql.Conn` + `BEGIN IMMEDIATE` |
| `store.widenRunStatusCheck`, `store.widenFinalOutcomeChecks` (`internal/store/store.go`) | `BEGIN IMMEDIATE` during `ApplyMigrations` |

## Satisfies

No requirement changes. This decision restores architectural contracts that already exist; they are cited as plain text because they are architecture documents:

- ARS-021, *Writer not acquired at final admission*: request cancellation ends only the wait; the bound limits the wait; the two are distinguishable from each other and from SQLite busy. Realized by the admission row of the caller table and the error rules below.
- ARS-021 / ADR-036 §3 rules 1 and 5: a cancelled run stops promptly enough for the 15 s drain budget. Realized for every write-lock-first wait; see "Limits" for writes outside this helper.
- ADR-027 Decision 11: `busy_timeout` (5 s) is the limit that protects other writers. Preserved: the helper's total wait limit is `store.BusyTimeout`.
- ARS-020 §10.5: write-lock-first rules for dedicated connections (cleanup on the same connection, discard when closure is unconfirmed). Preserved and extended to the restore of `busy_timeout`.

## Decision drivers

1. **Cancellation and bounds are honoured promptly.** A wait ends within a small, fixed interval after the context ends or the bound passes, whatever SQLite is doing.
2. **The 5-second safety limit is unchanged.** A writer that cannot get the lock for `store.BusyTimeout` still fails with a `SQLITE_BUSY`-classified error (ADR-027 Decision 11, ARS-021).
3. **No change to what happens once the lock is held.** Transactions, their contexts, statements and commits behave as today.
4. **No silently mis-configured pooled connection.** A connection must never return to the pool with a `busy_timeout` other than `store.BusyTimeout`; that would make unrelated writes fail at once.
5. **One rule, not nine copies.** The same defect exists at every write-lock-first site; the fix should be one tested mechanism.
6. **No dependence on driver internals.** Use only SQL and `database/sql`.

## Options and comparison

| Option | How it works | Why it wins or loses |
|---|---|---|
| **A. Poll on a dedicated connection with `busy_timeout = 0`, Go-side pauses (chosen)** | Each attempt fails at once if the lock is taken. Between attempts the helper waits on a timer and on the context in a `select`. Restore `busy_timeout` after acquisition. | Meets every driver. Cancellation latency is one pause (≤ 25 ms) and needs no interrupt. Cost: two `PRAGMA`s per transaction and a restore rule. |
| B. Same polling, but each attempt uses a short `busy_timeout` (for example 25 ms) and SQLite sleeps | SQLite's handler sleeps inside the attempt; Go checks the context between attempts. | Works, but a cancel waits for the in-flight attempt's sleep, and the behaviour depends on SQLite's internal delay table. A has the same cost with strictly better latency. Rejected. |
| C. Abandon the wait: run the acquisition in a goroutine and return on `ctx.Done()` | The caller returns at once; the abandoned attempt finishes later and rolls back. | The caller is fast, but the goroutine and its connection stay busy up to 5 s, may briefly take the writer after the caller left (delaying others), and `db.Close` at shutdown still waits for it. It hides the delay instead of removing it. Rejected. |
| D. An in-process writer mutex taken with `select` on the context before `BEGIN` | Go orders writers itself. | Exact cancellation for gated writers, but every autocommit and deferred write in the code would also have to take the mutex, or gated writers still meet those in SQLite's busy handler. That is a code-wide change with a new deadlock surface. Rejected. |
| E. Lower `busy_timeout` globally | Waits end sooner. | Weakens ADR-027 Decision 11: every other writer would fail sooner. Changes behaviour that is a product trade-off. Rejected. |
| F. Custom busy handler that checks the context | Register a Go callback as SQLite's busy handler. | The driver does not expose a busy-handler hook through `database/sql` `[unverified]`; it would need driver-internal calls (driver 6). Rejected. |
| G. A second connection pool opened with `busy_timeout=0` for writers | No per-transaction `PRAGMA`s. | Every store constructor would need a second `*sql.DB`, and two pools change connection accounting and R9's cold-connection behaviour. A's localized cost is smaller. Rejected; revisit only if the `PRAGMA` cost is measured as significant. |

**Scope: queue admission only, or every write-lock-first site?** A queue-only fix would leave Stop and shutdown exposed at `WithRetryTx` (about 30 pipeline call sites, including finalization and Stop settlement), discovery pages and the search-index batches, and would leave eight copies of the old idiom. The shared helper costs about the same to build and is one tested mechanism. **Chosen: every write-lock-first site except the two startup migration steps.** Those run inside `ApplyMigrations` under `context.Background()` before the server serves anything; there is no cancellation to honour, and moving them would only add risk to a migration path.

## Contract for implementers

### Helper API (`internal/store`)

The Go spelling below is normative for behaviour; names may change only if every caller and test changes with them.

```go
// WriterWait describes one wait for SQLite's writer.
type WriterWait struct {
    Op     string        // required; low-cardinality log label, e.g. "queue_admission"
    Bound  time.Duration // 0 = no bound beyond ctx and BusyTimeout; < 0 is a programming error
    Logger *slog.Logger  // nil = slog.Default()
}

// ErrWriterWaitBound: WriterWait.Bound passed before the lock was taken.
var ErrWriterWaitBound = errors.New("store: writer wait reached its bound")
// ErrWriterBusy: store.BusyTimeout passed before the lock was taken.
var ErrWriterBusy = errors.New("store: writer busy")

// BeginWriterTx returns a *sql.Tx that already holds the write lock.
// waitCtx ends the wait; txCtx owns the transaction (database/sql rolls it back
// when txCtx ends). Most callers pass the same context twice.
func BeginWriterTx(waitCtx, txCtx context.Context, db *sql.DB, w WriterWait) (*WriterTx, error)

type WriterTx struct {
    *sql.Tx
    Waited time.Duration // from entry to lock acquisition
    // unexported: the dedicated *sql.Conn
}
func (t *WriterTx) Commit() error   // Tx.Commit, then release the connection
func (t *WriterTx) Rollback() error // Tx.Rollback (sql.ErrTxDone after Commit is nil), then release; idempotent

// BeginImmediate returns a dedicated connection inside an open BEGIN IMMEDIATE
// transaction. The caller owns COMMIT/ROLLBACK, cleanup and Close under ARS-020 §10.5.
func BeginImmediate(ctx context.Context, db *sql.DB, w WriterWait) (conn *sql.Conn, waited time.Duration, err error)
```

`BeginWriterTx` exists because most callers pass a `*sql.Tx` into existing `…Tx` functions. `BeginImmediate` exists because the search-index writers already own a raw-connection lifecycle (ARS-020 §10.5). Both share one acquisition loop.

### Acquisition rules

1. **Start.** Record `start`. The wait deadline is the earliest of `waitCtx`'s end, `start + Bound` (when `Bound > 0`) and `start + store.BusyTimeout`. Borrow the dedicated connection with `db.Conn` under a context that ends at that deadline or with `waitCtx`.
2. **Disable the busy handler on this connection only.** Execute `PRAGMA busy_timeout = 0` on it.
3. **Attempt.** `BeginWriterTx`: `conn.BeginTx(txCtx, nil)`, then the lock statement `UPDATE run SET id = id WHERE 0` on that transaction. (`run` exists from migration 001; its triggers are column-specific to other columns, so the statement fires none and does not load `title_search`.) `BeginImmediate`: `BEGIN IMMEDIATE` on the connection. Attempt statements run under `context.WithoutCancel(waitCtx)`: with `busy_timeout = 0` they do not block, and keeping the context out of them avoids `sqlite3_interrupt` and its "failed but executed" ambiguity. Cancellation is observed only between attempts.
4. **Contended.** If the attempt fails with a primary result code of `SQLITE_BUSY` (5): close any transaction it opened (`Tx.Rollback`, or `ROLLBACK` tolerating "no transaction is active" for `BeginImmediate`), keep the error as the last busy error, and pause. Pauses follow 1, 2, 5, 10, 15, 20 ms, then 25 ms for every later pause. Each pause is cut short to the wait deadline and is a `select` on a timer and `waitCtx.Done()` (and `txCtx.Done()` for `BeginWriterTx`). Reuse one timer.
5. **Any other attempt error** ends the wait at once with that error wrapped. It is not retried.
6. **Acquired.** Restore the connection: `PRAGMA busy_timeout = <store.BusyTimeout in ms>` read back through `QueryRowContext`, which must return that value. Then, if `waitCtx` has ended, release the lock and return the `waitCtx` outcome (this keeps `WithAdmissionTx`'s rule that a request that ended during the wait is not admitted). Otherwise return the lock with `Waited = time.Since(start)`.

### Outcomes and errors

Checked in this order when a wait ends without the lock:

| Outcome | Returned error | Notes |
|---|---|---|
| `waitCtx` ended | wraps `waitCtx.Err()`, and also `context.Cause(waitCtx)` when it differs | `errors.Is(err, context.Canceled)` keeps working; a stop cause such as `ErrRunStoppedByUser` is preserved. Checked first, so a live-request qualifier (ARS-021) stays exact. |
| `txCtx` ended (`BeginWriterTx` only) | wraps `txCtx.Err()` and its cause | |
| `Bound` passed | wraps `ErrWriterWaitBound` and the last busy error, if any | Never wraps `context.DeadlineExceeded`, so a bound stays distinguishable from a request deadline (ARS-021). If `Bound ≥ store.BusyTimeout` and both pass together, this row wins. |
| `store.BusyTimeout` passed | wraps `ErrWriterBusy` and the last busy error | `diag` still classifies it as `SQLITE_BUSY` through the wrapped `*sqlite.Error`. |
| other failure | wraps the cause | Pool, `PRAGMA` or non-busy SQLite error. |

The total wait never exceeds the earliest limit by more than one attempt plus scheduling delay. With `Bound = 0` and a live context, a writer gives up at `store.BusyTimeout` of wall time. SQLite's own handler counted only sleep time, so under heavy CPU load the old wait could run past 5 s of wall time; the new one cannot. ADR-027's writer check (a hold of at most 4 s must let the concurrent writer succeed) still holds: such a writer takes the lock within one pause after release, about 4.03 s.

### Connection hygiene

- On every exit that does not hand the lock to the caller, after step 2 ran: close any open transaction on the same connection, restore `busy_timeout` under `context.WithoutCancel(waitCtx)` with a 1-second timeout, then release the connection.
- If the restore, its read-back or the transaction close cannot be confirmed, discard the physical connection (`conn.Raw` returning `driver.ErrBadConn`, as ARS-020 §10.5) and join the cleanup error to the returned error. A connection with `busy_timeout ≠ store.BusyTimeout` must never reach the pool.
- `WriterTx.Commit` and `Rollback` release the connection exactly once. Callers keep `defer tx.Rollback()`.

### Logging

The helper writes at most one record per call, with `op`, `waited_ms` and `attempts`, never identifiers:

| When | Level | Message | Extra field |
|---|---|---|---|
| lock taken after waiting ≥ 1 s | INFO | `sqlite writer acquired after waiting` | |
| `waitCtx` or `txCtx` ended | INFO | `sqlite writer wait ended by cancellation` | `cause` = `canceled` or `deadline` |
| `Bound` passed | WARN | `sqlite writer wait reached its bound` | `bound_ms` |
| `store.BusyTimeout` passed | WARN | `sqlite writer wait reached busy_timeout` | |

A lock taken in under 1 s is not logged. Other failures are logged by callers, as today. Callers that already report lock wait (the search-index reconcile and optimize progress, the re-queue `lock_wait_ms`) use `Waited`.

### Caller changes

| Caller | Shape | `waitCtx` | `txCtx` | `Bound` | `Op` |
|---|---|---|---|---|---|
| `queue.Store.WithAdmissionTx` | `BeginWriterTx` | request `ctx` | `WithTimeout(WithoutCancel(ctx), bound)` (unchanged) | `bound` | `queue_admission` |
| `queue.Store.WithRetryTx` | `BeginWriterTx` | `ctx` | `ctx` | 0 | `queue_retry` |
| `discovery.Engine.beginWriteTx` | `BeginWriterTx` | `ctx` | `ctx` | 0 | `discovery_page` |
| `scheduler.Store.beginWriteTx` | `BeginWriterTx` | `ctx` | `ctx` | 0 | `scheduler_settings` |
| proposal ingest (`pipeline/proposal.go`) | `BeginWriterTx` | `ctx` | `ctx` | 0 | `proposal_ingest` |
| `state` playlist guard (`reserveWriter`'s two callers) | `BeginWriterTx` | `ctx` | `ctx` | 0 | `playlist_guard` |
| `metadata.inWriteTxHeld` | `BeginImmediate` | `ctx` | – | 0 | `search_index` |
| `store.RecreateSearchIndex` | `BeginImmediate` | `ctx` | – | 0 | `search_index_recreate` |

`WithAdmissionTx` maps `ErrWriterWaitBound` and `ErrWriterBusy` (with the request still live) to `ErrAdmissionWriterUnavailable`, and a `waitCtx` outcome to the request's `ctx.Err()`, exactly as ARS-021 already requires. The `context.AfterFunc`/`stop()` construction in it is no longer needed for the wait; it may stay only if it still serves the scope after acquisition. The old no-op `UPDATE` statements and `reserveWriter` are removed. `discovery.Engine`'s `beginTx` test seam keeps its signature.

## Consequences

- **Positive.** Stop, shutdown and every caller bound now end a contended writer wait within about 25 ms. The admission's documented behaviour becomes true. One helper replaces eight copies of the write-lock-first idiom, and its tests cover all of them.
- **Positive.** Waits no longer involve `sqlite3_interrupt`, so a cancelled wait no longer leaves an interrupted connection for `database/sql` to discard.
- **Negative.** Two extra `PRAGMA` statements per write-lock-first transaction (microseconds each, on an already-borrowed connection). A restore rule that must hold on every exit; it is enforced by discard-on-doubt and tested.
- **Neutral.** Lock fairness is unchanged in kind: SQLite's busy handler was not first-come-first-served, and neither is polling. Helper writers re-check at most every 25 ms, while an autocommit writer's SQLite handler backs off to 100 ms, so helper writers may win a freed lock slightly more often. The search-index batch yield (ARS-020 §10.10) is unaffected.
- **Limits.** Writes outside this helper keep SQLite's behaviour: autocommit statements and transactions that write a table first (for example `state.Machine`'s terminal writers and `CleanupExpired`) still wait up to 5 s without seeing cancellation. These run mostly under detached, bounded finalization contexts where cancellation is not wanted. **Revisit** if a production log or test shows Stop or shutdown delayed by such a write, by moving that write onto the helper.
- **Haul Now gate (ADR-045).** Its gate wait is in memory and context-aware already; this decision does not change it. It shortens a holder's post-cancel path when the holder is waiting for the writer. ADR-045's worst-case figures, which assume a 5-second `busy_timeout` wait, remain valid upper bounds.

## Confirmation

**Ready for implementation:** the mechanism, scope, error mapping, connection hygiene and logging are settled above. **Implemented conformance** needs these tests, all on a file-backed database opened with the real `store.Open` DSN, with a second connection holding `BEGIN IMMEDIATE`, and synchronization at the lock boundaries (no sleeps as proof of contention):

1. **Cancel.** `BeginWriterTx` and `BeginImmediate` each wait; cancel `waitCtx` 300 ms in. The call returns `errors.Is(err, context.Canceled)` within 300 + 250 ms of the start (the probe's old result was 5.01 s). Repeat through `WithAdmissionTx`: it returns `ctx.Err()`, not `ErrAdmissionWriterUnavailable`, and `fn` never runs.
2. **Bound.** `Bound` 100 ms: returns `ErrWriterWaitBound` between 100 and 350 ms, wrapping a `SQLITE_BUSY` error; not `errors.Is(err, context.DeadlineExceeded)`. Through `WithAdmissionTx` with `bound` 100 ms: `ErrAdmissionWriterUnavailable` in the same window (the probe's old result was 5.03 s).
3. **Safety limit.** No bound, live context, writer held past `store.BusyTimeout`: returns `ErrWriterBusy`, `diag` classifies it `SQLITE_BUSY`, and the wall time is `store.BusyTimeout` + at most 250 ms.
4. **Acquisition after release.** The holder commits at about 200 ms: the waiter acquires within 200 + 100 ms, `Waited` ≥ the hold, and its transaction commits a real write.
5. **Restore.** With `db.SetMaxOpenConns(1)`, after each outcome (acquired then committed, acquired then rolled back, cancelled, bound, busy limit), `PRAGMA busy_timeout` on the pool's connection reads `store.BusyTimeout` in ms. A fault hook that makes the restore fail must cause the connection to be discarded (a new physical connection is opened next).
6. **No early release of the scope.** `WithAdmissionTx`: cancelling the request *after* acquisition neither rolls back nor interrupts `fn` (existing ARS-021 test stays green).
7. **Logging.** Records and levels match the table, one per call; none for an uncontended acquisition.
8. **Existing suites.** ARS-020 R9 (cold-connection writer contention), ADR-027 P1's writer check, the ARS-021 admission-fence tests and `go test -race ./...` pass unchanged.

**Owner:** the coder implementing this decision; review by the reviewer before merge. **Reconsider** if the `PRAGMA` cost is measured as significant on a hot path (option G), if the modernc driver gains a context-aware busy handler (option F), or if a production log shows cancellation delayed by a write outside the helper (see Limits).

## Derived from

- [ARS-021 — Authorization State, Dispatch and Send Guard](../spec/ars-021-authorization-state-dispatch-and-send-guard.md), *Writer not acquired at final admission*.
- [ARS-020 — Video Search API and Queries](../spec/ars-020-video-search-api-and-queries.md) §10.5, write-lock-first transactions.
- [ADR-027 — Re-queue Stranded Videos](adr-027-requeue-stranded-videos.md) Decision 11, `busy_timeout` as the protecting limit.
- [ADR-036 — Asynchronous Startup Resume and Shutdown Interruption](adr-036-asynchronous-startup-resume-and-shutdown-interruption.md) §3, shutdown drain budget.
