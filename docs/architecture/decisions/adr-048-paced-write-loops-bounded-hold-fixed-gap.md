---
type: decision
title: ADR-048 — Paced Write Loops with a Bounded Hold and a Fixed Gap
description: Loops that commit write transactions back to back size each transaction to hold the SQLite write lock for about 40 ms, then leave it free for a fixed 30 ms. Every waiter retries at most 25 ms apart during its first 128 ms, so it lands in the next gap. This replaces the proportional 1–20 ms yield of ARS-020 §10.10, which resonated with the waiter's 100 ms polls. One shared store.WritePacer implements it for the search-index loops and the corpus importer. It does not depend on ADR-046.
tags: [architecture, decision, sqlite, concurrency, write-lock, starvation, search-index, corpus-import]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-11. Not implemented. It replaces the mechanism of [ARS-020](../spec/ars-020-video-search-api-and-queries.md) §10.10 *Yield between write transactions*, which was merged in PR #43 (squash `951e8bd`), and it settles the shape of the shared helper that [ARS-002](../spec/ars-002-web-corpus-import-api.md) Open questions item 3 needs. Independent critique is recommended before the implementation is relied on.

## Decision

A **paced write loop** is code that commits several write transactions in a row: the search-index reconcile, the optimize, `ExpireStale`, and the corpus importer. Each paced loop:

1. **Bounds each hold.** It sizes each transaction so that it holds the write lock for about `store.TargetWriteHold` = **40 ms**. The size of the next transaction comes from how long the last one held the lock (rule below).
2. **Leaves a fixed gap.** After every commit except the last, it leaves the lock free for `store.MinWriteGap` = **30 ms**, ending early if its context ends. The gap does not depend on the hold.

**Why this works.** A waiter's retries are the same whether SQLite's own busy handler makes them or ADR-046's helper does, because ADR-046 copies SQLite's back-off. The waiter tries at once and again at 1, 3, 8, 18, 33, 53, 78, 103 and 128 ms, then every 50 ms and finally every 100 ms; the debugger measured these offsets in modernc. **Within the first 128 ms, no two tries are more than 25 ms apart.**

Suppose a waiter arrives while a paced loop holds the lock and the hold has `R` ms left. The next gap is `[R, R + 30)`. For any `R` up to 98 ms, that gap ends by 128 ms and is wider than the widest spacing of the tries, so one try lands in it. The waiter gets the lock within `R + 30` ≤ 128 ms. A 40 ms target leaves room for a transaction that overshoots it by more than twice before this stops holding.

The guarantee covers one waiter against one paced loop. Several waiters compete for each gap; a waiter that loses is past its dense tries and is back to 100 ms polls. Against a loop period of about 70 ms, those polls move through the cycle and still land in a gap within a few tries. That is likely rather than certain.

**The old rule failed.** It used a gap of `clamp(held/2, 1, 20 ms)`, which is always shorter than the waiter's 100 ms poll step. With an 80 ms hold and a 20 ms gap, the loop repeats every 100 ms. A waiter that first misses keeps landing inside the hold, and waits of 0.4–2 s (and `SQLITE_BUSY` at a 2 s `busy_timeout`) follow. The debugger confirmed the mechanism with a dose-response over the yield length (10, 20, 60 and 120 ms) and production-shaped batches. It is why `TestReconcileDoesNotStarveWriters` failed 5 of 12 runs under `-race`.

**Example.** The sweep's `ExpireStale` runs on disk, where a 200-row `Expire` once held the lock for 218–234 ms. The pacer shrinks the chunks until each holds for about 40 ms, about 35 rows, and leaves 30 ms between them. A user presses Discard during a chunk with 25 ms of it left. Discard's `BEGIN IMMEDIATE` is refused at 0, 1, 3, 8 and 18 ms, then tries at 33 ms, inside the gap `[25, 55)`, and gets the lock about 33 ms after the press.

## Problem

ARS-020 §10.10 promises that a writer loop leaves room for other writers. The proportional yield does not keep that promise: SQLite's busy handler is a poller, and a short, regular gap can stay out of phase with its polls for seconds. The debugger's evidence (mechanism confirmed; product risk probable):

- in-memory production 200-row batches (holds of 15–28 ms) caused waits of up to 630 ms;
- 1,500-row batches (holds of 72–96 ms) caused waits of up to 930 ms;
- at the 130–480 ms disk holds recorded in §10.10, a model predicts 2–19 % of waiters over 1 s, with a small chance of the 5 s `SQLITE_BUSY`. This is extrapolated, not measured.

The writers at risk are any writes made while the reconcile, the optimize or `ExpireStale` runs, which happens at startup and on every sweep. Examples are a Discard, a playlist insert's guard transaction, and the quota ledger's own autocommit `INSERT`s, whose failure latches an accounting stop on the run (ARS-012).

## Satisfies

No requirement changes. It restores what ARS-020 §10.10 already promises: a writer loop does not keep other writers out until `busy_timeout`. It protects ADR-027 Decision 11's premise that a writer behind a short hold succeeds, and ARS-002 item 3's importer follow-up.

## Decision drivers

1. Cover **every** waiter, including autocommit writers that no in-process helper sees.
2. A guarantee that can be checked by arithmetic and a deterministic test, not a stochastic timing bound.
3. No dependency on unmerged work (ADR-046 is in final testing on `fix/write-lock-honours-cancel-impl`).
4. A bounded cost on background loops, and none on single transactions.

## Options and comparison

| Option | Why it wins or loses |
|---|---|
| **A. Bounded hold (40 ms target) plus a fixed 30 ms gap (chosen)** | Covers every waiter. Its guarantee follows from the retry offsets (at most 25 ms apart within 128 ms) and is checked deterministically. Independent of ADR-046. Cost: loops at the target hold run at 40/70 ≈ 57 % duty, so they take up to about 1.75× longer, plus more commits when batches shrink. |
| B. Waiter-aware yield (debugger's option 1): ADR-046's helper exposes a "writers waiting" signal, and loops yield about 120 ms only while someone waits | Free when nobody waits. But it sees only helper-based waiters. The autocommit writers, including quota ledger inserts and `state.Machine`'s terminal writes, stay exposed. A loop also cannot safely shorten its gap when the signal is empty, because unseen waiters may exist. So B cannot replace A, and adds nothing on top of it. It also couples the search-index loops to ADR-046's internals and waits for ADR-046 to merge. Rejected. |
| C. Time-bound holds with the old proportional gap (the debugger's option 2 as stated) | A gap of `held/2` falls under 25 ms for any hold below 50 ms and can slip between two tries. The fixed 30 ms gap is what makes the guarantee hold. A is C completed. |
| D. Jittered yield | Breaks exact resonance, but gives no guarantee: a short gap can still fall between tries. Rejected on its own. |
| E. Unconditional yield of at least 100 ms | Works, but costs about 4× on a backfill. A gets the same guarantee at about 1.75×. Rejected. |
| F. Widen the test bound | Hides a product risk. Rejected; the debugger recommends the same. |

## Contract for implementers

### `internal/store` helper

```go
// TargetWriteHold is the write-lock hold a paced loop sizes its transactions for.
const TargetWriteHold = 40 * time.Millisecond

// MinWriteGap is how long a paced loop leaves the write lock free between
// transactions. It must stay longer than the largest spacing (25 ms) between a
// waiter's retries in its first 128 ms (SQLite's back-off, also ADR-046's).
const MinWriteGap = 30 * time.Millisecond

// WritePacer sizes and spaces the transactions of one paced loop. It is not
// safe for concurrent use; each loop owns one.
type WritePacer struct{ /* unexported */ }

// NewWritePacer starts at maxSize. Sizes are in the loop's own unit (rows,
// FTS5 merge pages, import rows) and never leave [minSize, maxSize].
func NewWritePacer(minSize, maxSize int) *WritePacer

// Size is the size of the next transaction.
func (p *WritePacer) Size() int

// Committed records how long the last transaction held the write lock (from
// taking the lock to the end of COMMIT) and resizes:
//   next = clamp(floor(size × TargetWriteHold / held), minSize, min(2 × size, maxSize))
// A held of 0 counts as 1 µs. It also tracks the longest hold and how many
// holds exceeded 98 ms (the guarantee's limit).
func (p *WritePacer) Committed(held time.Duration)

// Gap leaves the write lock free for MinWriteGap, or until ctx ends, in which
// case it returns ctx's error. Call it after every commit except the last.
func (p *WritePacer) Gap(ctx context.Context) error

// Stats reports Longest and OverLimit (holds > 98 ms) for the loop's logs.
func (p *WritePacer) Stats() PacerStats
```

`batchYield`, `yieldWriteLock`, `minBatchYield` and `maxBatchYield` in `internal/metadata` are removed; their callers use the pacer.

### Loops and their sizes

| Loop | Unit | `minSize` | `maxSize` |
|---|---|---|---|
| `ExpireStale` chunks | IDs per `Expire` | 1 | `IndexWriteBatch` (200) |
| Reconcile batches | changes per batch; the examined-rows page `reconcileScanPage` scales by the same factor (`2000 × size / 200`, at least 10) | 1 | `IndexWriteBatch` |
| Optimize steps | FTS5 merge pages (the first step keeps its negative sign) | 16 | `OptimizeMergePages` (500) |
| Corpus importer chunks (ARS-002 item 3) | source rows per `commitChunk` | 1 | the configured chunk size (1,000) |

`IndexWriteBatch` and `OptimizeMergePages` stay the upper bounds that the P3 and G-O gates reason about. Cancellation behavior is unchanged: a context that ends during `Gap` returns what was already committed, as a failing transaction does now. A loop that makes a YouTube request between commits meets the rule when that request keeps the lock free for at least `MinWriteGap`. Discovery's per-page loop is such a loop.

### ADR-046

ADR-046 does not need to change. Its helper retries with SQLite's own back-off (ADR-046 revision F4), so its waiters get the same guarantee. **Constraint added here:** if ADR-046's pause table ever changes, the spacing of its tries within its first `98 ms + MinWriteGap` must stay below `MinWriteGap`. The deterministic test below asserts this against the helper's table once it exists.

## Consequences

- **Positive.** A waiter behind a paced loop gets the lock within about 128 ms, whichever path it waits on, including autocommit. The starvation test becomes deterministic. One helper serves all four loops.
- **Negative.** Background loops run slower: up to about 1.75× at the target hold, more where shrinking batches adds commits. A 5,000-row sweep that took about 5.9 s on disk could take roughly 10–12 s. That is an estimate; the G-O rerun measures it. Startup backfill after a recreate slows by a similar factor.
- **Limit.** A single transaction that holds the lock for more than 98 ms even at `minSize` (for example one very large FTS5 merge page set) falls outside the guarantee. The pacer counts these (`OverLimit`), and the loop logs the count.
- **Revisit** if a sweep's total time, already logged, delays haul starts noticeably. Possible changes are a larger target hold with a correspondingly checked gap, or running the sweep off the haul's start path. Also revisit if SQLite's or ADR-046's retry offsets change.

## Confirmation

The code and tests are implemented by a coder: [ARS-020](../spec/ars-020-video-search-api-and-queries.md) §10.10, tests R4a–R4c. In summary:

1. **Arithmetic (pure Go, deterministic).** With the measured retry offsets (and ADR-046's pause table once merged), every remaining hold `R` in 0–98 ms has a try inside `[R, R + MinWriteGap)`. The old rule fails: a holder with an 80 ms hold and a 20 ms gap, against waiters arriving at each 1 ms phase of its 100 ms period, leaves some phase without the lock for 2 s.
2. **Pacer unit.** It resizes by the formula with its clamps, grows at most 2×, and `Gap` waits `MinWriteGap` or ends with the context.
3. **Real SQLite, controllable cycle.** A holder connection runs `BEGIN IMMEDIATE`, sleeps a chosen hold, commits, and calls `Gap`. A waiter connection with the store's real `busy_timeout` and SQLite's own busy handler starts at 20 phases across one cycle. With holds of 40 and 80 ms, every waiter gets the lock within 400 ms. **Control:** the same rig with the old 20 ms gap and an 80 ms hold must show a wait of at least 1 s, or `SQLITE_BUSY` at a 2 s timeout, in at least one phase. If it does not, the test fails as inconclusive.

## Derived from

- [ARS-020 — Video Search — HTTP API, Input Classification, Matcher, Keyset Paging, Read Queries and Tests](../spec/ars-020-video-search-api-and-queries.md) §10.10 and test R4
- [ARS-002 — Web Corpus Import API Contract](../spec/ars-002-web-corpus-import-api.md), Open questions item 3
- [ADR-027 — Re-queue Stranded Videos](adr-027-requeue-stranded-videos.md) Decision 11
