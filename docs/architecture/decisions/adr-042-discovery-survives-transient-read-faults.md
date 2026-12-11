---
type: decision
title: ADR-042 — Discovery Survives Transient Read Faults and Saves Its Progress Page by Page
description: Every YouTube read gets a 30-second attempt deadline; discovery retries a transient read once, skips a channel that still fails, stops after three channels fail in a row, and commits each uploads page into the run's own work before the next request, so a later failure never throws away work or quota already spent.
tags: [architecture, decision, discovery, resilience, retry, timeout, quota, queue, incident]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision (architecture), 2026-12-11. Page-by-page saving follows the owner's direction of 2026-12-11 (below). Revised the same day after critic review of `41f0391` and `7f3338f` (SOUND WITH CHANGES, findings F1–F7 and advisories applied). **Implemented 2026-12-11** on branch `feat/discovery-transient-faults` (migration `035`); the deviations are listed in ARS-024's status. The exact contract is [ARS-024](../spec/ars-024-incremental-discovery-admission-and-transient-read-recovery.md). It lands after `fix/release-metadata-and-startup-logs` (see Findings). On 2026-12-11 the owner also decided that a resumed run skips channels it already finished (see "Owner decisions"). Nothing waits for the owner.

## Decision

YuHaul's discovery stops losing a whole run to one network blip. Five changes work together:

1. **Every authorized YouTube read gets a 30-second attempt deadline.** It covers sending the request, waiting for the response and reading the body. A stalled connection now fails after 30 seconds instead of hanging for minutes. Hitting the deadline is a *transient read failure*, not a cancellation of the run.
2. **Discovery retries a transient read once.** The retry waits 3 seconds and goes through quota admission and accounting again, so it is a second, visible, separately charged request. It is not a hidden transport retry. One run execution may make at most 20 retries. Quota, authorization, permanent and accounting failures are never retried.
3. **A channel whose uploads read still fails is skipped for this run**, like a `playlistNotFound` channel today. It gets a durable `transient` source-failure row and is polled again on the next run. If three channels in a row end this way, the network is treated as down: scanning stops and the run ends **Failed** with the transport cause.
4. **Each uploads page is saved before the next request.** Newly found videos are committed in one short transaction per page as the run's own unprocessed work (`not_yet_evaluated`), with the listing data YouTube returned. A channel's scan point moves only in the transaction of its last page. If the run later fails in discovery, or a time limit interrupts it in discovery, every saved video is put on the Deferred queue for the next run. A video already on the queue is never also put into Errors.
5. **Processing stays phase-ordered.** The run routes its saved videos only after discovery has finished. Before evaluating any of them it makes sure their route inputs are present, using the same readiness check that receiving runs already use. A video whose inputs cannot be loaded is deferred, never evaluated on missing data.

**Main reason.** The incident's cost came from two facts: nothing bounded a stalled read, and one fault ended the whole run. These changes bound the first and confine the second to one channel. They also make sure the **videos found, and the processing they are owed, survive** a later failure. They use mechanisms the code already has: the guarded read path, the source-failure table, the run's own work rows, the Deferred queue and the receiving readiness check.

**What this does not save.** Page-by-page saving does **not** save listing quota. Every run reads every uploads page of every channel: the scan point filters items, it does not stop pagination (`internal/discovery/engine.go:556–633`, [ARD-001](../design/ard-001-yuhaul-system-architecture.md) discovery flow, step 2: 1 unit per page). The next fresh run therefore pays the listing again. The saving is that the videos found, and their metadata and processing, are not lost. Within one run, a resumed execution does not list again the channels the run already finished (owner decision, ARS-024 §5.5). It lists only the channels it had not finished.

**Price.**
- One migration widens the Deferred reason list with `discovery_processing_pending` and adds the nullable column `channel.last_completed_scan_run_id`.
- Discovery makes up to 20 more requests per execution (20 units at most).
- Each uploads page that has a new video, and each completed channel's last page, gets one short SQLite transaction.
- Uploads posted between an interruption and the resume of an already-finished channel are found by the next run instead of the resume.

**Example.** A run has 300 subscribed channels. Channel 120's second uploads page resets the connection. Discovery waits 3 seconds and asks for that page again; it succeeds, and the run carries on. Later, channel 207 stalls twice in a row. After two 30-second deadlines it is skipped with a `transient` source row, and its first page's videos, already saved, stay with the run. Channels 208–300 succeed. The run routes every saved video, including channel 207's first page, and ends **Completed**, with channel 207 listed as not fully scanned. If instead channels 207, 208 and 209 had all failed that way, the run would end **Failed** with a transport reason. Run Detail would show how many videos it had saved and put on the queue, and the next run would process them.

## Problem

Production run 109 (v1.5.2) failed in discovery after 6 min 13 s and 895 quota units with `code=unknown_error`. The debugger's evidence points to one transport fault on one admitted YouTube read, most likely a connection reset or stall. The evidence was relayed by the dispatcher; it was not rerun here. Source read on `origin/main` at `686d426`:

- `internal/youtube/client.go:269–313`, `NewAuthorizedClient`: copies `http.DefaultClient` (no `Timeout`) and clones the default transport, which bounds dialling and the TLS handshake but not the wait for headers or the body read. `getByID` (`:1131–1156`) sends with the caller's context, which has no per-request deadline. A stalled response can last until TCP gives up.
- `client.go:1192–1253`, `finishRead`: an admitted transport error becomes `ReadTransportError`. A body that fails to read after a 2xx response becomes an untyped `errors.New("read YouTube response body failed")`. Neither is retried anywhere.
- `internal/discovery/engine.go:174–214`: discovery lists subscriptions, channels and every uploads page, fetches metadata, and only then calls `persist` (`:743–810`). Any error before `persist` discards every video found.
- `engine.go:401–419, 570–590`: only a complete `404 playlistNotFound` is isolated per channel (ADR-020 D1). Every other error ends discovery and the run.
- `engine.go:904–918`: the scan point (`channel.last_discovered_at`) advances inside each saved video's transaction, so a failure partway through a channel's saves can move it past videos that were not saved (ADR-020 D3's recorded risk).
- `internal/pipeline/pipeline.go:616–675`: a discovery error fails the run through `retainThenFail`, whose sweep sends unfinished videos to Errors as runtime failures.

## Owner direction

> "Progress in discovery should probably be saved. It should just be put straight on the queue."
> — the owner, 2026-12-11, relayed by the dispatcher with the instruction: videos found during discovery are persisted and enqueued as they are found (per channel or page), not buffered until the end of the scan, so a later failure never discards work and quota already spent.

The owner's North Star for this work: minimize wasted quota and unexplained decisions.

## Owner decisions

- **2026-12-11, saving progress:** the direction quoted above.
- **2026-12-11, resumed runs:** "yes — a resumed run skips channels it already finished" (relayed by the dispatcher).
  - **Effect:** [ARS-024](../spec/ars-024-incremental-discovery-admission-and-transient-read-recovery.md) §5.5 is part of the contract. The last-page transaction of each completed channel records `channel.last_completed_scan_run_id`, and a resumed execution does not list a channel that carries its own run.
  - **Implementation:** the column is in the same migration, and test T19 is mandatory.
  - **Recommendation and costs:** the architect recommended it; the costs accepted with it are under "Price".

"Put straight on the queue" is realized as follows. A found video is committed at once into the run's own work, the durable backlog the run processes. It goes on the Deferred queue only when the run cannot process it itself. Making every new video a Deferred item immediately was considered and rejected (option Q below).

## Satisfies

| Authority | How this decision meets it |
|---|---|
| [OC-001](../../requirements/obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md) item 4 and "Transient error" | A transient read failure keeps the affected work (the channel is polled again; saved videos stay) and the other channels continue. Each admitted attempt, including a retry, has one ledger row with its category (item 6). Quota exhaustion is never retried (item 3). |
| [BR-002](../../requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) AC3, AC4, AC6–AC10 | Saved per page, so videos survive interruption (AC3) and long pagination (AC4). A failed channel is skipped and polled next run (AC6–AC7). The scan point never passes unsaved videos (AC7). AC8 keeps its meaning. Earlier pages of a failed channel are routed in a mixed run (AC9; closes ADR-020 gap G2). AC10's resumed-run case hands saved work to the queue instead of routing it ([ARS-024 §7](../spec/ars-024-incremental-discovery-admission-and-transient-read-recovery.md#7-saved-work-whose-channel-is-no-longer-subscribed)). |
| [BR-030](../../requirements/requirements/br-030-temporary-failure-work-preservation.md) AC1, AC2, AC5, AC7 | Nothing found is lost to a later failure or crash. A run-wide network failure is recorded as a categorized failure with a transport reason. |
| [BR-013](../../requirements/requirements/br-013-quota-limited-work-deferral.md) AC1–AC2, AC6 | A refused retry is a quota stop, not a failure. A video whose inputs could not be loaded because of quota is deferred with `quota_exhausted`, not evaluated or rejected. |
| [BR-019](../../requirements/requirements/br-019-quota-aware-processing.md) AC1, AC7 | Metadata fetched in the run is not fetched again: the readiness check reads saved rows first. Retries are capped at 20 per execution. |
| [BR-011](../../requirements/requirements/br-011-processing-state-persistence.md), [BR-032](../../requirements/requirements/br-032-processing-outcome-distinction.md), [OC-002](../../requirements/obligation-contracts/oc-002-route-evaluation-outcome-semantics.md), [BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md) | Saved work has one owner at every moment. Unevaluated videos handed off after a failure are not marked failed. Missing inputs never produce a decision. A video already known from any earlier run is never admitted again. |
| [BR-028](../../requirements/requirements/br-028-historical-run-inspection.md), [BR-018](../../requirements/requirements/br-018-api-consumption-accounting-and-visibility.md) | Run Detail shows transient source rows, the scan outcome and the number of saved videos handed to the queue. The ledger shows every attempt. |

## Decision drivers

- Videos found, and the processing they are owed, must survive any later failure. Listing quota is paid again by the next fresh run either way; a resume pays only for the channels it had not finished (see "What this does not save").
- Bound the time one stalled request can cost.
- Do not let retries spend quota without limit or hide requests from accounting (ADR-032, ADR-033).
- Explain every outcome: a skipped channel, a stopped scan and handed-off work must each be visible after restart.
- Reuse existing mechanisms; the accepted single-process SQLite deployment stays.

## Options and comparison

### Bounding a stalled read

| Option | Assessment |
|---|---|
| **A1. Per-attempt context deadline in the read adapter (chosen)** | One deadline covers request, headers and body. Its expiry can be told apart from the run's own cancellation by the deadline's cause. The adapter already owns attempt accounting, so it can record the failed attempt correctly. |
| A2. `http.Client.Timeout` | The same coverage, but its expiry surfaces as `context.DeadlineExceeded` inside a `url.Error`. `finishRead` reads that as an interruption of the run (`client.go:1209–1213`), so a stall would look like a shutdown. Telling them apart would need text or wrapper inspection. Rejected. |
| A3. Transport `ResponseHeaderTimeout` only | Does not cover a body that stops mid-stream, a likely form of the incident. Rejected. |

### Retrying

| Option | Assessment |
|---|---|
| B1. No retry; isolate the channel only | Already removes the run failure. But a one-off blip delays that channel's videos until the next run. |
| **B2. One explicit retry in the discovery engine, through admission and accounting, capped per execution (chosen)** | Recovers most blips within the run for at most one unit each. Visible in the ledger and logs. ADR-033 forbids hidden transport retries, not a new request that re-enters admission ([ADR-033](adr-033-atomic-quota-admission-and-single-attempt-transport.md), "Explicit read recovery … re-enters auth/quota admission and records separately"), so ADR-033 stays unchanged. |
| B3. Retry inside the adapter for all callers | Would also change metadata readiness and playlist refresh, which have their own failure handling (`FetchForEvaluation`'s run suspension; ADR-039's one-press contract). Wider than the incident needs. Rejected for now. |
| B4. Several retries with exponential backoff | Spends more quota and time on an outage. With the channel skipped and re-polled next run anyway, a second retry adds little. Rejected. |

### Isolating and stopping

| Option | Assessment |
|---|---|
| **C1. Skip a transiently failing channel; stop after 3 consecutive such channels (chosen)** | One bad request costs one channel at most. A real outage stops within about three minutes instead of trying every channel. A channel that also failed transiently in the previous production run neither adds to nor resets the count (ARS-024 §4.3). Otherwise three channels that always answer 5xx would fail every run at the same point. |
| C2. Fail the run on any transient error after retry | Today's behavior, minus the stall. Still loses the run to one bad channel. Rejected. |
| C3. Skip every failing channel with no stop | During an outage every remaining channel would try twice and be charged. Rejected (BR-013 AC6). |

### Saving progress

| Option | Assessment |
|---|---|
| **P1. Commit each uploads page into the run's own work; scan point only with the channel's last page (chosen)** | The owner's direction. Bounded transactions (at most 50 items). A later failure keeps everything committed. Matches [ARD-006](../design/ard-006-isolate-uploads-source-failures.md) §2–3 and [ARS-009](../spec/ars-009-durable-discovery-page-handoff.md) §1, which were blocked on a readiness check for receiving runs. That check now exists (`internal/pipeline/retry_readiness.go`, `metadata.Manager.FetchForEvaluation`). |
| P2. Commit per channel | Buffers an unbounded channel (a first-use scan can be many pages) and loses its earlier pages if a later page fails. Rejected. |
| P3. Fetch metadata per page, then commit page and metadata together | Every page with a new video would cost one `videos.list` call. With many channels each having one new video, that is many times today's calls (today: one call per 50 new videos). Rejected for quota. |
| Q. Put every found video on the Deferred queue at once ("literally the queue") | The run would then have to claim its own discoveries as retries. Every new video would appear on the Deferred page with a reason, and Run Detail would count discoveries as retries. That is a large change to what users see, with no gain over P1. Rejected. |

### Processing while discovery continues

| Option | Assessment |
|---|---|
| **R1. Phase-ordered: route only after discovery ends (chosen)** | Keeps the run snapshot, duplicate-detection order, resume checkpoints and the single production writer as they are. Page commits already make the work durable, so concurrency adds nothing to resilience. |
| R2. Route saved pages while scanning continues | Needs the coordinator of [ARD-005](../design/ard-005-discovery-processing-budget-coordinator.md): shared admission between reads and 50-unit sends, fairness and pause rules. Those are owner policies still open. Revisit with ARD-005. |

## Consequences

**Positive.**
- A transient fault costs at most one channel for one run.
- A failure late in a scan keeps every saved video and every completed scan point. Those videos are processed by this run or the next. Their listing quota is still paid again by the next fresh run's normal full listing. A resume lists only the channels the run had not finished (see "What this does not save").
- The scan point can no longer move past unsaved videos.
- Earlier pages of a failed channel are routed (ADR-020 G2 closed).
- Origin videos are no longer evaluated on missing inputs after a refused or failed metadata fetch.

**Negative.**
- One migration and a new Deferred reason with its own label.
- More SQLite transactions per run: one per uploads page with a new video, plus one per completed channel's last page.
- Uploads posted between an interruption and the resume of an already-finished channel are found by the next run, not the resume (accepted with the owner's decision).
- Up to 20 extra units per execution.
- A time limit that interrupts a run during discovery hands its saved videos to the queue (ARS-024 §9.3). The next **new** run processes them. The resumed Run Now does not process them, because a resumed execution does not claim queue items (ARS-017 F7). Without the handoff they would stay held by the interrupted run until the next Run Now press or Discard; scheduled runs would never reach them.
- Saved videos are evaluated from listing data plus a separate metadata step. A crash between the two is covered by the readiness check, which may fetch again for the inputs the routes need.
- In a resumed execution, a saved video whose channel is no longer subscribed is handed to the queue instead of routed. This also applies to a video listed under a channel other than its own (rare); its processing is only delayed.

**Changed for users.**
- A refused metadata fetch now defers new videos (`quota_exhausted`) instead of evaluating them on listing data.
- A run that fails during discovery shows "N videos saved and queued".
- The Deferred page can show the new reason.

**Neutral.** The legacy unguarded `Run` path (no production caller) is unchanged. Mutations (`playlistItems.insert`) are unchanged.

**Follow-up work items (not decided here):**
- **FU-1. Stalled `playlistItems.insert`.** A stalled POST can still hang action execution indefinitely. A response bound there turns a hang into an *uncertain send*, which [ARS-021](../spec/ars-021-authorization-state-dispatch-and-send-guard.md) already handles without a blind resend.
  - **Owner:** the send-guard contract (ARS-021), through the architect.
  - **Needs:** a tracked work item. No durable task record exists yet.
- **FU-2. Every run lists every uploads page.** Making the scan point stop pagination would be a BR-019 change to the deliberate ADR-020/ARD-006 rule "do not stop pagination at the first older item". It is out of scope here.
  - **Owner:** requirements, then architecture.

## Confirmation

ARS-024 §13 lists the required tests. The decisive ones:

- A fake YouTube resets the connection mid-body on one page, then answers the retry. Expected: the run completes with two ledger rows for that page and no skipped channel.
- The same fake stalls longer than the deadline twice on one channel. Expected: the channel is skipped with a `transient` row after about 63 seconds, and its earlier pages are routed.
- Three consecutive channels stall. Expected: the run is **Failed** with a transport reason and `discovery_scan=cut_short`. Every saved video is on the Deferred queue with `discovery_processing_pending`, and a following run processes them without finding them in uploads again.
- The process is killed between page commits and then resumed. Expected: no video is lost or counted twice, and no scan point moves past an unsaved video.
- A video handed off on resume, followed by a run failure in action execution. Expected: exactly one queue item and no Errors entry for it.

**Reconsider when:**
- Production ledger rows show deadline expiries on healthy calls (raise the deadline).
- Outages trip the stop too late or too early (tune the threshold of 3).
- Resumes miss uploads that matter, because they skip channels already finished (ARS-024 §5.5); or ARS-009's sealed scope lands and should take over the completion mark.
- ARD-005's coordinator is accepted (option R2).

## Collaboration: what `cut_short` and the handoff mean for each video

**Who relies on this.** ARD-012 (channel figures and the keeper signal, on the unmerged branch `fix/channel-advisories`) uses its ARS-022 §6.1 "counted run" rule. A production run's videos are "picked up" only if the run is terminal and its `discovery_scan_outcome` is `completed` (or the value is NULL and the run is `completed`). Its critic found that a `cut_short` run's videos are therefore left out of every channel figure. That branch can rely on the facts below.

**Owner decision on that branch (2026-12-11, relayed by the dispatcher).** A video counts in channel figures once the run that discovered it has ended, regardless of `discovery_scan_outcome`. A `cut_short` run's videos are therefore no longer excluded there.
- That branch must change its counted-run rule. As read on its worktree at `a67541e`, ARS-022 §6.1 and test F2 still state the old rule.
- The decision matches the facts below: discovery credit belongs to each video's discovering run, and nothing about a single saved video depends on the scan outcome.

**`discovery_scan_outcome` stays a fact about the run's scan, not about any video.** This decision keeps ARS-010 §4.5's values and writes unchanged:
- `cut_short` means scanning stopped before every in-scope channel was visited. Causes: a quota or budget stop, the new outage stop, any other run-wide error during the scan, cancellation or a crash.
- `completed` means every in-scope channel was visited. Some of those channels may have ended in a `permanent` or (new) `transient` skip.
- The value is final only once the run is terminal. A resumed run that finishes its scan replaces `cut_short` with `completed`. Its whole video set, including videos saved by the interrupted execution, then belongs to a `completed` scan.

**Facts about each saved video** (`video.discovered_in_run_id = R`), whatever R's scan outcome:

1. **Discovery credit stays with R.** The video was really listed by R's scan and committed with its page. Nothing later in R or any other run changes its discovery facts: `discovered_in_run_id`, `discovered_at`, `channel_id`, fingerprint and channel count. A video already known from another run is never admitted again, so no video has two discovering runs.
2. **A saved video is complete in itself.** `cut_short` never means "partly discovered". It means *other* videos may not have been found: channels not reached, or the unscanned pages of a skipped channel.
3. **`completed` does not mean every channel was fully covered.** A channel with a `transient` or `permanent` row in `discovery_source_failure` for R was not fully scanned. Its earlier pages' videos are still R's discoveries and are routed by R in a mixed run (BR-002 AC9).
4. **The handoff moves processing, not discovery.** A handed-off video:
   - keeps `discovered_in_run_id = R` and R's `run_video_outcome` `not_yet_evaluated`;
   - gets a `deferred_item` with `run_id = R`;
   - is counted in R's `discovery_handoff_count`.

   This happens in three cases:
   - after a failure in discovery (R is `failed`, usually `cut_short`, or `no_source_scanned`);
   - on a time-limit interruption during discovery (R is `interrupted` and `cut_short` until a resume finishes the scan);
   - in BR-002 AC10's resumed case (R is `completed`, scan `completed`). A later receiving run evaluates the video and records its decisions and deliveries under its own run ID ([ARS-006](../spec/ars-006-run-attributed-production-outcomes.md)). It does not discover the video again.
5. **No per-video completion flag exists, and no per-run history of channel completion either.**
   - `channel.last_completed_scan_run_id` (ARS-024 §5.5) records only the **latest** run that finished scanning that channel. Each later run overwrites it.
   - It serves resumes only. Do not use it to decide whether an older run covered a channel.
   - The durable facts are the run's `discovery_scan_outcome`, the source-failure rows and the channel scan point. ARS-009's proposed per-source rows would add a per-run record.

**Consequence for ARD-012.** Under this decision, a run that fails or is cut off in discovery keeps every video it saved, and a later run delivers them. Under the old counted-run rule those videos would have fallen outside channel figures, which would have widened that branch's finding F-1. The owner's decision above (count by the discovering run having ended) removes that gap and needs nothing more from this decision.

## Findings and open items

- **Landing order: after `fix/release-metadata-and-startup-logs`.** That branch carries the read-fault classification, observed uncommitted in its worktree on 2026-12-11:
  - a failed 2xx body read becomes `ReadTransportError{Canceled}` instead of an untyped error;
  - `diag` gives `ReadTransportError` with `Canceled=false` the code `transport_error`;
  - `diag.Fingerprint` describes unclassified errors.

  ARS-024 reuses that type with no new flags. It makes one change to its meaning: `Canceled` is true only when the **caller's** context ended. An expired attempt deadline is therefore `Canceled=false`, a transport fault (ARS-024 §2).
- **Decided 2026-12-11: a resumed run skips channels it already finished.** The owner said yes (see "Owner decisions"); ARS-024 §5.5 is required.
  - **Mechanism:** one nullable column, `channel.last_completed_scan_run_id`, written in each completed channel's last-page transaction. A resumed execution does not list a channel whose value equals its own run.
  - **Gain:** a resume does not pay the listing again for channels already finished (up to one full listing).
  - **Cost:** the column, and one transaction on every completed channel's last page. Uploads posted between the interruption and the resume of an already-finished channel wait for the next run.
- **Designer copy (non-blocking):** the new Deferred reason's label; the Run Detail sentence for saved-and-queued videos; the label of a `transient` source row.
- **No open owner question.** Retry counts, the deadline and the stop threshold are technical choices.
  - "Failed" for a run-wide network stop follows [ADR-002](adr-002-run-status-failed-terminal-state.md) (an unrecoverable phase failure is terminal `failed`).
  - Deferring instead of evaluating on missing inputs follows OC-002.
