---
type: decision
title: ADR-046 — Cancellable SQLite Writer Wait for Write-Lock-First Transactions
description: Every write-lock-first transaction takes SQLite's writer through one store helper that polls with busy_timeout 0 on a dedicated connection and pauses in Go with SQLite's own back-off, so a cancelled context or a caller's bound ends the wait at once instead of after the 5-second busy_timeout; store.BusyTimeout stays the limit on the total wait (now in wall time), and the connection's busy_timeout is restored before it is used or pooled.
tags: [architecture, decision, sqlite, concurrency, cancellation, shutdown, stop, admission]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-11. **Implemented** in PR #47: `internal/store/writer.go` and the eight caller sites; not yet released (see [Implementation notes](#implementation-notes)). It corrects a confirmed defect: the documented cancellation and bound of `queue.WithAdmissionTx` (ARS-021) are not honoured while SQLite waits for the writer. No requirement changes. **Revised 2026-12-11 after critic review of `72d952d` (SOUND WITH CHANGES; premises checked against modernc v1.58.0 by probe):** F1 the admission bound is reported as a bound even when the transaction context expires first; F2 `BeginWriterTx` returns a plain `*sql.Tx` and the connection returns to the pool through `go conn.Close()`; F3 wider test windows; F4 the pause schedule is SQLite's own back-off, and latency claims are corrected; F5 the `PRAGMA`s run under `WithoutCancel` and cleanup errors are logged, not joined; F6 the stricter wall-time limit is listed as a trade-off. See [Revision after critic review](#revision-after-critic-review-2026-12-11).

## Decision

Every transaction that takes SQLite's write lock before it reads ("write-lock-first") gets the lock through one helper in `internal/store`. The helper borrows a dedicated connection, sets that connection's `busy_timeout` to 0, and tries to take the lock. If another connection holds it, the attempt fails at once with `SQLITE_BUSY`. The helper then pauses in Go, in a `select` on a timer and on the caller's context, and tries again. The pauses follow SQLite's own back-off (1, 2, 5, 10, 15, 20, 25, 25, 25, 50, 50 ms, then 100 ms), so lock fairness against other writers is unchanged.

A cancel or a deadline wakes the `select` at once, so the wait ends within scheduling delay and the helper's cleanup, not after SQLite's 5-second `busy_timeout`. `store.BusyTimeout` (5 s) stays the limit on the whole wait. As soon as the lock is held, the helper restores the connection's normal `busy_timeout`, so everything after acquisition behaves as today.

The price is one small shared helper, two extra `PRAGMA` statements per write-lock-first transaction, a connection setting that must be restored on every exit, and a 5-second limit that is now measured in wall time rather than in SQLite's sleep time (see Consequences). A connection that cannot be confirmed restored is discarded, never pooled.

**Example.** Run 60 is in its admission scope (`WithAdmissionTx`, bound 5 s) while a search-index reconcile holds the writer. The user presses Stop 300 ms into the wait. Today the admission returns at about 5.0 s, when SQLite's busy handler gives up. With this decision the helper is in a pause when the request context is cancelled; the `select` wakes at once, the helper releases its connection and returns the cancellation, a few milliseconds after the press. The admission reports cancellation, not `ErrAdmissionWriterUnavailable`, and Stop settles without the 5-second delay. The log has one INFO line: `sqlite writer wait ended by cancellation` with `op=queue_admission waited_ms=301 attempts=12 cause=canceled`.

## Problem

`queue.WithAdmissionTx` documents that a cancelled request ends the wait for the writer and that `bound` limits the wait (ARS-021, [Writer not acquired at final admission](../spec/ars-021-authorization-state-dispatch-and-send-guard.md#writer-not-acquired-at-final-admission)). Neither holds while the writer is contended. A debugger probe on a file-backed database with a held writer measured:

- cancel at 300 ms → `WithAdmissionTx` returned at 5.01 s;
- `bound` 100 ms → returned at 5.03 s.

**Cause (confirmed).** The modernc driver applies the DSN's `_busy_timeout` as `PRAGMA busy_timeout` (`modernc.org/sqlite@v1.58.0/sqlite.go:417–418`). On context cancellation the driver calls `sqlite3_interrupt` (`conn.go:729–735`). SQLite's default busy handler sleeps in a loop and does not check the interrupt flag, so the interrupt is seen only after the busy handler gives up at `busy_timeout`. The test goroutine dump in the debugger evidence shows the waiter inside `_sqlite3OsSleep` → `nanosleep`. The critic's probes against modernc v1.58.0 confirmed the premises this decision relies on.

**Effect.** Every write-lock-first wait ignores its context for up to 5 s:

- Stop and shutdown can be delayed by up to 5 s per contended writer wait. ADR-036 §3 rule 5 gives the drain of active runs 15 s in total.
- Any caller bound under 5 s is not honoured. The admission bound happens to equal `busy_timeout` today, so the admission's own figure was not visibly wrong, but its cancellation was.
- The Haul Now gate (ADR-045, on branch `fix/run-now-after-ending-impl`, not merged here) relies on runs ending promptly once their context is cancelled; a holder stuck in a writer wait keeps the gate longer.

The same driver behaviour applies to every write-lock-first site in the code (read on `origin/main` at `96d8dbd`):

| Site | How it takes the writer today |
|---|---|
| `queue.Store.WithAdmissionTx` (`internal/queue/retry.go`) | `BeginTx` + `UPDATE run SET id = id WHERE id = -1` |
| `queue.Store.WithRetryTx` (same file; about 30 callers in `internal/pipeline`) | same |
| `discovery.Engine.beginWriteTx` (`internal/discovery/engine.go`; the `beginTx` seam at line 60, callers near 860, 1035, 1128) | `BeginTx` + `UPDATE channel … WHERE 0` |
| `scheduler.Store.beginWriteTx` (`internal/scheduler/settings.go`) | `BeginTx` + `UPDATE scheduler_settings … WHERE 0` |
| proposal ingest (`internal/pipeline/proposal.go`) | `BeginTx` + `UPDATE run SET id = id WHERE 0` |
| `state` `reserveWriter` (`internal/state/playlist_guard.go`, two callers) | caller's `BeginTx` + `UPDATE run … WHERE id = -1` |
| `metadata.inWriteTxHeld` (`internal/metadata/searchindex.go`; reconcile, optimize, `Expire`, `Refresh`, `Upsert`) | dedicated `*sql.Conn` + `BEGIN IMMEDIATE` |
| `store.RecreateSearchIndex` (`internal/store/searchindex.go`) | dedicated `*sql.Conn` + `BEGIN IMMEDIATE` |
| `store.widenRunStatusCheck`, `store.widenFinalOutcomeChecks` (`internal/store/store.go`) | `BEGIN IMMEDIATE` during `ApplyMigrations` |

## Satisfies

No requirement changes. This decision restores architectural contracts that already exist; they are cited as plain text because they are architecture documents:

- ARS-021, *Writer not acquired at final admission*: request cancellation ends only the wait; the bound limits the wait; a reached bound is tagged by the scope and stays distinguishable from request cancellation. Realized by the bound-deadline rule, the outcome order and the admission row of the caller table below.
- ARS-021 / ADR-036 §3 rules 1 and 5: a cancelled run stops promptly enough for the 15 s drain budget. Realized for every write-lock-first wait; see "Limits" for writes outside this helper.
- ADR-027 Decision 11: `busy_timeout` (5 s) is the limit that protects other writers. Kept as the helper's total wait limit, now in wall time (a stated trade-off).
- ARS-020 §10.5: write-lock-first rules for dedicated connections (cleanup on the same connection, discard when closure is unconfirmed). Preserved and extended to the restore of `busy_timeout`.

## Decision drivers

1. **Cancellation and bounds are honoured promptly.** A wait ends as soon as the context ends or the bound passes, whatever SQLite is doing.
2. **The 5-second limit stays the protecting limit.** A writer that cannot get the lock within `store.BusyTimeout` still fails with a `SQLITE_BUSY`-classified error (ADR-027 Decision 11, ARS-021).
3. **No change to what happens once the lock is held.** Transactions, their contexts, statements and commits behave as today.
4. **No silently mis-configured pooled connection.** A connection must never return to the pool with a `busy_timeout` other than `store.BusyTimeout`; that would make unrelated writes fail at once.
5. **One rule, not eight copies.** The same defect exists at every write-lock-first site; the fix should be one tested mechanism with the smallest change to caller signatures.
6. **No dependence on driver internals.** Use only SQL and `database/sql`.

## Options and comparison

| Option | How it works | Why it wins or loses |
|---|---|---|
| **A. Poll on a dedicated connection with `busy_timeout = 0`, Go-side pauses with SQLite's back-off (chosen)** | Each attempt fails at once if the lock is taken. Between attempts the helper waits in a `select` on a timer and the contexts. Restore `busy_timeout` after acquisition. | Meets every driver. A cancel wakes the `select` at once and needs no interrupt. Fairness matches SQLite's handler because the pauses are the same. Cost: two `PRAGMA`s per transaction and a restore rule. |
| B. Same polling, but each attempt uses a short `busy_timeout` (for example 25 ms) and SQLite sleeps inside it | Go checks the context between attempts. | Works, but a cancel that arrives during an attempt waits for that attempt's sleep. To end it sooner the attempt would have to run under the cancellable context, which brings back `sqlite3_interrupt` and its "failed but executed" ambiguity. A wakes at once with no interrupt, at the same cost. Rejected. |
| C. Abandon the wait: run the acquisition in a goroutine and return on `ctx.Done()` | The caller returns at once; the abandoned attempt finishes later and rolls back. | The goroutine and its connection stay busy up to 5 s, may briefly take the writer after the caller left (delaying others), and `db.Close` at shutdown still waits for it. It hides the delay instead of removing it. Rejected. |
| D. An in-process writer mutex taken with `select` on the context before `BEGIN` | Go orders writers itself. | Every autocommit and deferred write would also have to take the mutex, or gated writers still meet those in SQLite's busy handler. A code-wide change with a new deadlock surface. Rejected. |
| E. Lower `busy_timeout` globally | Waits end sooner. | Weakens ADR-027 Decision 11: every other writer would fail sooner, a product trade-off. Rejected. |
| F. Custom busy handler that checks the context | Register a Go callback as SQLite's busy handler. | The driver exposes no busy-handler hook through `database/sql`; it would need driver-internal calls (driver 6). Rejected. |
| G. A second connection pool opened with `busy_timeout=0` for writers | No per-transaction `PRAGMA`s. | Every store constructor would need a second `*sql.DB`, and two pools change connection accounting and R9's cold-connection behaviour. Rejected; revisit only if the `PRAGMA` cost is measured as significant. |

**Pause cap.** Because a cancel wakes the `select` immediately, the longest pause affects only how soon a waiter notices that the lock was released, and therefore fairness, not cancellation latency. SQLite's own schedule (cap 100 ms) was chosen over a shorter 25 ms cap so that helper writers compete for a freed lock on the same terms as autocommit writers, which still use SQLite's handler. The cost is up to about 100 ms of extra latency after a release, inside the 5-second limit.

**Scope: queue admission only, or every write-lock-first site?** A queue-only fix would leave Stop and shutdown exposed at `WithRetryTx` (about 30 pipeline call sites, including finalization and Stop settlement), discovery pages and the search-index batches, and would leave seven copies of the old idiom. The shared helper costs about the same to build and is one tested mechanism. **Chosen: every write-lock-first site except the two startup migration steps.** Those run inside `ApplyMigrations` under `context.Background()` before the server serves anything; there is no cancellation to honour, and moving them would only add risk to a migration path.

## Contract for implementers

### Helper API (`internal/store`)

The Go spelling below is normative for behaviour; names may change only if every caller and test changes with them.

```go
// WriterWait describes one wait for SQLite's writer.
type WriterWait struct {
    Op     string        // required; low-cardinality log label, e.g. "queue_admission"
    Bound  time.Duration // 0 = no bound beyond the contexts and BusyTimeout; < 0 is a programming error
    Logger *slog.Logger  // nil = slog.Default()
}

// ErrWriterWaitBound: the wait's bound deadline passed before the lock was taken.
var ErrWriterWaitBound = errors.New("store: writer wait reached its bound")
// ErrWriterBusy: store.BusyTimeout passed before the lock was taken.
var ErrWriterBusy = errors.New("store: writer busy")

// BeginWriterTx returns a plain *sql.Tx that already holds the write lock.
// waitCtx ends the wait; txCtx owns the transaction (database/sql rolls it back
// when txCtx ends). Most callers pass the same context twice. The caller ends
// the Tx with Commit or Rollback as usual; nothing else is needed.
func BeginWriterTx(waitCtx, txCtx context.Context, db *sql.DB, w WriterWait) (tx *sql.Tx, waited time.Duration, err error)

// BeginImmediate returns a dedicated connection inside an open BEGIN IMMEDIATE
// transaction. The caller owns COMMIT/ROLLBACK, cleanup and Close under ARS-020 §10.5.
func BeginImmediate(ctx context.Context, db *sql.DB, w WriterWait) (conn *sql.Conn, waited time.Duration, err error)
```

`BeginWriterTx` returns a plain `*sql.Tx`, so callers that pass a `*sql.Tx` into existing `…Tx` functions, and the discovery `beginTx` seam (`func(context.Context) (*sql.Tx, error)`), keep their signatures. `BeginImmediate` exists because the search-index writers already own a raw-connection lifecycle (ARS-020 §10.5). Both share one acquisition loop.

### Acquisition rules

1. **Start and deadlines.** Record `start`. Two clock deadlines apply:
   - the **bound deadline**: the earlier of `start + Bound` (when `Bound > 0`) and `txCtx`'s deadline (when `txCtx` has one; `BeginWriterTx` only). It does not exist when neither does. A `txCtx` deadline that equals `waitCtx`'s deadline (for example `BeginWriterTx(ctx, ctx)`) is the caller's own deadline, not a bound: it is not folded in, and reaching it is reported as `waitCtx`'s `DeadlineExceeded` (row 1) every time, never `ErrWriterWaitBound`;
   - the **busy deadline**: `start + store.BusyTimeout`.
   Borrow the dedicated connection with `db.Conn` under a context that ends with `waitCtx` or at the earlier deadline.
2. **Disable the busy handler on this connection only.** Execute `PRAGMA busy_timeout = 0` under `context.WithoutCancel(waitCtx)`.
3. **Attempt.** `BeginWriterTx`: `conn.BeginTx(txCtx, nil)`, then the lock statement `UPDATE run SET id = id WHERE 0` on that transaction. (`run` exists from migration 001; its triggers are column-specific to other columns, so the statement fires none and does not load `title_search`.) `BeginImmediate`: `BEGIN IMMEDIATE` on the connection. Attempt statements run under `context.WithoutCancel(waitCtx)`: with `busy_timeout = 0` they do not block, and keeping the context out of them avoids `sqlite3_interrupt` and its "failed but executed" ambiguity. Cancellation is observed between attempts.
4. **Contended.** If the attempt fails with a primary result code of `SQLITE_BUSY` (5): close any transaction it opened (`Tx.Rollback`, or `ROLLBACK` tolerating "no transaction is active" for `BeginImmediate`), keep the error as the last busy error, and pause. Pauses follow 1, 2, 5, 10, 15, 20, 25, 25, 25, 50, 50 ms, then 100 ms for every later pause (SQLite's own back-off). Each pause is cut short at the earlier deadline and is a `select` on one reused timer, `waitCtx.Done()` and, for `BeginWriterTx`, `txCtx.Done()`.
5. **Any other attempt error** ends the wait at once with that error wrapped. It is not retried.
6. **Acquired.** Restore the connection: `PRAGMA busy_timeout = <store.BusyTimeout in ms>` under `context.WithoutCancel(waitCtx)` with a 1-second timeout, read back through `QueryRowContext`, which must return that value. Then, if `waitCtx` has ended, release the lock and return the `waitCtx` outcome (this keeps `WithAdmissionTx`'s rule that a request that ended during the wait is not admitted). Otherwise:
   - `BeginWriterTx` starts `go conn.Close()` and returns the `*sql.Tx`. `conn.BeginTx` holds the connection's internal close lock (`closemu`, read side) until the Tx ends, and `Conn.Close` takes the write side, so the goroutine blocks until `Commit`, `Rollback` or `database/sql`'s rollback when `txCtx` ends, and then returns the connection, already restored, to the pool. The goroutine lives exactly as long as the transaction. (Read in `database/sql` `Conn.grabConn` and `closemuRUnlockCondReleaseConn`; verified by the critic's probe.)
   - `BeginImmediate` returns the connection to its caller.

### Outcomes and errors

When a wait ends without the lock, the first matching row applies:

| Order | Outcome | Returned error | Notes |
|---|---|---|---|
| 1 | `waitCtx` ended | wraps `waitCtx.Err()`, and also `context.Cause(waitCtx)` when it differs | `errors.Is(err, context.Canceled)` keeps working; a stop cause such as `ErrRunStoppedByUser` is preserved. Checked first, so ARS-021's "request still live" qualifier stays exact. |
| 2 | the clock has reached the bound deadline | wraps `ErrWriterWaitBound` and the last busy error, if any | Decided by the clock, not by which channel woke the `select`. So when `txCtx` expires because its deadline *is* the bound (as in `WithAdmissionTx`), the outcome is still a bound. Never wraps `context.DeadlineExceeded`, so a bound stays distinguishable from a request deadline (ARS-021). If the bound deadline equals the busy deadline, this row wins. |
| 3 | `txCtx` ended (`BeginWriterTx` only) | wraps `txCtx.Err()` and its cause | Only a `txCtx` that ended for a reason other than its own deadline reaches this row. |
| 4 | the clock has reached the busy deadline | wraps `ErrWriterBusy` and the last busy error | `diag` still classifies it as `SQLITE_BUSY` through the wrapped `*sqlite.Error`. |
| 5 | other failure | wraps the cause | Pool, `PRAGMA` or non-busy SQLite error. |

The returned error carries only the outcome. A failure during the helper's own cleanup (rollback of an attempt, restore of `busy_timeout`, release) is logged by the helper at WARN with `op` and is **not** joined into the returned error, so `diag` never relabels a cancellation, bound or busy outcome as `sqlite_error`. The connection is still discarded under the hygiene rules. This narrows ARS-020 §10.5's "join any cleanup failure" for the acquisition phase only; the caller's own cleanup after acquisition keeps §10.5 unchanged.

With `Bound = 0` and live contexts, a writer gives up after `store.BusyTimeout` of wall time, plus at most one attempt and scheduling delay. ADR-027's writer check (a hold of at most 4 s must let the concurrent writer succeed) still holds: such a writer notices the release within one pause, at most 100 ms, so it acquires by about 4.1 s.

### Connection hygiene

- On every exit that does not hand the lock to the caller, after step 2 ran: close any open transaction on the same connection, restore `busy_timeout` under `context.WithoutCancel(waitCtx)` with a 1-second timeout, then release the connection synchronously.
- If the restore, its read-back or the transaction close cannot be confirmed, discard the physical connection (`conn.Raw` returning `driver.ErrBadConn`, as ARS-020 §10.5). A connection with `busy_timeout ≠ store.BusyTimeout` must never reach the pool.
- After a successful `BeginWriterTx`, the restore has already happened, so the connection that `go conn.Close()` returns to the pool is correct. Callers keep `defer tx.Rollback()`.

### Logging

The helper writes at most one outcome record per call, with `op`, `waited_ms` and `attempts`, never identifiers:

| When | Level | Message | Extra field |
|---|---|---|---|
| lock taken after waiting ≥ 1 s | INFO | `sqlite writer acquired after waiting` | |
| `waitCtx` or `txCtx` ended (rows 1 and 3) | INFO | `sqlite writer wait ended by cancellation` | `cause` = `canceled` or `deadline` |
| bound deadline reached (row 2) | WARN | `sqlite writer wait reached its bound` | `bound_ms` |
| busy deadline reached (row 4) | WARN | `sqlite writer wait reached busy_timeout` | |

A lock taken in under 1 s is not logged. Other failures are logged by callers, as today. A cleanup failure adds one WARN record, `sqlite writer wait cleanup failed`, with `op` and the diagnostic. Callers that already report lock wait (the search-index reconcile and optimize progress, the re-queue `lock_wait_ms`) use `waited`.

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

**`WithAdmissionTx` mapping.** If the request `ctx` has ended, return `ctx.Err()` (not admitted). Otherwise every error from the helper, whether `ErrWriterWaitBound`, `ErrWriterBusy`, a `txCtx` outcome or another failure to take the writer, is returned as `ErrAdmissionWriterUnavailable`, still wrapped with `diag.SQLiteBusy` as today. This matches the current code, which maps any failure to begin or lock with a live request to that error, and it keeps the busy classification when the bound is reached while waiting in `db.Conn`, before any attempt produced a busy error. The `context.AfterFunc`/`stop()` construction is no longer needed for the wait; it may stay only if it still serves the scope after acquisition.

The old no-op `UPDATE` statements and `reserveWriter` are removed. `discovery.Engine`'s `beginTx` seam keeps its signature.

## Consequences

- **Positive.** Stop, shutdown and every caller bound end a contended writer wait as soon as they fire. The admission's documented behaviour becomes true. One helper replaces seven copies of the write-lock-first idiom, and its tests cover all of them. No caller signature changes.
- **Positive.** Waits no longer involve `sqlite3_interrupt`, so a cancelled wait no longer leaves an interrupted connection for `database/sql` to discard.
- **Negative: the 5-second limit is now wall time.** SQLite's handler counted only time it slept, so on a CPU-starved host a waiter could stay in the queue for well over 5 s of wall time. The helper gives up at 5 s of wall time. A concurrent writer, for example a Discard, queued behind a hold close to 5 s (such as a long re-queue phase B, ADR-027 Decision 11) may now fail with `SQLITE_BUSY` on a loaded host where it used to wait it out. ADR-027's tested guarantee (a hold of at most 4 s lets the writer succeed) still holds. Counting only the helper's pause time would restore the old behaviour exactly; it was not chosen because a wall-time limit is what callers can reason about. **Revisit** if a production log shows `sqlite writer wait reached busy_timeout` behind a hold under 5 s.
- **Negative.** Two extra `PRAGMA` statements per write-lock-first transaction (microseconds each, on an already-borrowed connection). A restore rule that must hold on every exit; it is enforced by discard-on-doubt and tested. One short-lived goroutine per `BeginWriterTx` transaction, bounded by the transaction's life.
- **Neutral.** Lock fairness is unchanged: the helper pauses on SQLite's own schedule, and neither it nor SQLite's handler is first-come-first-served. The search-index batch yield (ARS-020 §10.10) is unaffected.
- **Limits.** Writes outside this helper keep SQLite's behaviour: autocommit statements and transactions that write a table first (for example `state.Machine`'s terminal writers and `CleanupExpired`) still wait up to 5 s without seeing cancellation. These run mostly under detached, bounded finalization contexts where cancellation is not wanted. **Revisit** if a production log or test shows Stop or shutdown delayed by such a write, by moving that write onto the helper.
- **Haul Now gate (ADR-045).** Its gate wait is in memory and context-aware already; this decision does not change it. It shortens a holder's post-cancel path when the holder is waiting for the writer. ADR-045's worst-case figures, which assume a 5-second `busy_timeout` wait, remain valid upper bounds.

## Confirmation

**Ready for implementation:** the mechanism, scope, error mapping, connection hygiene and logging are settled above. **Implemented conformance** needs these tests, all on a file-backed database opened with the real `store.Open` DSN, with a second connection holding `BEGIN IMMEDIATE`, and synchronization at the lock boundaries (no sleeps as proof of contention). The windows are wide enough for a loaded host and `-race`, and still far from the old 5-second behaviour:

1. **Cancel.** `BeginWriterTx` and `BeginImmediate` each wait; cancel `waitCtx` 300 ms in. The call returns `errors.Is(err, context.Canceled)` no earlier than the cancel and no later than 1.5 s after the start (the probe's old result was 5.01 s). Repeat through `WithAdmissionTx`: it returns `ctx.Err()`, not `ErrAdmissionWriterUnavailable`, and `fn` never runs.
2. **Bound.** `Bound` 100 ms: returns `ErrWriterWaitBound`, wrapping a `SQLITE_BUSY` error, no earlier than 100 ms and no later than 1.5 s after the start; not `errors.Is(err, context.DeadlineExceeded)`. Through `WithAdmissionTx` with `bound` 100 ms, whose `txCtx` expires at the same moment: `ErrAdmissionWriterUnavailable` in the same window, classified `SQLITE_BUSY` by `diag` (the probe's old result was 5.03 s).
3. **Busy limit.** No bound, live contexts, writer held past `store.BusyTimeout`: returns `ErrWriterBusy`, classified `SQLITE_BUSY` by `diag`. The wall time is at least `store.BusyTimeout` and at most `store.BusyTimeout` + 1 s.
4. **Acquisition after release.** The holder commits at about 200 ms: the waiter acquires no earlier than the release and no later than 1 s after it, `waited` is at least the hold, and its transaction commits a real write.
5. **Restore and release.** With `db.SetMaxOpenConns(1)`, after each outcome (acquired then committed, acquired then rolled back, acquired then `txCtx` cancelled, cancelled wait, bound, busy limit), the next borrow succeeds and `PRAGMA busy_timeout` on it reads `store.BusyTimeout` in ms. This also proves that `go conn.Close()` returned the connection after `Commit` and after `Rollback`. A fault hook that makes the restore fail must cause the connection to be discarded (a new physical connection is opened next), and the returned error must still be the outcome, not the cleanup error.
6. **No early release of the scope.** `WithAdmissionTx`: cancelling the request *after* acquisition neither rolls back nor interrupts `fn` (existing ARS-021 test stays green).
7. **Logging.** Records and levels match the table, one outcome record per call; none for an uncontended acquisition.
8. **Existing suites.** ARS-020 R9 (cold-connection writer contention), ADR-027 P1's writer check, the ARS-021 admission-fence tests, the discovery tests that count `beginTx`, and `go test -race ./...` pass unchanged.

**Owner:** the coder implementing this decision; review by the reviewer before merge. **Reconsider** if the `PRAGMA` cost is measured as significant on a hot path (option G), if the modernc driver gains a context-aware busy handler (option F), if a production log shows the wall-time limit failing a writer behind a hold under 5 s, or if a production log shows cancellation delayed by a write outside the helper (see Limits).

## Implementation notes

Implemented as specified: `internal/store/writer.go` holds `WriterWait`, `ErrWriterWaitBound`, `ErrWriterBusy`, `BeginWriterTx` and `BeginImmediate`, and the eight caller sites in the table above use them (the two migration steps keep their plain `BEGIN IMMEDIATE`). Conformance tests 1–5 and 7 are in `internal/store/writer_test.go`; the `WithAdmissionTx` parts of tests 1, 2 and 6 are in `internal/queue/admission_tx_test.go`.

One consequence for tests only: `go conn.Close()` returns the connection to the pool a moment *after* `Commit` or `Rollback` returns. On a file-backed database a statement in that moment opens another connection to the same file, which is harmless. Every `:memory:` connection is a separate, empty database, so `storetest.Open` now limits its pool to one connection; a statement after `Commit` then waits for the returned connection instead of opening an empty database.

## Revision after critic review (2026-12-11)

The critic reviewed `72d952d` and returned SOUND WITH CHANGES; the core premises were confirmed by probe against modernc v1.58.0. All six findings were accepted:

| Finding | Change |
|---|---|
| F1 (major): `WithAdmissionTx`'s `txCtx` deadline equals the bound, so the outcome order reported `DeadlineExceeded` instead of `ErrWriterWaitBound`, breaking ARS-021 | The bound deadline is the earlier of `start + Bound` and `txCtx`'s deadline, decided by the clock and checked before the `txCtx` row. `WithAdmissionTx` also maps every helper error with a live request to `ErrAdmissionWriterUnavailable`. |
| F2 (major): `WriterTx` would leak the dedicated connection through the discovery `beginTx` seam, which returns a bare `*sql.Tx` | `BeginWriterTx` returns a plain `*sql.Tx` and starts `go conn.Close()`, which returns the connection when the Tx ends. `WriterTx` and all signature changes are removed. No defect found in the critic's approach (checked in `database/sql`). |
| F3: test windows too tight for a loaded host | Windows widened, each with a lower limit. |
| F4: a cancel wakes the `select` at once, so the 25 ms cap affected only re-acquisition and fairness | Latency claims corrected. The pause schedule is now SQLite's own back-off (cap 100 ms), so fairness is unchanged. Option B's rejection reason corrected. |
| F5: `PRAGMA`s must not be cancellable, and cleanup errors must not relabel a cancellation | Both `PRAGMA`s run under `WithoutCancel`. Cleanup errors are logged, not joined. `WithAdmissionTx` keeps its `diag.SQLiteBusy` wrap, which also covers a bound reached in `db.Conn`. |
| F6: the wall-time 5 s limit is stricter than SQLite's sleep-time count | Listed as a negative consequence with a revisit trigger. The `[unverified]` tag on option F was dropped. |

## Derived from

- [ARS-021 — Authorization State, Dispatch and Send Guard](../spec/ars-021-authorization-state-dispatch-and-send-guard.md), *Writer not acquired at final admission*.
- [ARS-020 — Video Search API and Queries](../spec/ars-020-video-search-api-and-queries.md) §10.5, write-lock-first transactions.
- [ADR-027 — Re-queue Stranded Videos](adr-027-requeue-stranded-videos.md) Decision 11, `busy_timeout` as the protecting limit.
- [ADR-036 — Asynchronous Startup Resume and Shutdown Interruption](adr-036-asynchronous-startup-resume-and-shutdown-interruption.md) §3, shutdown drain budget.
