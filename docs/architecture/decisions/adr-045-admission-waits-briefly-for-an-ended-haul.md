---
type: decision
title: ADR-045 — Admission Waits Briefly for a Haul That Has Already Ended
description: Haul Now, Discard, Mark as ended and Requeue are refused as production_run_active only while a haul is genuinely working; when the production lock's holder has already committed its terminal state, they wait up to 2 seconds for the lock instead of refusing. A production gate records its holder's run and an ended mark set by every terminal writer after its commit.
tags: [architecture, decision, runs, manual, concurrency, admission, run-now, defect]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-11. Not implemented. It refines the refusal rule of [ADR-022](adr-022-run-now-resumes-time-limit-interrupted-manual-run.md) Decision 2. The exact contract and tests are in [ARS-013 §2.2.1](../spec/ars-013-run-initiation-schema-and-api.md#221-production-gate-and-the-ending-wait-added-2026-12-11-adr-045).

## Decision

An admission (Haul Now, Discard, Mark as ended, Requeue) now refuses with `production_run_active` only when a haul is genuinely still working. If the production lock is held by a registered production run whose terminal state is already committed, the admission waits for the lock for up to **2 seconds**, honouring its context, and then proceeds as usual. The admission still refuses at once when:

- the holder's haul is still running, or
- the holder has no registered production run (a Discard, Mark as ended or Requeue in progress, a scheduled run being created, or a queue retry before its run exists).

The waiting is realized as follows:

- **A production gate.** A small `productionGate` replaces `productionMu sync.Mutex`. It still admits one holder at a time. Under one internal mutex it also records which run holds it, whether that run has ended, and a channel that is closed when the gate is released.
- **An ended mark.** Every terminal writer sets this mark right after its terminal commit succeeds. The writers are completed, failed, stopped and interrupted, on every path. The mark lives on the run's control and, when that run holds the gate, on the gate.
- **Wake-up on release.** The waiting admission wakes when the gate is released. It does not poll, and it does not read the database while it waits.

The lock still covers the terminal commit and everything after it, so no rule about what happens under the lock changes. Only the answer to a press that arrives in that last moment changes.

**Example.** Run 52 commits `completed`, and Run Detail shows *Completed*. About 20 µs later, while run 52's goroutine is still broadcasting `run.completed` and unregistering its control, the owner presses Haul Now. Today that press gets `409 production_run_active`. With this decision, the press sees that the gate holder is run 52 and that run 52 has ended. It waits about 20 µs until the gate is released, then takes it and starts run 53: `202 {"run_id":53,"status":"running","admission":"started"}`. The log has one INFO line, `production admission waited for an ended run`, with `action=run_now ended_run_id=52 waited_us=21`. A press during run 52's discovery is still refused at once, as before.

## Problem

The debugger confirmed the defect with a deterministic hook placed right after the terminal commit. The evidence is in the session scratch directory `runnow-race/evidence/`: `dbg_window_integration_test.go`, and a throwaway prototype in `run_now.prototype.go.txt`.

The holder releases `productionMu` only after three things finish, in this order:

1. the terminal broadcast;
2. `finishRun` (stop settlement when a stop was accepted, then `unregisterRun` and cancel);
3. the deferred `Unlock` of `Execute`, `RunNowAdmission.Execute` or `RetryQueueEntry`.

`AdmitRunNow` uses `TryLock`, so a press in that window gets `ErrProductionRunActive` (HTTP 409). The window was measured at about 10–25 µs and grows under load. Two named end-to-end tests observe it as intermittent 409s:

- `TestE2E_CompletedProductionImmediatelyAcceptsProposal` (`e2e/completion_proposal_race_test.go`);
- `TestRequeueStrandedJourneyOverHTTP` (`cmd/server/requeue_stranded_composition_integration_test.go`), where Requeue is pressed right after the run is seen to end.

Discard (`internal/pipeline/discard.go`), Mark as ended (`end_legacy.go`) and Requeue (`requeue.go`) use the same `TryLock` refusal. Mark as ended, Requeue and the Requeue preview also treat any registered production run as active (ARS-016 step 3, ARS-017 §4), so they have the same window. The scheduler's catch-up check, `ProductionRunActive`, reads the same lock.

**Product meaning (relayed in the architecture assignment of 2026-12-11):** once a haul reads terminal anywhere the owner can see it, Haul Now must not be refused because of that haul. This ADR applies the same rule to the other three user actions that refuse with the same code, because the owner sees the same contradiction there. The specifier has not yet written this into [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md). That is non-blocking, because AC6 ("prevents concurrent runs") is unchanged.

## Satisfies

| Obligation | How |
|---|---|
| Owner's product meaning (above); [BR-017](../../requirements/requirements/br-017-manual-run-initiation.md) AC6 and AC12 | Refusal only for genuinely active production. No overlap: the gate admits one holder, and a waiting admission takes it only after release. AC12's refusal order is unchanged. |
| BR-017 AC20–21 (Discard refusals, all-or-nothing against a press) | Discard uses the same admission helper. `initiationMu` still serializes Discard against a press. |
| [ADR-025](adr-025-stop-active-run-and-deferred-handoff.md) (BR-035 AC14) and rule 4 | Stop settlement still runs under the lock the executing run holds. The ended mark for a stopped run is set after that settlement commits. |
| [ADR-027](adr-027-requeue-stranded-videos.md) and [ARS-017](../spec/ars-017-requeue-stranded-videos.md) §4 | Requeue still runs with `initiationMu` and the gate held and no live production run registered. An ended run no longer counts as live. |
| [ARS-016](../spec/ars-016-mark-legacy-run-as-ended.md) step 3 | Same: an ended registered run is not live. |

## Decision drivers

1. **Product meaning.** Do not refuse because of a haul that already reads terminal.
2. **Keep the exclusion.** The lock must keep covering the terminal commit, stop settlement and everything the holder does after it (ADR-025 AC14, ADR-027 rule 4). There must never be two holders.
3. **Keep fast genuine refusals.** ADR-022 chose an immediate, predictable 409 while a haul works, and test A6 asserts it. A press during a running haul must not get slower.
4. **Bounded and cancellable.** The request must not hang if the holder stalls after its commit.
5. **Least machinery.** Use in-memory state the pipeline already owns, with no new store and no polling of the database.

## Options and comparison

| Option | Mechanism | Verdict |
|---|---|---|
| **A. Gate with holder identity, ended mark, wake-up on release (chosen)** | `productionGate{held, holderRun, holderEnded, released}` under one mutex. Terminal writers set the mark after commit. Admission waits on `released` only when `holderEnded`, up to 2 s or until ctx ends. | **Chosen.** It meets every driver. The waiter reads the holder and gets its wake-up channel in one atomic step, so no wake-up is lost. A genuine refusal still costs one mutex read. |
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
- Every terminal writer must call `markRunEnded`. A writer that forgets keeps today's refusal for its ending. That fails safe, but it is a defect, and test A12 enumerates the endings to catch it.
- While a press waits (at most 2 s, in practice microseconds), it holds `initiationMu`. A concurrent Discard, Mark as ended or Requeue waits behind it.
- If a holder stalls for more than 2 s after its terminal commit, the press still gets `409 production_run_active`. The WARN line `production admission wait timed out` records it. That would be a separate defect: post-commit work is in-memory only.
- When an ended holder releases the gate, a blocked scheduler `Execute` or queue retry can win it. The press then sees a genuinely working haul and is refused. That is correct.

**Neutral**

- The HTTP contracts, closed codes and refusal order are unchanged. No migration.
- The catch-up check no longer skips a missed slot because of a haul in its last microseconds. The debugger judged the old skip harmless. Proceeding instead means `StartRun` blocks for microseconds on the gate.

## Confirmation

ARS-013 §8.3 tests A12–A21 and the two named end-to-end tests, run repeatedly under load with zero 409s. Load-bearing tests:

- an ending matrix with a hook placed right after each terminal commit;
- immediate refusal for a running haul and for holders with no registered run;
- a timeout that logs distinctly;
- context cancellation while waiting;
- no ended mark when the terminal commit fails;
- a race with a blocked scheduler `Execute` under `-race`, where exactly one holder is ever observed.

**Revisit if:**

- post-commit work under the lock ever grows to include I/O;
- a timeout WARN is seen in production logs;
- more than one process can hold production.

## Related

- [ADR-022](adr-022-run-now-resumes-time-limit-interrupted-manual-run.md) Decision 2, refined; dated pointer there.
- [ARS-013](../spec/ars-013-run-initiation-schema-and-api.md) §2.2 and §2.2.1: the exact contract and tests.
- [ARS-014](../spec/ars-014-discard-unusable-time-limit-run.md), [ARS-016](../spec/ars-016-mark-legacy-run-as-ended.md), [ARS-017](../spec/ars-017-requeue-stranded-videos.md): dated pointers at their lock steps.
