---
type: decision
title: ADR-045 — Admission Waits Briefly for a Haul That Has Already Ended
description: Haul Now, Discard, Mark as ended and Requeue are refused as production_run_active only while a haul is genuinely working; when the production lock's holder has already committed its terminal state, they wait for the lock instead of refusing, logging a WARN if the wait passes 2 seconds. A production gate records its holder's run and an ended mark set at the terminal commit.
tags: [architecture, decision, runs, manual, concurrency, admission, run-now, defect]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-11. Implemented 2026-12-11 on branch `fix/run-now-after-ending-impl`; the realization and its deviations are in [ARS-013 §10](../spec/ars-013-run-initiation-schema-and-api.md#10-implementation-record-and-deviations). It refines the refusal rule of [ADR-022](adr-022-run-now-resumes-time-limit-interrupted-manual-run.md) Decision 2. **Revised 2026-12-11 after critic review (SOUND WITH CHANGES):** the ended mark now fires at the terminal `UPDATE` itself, through a commit observer carried on the execution context, and no longer after the terminal writer returns. See [Revision after critic review](#revision-after-critic-review-2026-12-11). The exact contract and tests are in [ARS-013 §2.2.1](../spec/ars-013-run-initiation-schema-and-api.md#221-production-gate-and-the-ending-wait-added-2026-12-11-adr-045).

## Decision

An admission (Haul Now, Discard, Mark as ended, Requeue) now refuses with `production_run_active` only when a haul is genuinely still working. If the production lock is held by a registered production run whose terminal state is already committed, the admission waits for the lock until the holder releases it, or until the admission's own context ends, and then proceeds as usual. The wait never turns into a concurrent-run refusal. If it passes **2 seconds**, the admission logs one WARN and keeps waiting. If it reaches **30 seconds**, the holder is treated as stalled: the admission returns `503 production_ending_stalled` (“The previous haul is still finishing. Try again in a moment.”) and logs an ERROR, never a `409`. *(Revised 2026-12-11 twice: for [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23, where the first version refused with `409` at 2 s; and on the critic's recheck, which added the 30 s bound, accepted by General.)* The admission still refuses at once when:

- the holder's haul is still running, or
- the holder has no registered production run (a Discard, Mark as ended or Requeue in progress, a scheduled run being created, or a queue retry before its run exists).

The waiting is realized as follows:

- **A production gate.** A small `productionGate` replaces `productionMu sync.Mutex`. It still admits one holder at a time. Under one internal mutex it also records which run holds it, whether that run has ended, and a channel that is closed when the gate is released.
- **An ended mark, set at the terminal commit.** The mark is set as soon as the run's terminal row is visible to other readers: right after the terminal `UPDATE` reports one row affected, before any further read or write. It covers completed, failed, stopped and interrupted, on every path. It lives on the run's control and, when that run holds the gate, on the gate.
  - The `state.Store` autocommit terminal writers (`CompleteRun`, `FailRunWithScanOutcome` and so `FailRun`, `InterruptRun`, `InterruptRunWithCause`) call a commit observer that the pipeline puts on the execution context at each production entry point. The `Machine` methods pass the context through, so the observer fires before `CompleteRun`'s `GetRun` and before `FailRunWithScanOutcome`'s `RecomputeRunCounters` and `GetRun`.
  - The transactional stop settlement (`settleStopProtecting`) marks the run right after its transaction commits, as before.
  - *(Until the 2026-12-11 revision this bullet said the mark is set "right after its terminal commit succeeds" by the terminal writer's caller. That point is about 270 µs after the row is visible.)*
- **Wake-up on release.** The waiting admission wakes when the gate is released. It does not poll, and it does not read the database while it waits.

The lock still covers the terminal commit and everything after it, including the post-commit reads and the counter recompute of a failed run, so no rule about what happens under the lock changes. Only the answer to a press that arrives in that last moment changes.

**Example.** Run 52's terminal `UPDATE` commits `completed`, and Run Detail shows *Completed*. About 100 µs later, while run 52's goroutine is still reading the row back and has not yet broadcast `run.completed` or unregistered its control, the owner presses Haul Now. Today that press gets `409 production_run_active`. With this decision, the press sees that the gate holder is run 52 and that run 52 has ended. It waits about 200 µs until the gate is released, then takes it and starts run 53: `202 {"run_id":53,"status":"running","admission":"started"}`. The log has one INFO line, `production admission waited for an ended run`, with `action=run_now ended_run_id=52 waited_us=196`. A press during run 52's discovery is still refused at once, as before.

## Problem

The debugger confirmed the defect with a deterministic hook placed right after the terminal commit. The evidence is in the session scratch directory `runnow-race/evidence/`: `dbg_window_integration_test.go`, and a throwaway prototype in `run_now.prototype.go.txt`.

The terminal row becomes visible when the terminal `UPDATE` commits. The holder releases `productionMu` only after these things finish, in this order:

1. the rest of the terminal writer: `machine.CompleteRun` reads the row back with `GetRun`; `machine.FailRunWithScanOutcome` also runs `RecomputeRunCounters`, a database write, before `GetRun`;
2. the terminal broadcast;
3. `finishRun` (stop settlement when a stop was accepted, then `unregisterRun` and cancel);
4. the deferred `Unlock` of `Execute`, `RunNowAdmission.Execute` or `RetryQueueEntry`.

`AdmitRunNow` uses `TryLock`, so a press in that window gets `ErrProductionRunActive` (HTTP 409). The window has two parts, and both grow under load:

- **Commit to writer return:** about 270 µs median, 214–451 µs, for `completed`. This was measured by the critic's probe over 30 runs (`gap_probe_test.go.txt` in the critic's session scratch directory).
- **Writer return to release:** about 10–25 µs, measured by the debugger (step 2 onward).

The whole window is therefore about 0.23–0.48 ms on an idle host. *(Correction 2026-12-11: this ADR first gave only the 10–25 µs second part, and so placed the mark where it would have closed only about 6 % of the window.)* Two named end-to-end tests observe it as intermittent 409s:

- `TestE2E_CompletedProductionImmediatelyAcceptsProposal` (`e2e/completion_proposal_race_test.go`);
- `TestRequeueStrandedJourneyOverHTTP` (`cmd/server/requeue_stranded_composition_integration_test.go`), where Requeue is pressed right after the run is seen to end.

Discard (`internal/pipeline/discard.go`), Mark as ended (`end_legacy.go`) and Requeue (`requeue.go`) use the same `TryLock` refusal. Mark as ended, Requeue and the Requeue preview also treat any registered production run as active (ARS-016 step 3, ARS-017 §4), so they have the same window. The scheduler's catch-up check, `ProductionRunActive`, reads the same lock.

**Product meaning (relayed in the architecture assignment of 2026-12-11):** once a haul reads terminal anywhere the owner can see it, Haul Now must not be refused because of that haul. This ADR applies the same rule to the other three user actions that refuse with the same code, because the owner sees the same contradiction there. *(Updated 2026-12-11.)* The specifier has recorded this as [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23. AC23 adds that the answer “may take a little longer while that bookkeeping finishes, but it is never a refusal because of the ended run”, and that a run that has not yet saved a terminal status is still refused at once. It also extends the rule to Discard, and in its derivation to Mark as ended (BR-036 AC9) and Re-queue (BR-037 AC2). AC6 is unchanged.

## Satisfies

| Obligation | How |
|---|---|
| Owner's product meaning (above), recorded as [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23; BR-017 AC6 and AC12 | Refusal only for genuinely active production. No overlap: the gate admits one holder, and a waiting admission takes it only after release. AC12's refusal order is unchanged. |
| BR-017 AC20–21 (Discard refusals, all-or-nothing against a press) | Discard uses the same admission helper. The initiation section (formerly `initiationMu`, now a context-aware semaphore) still serializes Discard against a press. |
| [ADR-025](adr-025-stop-active-run-and-deferred-handoff.md) (BR-035 AC14) and rule 4 | Stop settlement still runs under the lock the executing run holds. The ended mark for a stopped run is set after that settlement commits. |
| [ADR-027](adr-027-requeue-stranded-videos.md) and [ARS-017](../spec/ars-017-requeue-stranded-videos.md) §4 | Requeue still runs with the initiation section and the gate held and no live production run registered. An ended run no longer counts as live. |
| [ARS-016](../spec/ars-016-mark-legacy-run-as-ended.md) step 3 | Same: an ended registered run is not live. |

## Decision drivers

1. **Product meaning.** Do not refuse because of a haul that already reads terminal.
2. **Keep the exclusion.** The lock must keep covering the terminal commit, stop settlement and everything the holder does after it (ADR-025 AC14, ADR-027 rule 4). There must never be two holders.
3. **Keep fast genuine refusals.** ADR-022 chose an immediate, predictable 409 while a haul works, and test A6 asserts it. A press during a running haul must not get slower.
4. **Cancellable, observable and bounded, never a false refusal.** The wait ends when the gate is released, when the admission's context ends, or at 30 s with a server-fault answer (`503 production_ending_stalled`). A long wait is logged, not converted into a concurrent-run refusal, because AC23 forbids refusing on account of the ended run. Queued admissions also honour their clients' disconnects. *(Until 2026-12-11 this driver read “Bounded and cancellable”, and the wait ended with a refusal at 2 s.)*
5. **Least machinery.** Use in-memory state the pipeline already owns, with no new store and no polling of the database.

## Options and comparison

| Option | Mechanism | Verdict |
|---|---|---|
| **Mark point M1: commit observer on the execution context (chosen, 2026-12-11)** | `state.WithTerminalCommit(ctx, fn)`. The four autocommit `Store` terminal writers call `fn(runID, status)` right after the `UPDATE` reports one row. The pipeline installs it once at each production entry point (`executeHeld`, `RetryQueueEntry`). The finalization context keeps the value, because `WithoutCancel` preserves values. | **Chosen.** No signature changes. It fires for every terminal writer on that execution, including future ones. It does not depend on `Machine` and the pipeline sharing one `*Store`; `NewPipeline` takes them as separate arguments. Simulations, startup recovery and other callers without the value are unaffected. Cost: the callback is implicit, so test A12 enumerates the endings. |
| Mark point M2: a hook field on `state.Store` | `Store.SetTerminalCommitHook(fn)`, set at wiring. | Rejected. `NewPipeline` receives the `Machine` and the `Store` separately, so a hook on one instance can miss writes through another. It is mutable state on a shared store that every caller, including simulations, would trigger. |
| Mark point M3: split `Machine.CompleteRun` and `FailRunWithScanOutcome` | The pipeline calls the `UPDATE` step, marks, then calls a separate read-back and recompute step. | Rejected. It moves finalization orchestration into the pipeline and changes the methods that simulations and tests use. M1 gives the same mark point without that change. |
| Mark point M0: after the terminal writer returns (the first version of this ADR) | The caller marks after `machine.CompleteRun` returns. | Rejected after the critic's measurement: it covers about 6 % of the window, so the end-to-end tests would still get 409s. |
| **A. Gate with holder identity, ended mark, wake-up on release (chosen)** | `productionGate{held, holderRun, holderEnded, released}` under one mutex. The mark is set at the terminal commit (M1 below). Admission waits on `released` only when `holderEnded`, until release or until ctx ends, with a WARN after 2 s. | **Chosen.** It meets every driver. The waiter reads the holder and gets its wake-up channel in one atomic step, so no wake-up is lost. A genuine refusal still costs one mutex read. |
| B. The debugger's prototype: `TryLock` polling every 50 µs for up to 2 s, reading `run.status` for every registered run | Polls the lock and the database. | Rejected. It busy-polls and reads SQLite every 50 µs. The registry is the wrong question: it also holds a scheduled run created by `StartRun` that is not executing yet. Its "all registered runs ended" test passes when the holder is not a registered run at all, as soon as the registry is empty. It also cannot tell which run holds the lock. |
| C. Release the lock right after the terminal commit | Moves the unlock before the broadcast and `finishRun`. | Rejected. `finishRun` performs the stop settlement under the lock (ADR-025 AC14). Each entry point would need its defers reordered. The next run's `run.started` could be broadcast before the previous run's `run.completed`. This weakens driver 2 to save microseconds. |
| D. Wait up to 2 s for every press | `Lock` with a timeout regardless of the holder's state. | Rejected. A press during a working haul would get its 409 2 seconds late, which loses driver 3 for nothing, because that haul runs for minutes. |
| E. Retry on 409 in the server handler or the SPA | Retries the refusal. | Rejected. The handler cannot tell genuine from ending without the same holder information. The SPA cannot fix API consumers or e2e tests, and the product meaning is the server's. |
| F. `chan struct{}` semaphore with a separate holder record | Acquire by sending on a channel with `select`. Holder fields sit under a second mutex. | Viable but rejected. The holder record would be updated in a separate step after acquisition, so a waiter could pair a stale holder with a fresh state. Option A keeps both in one critical section at about the same size. |
| G. Status quo | Keep refusing. | Rejected: it violates the product meaning. |

## Consequences

**Positive**

- A press, Discard, Mark as ended or Requeue right after a haul ends now proceeds.
- A time-limit interruption followed by an immediate Haul Now resumes that run instead of being refused.
- The scheduler's catch-up check and the Requeue preview use the same definition of "genuinely working".

**Negative and limits**

- A new internal gate type replaces `sync.Mutex`. It is used in ten functions, and the coder list in ARS-013 §2.2.1 covers each of them.
- The ended mark depends on two things: the commit observer being installed at each production entry point, and the four autocommit `Store` terminal writers calling it. The transactional stop settlement marks explicitly. An entry point or writer that misses it keeps today's refusal for that ending. That fails safe, but it is a defect, and test A12 enumerates the endings to catch it.
- The observer runs on the holder's goroutine, inside the `Store` writer. It must not block and must not touch the database. It takes only `runsMu`, `runControl.mu` and `gate.mu`, one at a time, and no terminal writer is called while any of these is held. A12 runs with `-race` under a test timeout to catch a deadlock.
- While a press waits (in practice a fraction of a millisecond), it holds the initiation section (formerly `initiationMu`). A concurrent Discard, Mark as ended or Requeue waits behind it.
- Post-commit work is **not** only in memory. A completed run reads its row back. A failed run also recomputes its counters, a database write, which can wait for SQLite's writer lock for up to `busy_timeout` (5 s) when another writer holds it. Each finalization write is also bounded by the 5-second finalization context. A press in that rare contended case waits correspondingly longer, logs WARN `production admission still waiting for an ended run` after 2 s, and is then admitted. It is not refused. *(Corrections 2026-12-11: the first version said post-commit work was in-memory only, which is false for failed runs, and refused with `409` at 2 s, which [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23 forbids.)*
- If a holder ever hangs after its terminal commit (a defect), a press waits at most 30 s and then gets `503 production_ending_stalled`, with an ERROR log. Admissions queued behind it on the initiation section give up as soon as their own client disconnects, because the section is now a semaphore taken with `select` on `ctx.Done()`. *(Until the 2026-12-11 recheck, a press waited until its client gave up, and queued admissions waited on `initiationMu` regardless of their clients.)*
- The ended mark now precedes the writer's own read-back. If that read-back or the recompute then fails, the row is still terminal and the mark stays set, which is correct: what the owner sees is the committed row.
- When an ended holder releases the gate, a blocked scheduler `Execute` or queue retry can win it. The press then sees a genuinely working haul and is refused. That is correct.

**Neutral**

- The HTTP contracts, closed codes and refusal order are unchanged. No migration.
- The catch-up check no longer skips a missed slot because of a haul in its last microseconds. The debugger judged the old skip harmless. Proceeding instead means `StartRun` blocks for microseconds on the gate.

## Confirmation

ARS-013 §8.3 tests A12–A21 and the two named end-to-end tests, run repeatedly under load with zero 409s. Load-bearing tests:

- an ending matrix with a hook placed right after each terminal commit;
- immediate refusal for a running haul and for holders with no registered run;
- a long wait that logs a WARN and is still admitted;
- a holder stalled past the 30 s bound: `503 production_ending_stalled`, an ERROR log and no second holder;
- a queued admission whose client disconnects returns without taking the initiation section;
- context cancellation while waiting;
- no ended mark when the terminal commit fails;
- a race with a blocked scheduler `Execute` under `-race`, where exactly one holder is ever observed.

**Revisit if:**

- a production log shows the still-waiting WARN or the stalled ERROR, in which case investigate the holder's post-commit work;

- post-commit work under the lock ever grows to include I/O;
- a timeout WARN is seen in production logs;
- more than one process can hold production.

## Related

- [ADR-022](adr-022-run-now-resumes-time-limit-interrupted-manual-run.md) Decision 2, refined; dated pointer there.
- [ARS-013](../spec/ars-013-run-initiation-schema-and-api.md) §2.2 and §2.2.1: the exact contract and tests.
- [ARS-014](../spec/ars-014-discard-unusable-time-limit-run.md), [ARS-016](../spec/ars-016-mark-legacy-run-as-ended.md), [ARS-017](../spec/ars-017-requeue-stranded-videos.md): dated pointers at their lock steps.

## Revision after critic review (2026-12-11)

The critic found the gate sound but the mark too late. The changes:

1. **Mark point.** The mark fires at the terminal `UPDATE` through the commit observer M1, not after the writer returns (Decision, Problem, Options).
2. **Test seam at the commit.** The A12 and A21 seam is the commit observer itself. From inside the seam, A21 asserts that the row reads terminal and that a press is not refused (ARS-013 §8.3).
3. **Other readers of the registry.** Filtering ended controls out of `registeredRunIDs` also changes:
   - `ExecutingRuns` (`internal/pipeline/end_legacy.go:125`), which supplies the `executing` field of every run read (`internal/server/run_control.go:170`);
   - `EndableRuns` (`end_legacy.go:237`).

   **Decided:** `executing` becomes false once the run's terminal row is committed. The run no longer does work that the owner can act on, Stop is only offered for a saved `running` status, and a terminal row with `executing: true` would contradict itself. An ended production run also no longer suppresses an endable legacy run. Both are added to test A19.
4. **Control lifecycle invariant.** A run's control is unregistered before the gate is released. `finishRun` runs inside the entry point, before its deferred `Unlock`, and `RunNowAdmission.Release` unregisters before unlocking. `registerRun` replaces a control it finds already ended with a fresh one, logging WARN `run control replaced after end`. Under the unexported test flag `strictControls` it panics instead.
5. **Follow-up finding, not part of this decision (pre-existing).** `machine.FailRunWithScanOutcome` can return an error after `failed` is committed: its `RecomputeRunCounters` or `GetRun` can fail. `retainThenFail` then calls `interruptAuthorityRun`, and `Store.InterruptRun` (`internal/state/store.go:287–299`) overwrites `failed` with `interrupted`. That `UPDATE` is guarded only by `stop_requested_at IS NULL`, not by status. So a committed terminal `failed` can become `interrupted`, and the run becomes resumable by startup recovery. Owner: architect, for a separate decision (for example, guard `InterruptRun` with `status = 'running'`, or have `retainThenFail` check the committed status). Not blocking ADR-045: the ended mark is already set by the first commit, and `interrupted` also reads terminal for an admission.
6. **Coder list.** It now includes migrating the 21 test references to `productionMu` in 5 files and loosening A15's upper bound under `-race` and load (ARS-013 §2.2.1 and §8.3).

## Findings

| Finding | Disposition | Owner | Blocks? |
|---|---|---|---|
| A committed `failed` row can be overwritten as `interrupted` when `FailRunWithScanOutcome` errors after its commit (item 5 above). | Pre-existing. Recorded for a separate decision. | Architect (follow-up) | No |
| A failed run's post-commit recompute can wait up to `busy_timeout` (5 s) under writer contention. | The press waits and is admitted. A WARN after 2 s makes the wait visible; it is not refused (AC23). *(The first disposition, “accepted residual 409”, is withdrawn.)* | Architect | No |
| The owner's rule is not yet recorded in BR-017. | **Resolved 2026-12-11:** recorded as BR-017 AC23 (`fbed265`, `fe1ebf9`). This ADR was aligned with it, so the 2 s bound is now a WARN threshold, not a refusal. | Specifier | No |
| BR-017's AC23 test line presses Run Now and Discard at once after a run ends and says “no answer is a concurrent-run refusal”. If Run Now wins `initiationMu` first and *starts a new run*, the Discard then meets that new, genuinely working run and is refused `production_run_active`. AC23's own text allows this (“another run that is still working”), and so does AC21's ordering. The test line is stricter than the criterion in that interleaving. When a discardable run exists, Run Now is refused `resume_unavailable` (AC11) and cannot start a run, so the conflict arises only when there is no discardable run. | **Resolved 2026-12-11** (`68b61ff`): the specifier changed the AC23 verification so that the presses are made one at a time. The design follows the AC text unchanged. | Specifier | No |

## Alignment with BR-017 AC23 (2026-12-11)

After the critic revision, the specifier recorded the owner's rule as BR-017 AC23. AC23 says the answer may take a little longer but is *never* a refusal because of the ended run. The first version of this ADR refused with `409 production_run_active` when the wait reached 2 s, so it is changed:

- the wait ends only on the gate's release or the admission's context;
- at 2 s it logs WARN `production admission still waiting for an ended run` once, and keeps waiting;
- Requeue's existing 2-minute detached deadline maps a context end to its existing not-applied response;
- request-bound admissions treat a context end as a client abort.

Driver 4, the consequences, the findings and ARS-013 §2.2.1 (helper, observability, test A15) are updated. The gate, the mark point and the refusal rule for a working haul are unchanged.

## Critic recheck (2026-12-11): SOUND, with one recommended change, accepted by General

The critic found the decision sound at `75a2122` and the observer coverage complete. It recommended a bound, which General accepted. The resulting changes:

1. **Bounded wait.** The wait is bounded at 30 s. The legitimate worst case is about 10–15 s: a 5-second finalization context per write, SQLite's 5-second `busy_timeout` on the failed run's counter recompute, and the retry or interrupt fallback. 30 s is about 2–3 times that. At the bound, the admission returns `ErrProductionEndingStalled`:
   - it is mapped to `503` with code `production_ending_stalled` and the message “The previous haul is still finishing. Try again in a moment.”;
   - the pipeline logs an ERROR, and the answer is never `409`;
   - the WARN at 2 s stays.

   Requeue keeps its 2-minute detached context, with the 30 s bound inside it. **This satisfies [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC23:** the 503 is a server-fault answer about a stalled previous haul, not a concurrent-run refusal (“a haul is already running”). It occurs only when post-commit work exceeds its own bounds, which is a defect. Test A15b covers it.
2. **Context-aware initiation section.** `initiationMu` becomes a one-slot semaphore taken with `select` on `ctx.Done()`, so admissions queued behind a waiting one honour their clients' disconnects. Test A16b covers it.
3. **Idempotent mark.** An error from `RowsAffected()` means no mark. Closing `ended` uses a `sync.Once`, so the observer may fire twice for one run without a panic. That happens when the first `CompleteRun` commits, its `GetRun` fails and the retry matches again, and on the pre-existing failed→interrupted path. Test A17 (c)–(e) covers both.

**Designer follow-up (resolved 2026-12-12):** the designer's copy for `503 production_ending_stalled` on Haul Now, Discard, Mark as ended and Re-queue is in the [admin interface design](../../design/design-spec/yuhaul-admin-ui-design.md) (`aec209e`), and the web shows it. The web branches on the code; the server message above is only a fallback for other clients.
