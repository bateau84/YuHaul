---
type: specification
title: ARS-024 — Incremental Discovery Admission and Transient Read Recovery
description: Exact contract for ADR-042. Read attempt deadline and typed transient facts; one explicit discovery retry; transient channel isolation and the outage stop; per-page commits into run ownership with the scan point only in a channel's last page; best-effort enrichment; readiness before evaluating the run's own discoveries; handoff of saved work to the Deferred queue; migration for discovery_processing_pending; Run Detail handoff count; tests.
tags: [architecture, specification, discovery, resilience, retry, timeout, queue, readiness, migration]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted contract for [ADR-042](../decisions/adr-042-discovery-survives-transient-read-faults.md), 2026-12-11. Revised the same day after critic review (SOUND WITH CHANGES):
- F1: §9.0, and the panic path in §9.1.
- F2: the listing-quota statement in §5.4 and §5.5. §5.5 was switched on by the owner on 2026-12-11.
- F3: §2.4–§2.5 and T2.
- F4: §4.3.
- F5 and F6: §5.1.
- F7: §9.3.
- Advisories: §5.2, §8, §2 landing order and the type alignment.

**Implemented 2026-12-11** on branch `feat/discovery-transient-faults`, on top of `main` v1.7.1 (which carries the read-fault classification of `fix/release-metadata-and-startup-logs`). The migration is `035_discovery_processing_pending` (`034` is taken by the open insights PR #25, which must merge first or be renumbered: golang-migrate never applies a lower version after a higher one). §5.5 (a resumed run skips channels it already finished) is part of the contract by owner decision of 2026-12-11. T1–T5, T7–T17, T19–T26 have run (engine cases in `internal/discovery/resilience_test.go`, assembled cases in `internal/pipeline/discovery_resilience_test.go`), plus one run through the binary via `YUHAUL_YOUTUBE_BASE_URL`.

**Implementation notes and deviations (2026-12-11):**
- §5.5: the mark is an `UPDATE` of the scanned channel's row. A channel with no `channel` row (it never had a stored own video) is not marked, so a resumed execution lists it again: listing units, no correctness change. No row is inserted for it, because channel rows are the channel figures' population.
- §5.1: every discovery writer transaction takes SQLite's write lock with a no-op `UPDATE` as its first statement, so the in-transaction existence read cannot turn into an immediate `SQLITE_BUSY` (ARS-020 §10.5, R9).
- §8: the gate checks only members still `not_yet_evaluated`, and only when the metadata manager offers the readiness seam. `requireInputsKey` is not threaded through exclusion, duplicate detection and routing for the native pass; those read the row the gate just made current.
- T10 is proven by a context shutdown and an in-process resume, not by killing the process. T18 has no new test: simulations do not call discovery, and nothing on their path changed.
- **Decided 2026-12-11 (General, on PR #26 review):** temporary channel skips (`transient` rows) stay out of `GET /api/errors/sources`, as T16 requires. They are shown only in the haul's Run Detail channel-scan block. The Errors page lists permanent failures only. This resolves the earlier conflict with the designer's copy, which is updated to match.

## Purpose and scope

Discovery and the rest of the run must agree on three things:

- when a YouTube read counts as a transient failure and may be retried once;
- what a committed uploads page means: whose work it is and when a channel's scan point may move;
- what happens to saved videos when the run cannot process them.

**Example of the whole contract.** Channel B's first uploads page lists V1 and V2. Discovery commits both in one transaction: they become `not_yet_evaluated` members of the run, with their listing title in Store A. Page 2 resets the connection. Discovery waits 3 s and asks again. The retry stalls past the 30 s deadline, so B is skipped: one `transient` source row, no scan point. B's two attempts are two ledger rows, category `transient`. The other channels complete. Enrichment fetches details for V1, V2 and the other new videos in batches of 50. Before exclusion, the readiness check finds every video current, and the run routes V1 and V2 with the rest. The next run polls B again from its old scan point. V1 and V2 already exist, so they are skipped there, not admitted twice.

Out of scope:

- mutations (`playlistItems.insert`): no deadline or retry change;
- the legacy unguarded `Engine.Run` path, which has no production caller;
- simulations (dry-run, Replay, Backtest);
- ARS-009's sealed scope, run assessment, `has_committed_page` and `discovery_acquisition`, which stay proposed (§14).

## Implements

- [ADR-042](../decisions/adr-042-discovery-survives-transient-read-faults.md), including the owner's direction of 2026-12-11 that discovery progress is saved and queued as it is found.
- [ARD-006](../design/ard-006-isolate-uploads-source-failures.md) §2–3 (page admission; the scan point only after completion) and the transient row of its read-disposition table.
- [ARS-009](ars-009-durable-discovery-page-handoff.md) §1 (commit boundary), §2 (origin ownership and release, rows "Mixed/complete", "All-local failure" and "Global quota/auth or terminal local failure") and §3 (readiness before evaluation), in the narrower form stated here.

## Satisfies

- [OC-001](../../requirements/obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md) items 3, 4, 6 and "Transient error": transient work is retained and other work continues; every attempt is charged once with its category; quota is never retried.
- [BR-002](../../requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) AC3, AC4, AC6–AC10.
- [BR-030](../../requirements/requirements/br-030-temporary-failure-work-preservation.md) AC1, AC2, AC5, AC7.
- [BR-013](../../requirements/requirements/br-013-quota-limited-work-deferral.md) AC1, AC2, AC6.
- [BR-019](../../requirements/requirements/br-019-quota-aware-processing.md) AC1, AC7.
- [BR-028](../../requirements/requirements/br-028-historical-run-inspection.md).
- [OC-002](../../requirements/obligation-contracts/oc-002-route-evaluation-outcome-semantics.md).
- [BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md).

## 1. Constants

Package constants, not user settings. Tests inject them.

| Name | Value | Meaning |
|---|---|---|
| `readAttemptDeadline` | 30 s | Upper bound of one authorized read attempt, from dispatch to the end of the body read. |
| `transientRetryDelay` | 3 s | Wait before the one retry. The wait ends early if the run's context ends. |
| attempts per request | 2 | The first attempt plus at most one retry. |
| `retryBudget` | 20 | Retries one discovery execution may make in total. A resumed execution starts a new budget. |
| `outageThreshold` | 3 | Consecutive channels ending in a transient skip that stop the scan (§4.3). |

Worst case for one channel: 30 + 3 + 30 = 63 s. The outage stop comes at the latest after about 3 × 63 s.

## 2. Read adapter: attempt deadline and typed facts

This applies to every read sent through `getByID` on a client built by `youtube.NewAuthorizedClient`: discovery, metadata readiness and playlist listing.

1. **Attempt context.** `getByID` derives `attemptCtx` from the caller's context with `context.WithTimeoutCause(ctx, readAttemptDeadline, errReadAttemptDeadline)`. The request is created with `attemptCtx`, so the deadline also bounds dispatch: renewal, admission and the round trip. `cancel` runs only after the body has been read and closed.
2. **The caller's context decides interruption.** `finishRead` sets `ReadError.Interruption` and `ReadTransportError.Canceled` only when the **caller's** context has ended, never because `attemptCtx` expired.
3. **Finalization uses the caller's context.** `Finalize` (the ledger write), the read recorder and `ObserveAccessRejection` run with the caller's context. An expired attempt must not turn into an accounting failure.
4. **Result of an admitted attempt that failed without a cancellation.** This covers an expired attempt deadline, a reset or another transport error, while the caller's context is live. The ledger category is decided by what had arrived, **exactly as ADR-032 rule 4 already says**:

   | What arrived | Read result returned | Ledger row |
   |---|---|---|
   | No response headers (deadline before headers, reset, dial failure after admission) | `*ReadTransportError{Canceled: false}` | `transient`, status 0 |
   | 2xx headers, then the body failed or stalled past the deadline (non-strict path) | `*ReadTransportError{Canceled: false}` | **`success`**, the real 2xx status (ADR-032 rule 4: a 2xx is a successful HTTP response even if the read failed) |
   | 2xx headers, then the body failed, on the strict by-ID path | `InvalidResponseError` (unchanged) | `success`, the real status |
   | Non-2xx headers, then the body failed or stalled | `*APIError` for that status with an incomplete reason list (unchanged) | category from the status (e.g. 503 → `transient`, 404 → `permanent`) |

   The read is not a `*ReadError` unless accounting, renewal or a real interruption of the caller's context also failed.
5. **Type.** The type is the existing `ReadTransportError{Canceled bool}`, as typed by the classification change on `fix/release-metadata-and-startup-logs`. That change already replaces the untyped 2xx body error and gives `Canceled=false` the diagnostic code `transport_error`. ARS-024 adds **no field**. It fixes one meaning: `Canceled` is true only when the caller's context has ended. Today's rule, true when the transport error *is* `context.Canceled` or `context.DeadlineExceeded`, would mark an expired attempt deadline as canceled. It must instead read the caller's context.
6. **Before admission.** A deadline that expires before admission, for example during a stalled renewal, gives no ledger row. Its error keeps the existing authorization classification. It is not a transient read and is not retried.
7. **The adapter never retries.** The single-attempt transport of [ADR-033](../decisions/adr-033-atomic-quota-admission-and-single-attempt-transport.md) is unchanged.

**Predicate.** `youtube.IsTransientRead(err error) bool` is true exactly when all of these hold:

- `errors.As(err, *ReadError)` is false;
- and one of:
  - `errors.As(err, *ReadTransportError)` with `Canceled=false`;
  - an `*APIError` with `Status` 429 or 500–599;
  - an `*APIError` with `Status` 403, `Complete`, at least one reason, and every reason `rateLimitExceeded` or `userRateLimitExceeded`.

It never classifies by error text. Quota reasons, `authError`, 401, other 4xx and `InvalidResponseError` are never transient.

**Landing order.** ARS-024 lands after `fix/release-metadata-and-startup-logs`. That branch carries the read-fault classification: `ReadTransportError` for 2xx body failures, `diag` code `transport_error` and `diag.Fingerprint`. It was observed uncommitted in that branch's worktree on 2026-12-11. Do not create a second transport type. The run's stored diagnostic for an outage stop (§4.3) must be `transport_error` (or another registered provider code), never `unknown_error`.

## 3. Discovery retry

One helper in `internal/discovery` wraps every discovery read:

- each `ListSubscriptions` page;
- each `GetChannels` batch;
- each `ListPlaylistItems` page;
- each enrichment batch (§6).

The helper:

1. Calls the read once.
2. Returns the error unchanged unless `ctx.Err() == nil`, `IsTransientRead(err)` and `retryBudget > 0`.
3. Logs `discovery: read retried` (§12), decrements the budget, then waits `transientRetryDelay`. If `ctx` ends during the wait, it returns `ctx.Err()`, wrapped as today.
4. Calls `requireBudget` for the operation. A refusal is handled exactly like any other refusal at that call site (the quota stop). It is not a transient failure.
5. Calls the read a second time, with the same page token or IDs. This is a new request: new admission, new hold, new ledger row. The second result is final.

Never retried: quota (`ErrQuotaRefused`, `quotaExceeded`, `dailyLimitExceeded`), authorization, permanent, invalid response, any `*ReadError`, cancellation and local errors.

## 4. Channel isolation and the outage stop

### 4.1 Pre-scan reads

A subscriptions page or channels batch that still fails after §3 returns its error as today. The run fails in discovery. §9 hands off any saved work, which on a first execution is none.

### 4.2 Uploads reads

`fetchNewVideos` extends ADR-020 D1. On an uploads read error `err` for channel `ch`, after §3, apply the first matching row:

| Condition | Disposition |
|---|---|
| `quotaStop(err)` | As today: `ScanStopped`, break the page loop. |
| `isolate && isSourceLocal(ctx, err) && ValidSourceChannelID(ch.ID)` | As today: permanent row, skip. |
| `isolate && ctx.Err() == nil && IsTransientRead(err) && ValidSourceChannelID(ch.ID)` | **Transient skip.** In one short transaction, insert a `discovery_source_failure` row with `category='transient'`, `operation='playlist_items_list'`, `http_status` = the `APIError` status or NULL for a transport fault, and `reason` = the single vetted rate-limit or backend reason when `APIError.Reasons` has exactly one registered reason, otherwise NULL. Then `SourcesFailedLocal++`, log the skip record (§12) and continue with the next channel. A failed insert fails the run (ARS-010 §2). |
| anything else | Return the error as today. |

On the same run's resume, only `permanent` rows mark a channel as already failed (`PermanentSourceFailureChannels`). A transiently skipped channel is polled again. More than one transient row may exist for the same run and channel.

Pages committed before the skip stay as they are (§5). The scan point does not move.

### 4.3 Outage stop

- `consecutiveTransient` counts channels ending in a transient skip, in scan order.
- It resets to 0 when a channel completes, or ends in a permanent skip (a complete provider answer proves the connection works).
- Channels refused by budget do not change it.
- **Chronic channels are neutral.** A channel in the `chronic` set neither increases nor resets the counter, however it ends. Otherwise three channels that always answer 5xx would stop every run at the same point. The set is read once at scan start, before the first uploads request:

  ```sql
  SELECT DISTINCT channel_id FROM discovery_source_failure
  WHERE category = 'transient'
    AND run_id = (SELECT MAX(id) FROM run
                  WHERE id < :run
                    AND run_type IN ('manual','scheduled')
                    AND discovery_scan_outcome IS NOT NULL);
  ```

  It holds the channels that failed transiently in the most recent earlier production run that reached the uploads scan. A chronic channel is still attempted, retried once (§3) and skipped with a transient row. Only its effect on the counter changes. If every channel that fails is chronic, the run is not stopped. Each chronic channel costs at most 2 units, and the retry budget still applies.
- When it reaches `outageThreshold`, discovery stops scanning and returns `fmt.Errorf("discovery: %w", ErrDiscoveryReadOutage)` joined with the last transient error. The stored diagnostic therefore carries the transport or provider code.
- `discovery_scan_outcome` stays `cut_short`, written at scan start (ARS-010 §4.5 write 1).
- AC8 is not evaluated.
- Enrichment does not run.
- The pipeline fails the run (§9).

### 4.4 AC8

The AC8 condition is unchanged: attempted ≥ 1, completed 0, every attempted channel failed locally, and `!ScanStopped`. "Failed locally" now includes transient skips. The outage stop returns an error before AC8 is checked, so with three or more attempted channels an all-transient scan is an outage, not `no_source_scanned`. With one or two attempted channels that all fail, AC8 applies.

## 5. Page admission and the scan point

### 5.1 Page transaction

After a page decodes successfully, each item is classified **in this order**. The order matters for F5: an existing video is never counted as unresolved.

1. **Window.** Drop the item if it is outside the window: not after the scan point, or before the first-use bound when it has a usable publication date. This needs no database read.
2. **Existence.** Read whether `video.video_id` exists, as today's `videoExists` does. If it exists, the item is *known*:
   - nothing is written for it: no second origin, no count, no fingerprint or eligibility change, no run membership;
   - this covers final and partly done videos ([ARS-018](ars-018-final-outcomes-are-never-reprocessed.md)) and videos admitted by an earlier page, channel or execution;
   - if its `discovered_in_run_id` is this run and its snippet channel is the scanned channel, it counts as an **own item already in this run** for §5.2.
3. **Undated first use.** For a channel without a scan point, an item that is not known and has no usable publication date increments `unresolved`. It is not admitted.
4. Otherwise the item is a **candidate**.

**When a transaction is opened (F6).** Discovery opens the page transaction only when the page has at least one candidate, or when it is the last page of a channel that completed. That last page writes the §5.5 completion mark and, where §5.2 allows, the scan point. A page with nothing to write opens no transaction. The transaction is **one writer transaction with no network I/O**, committed before the next provider request. For each candidate:

1. **Authoritative existence check inside the transaction.** The read in step 2 above is advisory. If the ID now exists, treat the item as known and write nothing for it. A uniqueness violation that still occurs is an integrity error and fails the run.
2. Otherwise, `Machine.DiscoverVideoTx(ctx, tx, runID, videoID, channelID)` creates the video and its `not_yet_evaluated` run membership.
3. If the listing title is non-empty:
   - `duplicate.SaveFingerprint(ctx, tx, videoID, channelID, "api_discovery", title, false, nil)`;
   - the Store A row through the existing writer: title, channel name, published time and thumbnail from the listing, `description` and `duration_seconds` NULL, the title index updated.

   If the listing title is empty, write neither; readiness (§8) fetches them.
4. Upsert the video's channel row as today (name, `first_discovered_at`, `total_discovered + 1`), **without** a scan point.

### 5.2 Scan point

If this page is the channel's last page (empty `nextPageToken`), the same transaction also sets the scanned channel's scan point. All of these must hold:

- the channel's pagination completed;
- `unresolved == 0`;
- this execution's scan of the channel saw at least one **own in-window item**. That is an item that passed the window step and whose snippet channel equals the scanned channel, and that either:
  - was admitted by this execution as a candidate, or
  - is an *own item already in this run*: the video exists with `discovered_in_run_id` = this run, because an earlier page or an earlier, interrupted execution of the same run admitted it.

  A video known from another run does not qualify. This keeps today's rule (the scan point moves only when one of the channel's own uploads was stored), applied to the whole run rather than to one execution.

The value is this execution's `runStart`. The scan point **never moves backward**: keep the later of the stored and the new value. No other write sets `channel.last_discovered_at`. A channel that completes with nothing eligible keeps today's behavior: no scan point (BR-002 AC15 is still not implemented).

### 5.3 Failures

A page transaction that fails returns the classified SQLite error, and the run fails in discovery (§9). A failure on page *n* leaves pages 1…*n*−1 committed and the scan point unchanged.

### 5.4 Removed and kept

- The end-of-scan `persist` is removed.
- `Result.VideosDiscovered` counts videos admitted by this execution.
- The in-memory `listed` map may stay as an optimization. SQLite uniqueness is the authority.
- ADR-020 D2's "discard the buffer on a source-local failure" no longer applies: earlier pages are already committed. D3's per-video scan-point write is replaced by §5.2.

**Listing quota is not saved across runs.** Every fresh run reads every uploads page of every channel: the scan point filters items, it does not stop pagination. §5 keeps the videos found; it does not avoid the next fresh run paying for the listing again. Within one run, §5.5 keeps a resumed execution from listing again the channels this run already finished.

### 5.5 A resumed run skips channels it already finished

**Decided by the owner on 2026-12-11** (ADR-042, "Owner decisions"). Required.

- **Migration:** the §10 migration adds `channel.last_completed_scan_run_id INTEGER NULL REFERENCES run(id) ON DELETE SET NULL`. No backfill: existing rows read NULL, which no run matches.
- **Write:** in the last-page transaction of every channel whose pagination completed with `unresolved == 0`, set `last_completed_scan_run_id = :run`. This applies whether or not §5.2 moves the scan point, so a completed channel's last page always opens a transaction. A failed or skipped channel is not marked. A channel that completed with `unresolved > 0` is not marked, so a resume lists it again. The value holds only the latest run that completed the channel. A later run overwrites it, so it is not a history.
- **Read:** when a resumed execution builds its channel list, it reads `last_completed_scan_run_id` for each channel. A channel whose value equals this run:
  - is not listed again;
  - counts as attempted and completed in `Result`, and resets the outage counter like a completed channel;
  - keeps its scan point;
  - keeps its saved videos, which the run processes as usual.
- **Not affected:** a fresh run ignores the column, because no channel carries its run ID. Simulations do not read it.
- **Cost:** uploads posted between the interruption and the resume of an already-finished channel are found by the next run instead of the resume.
- **Tests:** T19 below (mandatory).

## 6. Enrichment (best effort)

After the scan loop ends, discovery fetches details for the video IDs this execution admitted. This happens on a normal end, with isolated skips or after a quota break; it does not happen after an outage stop or a returned error.

- It sends at most 50 IDs per guarded by-ID read and retries per §3.
- For each returned detail, in one transaction per batch, it:
  - updates Store A with the same merged values today's `persist` computes: present fields from the detail, listing values otherwise, and description and duration only when `Present`;
  - calls `SaveFingerprint` again when the detail title is present. The upsert keeps ADR-013's eligibility rule.

| Batch result | Disposition |
|---|---|
| success | Update as above; continue. |
| unusable or invalid response | Not supplied for this batch; continue (today's rule). |
| quota refusal | Stop enrichment; no error. |
| transient after §3 | Stop enrichment; one WARN; no error. |
| `*ReadError`, local or SQLite error | Return the error (run-wide; §9). |

Enrichment never decides whether a video may be evaluated. §8 does.

## 7. Saved work whose channel is no longer subscribed

This realizes BR-002 AC10 without ARS-009's sealed scope.

**Applies to** an execution that starts with at least one committed native member of the run: `video.discovered_in_run_id = run` and the run's `run_video_outcome` still `not_yet_evaluated`. That is a resumed run.

**When:** after the subscription list was enumerated completely and the scan loop ended without returning an error.

**What happens:** in one writer transaction, discovery hands off (§9.2) every such member whose `video.channel_id` is not in the current subscription list, with reason `discovery_processing_pending`. Those videos:

- are not routed by this run, because the pending queue item makes them queue-held for `withoutUnroutableVideos`;
- keep `not_yet_evaluated` in this run;
- get no source or video failure, and their channel's scan point does not move;
- are not polled.

The run then continues normally. In AC10's own case (the only source became ineligible, with no completed scan, failure or stop) nothing else remains, and the run ends **Completed** after the handoff has committed. §11 reports the handoff.

**Known cost.** A video listed by a subscribed channel under another channel's ID (rare) is handed off instead of routed on resume. Its processing is delayed by one run.

## 8. Readiness before evaluating the run's own discoveries

**Where.** In `Pipeline.Execute`, for production runs only, when the pass enters `PhaseExclusion` (fresh, or resumed at that phase). It runs after `withoutRetryVideos`, `withoutUnroutableVideos` and `captureSelectedCount`, and before `phaseExclusion`.

**Selected count.** Selected is captured **before** this step, so a video deferred here is still counted as selected. Its outcome is `deferred`.

**Fetch.**
1. Build `inputRequirement(routes, video.VideoID)` from the run snapshot's routes for each video in the pass.
2. Call `FetchForEvaluation(ctx, *p.executionBinding, reqs)`. Videos already current make no call; the rest go in batches of 50.
3. If the run has no execution binding, make no fetch and treat every video that is not current as `authorization_pending`.

**Disposition per status:**

| Status | Disposition |
|---|---|
| `current`, `fetched` | Evaluate. The context carries `requireInputsKey`, so a degraded fallback cannot be used later in the pass. |
| `quota_refused` | Defer: outcome reason `quota_exhausted`, queue reason `quota_exhausted`. |
| `rate_limited` | Defer: `api_rate_limited` / `api_rate_limited`. |
| `authorization_pending` | Defer: `authorization_pending` / `authorization_pending`. |
| `unusable`, `failed`, `absent` | Defer: outcome reason `metadata_unavailable`, queue reason `discovery_processing_pending`. The origin never finalizes a video as unavailable. A receiving run decides absence on its own path ([ARS-017](ars-017-requeue-stranded-videos.md) §6.2). |
| returned error | The existing fail-closed path (`failClosed`); the run ends through W3. |

**Interruption comes first.** Before writing any deferral, and again after `FetchForEvaluation` returns, the gate checks the run's context. If the context has ended (Stop, time limit, shutdown), or the outcome carries an interruption (`FetchOutcome.Read.Interruption`), the gate writes **nothing** and returns the context error. The existing ending then applies: the Stop handoff, or an interruption. A `failed` fetch status caused by the cancellation must never become a deferral.

**Defer writer** (`retainNativeTx`): one transaction that
- moves the run's `run_video_outcome` to `deferred` with the outcome reason;
- creates one due pending `deferred_item` (`run_id` = this run, `retry_after` NULL, `retry_count` 0), unless a pending item for the video already exists, in which case that item is kept unchanged;
- recomputes counters.

A resumed pass skips videos that already have an outcome.

## 9. When a run fails or is cut off during discovery

### 9.0 A handed-off video is never also an unfinished member (F1)

`unfinishedRunMembersTx` (`internal/pipeline/authority.go`) selects the videos every terminal sweep and handoff works on. It excludes a video that this run has **already handed to the queue**. Add to its `WHERE`:

```sql
AND NOT EXISTS (SELECT 1 FROM deferred_item h
                WHERE h.video_id = v.id AND h.run_id = ?1
                  AND h.status = 'pending' AND h.retry_run_id IS NULL
                  AND h.deferral_reason IN ('discovery_processing_pending','quota_exhausted','authorization_pending'))
```

The video's work already has its owner, the pending queue item. As a result:
- `sweepStrandedWork`, `sweepDiscoveryFailure` and the Stop and Discard handoffs never give it a second owner;
- `RetainRunSinkTx` never creates an Errors entry for it.

This covers both §7's resume handoff and §9.3's time-limit handoff when a later phase of the same run fails or panics.

A claimed item (`retry_run_id` set) and a readiness deferral are not matched by this clause:
- the claimed item is retry work with its own rules;
- the readiness deferral is already excluded because its outcome is `deferred`.

### 9.1 Retention choice

When `phaseDiscovery` returns an error for a production run, `failRun` keeps its current order:

- Stop goes to the Stop path.
- An `authorityError` keeps its path.
- A canceled context interrupts the run (§9.3 for a time limit).
- `retainThenFail` stays, including AC8's `no_source_scanned`.

Inside `retainThenFail` the retention function is `sweepDiscoveryFailure` instead of `sweepStrandedWork`. One function picks between them: `sweepForFailure(ctx, qs, tx, runID, reason)` reads the run's stored `current_phase` **inside the retention transaction**.
- If the stored phase is `discovery`, or NULL because the phase write failed or never happened, it uses `sweepDiscoveryFailure`.
- Otherwise it uses `sweepStrandedWork`.

Both `failRun`'s generic branch and the **panic path** in `Execute` (the `recover` handler at `pipeline.go:351–358`, which today calls `sweepStrandedWork` directly) call `sweepForFailure`. A panic during discovery therefore hands saved work to the queue, not to Errors.

For each unfinished member (after §9.0's exclusion):

| Member | Retention |
|---|---|
| Claimed retry work (`retryOwned`) | Unchanged: `RequeueRetryGroupTx`. |
| Native member of this run (`discovered_in_run_id = run`), outcome `not_yet_evaluated`, no route-decision row in this run | Handoff (§9.2). The queue reason is `quota_exhausted` if the run's effective dispatch stop is `quota`, `authorization_pending` if it is `authorization`, and otherwise `discovery_processing_pending`. |
| Anything else | Unchanged: `RetainRunSinkTx`. |

A failure or panic in any later phase keeps `sweepStrandedWork` unchanged, apart from §9.0's exclusion.

### 9.2 Handoff writer

`queue.Store.HandOffDiscoveredTx(ctx, tx, runID, reason, videoIDs)`:

- Creates one due pending `deferred_item` per named video (`run_id` = runID, `retry_after` NULL, `retry_count` 0).
- If a pending item already exists for the video, keeps it unchanged.
- Creates nothing for a video that is final or whose queue item the user removed.
- Leaves `run_video_outcome` unchanged (`not_yet_evaluated`), releases no claim and makes no network call.
- Accepts only `discovery_processing_pending`, `quota_exhausted` and `authorization_pending`. Any other reason is a programming error.

`HandOffUnfinishedTx` keeps its user-reason restriction.

### 9.3 A time limit during discovery (F7)

When a run's context ends with cause `ErrRunTimeLimit` (`interruptCauseFor` returns `time_limit`) while the run is in discovery, the saved videos are handed to the queue before the interruption is written:

- `failRun`'s canceled-context branch runs one transaction under `runFinalizationContext` (the bounded, detached context already used for terminal bookkeeping).
- That transaction calls `HandOffDiscoveredTx` with `discovery_processing_pending` for every native member of this run that is still `not_yet_evaluated` with no route-decision row in this run, after §9.0's exclusion.
- `interruptRunWithCause` then writes the interruption, unchanged.
- If the handoff transaction fails, the interruption is still written and ownership stays with the run. Nothing is lost: the next Run Now press resumes it, or Discard hands it off. Log at ERROR `discovery: time-limit handoff failed` with `run_id` and `diagnostic`.

**Why.** A run stopped by its time limit is resumed only by the next Run Now press (ADR-022), and its resumed execution does not claim queue items (ARS-017 F7). Scheduled runs never touch it. Without the handoff, its saved videos would wait for a user action. With the handoff, the next new run, scheduled or manual, processes them.

**On resume.** Discovery runs again. The handed-off videos are known, so they are skipped. They are queue-held, so `withoutUnroutableVideos` keeps them out of the resumed pass. The resumed run processes only what it newly finds.

A **shutdown** interruption keeps today's rule: ownership stays with the run. Startup recovery resumes it (ADR-036) and routes the saved videos itself.

**Receiving.** A receiving run claims these items like any deferred item: `ClaimDeferredGroupReceiptTx`, BR-039 classification, ARS-017 §6.2 readiness, evaluation under its own snapshot. `discovery_processing_pending` is not `requeued_by_user`, so BR-037's absence outcome does not apply.

## 10. Migration and the new Deferred reason

**Migration `0NN_discovery_processing_pending`** (one migration with two changes: the `deferred_item` reason and the `channel` column below). The number is assigned at integration: the next free number after the highest applied (currently `033`), coordinated with `feat/playlist-capacity` under ARS-010 §6.

It rebuilds `deferred_item` from the **current integrated DDL** with `'discovery_processing_pending'` added to the `deferral_reason` CHECK. The rebuild preserves:

- every row, ID and timestamp, and the AUTOINCREMENT high-water mark;
- `closed_reason` (027), claim provenance columns and every index, trigger and foreign key.

There is no down migration. The release notes require a backup taken before the first deploy, as for `030`.

**The same migration also adds `channel.last_completed_scan_run_id`** (§5.5): `ALTER TABLE channel ADD COLUMN last_completed_scan_run_id INTEGER NULL REFERENCES run(id) ON DELETE SET NULL`. It is additive, with no rebuild of `channel` and no backfill. T17 checks it on upgrade.

**Registration:**
- `queue.DeferredReasonDiscoveryProcessingPending`;
- queue validation;
- the safe reader;
- the Deferred projection, filter and label (designer owns the copy).

It must never be rewritten to an older reason.

`run_video_outcome.deferred_reason` is free text and needs no migration for `metadata_unavailable`.

## 11. Run inspection

`GET /api/runs/{id}` adds `discovery_handoff_count`, read in the same read view as `status`:

- `null` for simulations;
- for production runs, an integer ≥ 0: the number of videos with `discovered_in_run_id = id` whose `run_video_outcome` in run `id` is `not_yet_evaluated` and that have a `deferred_item` with `run_id = id` and reason in (`discovery_processing_pending`, `quota_exhausted`, `authorization_pending`), whatever that item's current status. It counts what this run handed off, so it does not change when a later run processes the items. Stop and Discard handoffs (`stopped_by_user`, `discarded_by_user`) and readiness deferrals (outcome `deferred`) are not counted.

Runs from before this change read 0, which is true: no such handoff existed.

**Run Detail (designer owns the copy):**

| Run | Proposed text |
|---|---|
| `failed` with count > 0 | "N videos found before the failure were saved and queued for the next run." |
| `completed` with count > 0 | "Discovery coverage is incomplete: N saved videos were queued for a later run instead of being processed in this run." This is AC10's explicit incomplete coverage. |
| `interrupted` with count > 0 (time limit during discovery, §9.3) | "N videos found before the time limit were saved and queued for the next run." |
| A `transient` source row (ARS-010 §4.3 run list) | Needs its own label, for example "could not be read (temporary problem); polled again next run". |
| `cut_short` | Keeps ARS-010 §4.5's rule. |

## 12. Logs

Logs never include a URL, page token, playlist ID, channel title or `err.Error()`.

| Record | Level | Attributes |
|---|---|---|
| `discovery: read retried` | WARN | `run_id`, `operation`, `diagnostic` (`diag.Encode` of the first error), `retries_left`. |
| `discovery: uploads source skipped` | WARN | The ADR-020 D7 record. Adds `category` (`permanent` or `transient`). `source_channel_id` stays the G3 exception for this record only. |
| `discovery: read outage, scan stopped` | WARN | `run_id`, `consecutive_channels`, `diagnostic`. |
| `discovery: enrichment stopped` | WARN | `run_id`, `reason` (`quota` or `transient`), `unenriched` (count). |

## 13. Conformance verification

None of these has run. The coder writes them. The assembled cases use a **fault-injecting fake YouTube**: an `httptest` server reached through the guarded client and the real auth, quota and ledger path, as in `newBoundHarness`, plus one case through the binary via `YUHAUL_YOUTUBE_BASE_URL`. The fake can, per request:

- answer normally;
- reset the connection after the headers (hijack and close mid-body);
- reset before the headers;
- stall before the headers;
- stall mid-body;
- return 503 `backendError` or 429 `rateLimitExceeded`.

It counts the requests it received, independently of the ledger. Inject the constants (deadline about 200 ms, delay about 10 ms).

| ID | Case | Required observation |
|---|---|---|
| T1 | Reset mid-body on page 2 of channel B, normal on retry | Run Completed; B completed; 2 requests and 2 ledger rows for that page (`success`/200 then `success`/200); no source row; B's videos routed. |
| T2 | (a) Stall before the headers past the deadline on B page 1, normal on retry. (b) 200 headers then a mid-body stall past the deadline, normal on retry | (a) Two ledger rows: `transient`/0, then `success`/200. (b) Two ledger rows: `success`/200 (ADR-032 rule 4), then `success`/200. In both, the first read returns `ReadTransportError{Canceled:false}` and is retried. No source row. Neither attempt is an interruption: the run is still running and there is no `ReadError`. Finalization is committed after the deadline. |
| T3 | B page 2 fails twice (any transient form) | B skipped with one `transient` row; page 1 videos committed and routed; B's scan point unchanged; no further B request; later channels scanned; run Completed, `discovery_scan=completed`. Next run polls B; page-1 IDs are not admitted again. |
| T4 | 503 then 503; 429 then 200 | Correct categories and reason. 403 `quotaExceeded`, 403 `forbidden` and 404 `notFound` are not retried (exactly 1 request each). |
| T5 | Three consecutive channels fail twice | Run Failed, transport diagnostic (not `unknown_error`), `discovery_scan=cut_short`, no enrichment request. Every committed native video has one pending `discovery_processing_pending` item and keeps `not_yet_evaluated`; `discovery_handoff_count` equals that number; Selected is NULL. A permanent 404 between failures resets the count (no stop). |
| T6 | A later fresh run after T5, with the saved IDs not listed again | It claims and processes the saved videos through receiving readiness and routes them under its own snapshot, without counting them as discovered a second time. |
| T7 | Budget: more than 20 transient failures | The 21st is not retried; total requests are at most first attempts + 20. |
| T8 | A retry refused by local quota | No second request; scan stopped by quota (`cut_short`); no transient row. |
| T9 | Accounting failure (`Finalize` fails) on a transient attempt | Not retried; the run fails as today; the saved work is handed off. |
| T10 | Kill the process after a page commit, before the next request; also between the last page's commit and enrichment | After restart and resume: no lost or duplicated video, one origin each, scan point never past an unsaved video, and readiness fetches the unenriched videos before evaluation. |
| T11 | Enrichment refused by quota, or transient twice | The affected videos are deferred at readiness (`quota_exhausted` or `metadata_unavailable` + `discovery_processing_pending`), never evaluated on listing data. Other videos route. |
| T12 | AC8 with two channels, both transient twice | Run Failed `no_source_scanned`; saved pages handed off. |
| T13 | AC10: one subscription, page 1 committed, kill; restart with that channel unsubscribed | No uploads request for it; saved video handed off; run Completed; `discovery_handoff_count` = 1; no source or video failure; scan point unchanged. |
| T14 | Stop while a read is stalled | The run stops promptly (cancellation, not a timeout); Stop handoff unchanged. |
| T15 | Mixed run, ADR-020 G2 closed | B fails permanently on page 3 after two pages; B's pages 1–2 are routed in this run. |
| T16 | Logs and API | No URL, token, playlist ID, title or error text in any log, diagnostic, SSE or API field. A `transient` row appears in the run's source list and not in `GET /api/errors/sources`. |
| T17 | Migration | Upgrade an integrated pre-change database: rows, IDs, sequence and columns preserved; the new reason round-trips through the Deferred API; `channel.last_completed_scan_run_id` exists and is NULL on every existing row; deleting a run sets it to NULL. |
| T18 | Simulations | Dry-run, Replay and Backtest make no new reads, handoffs or readiness fetches. |
| T19 | §5.5 (mandatory). A run completes A and B, is interrupted (shutdown) while scanning C, and resumes | After the interruption, A and B carry `last_completed_scan_run_id` = run, and C carries no value. On resume: no uploads request for A or B; C is listed again from page 1; A's and B's saved videos are routed; their scan points are unchanged by the resume; `Result` counts A and B as attempted and completed. A fresh run lists A and B as usual. A channel that completed with an undated item (`unresolved > 0`) is not marked and is listed again on resume. |
| T20 | F1: on resume, §7 hands off V (unsubscribed channel); the run then fails in action execution for another video | Exactly one queue item for V (`discovery_processing_pending`, `run_id` = run); no `error_entry` for V; V still `not_yet_evaluated` in the run. Repeat with a panic injected during routing: same result. |
| T21 | F1 panic path: a panic injected during discovery after two page commits | Run `failed` (`code=panic`); the saved videos have pending `discovery_processing_pending` items and no `error_entry`. Repeat with the stored `current_phase` NULL: same result. |
| T22 | F7: Run Now with a short time limit expiring during discovery after page commits | Run `interrupted`, cause `time_limit`; saved videos handed off (`discovery_handoff_count` = their number). The next scheduled run claims and routes them. A Run Now press resumes the run, skips them as known, and does not route them again. With the handoff transaction made to fail: the run is still `interrupted`, the videos stay owned by it, and the ERROR line is present. A shutdown interruption makes no handoff. |
| T23 | F4: channels X, Y, Z failed transiently in the previous production run and fail again | No outage stop. All three are skipped with transient rows, and later channels are scanned. Three *new* channels failing in a row still stop the run, and a chronic channel between them neither resets nor advances the count. |
| T24 | F5: first-use channel; page lists an undated video that already exists and an undated new one | `unresolved` is 1, not 2; the existing video is untouched. |
| T25 | F6: a completed channel whose pages contain only known or out-of-window items | No writer transaction is opened for any page before the last (count `BeginTx` on the engine's store). Exactly one is opened for the last page, writing the §5.5 mark and no scan point. A skipped channel with nothing to write opens none. |
| T26 | §8 interruption: Stop during the readiness fetch | No deferral or `run_video_outcome` change is written by the gate; the Stop handoff applies. |

## 14. Compatibility and relation to other contracts

- **[ADR-020](../decisions/adr-020-interim-channel-granular-uploads-isolation.md):**
  - D1 is widened by §4.2 (transient skip).
  - D2's buffer and discard are replaced by §5.
  - D3's scan-point write is replaced by §5.2.
  - G2 is closed.
  - D4, D5 and D7 stand, with §4.4 and §12's additions.
- **[ARS-010](ars-010-durable-source-failure-record.md):** the table and readers already accept `transient` rows. This contract is their first writer. §4.5's scan outcome values and writes are unchanged; the outage stop leaves `cut_short`.
- **[ARS-009](ars-009-durable-discovery-page-handoff.md):** this contract realizes its page commit, origin ownership, readiness and handoff in a narrower form:
  - no `video.discovery_page_observation` column, because readiness checks every origin member against its route inputs instead;
  - no sealed scope or run assessment;
  - AC10 is realized by §7.

  Its sealed scope, assessment states, `has_committed_page`, `discovery_acquisition` and AC15–AC16 coverage remain proposed. When they land, they refine this contract without replacing it. ARS-009 §1's `deferred_item` reason and §3's origin pairing are the ones used here.
- **Channel figures (ARD-012 on `fix/channel-advisories`):** this contract does not change what `discovery_scan_outcome` means or when it is written. By owner decision of 2026-12-11, channel figures count a video once its discovering run has ended, whatever the scan outcome. What `cut_short` and the handoff mean for each saved video is stated in [ADR-042, "Collaboration"](../decisions/adr-042-discovery-survives-transient-read-faults.md#collaboration-what-cut_short-and-the-handoff-mean-for-each-video).
- **[ADR-032](../decisions/adr-032-read-adapter-owns-actual-call-accounting.md) and [ADR-033](../decisions/adr-033-atomic-quota-admission-and-single-attempt-transport.md):** unchanged. A retry is a new admitted request with its own row. The deadline makes no attempt count twice.

## Write boundary

- `internal/youtube/client.go`: §2, on top of `fix/release-metadata-and-startup-logs` (landing order, §2).
- `internal/discovery/engine.go` (and new tests): §3–§7, including §5.5, and §12.
- `internal/pipeline/pipeline.go`, `retry_readiness.go`, `run_now.go` and `authority.go`:
  - §8;
  - §9.0, the `unfinishedRunMembersTx` exclusion;
  - §9.1, `sweepForFailure`, used by `failRun` and the panic handler;
  - §9.3, the time-limit handoff.
- `internal/queue`: §9.2 and §10 registration.
- `internal/state`: the transient source row writer, beside `RecordUploadsSourceFailureTx`.
- The migration: §10.
- Run read query and handler: §11.
- `web/`: the Deferred label and the Run Detail copy, after the designer.

Nothing else changes: no quota or auth policy, mutation path, simulation, Errors video list or command.
