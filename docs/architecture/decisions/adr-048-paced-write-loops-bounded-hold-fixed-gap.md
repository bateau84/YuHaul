---
type: decision
title: ADR-048 — Paced Write Loops with a Bounded Hold and Fixed Gaps
description: Loops that commit write transactions back to back take one process-wide pacing turn per transaction. They size each transaction to hold the SQLite write lock for a measured target of 40–60 ms, then leave it free for 30 ms. The gap is 110 ms after any hold over 120 ms and after every 8th transaction. A waiter's tries come at most 25 ms apart in its first 128 ms and at most 100 ms apart after that, so the short gap serves a waiter that arrives late in a hold and the long gap serves every waiter within a bounded time. This replaces the proportional 1–20 ms yield of ARS-020 §10.10, which resonated with the waiter's 100 ms polls. The constants are provisional until a measurement spike on the gate disk sets them. Does not depend on ADR-046.
tags: [architecture, decision, sqlite, concurrency, write-lock, starvation, search-index, corpus-import]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-11; revised the same day after critic review of `e3801f8` (SOUND WITH CHANGES; see [Revision after critic review](#revision-after-critic-review-2026-12-11)). Not implemented. The rule and the helper's shape are settled. **The numeric constants are provisional** until the measurement spike in [Confirmation](#confirmation) sets them. It replaces the mechanism of [ARS-020](../spec/ars-020-video-search-api-and-queries.md) §10.10 *Yield between write transactions*, which PR #43 merged as `951e8bd`, and it settles the shared helper that [ARS-002](../spec/ars-002-web-corpus-import-api.md) Open questions item 3 needs.

## Decision

A **paced write loop** is code that commits several write transactions in a row: the search-index reconcile, the optimize, `ExpireStale`, and the corpus importer. Each paced loop follows four rules:

1. **One pacing turn at a time.** Before each transaction, the loop takes the process-wide pacing turn (`store.PacingTurn`, a mutex taken with its context). It keeps the turn across the transaction **and** the gap after it, so two paced loops never take each other's gaps. Writers that are not paced loops do not use the turn.
2. **Bounded hold.** It sizes each transaction to hold the write lock for about `store.TargetWriteHold`. That is provisionally **40 ms**; the spike may set it anywhere up to 60 ms. The first transaction uses the size the loop used last in this process, or else a conservative start size per loop.
3. **Short gap.** After a commit, it leaves the lock free for `store.MinWriteGap` = **30 ms**, ending early if its context ends.
4. **Long gap.** The gap is `store.LongWriteGap` = **110 ms** instead in two cases: after any hold over `store.OverLimitHold` = **120 ms**, and after every 8th transaction (`store.LongGapEvery`).

No gap follows the last transaction.

**Why it works.** A waiter's tries are the same whether SQLite's busy handler makes them or ADR-046's helper does, because ADR-046 copies SQLite's back-off. Modernc v1.58.0's delays are `{1,2,5,10,15,20,25,25,25,50,50}` ms, then 100 ms each (critic-verified; raw `nanosleep`). That puts the tries at 0, 1, 3, 8, 18, 33, 53, 78, 103, 128, 178 and 228 ms, then every 100 ms.

- **Short gap, dense tries.** No two tries are more than 25 ms apart up to 128 ms. A waiter that arrives while a hold has `R` ms left therefore gets a try inside the next 30 ms gap `[R, R + 30)` whenever `R ≤ 128 ms`, and has the lock within about 158 ms. The critic measured this on real SQLite: 40/30 holds gave a worst wait of 57 ms, 98/30 holds 106 ms.
- **Long gap, any tries.** No two tries are ever more than 100 ms apart, so a 110 ms gap always contains one. A waiter that missed its dense tries (because a hold ran long, or another waiter won a short gap) is served at the next long gap. After any hold over 120 ms the next gap is long, and in any case at least every 8th gap is. One waiter therefore waits at most about 8 × (hold + 30 ms) + 110 ms: about 670 ms at a 40 ms hold, or a little more when holds overshoot. This bound does not depend on phase, so it cannot resonate.

**The old rule failed.** It left `clamp(held/2, 1, 20 ms)` free, always shorter than the waiter's 100 ms step. With an 80 ms hold and a 20 ms gap the cycle is 100 ms, and a waiter that misses once keeps missing: waits of 0.4–2 s and `SQLITE_BUSY` at a 2 s timeout (the debugger's dose-response). The first version of this ADR, with a 30 ms gap only, also failed after a long hold: a 300 ms first hold followed by 70/30 cycles gave waits of 0.94–5.1 s and `SQLITE_BUSY` at 5 s in the critic's probe. With the long-gap rule the probe's worst case was 352 ms.

**Example.** The sweep's `ExpireStale` starts on disk at the size it used in the last sweep, 35 rows, which held for about 40 ms. A user presses Discard 10 ms into a chunk. Discard's `BEGIN IMMEDIATE` tries at 0, 1, 3, 8, 18 and 33 ms; the chunk commits at about 30 ms, and the try at 33 ms falls in the gap `[30, 60)`. Discard gets the lock about 33 ms after the press. If the chunk had instead run long (one checkpoint pushed it to 200 ms), Discard's dense tries would all miss. But the next gap would be 110 ms long, and Discard's 100 ms tries would land in it.

## Problem

ARS-020 §10.10 promises that a writer loop leaves room for other writers. The proportional yield does not keep that promise, because SQLite's busy handler polls and a short, regular gap can stay out of phase with its polls for seconds. The debugger's evidence (mechanism confirmed; product risk probable):

- in-memory production 200-row batches (holds of 15–28 ms) caused waits of up to 630 ms;
- 1,500-row batches (holds of 72–96 ms) caused waits of up to 930 ms;
- at the 130–480 ms disk holds recorded in §10.10, a model predicts 2–19 % of waiters over 1 s. This is extrapolated, not measured.

At risk is any write made while the reconcile, the optimize or `ExpireStale` runs (on every sweep), or while a corpus import runs. Examples are a Discard, a playlist insert's guard transaction, and the quota ledger's autocommit `INSERT`s, whose failure latches an accounting stop on the run (ARS-012).

## Satisfies

No requirement changes. It restores what ARS-020 §10.10 promises: a writer loop does not keep other writers out until `busy_timeout`. It protects ADR-027 Decision 11's premise that a writer behind a short hold succeeds, and ARS-002 item 3's importer follow-up.

## Decision drivers

1. Cover **every** waiter, including autocommit writers that no in-process helper sees.
2. A wait bound that follows from the retry schedule by arithmetic and is checked deterministically, not a stochastic timing bound.
3. No dependency on unmerged work (ADR-046 is in final testing on `fix/write-lock-honours-cancel-impl`).
4. A bounded, **measured** cost on background loops, and none on single transactions.

## Options and comparison

| Option | Why it wins or loses |
|---|---|
| **A. Pacing turn, bounded hold, 30 ms gap, and a 110 ms gap after long holds and every 8th transaction (chosen)** | Covers every waiter. The short gap serves waiters within about 158 ms; the long gap bounds every wait regardless of phase. Two paced loops cannot take each other's gaps. Cost: the gaps, plus about 14 % for the periodic long gap, plus more commits where batches shrink. The total is to be measured by the spike. |
| A′. As A without the long gap (this ADR's first version) | One over-limit hold, at the start of every loop or after a checkpoint, leaves waiters on 100 ms polls that a 50 or 100 ms cycle can starve. The critic's probe reached `SQLITE_BUSY` at 5 s. Rejected. |
| B. Waiter-aware yield through ADR-046's helper ("writers waiting" signal) | Sees no autocommit writers, so it cannot shorten gaps safely and adds nothing to A. Depends on unmerged ADR-046. Rejected. |
| C. Time-bound holds with the old proportional gap | A gap under 25 ms can fall between two tries. Rejected. |
| D. Jittered yield | No guarantee. Rejected on its own. |
| E. Unconditional yield of at least 100 ms after every transaction | Serves every waiter, but costs about 4× on a backfill. A gets the same bound with a long gap only after long holds and every 8th time. Rejected. |
| F. Widen the test bound | Hides a product risk. Rejected. |

## Contract for implementers

### `internal/store` helper

The constants are package variables, so that tests can force them and the spike can set them.

```go
var (
    TargetWriteHold = 40 * time.Millisecond  // spike sets it, at most 60 ms
    MinWriteGap     = 30 * time.Millisecond  // > 25 ms, the largest spacing of tries up to 128 ms
    LongWriteGap    = 110 * time.Millisecond // > 100 ms, the largest spacing of tries ever
    OverLimitHold   = 120 * time.Millisecond // < 128 ms, the short gap's limit
    LongGapEvery    = 8                      // every Nth gap is long
)

// PacingTurn is the process-wide turn of paced write loops. A loop takes it
// before a transaction and releases it after the following gap (or after the
// last transaction). Lock(ctx) returns ctx's error if ctx ends first.
var PacingTurn pacingTurn // one-slot semaphore with Lock(ctx) error and Unlock()

// WritePacer sizes and spaces one paced loop's transactions. Not safe for
// concurrent use; each loop run owns one.
type WritePacer struct{ /* unexported */ }

// NewWritePacer starts at the size the loop named key last used in this
// process, or at start the first time. Sizes stay in [minSize, maxSize].
func NewWritePacer(key string, start, minSize, maxSize int) *WritePacer

func (p *WritePacer) Size() int

// Committed records the hold of the last transaction: from taking the write
// lock to the return of COMMIT. It resizes (below), remembers the size under
// key for the next run, and counts holds over OverLimitHold.
func (p *WritePacer) Committed(held time.Duration)

// Gap waits MinWriteGap, or LongWriteGap when the last hold exceeded
// OverLimitHold or this is the LongGapEvery-th gap. It returns early with
// ctx's error if ctx ends. Call it after every commit except the last.
func (p *WritePacer) Gap(ctx context.Context) error

func (p *WritePacer) Stats() PacerStats // Transactions, Longest, OverLimit, LongGaps, Floor
```

**Resize rule.** Let `want = size × TargetWriteHold / held`, where a hold of 0 counts as 1 µs.

- Hold above `1.25 × TargetWriteHold`: the next size is `min(round(want), size − 1)`.
- Hold below `0.75 × TargetWriteHold`: the next size is `max(round(want), size + 1)`, but at most `2 × size`.
- Otherwise the size is unchanged.

The result is clamped to `[floor, maxSize]`. `floor` starts at `minSize`. **Stop shrinking when it no longer helps:** if a shrink lowered the hold by less than a quarter of what proportional scaling predicted, `floor` is raised to the current size for the rest of the run. That is the case where a fixed per-commit cost (for example an `fsync` under `synchronous=FULL`) dominates. From then on the loop relies on the long gap.

**Checkpoint noise.** A hold measured to the end of `COMMIT` includes any WAL autocheckpoint that `COMMIT` ran, although the write lock was already released. This only overstates the hold, which errs toward smaller sizes and an extra long gap. It is accepted rather than corrected. The spike reports how often it happens.

**Startup.** `metadata.PrepareSearchIndex` runs in `cmd/server` before the scheduler, the recovery worker, the corpus importer and the HTTP handlers that write. No other writer exists yet, so it runs its loops unpaced: no turn, no gaps, at `maxSize`. If startup ever becomes concurrent with other writers, this exception ends.

`metadata.batchYield`, `yieldWriteLock`, `minBatchYield` and `maxBatchYield` are removed; their callers use the pacer.

### Loops and their sizes (provisional until the spike)

| Loop | Key | Unit | `start` | `minSize` | `maxSize` |
|---|---|---|---|---|---|
| `ExpireStale` | `expire` | IDs per `Expire` | 20 | 1 | 4 × `IndexWriteBatch` (800) |
| Reconcile | `reconcile` | changes per batch; `reconcileScanPage` scales by the same factor, at least 10 | 20 | 1 | 4 × `IndexWriteBatch` |
| Optimize | `optimize` | FTS5 merge pages (the first step keeps its negative sign) | 50 | 16 | `OptimizeMergePages` (500) |
| Corpus importer | `import` | source rows per `commitChunk` | 100 | 1 | the configured chunk size (1,000) |

The pacer may grow above `IndexWriteBatch` when holds are short, because the hold, not the row count, now bounds the lock. P3's "≤ 1 s per transaction" is met by the hold bound. A loop that makes a YouTube request between commits meets the rule when that request keeps the lock free for at least `MinWriteGap`. Discovery's per-page loop is such a loop and takes no turn. Cancellation is unchanged: a context that ends during `Gap` or while waiting for the turn returns what was already committed.

### ADR-046

ADR-046 does not need to change. Its helper retries on SQLite's back-off (ADR-046 revision F4), so its waiters get the same bounds. **Constraint:** ADR-046's pause table and SQLite's must keep the spacing of tries at most 25 ms up to 128 ms (`< MinWriteGap`) and at most 100 ms everywhere (`< LongWriteGap`). Test R4a derives the offsets from the same table as ADR-046.

## Consequences

- **Positive.** Every waiter behind paced loops is served within a bound set by the constants (about 158 ms when it arrives late in a normal hold; about 0.7 s in the worst case), autocommit writers included. Two paced loops cannot starve each other's waiters. The starvation tests become deterministic.
- **Negative: cost, to be measured.** Every short-hold transaction pays `(H + 30) / H`, and the periodic long gap adds about 14 %. A fixed per-commit cost `F` sets the floor of a useful size. If `F` approaches the target, sweeps slow sharply, which is why the spike comes first. The first version's "about 1.75×" was not a measurement and is withdrawn.
- **Negative.** More commits mean more chances of `SQLITE_BUSY_SNAPSHOT` for any transaction that reads before it writes without taking the lock first. Such a transaction already breaks ARS-020 §10.5 and ADR-046's write-lock-first rule. This decision does not add one, but it raises the cost of any that exist.
- **Limit.** The 110 ms gap guarantees service only at the next long gap. A single transaction that holds for seconds even at its floor size delays waiters by that hold. The pacer counts such holds (`OverLimit`), and the loops log them.
- **Revisit** if the spike shows `F ≥ TargetWriteHold` on the gate disk; options are a larger target with a correspondingly checked long gap, or `synchronous=NORMAL` for these loops' connection, which is a durability trade-off for the owner. Also revisit if a sweep's total, already logged, delays haul starts noticeably, or if SQLite's or ADR-046's back-off changes.

## Confirmation

**1. Measurement spike (before the constants are final; a coder task).** Use the gate host class and its disk, the real `store.Open` DSN (WAL; `synchronous` left at its default, FULL) and an index of 150,000 held titles (the P1–P4 generator).

- Measure the hold (lock taken to `COMMIT` return; p50, p95, max over at least 20 transactions) of:
  - one `Expire` and one reconcile batch at 1, 5, 20, 50 and 200 changes, and also 400 and 800;
  - one optimize step at 16, 50, 200 and 500 pages;
  - one importer chunk at 10, 100 and 1,000 rows.
- Fit `hold ≈ F + c × size` per loop.
- Report how often `COMMIT` ran an autocheckpoint.
- Then run a 5,000-row sweep and a 150,000-title reconcile backfill under the pacer with the provisional constants, and report each loop's total time against unpaced.

From these, set `TargetWriteHold` (40–60 ms, the smallest that keeps `F` under about half of it), the start sizes and `maxSize`. Record the figures in ARS-020 §10.10. If `F ≥ 30 ms`, stop and return to the architect.

**2. Tests** (ARS-020 R4a–R4d, R4f):

- **Arithmetic, deterministic:** for the offsets derived from the delay table, every `R` up to 128 ms has a try in `[R, R + 30)`, and every 110 ms window contains a try. Counterexamples: an 80/20 cycle, and a 300 ms first hold followed by 70/30 without long gaps, each starve some phase for 2 s.
- **Pacer unit** tests for the resize rule, the floor and `Gap`'s length choice.
- **Real SQLite with a controllable holder**, including the first-hold and two-loop cases.
- **The control's inconclusive rate under `-race`** is measured before it becomes a hard failure.
- Once ADR-046 is merged, R4c also runs with its helper as the waiter, because the margin after an overshoot is only a few milliseconds.

**Owner:** a coder for the spike and the implementation; review before merge.

## Revision after critic review (2026-12-11)

The critic reviewed `e3801f8`: SOUND WITH CHANGES. The core claim was verified in modernc v1.58.0 and on real SQLite.

| Finding | Change |
|---|---|
| 1 (major): an over-limit hold, including the first hold at `maxSize`, puts waiters on 100 ms polls, which 50 and 100 ms cycles can starve (probe: 0.94–5.1 s, `SQLITE_BUSY` at 5 s) | Long gap of 110 ms after a hold over 120 ms and every 8th transaction; start at the last used or a conservative size. The probe's worst case with these rules was 352 ms. |
| 2 (major): the cost premise was unproven, and a fixed commit cost can pin the pacer at `minSize` | Measurement spike before final constants; target up to 60 ms; growth above `IndexWriteBatch`; stop shrinking when it does not help; the cost claim is withdrawn. |
| 3: the short-gap limit is a remaining hold of about 128 ms, not 98 | Stated as 128 ms; `OverLimitHold` is 120 ms. |
| 4: R4a's offsets lacked 228 ms | Offsets are derived from the delay table that ADR-046 uses. |
| 5: two paced loops take each other's gaps (probe: up to 1.1 s) | Process-wide pacing turn across each hold and its gap. |
| 6: R4c's 3 s holder cannot fit 20 phases; the control may be inconclusive under `-race`; the reconcile hold assertion will flake | The holder runs until the waiter finishes; the control's inconclusive rate is measured first; the reconcile test asserts the pacer's reaction. |
| 7: `floor()` stalls at small sizes; the measured hold includes checkpoints | Rounding with a ±1 step; checkpoint overstatement is accepted (safe direction) and counted. |
| 8: the overshoot margin is thin | R4c with ADR-046's helper as waiter once merged. |
| Advisories | Startup runs unpaced; the `SQLITE_BUSY_SNAPSHOT` consequence is noted. |

## Derived from

- [ARS-020 — Video Search — HTTP API, Input Classification, Matcher, Keyset Paging, Read Queries and Tests](../spec/ars-020-video-search-api-and-queries.md) §10.10 and test R4
- [ARS-002 — Web Corpus Import API Contract](../spec/ars-002-web-corpus-import-api.md), Open questions item 3
- [ADR-027 — Re-queue Stranded Videos](adr-027-requeue-stranded-videos.md) Decision 11
