---
type: decision
title: ADR-038 — A Retry of a Failed Video Completes Its Original Decision — Identify the Decision From the Newest Production Decision and the Decision Run's Errors Entry
description: Realize BR-043 AC6–AC7. A video that is not final and not partly done, whose newest production route decision matched and whose decision run retained it in the Errors queue, is "failed after decision". Every retry of it, automatic or started by the user, continues that decision through the existing partly-done continuation; it evaluates nothing again. The class is derived from existing rows, so no migration, no receipt change and no backfill are needed. The cross-run send clause accepts this class.
tags: [architecture, decision, retry, error-queue, deferred-queue, outcomes, send-guard, configuration, idempotency]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** accepted — technical realization of [BR-043](../../requirements/requirements/br-043-no-silent-reevaluation-after-configuration-change.md) AC6–AC7; not implemented. The exact contract, including the test list, is [ARS-018](../spec/ars-018-final-outcomes-are-never-reprocessed.md) §13. It amends [ADR-028](adr-028-final-outcomes-are-never-reprocessed.md) (its AC6 row: open videos keep today's path) and the cross-run send clause of ARS-018 §7.3 and [authorization ARS-021](../spec/ars-021-authorization-state-dispatch-and-send-guard.md). The send-guard owner must review the clause change (ARS-018 §13.6) before the implementation is merged. Not yet independently critiqued.

## In brief

Today a retry resets a failed video to "not yet evaluated" and routes it again under the receiving run's configuration, unless the video is partly done. The user decided on 2026-12-09 that a retry of a failed video completes its original routing decision instead, both when it is automatic (BR-043 AC6) and when the user starts it (AC7).

This decision adds one class to ADR-028's classification, **failed after decision**, and sends it down the existing partly-done continuation. Its original decision is the video's **decision of record**: the production run that wrote its newest route decision. The class needs evidence that this decision run itself retained the video in the Errors queue. That evidence is the line between a failed decision, which is continued, and a decision that was only deferred, which BR-039 AC6, BR-035 AC14 and BR-037 AC11 still let a later run evaluate again.

**Why this way:** every fact it reads already exists and is never deleted, so the class survives the claim reset, a stopped retry, a quota deferral and a restart. It needs no migration and classifies existing failed videos without a backfill. **The price:** the cross-run send clause gains one branch and needs the send-guard owner's review. A decision that cannot be read completely fails closed: nothing is sent, and the video stays in Errors with `original_decision_unavailable`, where the user can only dismiss it.

**Example.** Run 60 matches V to "Lofi" and "Study". Both additions fail, and V is in Errors with an entry from run 60. The user then edits the routes so that V would match nothing. The user retries V. Run 61 claims V and finds it failed after decision, with decision run 60. Run 61 writes no route decision and evaluates no exclusion. It sends "Lofi" and "Study" under run 60's decisions, and V becomes accepted. If "Study" is refused for quota instead, V is deferred. The next scheduled run claims the deferred item, finds the same class and decision run 60, and sends only "Study".

## Satisfies

| Requirement | How |
|---|---|
| [BR-043](../../requirements/requirements/br-043-no-silent-reevaluation-after-configuration-change.md) AC6 | Automatic claims (deferred batch claims and new-run claims) classify the video from durable state. A failed-after-decision video is continued under its decision of record, with no exclusion, duplicate detection or route evaluation. Only additions without a recorded success are attempted, each through `ClaimPlaylistSend`. If the decision cannot be read or is incomplete, nothing is sent and the video is retained with `original_decision_unavailable`. The outcome follows BR-039 AC9: all missing additions succeed → `accepted`; deferred or failed → retained, and the class still holds for the next retry. |
| BR-043 AC7 | The user's Errors-queue retry and deferred-queue retry use the same claim and the same dispatch, so the result is identical to AC6. |
| BR-043 Statement and AC1 | A previously observed video with a final outcome is still never processed (class precedence: final first). A quota-deferred video whose decision did not fail, and a video that failed before any production decision, stay open and may be evaluated (BR-039 AC6). |
| [BR-039](../../requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md) AC1–AC4, AC6 exceptions, AC7–AC11 | Unchanged rules, applied to one more class. Once a continuation records a success, the video is partly done with the same original run. |
| [BR-014](../../requirements/requirements/br-014-failed-work-retention-and-retry.md) AC3, AC6 and its 2026-12-09 consistency note | Both retries "re-attempt processing" by completing the original decision. |

## Current source (read 2026-12-09 at `b0873b3`)

- `internal/queue/retry.go:519–528` (`claimRetryGroupTx`): with no live owner, the claim resets every non-final video to `processing_state='not_yet_evaluated'`, `final_outcome='not_yet_evaluated'`; only a partly done video is reset to `processing_state='evaluated'`.
- `internal/queue/retry.go:488–492`: only a user Errors-queue retry (`manual`) claims Errors rows. An automatic claim takes the video's deferred rows only. An automatic retry therefore reaches a failed video through a deferred item: the stop or discard handoff of a retry run (BR-035 AC11, `internal/queue/handoff.go`), the quota deferral of a retry (`internal/pipeline/pipeline.go:1053–1067`), or a re-queue.
- `internal/pipeline/retry.go:303–351` (`processRetryVideo`): only `VideoClassPartlyDone` calls `continueOriginalDecision`. Every other non-final video with `final_outcome='not_yet_evaluated'` goes through `runExclusionGate` → `detectVideos` → `routeVideos` under `productionRoutes(runID)`.
- `internal/state/final_outcome.go:101–158` (`OriginalDecisionTx`): the original run is the single run holding the video's production successes. A video with no success is always unavailable.
- `internal/state/playlist_guard.go:54–68` (`continuedAuthorityQuery`): a cross-run send needs a production success under the decision run, so a continuation with no success yet is refused.
- `internal/router/engine.go:106–152`: a production evaluation writes one `route_decision` row for every route of the run's snapshot, including disabled, excluded and skipped routes. `internal/pipeline/pipeline.go:819–820`: an interruption can leave only a prefix of those rows.
- Failure sinks: `recordHandledVideoFailure` (`pipeline.go:1194–1220`, origin = the run), `FinishRetryFailureTx` (`internal/queue/retry.go:872–915`, origin = the receiving run), the run-stopping sweep `RetainRunSinkTx` (`internal/pipeline/authority.go:365–388`, origin = the run) and the legacy-admission sink (`internal/pipeline/executor.go:287–300`). `route_decision.id` and `error_entry.id` are `AUTOINCREMENT` (`internal/store/migrations/001_initial_schema.up.sql:132–133, 194–195`). No production code deletes `run`, `route_decision` or `error_entry` rows (searched 2026-12-09).

## Decision

### 1. The class "failed after decision"

A video is **failed after decision** when all of these hold:

1. it is not final and not partly done (ADR-028 Decision 1);
2. its **decision of record** exists: the run of its newest production `route_decision` row, by `route_decision.id`;
3. that run has at least one `matched` decision for the video;
4. that run retained the video in the Errors queue: an `error_entry` row exists for the video with `run_id` equal to the decision run, in any status.

Precedence is final, then partly done, then failed after decision, then open. The class reads only rows that are never deleted and that the claim reset does not touch. It therefore keeps holding through the receiving run's own processing, a restart, a stop handoff, a quota deferral of the continuation and a later retry, until the video becomes partly done (same original run) or final.

**Why the newest decision.** After this change no production run writes a route decision for a video in this class: claims continue it, and the main-loop filter keeps other runs away (rule 2b below). So the newest decision is the decision that failed. A video that was evaluated, deferred and then evaluated again has a newer decision, and that newer decision is the one that counts.

**Why the Errors entry of the decision run.** It is what separates "an action of that decision failed" (BR-043 AC6) from "that decision was deferred". Every failure disposition writes one: a per-video action failure, a failed retry that evaluated the video, the run-stopping sweep, and the legacy-admission sink. Any run that processes the video before its decision fails must evaluate it and so writes a newer decision. The first failure of a decision is therefore always retained by the decision run itself. A failure in a later run that never decided (for example, a re-evaluation that failed while reading metadata) does not count, so that video stays open.

### 2. Its original decision

`state.OriginalDecisionTx` keeps its partly-done rule. For a video with no production success it returns the decision of record and its matched rows, but only when the class predicate holds; otherwise it returns unavailable. The pipeline's `originalDecision` then also requires, for this class only:

- `decisionAuthority(decision run)` succeeds (ARS-018 §7.1);
- **completeness:** every route in that snapshot has a `route_decision` row for the run and video;
- every matched route still has a `playlist_insert` action with a target (as today).

Any failure gives `ErrOriginalDecisionUnavailable`, so nothing is sent. The video is retained with `original_decision_unavailable` through the existing retry-failure transaction.

### 3. Claims and dispatch

- The claim resets a failed-after-decision video exactly like a partly done one: `processing_state='evaluated'`, `final_outcome='not_yet_evaluated'`. Final videos and open videos are unchanged.
- `processRetryVideo` dispatches the class to `continueOriginalDecision`. Like a partly done video, it gets no input requirement, no metadata hydration, no `receivingDecisionSaved` check and no exclusion gate, duplicate detection or routing.
- Every other place that treats partly done videos as "continue, do not evaluate" treats this class the same way (ARS-018 §13.4 lists them).
- The class does not depend on which queue delivered the work. The user's Errors retry, the user's deferred retry, the automatic claim of a handed-off or deferred item, re-queue, resume and startup recovery all behave the same.

### 4. Main-loop filter rule 2b

`state.RoutableByRun` gains one rule: a failed-after-decision video whose decision run is not the current run is not routable. This mirrors rule 2 for partly done videos. Without it, an older run that resumes after the user dismissed the video's Errors entry could act on its own stale decision for the video.

### 5. The cross-run send clause

The `continuedAuthorityQuery` condition "a production success under the decision run" becomes "a production success under the decision run, **or** the video is failed after decision and the decision run is its decision of record". Every other condition, the order (C4), the error (C2) and the persisted shapes (C3) are unchanged. The send guard thus still checks in the database that a cross-run send uses the one original decision.

### 6. No migration, no receipt change, no backfill

No column, trigger or table changes. `retry_claim_provenance` and the receipt are unchanged. Existing failed videos are classified from their existing rows on their next claim.

## Alternatives

| Option | Verdict |
|---|---|
| **Derive the class from the newest production decision and the decision run's Errors entry (chosen)** | Uses only durable rows that are never deleted. Survives the claim reset and every handoff. No migration. |
| Store an explicit pointer on `video` (for example `original_decision_run_id`), written when a failure is committed after a decision | Rejected. It needs a migration and must be written by four failure sinks, and a writer that misses it silently re-routes the video. Existing failed videos would still need the derivation above as a backfill. |
| Decide by the claimed queue rows: an Errors-queue claim continues, a deferred claim evaluates | Rejected. An automatic retry claims deferred rows only, so AC6 would never apply. After a stopped user retry (BR-035 AC11) or a quota-deferred continuation, the next claim would route the video again. |
| Use `video.final_outcome='failed'` at the claim | Rejected. The claim reset and a later deferral overwrite it, so the second retry would route the video again. It also cannot tell whether the failure came after a decision. |
| Use failed `executed_action` rows as the evidence | Rejected. Several action-phase failures write no action row: binding or authority failures, the legacy-admission refusal, and the run-stopping sweep. |
| Continue every non-final video that has a matched production decision, including quota-deferred ones | Rejected. BR-035 AC14 and BR-037 AC11 require handed-off and re-queued videos without a failed decision to be evaluated under the receiving run's configuration, and ARS-018 K15 tests it. |
| Treat an incomplete decision (an interrupted prefix) as "never evaluated" and evaluate | Rejected in favour of failing closed. BR-039 AC6 would permit evaluation, but a wrong completeness test would then route the video again silently. A prefix with a failure in the same run needs a storage failure during routing, so it is rare. The release counts in ARS-018 §13.8 measure it. Continuing a prefix was also rejected: it would add the video to some playlists and make it accepted with additions missing. |
| Copy the decision into the receiving run | Rejected, as in ADR-028 Decision 7. The receiving run's snapshot may not contain the route. |

## Consequences

- A retry of a failed video makes no metadata request and writes no route decision, condition audit, exclusion decision or duplicate match. Sends and inspection are those of a partly done continuation: `continued_actions` in the receiving run, statistics counted for the receiving run (ARS-018 §8).
- A video whose decision run retained it in Errors without attempting an action is continued too. This covers a run that failed after fully evaluating the video but before acting. BR-039 AC6 permits this, and BR-014's consistency note describes exactly this: a failed video whose routes were already evaluated is completed.
- A failed video whose decision cannot be read or is incomplete stays in Errors with `original_decision_unavailable` on every retry; the user can only dismiss it. This is BR-043 AC6's rule for an unreadable decision.
- **Accepted edge (permitted, not required):** if the decision run first retained the video in Errors *before* deciding, the user dismissed that entry, and the same run then resumed, decided and only deferred the video, the video is classified failed after decision and continued rather than evaluated. BR-039 AC6 allows that. It is outside BR-035 AC14's wording only through that exact sequence.
- Partly-done behavior, the final-outcome rules, the claim receipt and all migrations are unchanged.

## Rules the implementation must preserve

1. The class is computed only through `state.FailedAfterDecisionVideo` and `state.DecisionOfRecordRun`, in Go and in SQL, including the send clause.
2. A video in this class gets no production route decision, exclusion decision, condition audit, duplicate match or metadata hydration while it is not final.
3. Every send for it uses its decision of record's matched decisions, by the run that holds its claim, through `ClaimPlaylistSend`.
4. An unreadable or incomplete decision sends nothing and evaluates nothing.
5. Quota-deferred videos whose decision did not fail, and videos with no production decision, keep today's open path.

## Findings and questions

| Finding | Disposition | Owner | Blocks? |
|---|---|---|---|
| The BR-043 implementation-status note says the automatic deferred-batch claim "also claims a video's error rows". The source claims Errors rows only for a user Errors retry (`internal/queue/retry.go:488–492`). An automatic retry reaches a failed video through a deferred item instead. | The design does not depend on it, because the class is path-independent. The coder words the note correctly when updating it. | Coder | No |
| BR-035 AC14 and BR-037 AC11 say a claimed handed-off or re-queued video is evaluated, except a partly done one. After this change, a failed-after-decision video handed off by a stopped retry is continued instead, as BR-043 AC6 and BR-039 AC6's exception require for an automatic retry of a video whose action failed. | Routed: the requirements owner may add the same exception note to BR-035 AC14 and BR-037 AC11 as was done for partly done videos. Not a behavior choice: the newer, specific AC6 already decides it. | Requirements | No |
| The cross-run send clause changes. | The send-guard owner reviews ARS-018 §13.6 before the implementation merges, as for §7.4. | Send-guard owner | Merge |
| Legacy runs (`action_authority_version = 0`) may not write a decision row for every snapshot route. | Fails closed (unavailable). The release counts measure it. | Implementer | No |

## Confirmation

ARS-018 §13.9 lists the tests (K23–K33). The implementation is conformant only when they pass against real migrated SQLite and the counting controlled provider, and the release counts in §13.8 have been taken and reported.

## Revisit triggers

- Any production code that deletes `route_decision`, `error_entry` or `run` rows.
- A new failure disposition that does not write an Errors entry with the failing run as origin.
- A new way for a production run to write a route decision for a known video other than a fresh evaluation.
- A requirement that makes evaluation of handed-off failed videos mandatory, or one that removes BR-043 AC6–AC7.
- A non-zero count of incomplete decisions in §13.8 that the user wants evaluated rather than held.
