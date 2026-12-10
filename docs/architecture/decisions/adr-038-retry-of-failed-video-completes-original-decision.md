---
type: decision
title: ADR-038 — A Retry of a Failed Video Completes Its Original Decision — Identify the Decision From the Newest Production Decision and Durable Evidence That It Failed
description: Realize BR-043 AC6–AC7. A video that is not final and not partly done, whose newest production route decision matched and that has durable evidence that this decision failed (an Errors entry from the decision run, a failed or guard-blocked action under the decision, or a send guard still held under it), is "failed after decision". Every retry of it, automatic or started by the user, continues that decision through the existing partly-done continuation; it evaluates nothing again. The class is derived from existing rows, so no migration, no receipt change and no backfill are needed. The cross-run send clause accepts this class.
tags: [architecture, decision, retry, error-queue, deferred-queue, outcomes, send-guard, configuration, idempotency]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** accepted — technical realization of [BR-043](../../requirements/requirements/br-043-no-silent-reevaluation-after-configuration-change.md) AC6–AC7; not implemented. Revised 2026-12-09 after critic review (verdict SOUND WITH CHANGES; F1–F4 and the advisories addressed, see *Revisions*). The exact contract, including the test list, is [ARS-018](../spec/ars-018-final-outcomes-are-never-reprocessed.md) §13. *Implemented 2026-12-09 (`1f11887`, completed in `139f558`, `3e2d312`, `a0d4879`). All ARS-018 §13.9 tests K23–K39 pass, and the send-guard review of §13.6 is closed (see Findings). Only the §13.8 release counts on a production copy remain; the user owns them (ARS-018 §13.10).* It amends [ADR-028](adr-028-final-outcomes-are-never-reprocessed.md) (its AC6 row: open videos keep today's path) and the cross-run send clause of ARS-018 §7.3 and [authorization ARS-021](../spec/ars-021-authorization-state-dispatch-and-send-guard.md). The send-guard owner had to review the clause change (ARS-018 §13.6) before merge; that review is closed (see Findings).

## In brief

Today a retry resets a failed video to "not yet evaluated" and routes it again under the receiving run's configuration, unless the video is partly done. The user decided on 2026-12-09 that a retry of a failed video completes its original routing decision instead, both when it is automatic (BR-043 AC6) and when the user starts it (AC7).

This decision adds one class to ADR-028's classification, **failed after decision**, and sends it down the existing partly-done continuation. Its original decision is the video's **decision of record**: the production run that wrote its newest route decision. The class needs durable evidence that this decision failed: an Errors entry from the decision run, a `failed` or guard-blocked action row under the decision, or a send guard still held under it. That evidence is the line between a failed decision, which is continued, and a decision that was only deferred or never reached a send, which BR-039 AC6, BR-035 AC14 and BR-037 AC11 let a later run evaluate again.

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
- Errors-entry sinks: `recordHandledVideoFailure` (`pipeline.go:1194–1220`, origin = the run), `FinishRetryFailureTx` (`internal/queue/retry.go:872–915`, origin = the receiving run), the run-stopping sweep `RetainRunSinkTx` for members the run did not claim (`internal/pipeline/authority.go:365–388`, origin = the run), the legacy-admission sink (`internal/pipeline/executor.go:287–300`) and `RetainAuthorizationPendingTx`/`…ForRetryTx` (`executor.go:924–948`). That last branch is **unreachable** at `3023061`: inside it `outcome` is initialized to `deferred` (`executor.go:880`) and never reassigned, so the `not_attempted` test at `:924` is never true. An authorization refusal at send is recorded as a deferral (`deferred` action rows and a deferred item with `authorization_pending`), like a quota refusal. Its origin-reuse branch (`:932–941`) therefore cannot apply today. If it is made reachable, ARS-018 §13 must be revisited (see *Revisit triggers*).
- **Failures with no Errors entry from the decision run** (critic F1, read 2026-12-09):
  - *Stop during or just after a send.* An admitted attempt with an unknown result is recorded as a `failed` action with `mutation_application_uncertain` and its guard is kept (`executor.go:983–998`, `recordUncertainGuardedAttempt` at `:1214–1222`, which uses a detached context). With the context cancelled, the executor writes no further failure or sink (`executor.go:410–413`), and `settleStop` hands the video to the deferred queue (`internal/pipeline/stop.go:254ff`). If that record itself fails, only the guard row remains.
  - *Run-stopping fault after a failed action in a retry run.* The failed row is written inside `executeAction`; a failure to write the `prior_action_failed` tail makes the error run-stopping (`executor.go:422–426`). `processRetryVideo` then skips `FinishRetryFailureTx` (`internal/pipeline/retry.go:381–386`), and the sweep re-queues the claimed rows with no Errors entry (`authority.go:375–381`).
  - *Admission writer fault.* `resolveAfterWriterUnavailable` (`executor.go:1143–1167`) either keeps the guard (release failed) or releases it with a `not_attempted` row whose reason is NULL. The run stops; in a retry run the claimed rows are re-queued without an Errors entry.
  - *A Stop before admission.* `releaseCanceledClaim`/`releaseUnadmittedClaim` (`executor.go:1040–1058`) release the guard with the same `not_attempted` row with a NULL reason. Nothing was sent.
- Quota: a pre-flight or mid-loop quota refusal records `deferred` rows only (`deferActionsFor`, `executor.go:514–585`; provider refusal at `:879–898`); the executor returns at the first failure (`:395–434`), so one pass never records a failure and a deferral together.
- `route_decision.id` and `error_entry.id` are `AUTOINCREMENT` (`internal/store/migrations/001_initial_schema.up.sql:132–133, 194–195`). No production code deletes `run`, `route_decision`, `error_entry` or `executed_action` rows (searched 2026-12-09). `playlist_send_guard` rows are deleted only by `ResolvePlaylistSendTx` (`internal/state/playlist_guard.go:276–303`), which writes the action row in the same transaction.
- Same-owner recovery: a claim by the run that already owns the video returns the stored receipt and does not reset again (`internal/queue/retry.go:445–461`). `TransitionVideoState` refuses a transition whose from-state differs from the stored state (`internal/state/machine.go:205–207`).

## Decision

### 1. The class "failed after decision"

A video is **failed after decision** when all of these hold:

1. it is not final and not partly done (ADR-028 Decision 1);
2. its **decision of record** exists: the run of its newest production `route_decision` row, by `route_decision.id`;
3. that run has at least one `matched` decision for the video;
4. the decision has durable **failure evidence**, any one of:
   - (a) an `error_entry` row for the video with `run_id` equal to the decision run, in any status;
   - (b) an `executed_action` row for the video, written by any run, whose `route_decision_id` is one of the decision run's decisions for the video and whose outcome is `failed`;
   - (c) the same, with outcome `not_attempted` and reason `mutation_application_uncertain` (a send refused because an earlier attempt may have applied);
   - (d) a `playlist_send_guard` row for the video whose `route_decision_id` is one of the decision run's decisions.

Precedence is final, then partly done, then failed after decision, then open. The class reads only rows that the claim reset does not touch and that are never deleted. The one exception is a send guard. It is deleted only when the invocation that prepared it resolves it, and that writes an action row in the same transaction. A guard that outlives its invocation blocks every later send to that target (authorization ARS-021), so evidence (d) does not disappear. The class therefore keeps holding through the receiving run's own processing, a restart, a stop handoff, a quota deferral of the continuation and a later retry, until the video becomes partly done (same original run) or final.

**Why the newest decision.** After this change no production run writes a route decision for a video in this class: claims continue it, and the main-loop filter keeps other runs away (rule 2b below). So the newest decision is the decision that failed. A video that was evaluated, deferred and then evaluated again has a newer decision, and that newer decision is the one that counts.

**Why this evidence.** It separates "an action of that decision failed" (BR-043 AC6) from "that decision was deferred" or "never reached a send".

- Errors entries alone are not enough (critic F1). A Stop during or just after a send, a run-stopping fault after a failed action in a retry run, and an admission writer fault all end without an Errors entry from the decision run (see *Current source*). The action rows and the guard are what those paths leave: (b) for a failed or uncertain attempt, (c) for a refused send, (d) when even the uncertain record failed after cancellation.
- Every piece of evidence is tied to the decision: (a) by the decision run, (b)–(d) by the decision's own `route_decision_id`, which continuation sends also use. Any run that processes the video before its decision fails must evaluate it and so writes a newer decision. So evidence from an earlier, superseded decision never counts. A failure in a later run that never decided (for example, a re-evaluation that failed while reading metadata) leaves no evidence on the current decision, and that video stays open.
- **What is not evidence.** `deferred` rows (quota and authorization refusals) and a `not_attempted` row with a NULL reason. That NULL row is written both by a Stop that cancels a prepared send before admission and by a released admission writer fault, and the two cannot be told apart. BR-035 AC14 requires the Stop case to be evaluated, because no action of the decision failed. So neither counts. In both cases nothing reached YouTube.
- **K15 stays valid.** A quota deferral records only `deferred` rows and releases its guard, and one execution pass stops at its first failure, so a quota-deferred video whose decision never failed has none of (a)–(d) and stays open.

**Which retries continue and which evaluate (critic advisories).**

| What happened to the decision | Evidence | Next retry |
|---|---|---|
| An action failed (handled failure) | (a), usually also (b) | continued |
| A user Stop during or just after an attempted send | (b), or (d) if the record failed | continued |
| A run-stopping fault after a failed action in a retry run | (b) | continued |
| An admission writer fault that kept the guard | (d) | continued |
| An admission writer fault that released the guard, in a fresh run | (a) from the sweep | continued |
| An admission writer fault that released the guard, in a retry run | none | evaluated |
| Decided, then a run fault before any action (fresh run) | (a) from the sweep | continued |
| Decided, then a user Stop before any send reached admission | none | evaluated |
| Decided and deferred for quota or authorization | none | evaluated |
| Failed before any production decision | no decision | evaluated |

Both outcomes for a decided-but-unacted video are allowed. BR-039 AC6 permits but does not require evaluation, and the BR-035 AC14 and BR-037 AC11 notes of 2026-12-09 require continuation only where an action of the decision failed. The writer-fault asymmetry follows from the sweep, which writes an Errors entry only for members the run did not claim. A run whose claimed retry hit a local fault returns the work to its queue unchanged.

**Authorization holds.** A matched decision held for authorization is a deferral today (`deferred` rows, `authorization_pending`), so its next claim evaluates the video, as for quota. Within the run that settles it, ARS-017 §6.2 already forbids re-evaluation; that is unchanged. The Errors-entry branch `RetainAuthorizationPendingTx` is unreachable today (see *Current source*), so its reuse of an older entry's origin cannot misattribute evidence.

### 2. Its original decision

`state.OriginalDecisionTx` keeps its partly-done rule. For a video with no production success it returns the decision of record and its matched rows, but only when the class predicate holds; otherwise it returns unavailable. The pipeline's `originalDecision` then also requires, for this class only:

- `decisionAuthority(decision run)` succeeds (ARS-018 §7.1);
- **completeness:** every route in that snapshot has a `route_decision` row for the run and video;
- every matched route still has a `playlist_insert` action with a target (as today).

Any failure gives `ErrOriginalDecisionUnavailable`, so nothing is sent. The video is retained with `original_decision_unavailable` through the existing retry-failure transaction.

### 3. Claims and dispatch

- The claim resets a failed-after-decision video exactly like a partly done one: `processing_state='evaluated'`, `final_outcome='not_yet_evaluated'`. Final videos and open videos are unchanged.
- `processRetryVideo` dispatches the class to `continueOriginalDecision` when its decision of record is **another run**. Like a partly done video, it then gets no input requirement, no metadata hydration, no `receivingDecisionSaved` check and no exclusion gate, duplicate detection or routing.
- *Amended 2026-12-09 (ruling on the implementation deviation):* when the decision of record is **the receiving run itself**, the receipt is that run's own interrupted send. It keeps ARS-017 §6.2's saved-decision path, which evaluates nothing, including that path's authorization-stop settlement. Its decision is always complete there, because evidence under it is written only after the run finished evaluating. If the saved decision is ever not found, the branch fails closed with `original_decision_unavailable` and does not evaluate. ARS-018 §13.4 has the exact rule and K39 the tests. The cross-run send clause (§5) is not involved: such sends use the same-run authority.
- Every other place that treats partly done videos as "continue, do not evaluate" treats this class the same way (ARS-018 §13.4 lists them).
- **Normalization at dispatch (critic F3).** A claim made by the old code, still in flight at the upgrade, reset the video to `not_yet_evaluated`, and same-owner recovery does not reset again. Before `continueOriginalDecision`, `processRetryVideo` therefore moves a video of either continuing class whose `processing_state` is `not_yet_evaluated` or `evaluating` to the claim's continuing reset (`evaluated`, `not_yet_evaluated`), in one writer transaction that first validates the exact receipt. Without it the continuation's `evaluated → acted` transition is refused and the video lands in Errors with a confusing reason. A release precondition ("no retries in flight") was rejected: it cannot be enforced across a crash, and the normalization is one guarded statement. *Note 2026-12-09 (`a0d4879`):* normalization applies only when the receipt continues **another** run's decision (`continuesAnotherRunsDecision`, §13.4). A `failed_after_decision` video whose decision of record is the receiving run itself skips normalization; if it is at `not_yet_evaluated` or `evaluating`, its decision is not saved and it reaches the §13.4 fail-closed backstop (`original_decision_unavailable`; test `TestOwnDecisionLeftUnevaluatedIsNotNormalized`).
- The class does not depend on which queue delivered the work. The user's Errors retry, the user's deferred retry, the automatic claim of a handed-off or deferred item, re-queue, resume and startup recovery all behave the same.

### 4. Main-loop filter rule 2b

`state.RoutableByRun` gains one rule: a failed-after-decision video whose decision run is not the current run is not routable. This mirrors rule 2 for partly done videos. Without it, an older run that resumes after the user dismissed the video's Errors entry could act on its own stale decision for the video.

The rule is enforced only in the main-loop filter. Claims and `processRetryVideo` already dispatch by class, and the send clause (§5) checks the decision of record in the database, so no further enforcement point is needed.

### 5. The cross-run send clause

The `continuedAuthorityQuery` condition "a production success under the decision run" becomes "a production success under the decision run, **or** the video is failed after decision and the decision run is its decision of record". Every other condition, the order (C4), the error (C2) and the persisted shapes (C3) are unchanged. The send guard thus still checks in the database that a cross-run send uses the one original decision.

### 6. No migration, no receipt change, no backfill

No column, trigger or table changes. `retry_claim_provenance` and the receipt are unchanged. Existing failed videos are classified from their existing rows on their next claim.

## Alternatives

| Option | Verdict |
|---|---|
| **Derive the class from the newest production decision and durable failure evidence (a)–(d) (chosen)** | Uses durable rows. The claim reset touches none of them. Survives every handoff. No migration. |
| Errors entry from the decision run as the only evidence (the first revision) | Rejected after critic F1. A Stop during a send, a run-stopping fault in a retry run and an admission writer fault leave no such entry, and those videos would be routed again. |
| Count every `not_attempted` row (including a NULL reason) | Rejected. A Stop that cancels a prepared send before admission writes the same row, and BR-035 AC14 requires that video to be evaluated. Giving the writer-fault release its own reason would need a new registered action reason for a rare local storage fault; revisit if that case matters. |
| Store an explicit pointer on `video` (for example `original_decision_run_id`), written when a failure is committed after a decision | Rejected. It needs a migration and must be written by four failure sinks, and a writer that misses it silently re-routes the video. Existing failed videos would still need the derivation above as a backfill. |
| Decide by the claimed queue rows: an Errors-queue claim continues, a deferred claim evaluates | Rejected. An automatic retry claims deferred rows only, so AC6 would never apply. After a stopped user retry (BR-035 AC11) or a quota-deferred continuation, the next claim would route the video again. |
| Use `video.final_outcome='failed'` at the claim | Rejected. The claim reset and a later deferral overwrite it, so the second retry would route the video again. It also cannot tell whether the failure came after a decision. |
| Failed `executed_action` rows as the only evidence | Rejected. Several action-phase failures write no action row: binding or authority failures, the legacy-admission refusal, and the run-stopping sweep. These are covered by (a). |
| Continue every non-final video that has a matched production decision, including quota-deferred ones | Rejected. BR-035 AC14 and BR-037 AC11 require handed-off and re-queued videos without a failed decision to be evaluated under the receiving run's configuration, and ARS-018 K15 tests it. |
| Treat an incomplete decision (an interrupted prefix) as "never evaluated" and evaluate | Rejected in favour of failing closed. BR-039 AC6 would permit evaluation, but a wrong completeness test would then route the video again silently. A prefix with a failure in the same run needs a storage failure during routing, so it is rare. The release counts in ARS-018 §13.8 measure it. Continuing a prefix was also rejected: it would add the video to some playlists and make it accepted with additions missing. |
| Copy the decision into the receiving run | Rejected, as in ADR-028 Decision 7. The receiving run's snapshot may not contain the route. |

## Consequences

- A retry of a failed video makes no metadata request and writes no route decision, condition audit, exclusion decision or duplicate match. Sends and inspection are those of a partly done continuation: `continued_actions` in the receiving run, statistics counted for the receiving run (ARS-018 §8).
- A video whose decision run retained it in Errors without attempting an action is continued too. This covers a run fault after the video was fully evaluated but before it was acted on: the sweep writes an Errors entry. After a user Stop at the same point the video is evaluated again, because the Stop writes no failure. BR-039 AC6 permits both, and the BR-035 AC14 and BR-037 AC11 notes require continuation only where an action failed.
- A failed video whose decision cannot be read or is incomplete stays in Errors with `original_decision_unavailable` on every retry; the user can only dismiss it. This is BR-043 AC6's rule for an unreadable decision.
- **Accepted edge (permitted, not required):** if the decision run first retained the video in Errors *before* deciding, the user dismissed that entry, and the same run then resumed, decided and only deferred the video, the video is classified failed after decision and continued rather than evaluated. BR-039 AC6 allows that. It is outside BR-035 AC14's wording only through that exact sequence.
- Partly-done behavior, the final-outcome rules, the claim receipt and all migrations are unchanged.

## Rules the implementation must preserve

1. The class is computed only through `state.FailedAfterDecisionVideo` and `state.DecisionOfRecordRun`, in Go and in SQL, including the send clause.
2. A video in this class gets no production route decision, exclusion decision, condition audit, duplicate match or metadata hydration while it is not final.
3. Every send for it uses its decision of record's matched decisions, by the run that holds its claim, through `ClaimPlaylistSend`.
4. An unreadable or incomplete decision sends nothing and evaluates nothing.
5. Quota- or authorization-deferred videos whose decision did not fail, videos whose decision never reached a send, and videos with no production decision keep today's open path.
6. Before continuing, a video in a continuing class whose state is `not_yet_evaluated` or `evaluating` is normalized under its exact receipt. *Narrowed 2026-12-09 (`a0d4879`):* only when the receipt continues another run's decision; an own-decision video skips normalization and reaches the ARS-018 §13.4 fail-closed backstop.

## Findings and questions

| Finding | Disposition | Owner | Blocks? |
|---|---|---|---|
| The BR-043 implementation-status note said the automatic deferred-batch claim "also claims a video's error rows". The source claims Errors rows only for a user Errors retry (`internal/queue/retry.go:488–492`). | Resolved 2026-12-09: the requirements owner corrected the note (`3023061`). The class is path-independent either way. | Requirements | No (closed) |
| Critic F2: `RetainAuthorizationPendingTx` reuses an older authorization entry's origin. | The branch is unreachable at `3023061` (`outcome` is always `deferred` there). Authorization holds are deferrals and stay open. A K23 case pins this. Revisit trigger added. | Architect | No |
| The writer-fault release in a retry run is evaluated, not continued (no evidence distinguishes it from a pre-admission Stop). | Accepted as permitted (BR-039 AC6). Revisit trigger added. | Architect | No |
| BR-035 AC14 and BR-037 AC11 said a claimed handed-off or re-queued video is evaluated, except a partly done one. | Resolved 2026-12-09: the requirements owner added consistency notes to both (`3023061`), extending the exception to failed videos with a production routing decision. This design implements them. | Requirements | No (closed) |
| The cross-run send clause changes. | The send-guard owner reviews ARS-018 §13.6 before the implementation merges, as for §7.4. *Closed 2026-12-09:* a critic was dispatched as that review. It rechecked the design at `2af597c`, found it SOUND, and approved §13.6 as written on condition that K31 and K34–K37 pass on real migrated SQLite with the counting provider (ARS-018 §13.10). The condition is met at `139f558`: `TestK31_ContinuedSendClauseForFailedAfterDecision`, K34 (i) and (ii), K35, K36 and K37 (a)–(e) pass. The independent reviewer reran them under `-race`. | Send-guard owner | No (closed) |
| Legacy runs (`action_authority_version = 0`) may not write a decision row for every snapshot route. | Fails closed (unavailable). The release counts measure it. | Implementer | No |

## Confirmation

ARS-018 §13.9 lists the tests (K23–K39). The implementation is conformant only when they pass against real migrated SQLite and the counting controlled provider, and the release counts in §13.8 have been taken and reported.

## Revisit triggers

- Any production code that deletes `route_decision`, `error_entry` or `run` rows.
- A new failure disposition that leaves none of the evidence (a)–(d).
- `RetainAuthorizationPendingTx` in the executor becomes reachable (its origin reuse could then hide or misplace evidence (a)), or authorization refusals at send stop being deferrals.
- A `not_attempted` row is given a distinguishing reason for the admission writer-fault release, or the user wants that case continued.
- A new way for a production run to write a route decision for a known video other than a fresh evaluation.
- A requirement that makes evaluation of handed-off failed videos mandatory, or one that removes BR-043 AC6–AC7.
- A non-zero count of incomplete decisions in §13.8 that the user wants evaluated rather than held.

## Revisions

**2026-12-09, critic review (verdict SOUND WITH CHANGES).**

- **F1 (major):** the first revision required an Errors entry from the decision run. That premise was false: a Stop during or just after a send, a run-stopping fault after a failed action in a retry run, and an admission writer fault leave none. The failure evidence is now (a)–(d) in one class definition. The premise text and *Current source* are corrected; ARS-018 adds tests K34–K37.
- **F2 (minor):** `RetainAuthorizationPendingTx` is listed as a sink and shown to be unreachable; authorization holds are deferrals and stay open; K23 case added.
- **F3 (minor):** normalization at dispatch for claims made by the old code that are still in flight; test K38.
- **F4 (minor):** the findings rows on the BR-035/BR-037 notes and the BR-043 status note are closed (`3023061`).
- **Advisories:** the continue-or-evaluate table; the SQL aliases in `DecisionOfRecordRun` renamed so they cannot shadow `continuedAuthorityQuery`'s `dr`; rule 2b stays in the main-loop filter only.
- **2026-12-09, ruling on the implementation deviation:** the receiving run's own failed-after-decision decision stays on ARS-017 §6.2's saved-decision path (§3); a fail-closed backstop and test K39 are added in ARS-018 §13.4 and §13.9. The send clause and its review are unaffected.
