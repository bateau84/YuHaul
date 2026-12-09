---
type: requirement
title: BR-043 — No Silent Re-evaluation After Configuration Change
description: Changing route configuration does not silently re-evaluate previously observed or rejected videos; historical re-evaluation happens only through explicit replay or backtest
tags: [requirement, routes, configuration, replay, backtesting, history, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-043 — No Silent Re-evaluation After Configuration Change

**Status:** accepted
**Priority:** MUST

This requirement holds the accepted legacy Historical Re-evaluation Semantics requirement, which had no numbered counterpart. It was given a number on 2026-12-09 without changing its meaning. Later on 2026-12-09 the user's decisions amended the Statement and AC1 and added AC6 (see the dated notes below). For example, the user tightens route “Lofi” on Monday; Tuesday's scheduled run applies the new rule to the videos it newly discovers, and last week's rejected videos stay rejected unless the user starts a replay or backtest.

## Statement

The system SHALL NOT silently reprocess previously observed or rejected videos when a route configuration changes. Historical re-evaluation is available only as an explicit user-triggered operation (replay or backtest). Production runs after a configuration change apply the new configuration to newly discovered videos, and to previously observed videos without a final outcome that [BR-039](br-039-final-outcomes-are-never-reprocessed.md) AC6 allows to be evaluated again. A previously observed video with a final outcome is never re-evaluated in production. A retry of a failed action, automatic or started by the user, completes the video's original routing decision (AC6, AC7). *Wording updated 2026-12-09 (review N2):* this sentence first named only the automatic retry (AC6); AC7's retry by the user was added the same day.

*Amended 2026-12-09 (user decision 2026-12-09, reply “accept recommended”):* BR-039 AC6 wins over this requirement's legacy wording for evaluated videos that have no final outcome. Superseded wording, kept for history: “Production runs after a configuration change apply the new configuration only to newly discovered videos.”

## Acceptance criteria

1. When a route configuration changes, subsequent production runs evaluate newly discovered videos against the updated route. A previously observed video with a final outcome is not automatically re-evaluated ([BR-039](br-039-final-outcomes-are-never-reprocessed.md) AC1–AC2). A previously observed video without a final outcome that is not partly done MAY be evaluated again under the configuration of the run that processes it (BR-039 AC6), except for an automatic retry of a failed action (AC6 here). A partly done video finishes under its original decision (BR-039 AC7).
   *Amended 2026-12-09 (user decision 2026-12-09, reply “accept recommended”):* BR-039 AC6 wins over this criterion for evaluated videos that have no final outcome. Superseded wording, kept for history: “When a route configuration changes, subsequent production runs evaluate only newly discovered videos against the updated route — previously observed videos are not automatically re-evaluated.”
2. The user can explicitly trigger re-evaluation of historical videos through a replay or backtest operation.
3. Explicit replay re-processes retained historical observations through the current routing configuration, producing outcomes that are recorded as replay results distinct from production results.
4. The user can see whether a video's outcome was produced by a production run, a replay, or a backtest.
5. Re-evaluation behavior is documented and visible to the user.
6. **An automatic retry completes the original decision.** When a video's routes were evaluated in production and an action of that decision failed, an automatic retry of the video ([BR-014](br-014-failed-work-retention-and-retry.md) AC6) SHALL complete the original routing decision. It SHALL NOT evaluate the video's exclusions or routes again under the configuration current at retry time. It attempts only the decision's additions that have no recorded success, each under the existing send safety rules ([BR-012](br-012-idempotent-playlist-actions.md), [OC-006](../obligation-contracts/oc-006-refresh-authorization-and-call-safety.md)), and does not send again an addition that has a recorded success. This holds whether or not the video already has a recorded success. If the original decision cannot be identified or read, the retry sends nothing and does not decide the video's routes again; the video stays without a final outcome and is retained with a reason the user can see. The outcome after the retry follows BR-039 AC9. (Added 2026-12-09, user decision 2026-12-09.)
7. **A retry the user starts completes the original decision too.** When the user retries such a failed video ([BR-014](br-014-failed-work-retention-and-retry.md) AC3), the retry SHALL behave as AC6 describes for an automatic retry: it completes the original routing decision, evaluates no exclusion or route again, attempts only the additions without a recorded success under the send safety rules, and sends nothing if the original decision cannot be identified or read. (Added 2026-12-09, user decision 2026-12-09.)

## Derived from

- Historical Re-evaluation Semantics, given this number on 2026-12-09 and superseded by it (Anchor AC25). Its Statement and AC1–AC5 were carried here word for word; the Statement's last sentence and AC1 were amended later the same day (below), with the superseded wording kept beside them.
- Statement and AC1 amendment: user decision 2026-12-09 (reply “accept recommended”) that, in the conflict with [BR-039](br-039-final-outcomes-are-never-reprocessed.md) AC6, the newer accepted text wins for evaluated videos without a final outcome. BR-039 AC6 is unchanged by this conflict; see Resolved conflicts below.
- AC6: user decision 2026-12-09 (reply “accept recommended”): when a failed action is retried automatically, the original routing decision is completed and the video is not re-evaluated under the current configuration. Necessary consequences: the send safety rules and recorded successes are respected as for a partly done video (BR-039 AC7–AC8). Specification choices: the unreadable-decision handling and the outcome after the retry follow BR-039 AC10 and AC9, so a failed-action retry behaves like the partly done case. The decision covers automatic retries only; a retry the user starts is not changed by it. *Update 2026-12-09 (later):* superseded by AC7.
- AC7: user decision 2026-12-09 that a retry the user starts on a failed video also completes the original routing decision, the same as the automatic retry in AC6, with no exclusion or route evaluated again.

## Verified by

- Test (AC1): after a route configuration change, a subsequent production run does not re-evaluate previously observed videos.
- Test (AC3): explicit replay re-processes historical videos and records replay outcomes distinct from production.
- Test (AC4): run inspection distinguishes production outcomes from replay and backtest outcomes.
- Test (AC1, amended): a video deferred for quota after evaluation, with no recorded success, may be evaluated under the receiving run's changed configuration (BR-039 AC6 permits but does not oblige it); a video with a final outcome is not evaluated again. *Corrected 2026-12-09 (review N1):* this test first said such a video “is evaluated”, which AC1 and BR-039 AC6 do not require.
- Test (AC7): repeat the AC6 test with a retry started by the user from the Errors queue; the results are the same.
- Test (AC6): seed a video whose decision targets two playlists, one addition failed with a transient error and, in a second case, both failed. Change the routes so the video would match nothing. The automatic retry evaluates no exclusion or route, sends only the additions without a recorded success, and makes the video accepted when they succeed. With the original decision made unreadable, the retry sends nothing and the video stays retained with a visible reason.

## Depends on

- [BR-025](br-025-configuration-history-for-statistics-interpretation.md) (configuration history identifies which configuration applied)
- [BR-027](br-027-historical-backtesting.md) (backtest and replay are the explicit re-evaluation operations)
- [BR-003](br-003-multiple-ordered-route-definition.md) and [BR-004](br-004-route-conditions-and-playlist-actions.md) (the route configuration whose change this governs; from legacy Historical Re-evaluation Semantics)

## Implementation status

*Recorded 2026-12-09 from a reviewer's code trace; the criteria above are unchanged.* AC6 and AC7 are accepted but **not implemented**. Today a failed video that is not partly done is routed again under the receiving run's configuration when it is retried: the retry claim resets the video to not yet evaluated (`internal/queue/retry.go`, near line 522), and the retry path continues the original decision only for partly done videos (`internal/pipeline/retry.go`, about lines 323–336, `continueOriginalDecision`). This happens on a retry the user starts from the Errors queue (`RetryQueueEntry` → `ClaimErrorGroupReceiptTx`), and when the automatic deferred-batch claim (`internal/queue/claim_batch.go`, near line 53) also claims a video's error rows. Partly done videos already finish under their original decision. Owner: Architect and implementation.

*Corrected 2026-12-09 (source check of `internal/queue/retry.go`, lines 488–492):* the paragraph above wrongly says the automatic deferred-batch claim can also claim a video's error rows. Only a retry the user starts from the Errors queue claims error rows; an automatic claim takes only the video's deferred items. An automatic retry reaches a failed video through a deferred item instead, for example after a stopped retry hands the video over or a retry is deferred for quota, and the receiving run then routes the video again under its own configuration in the same way. The status is unchanged: AC6 and AC7 are not implemented. Superseded wording, kept for history: “and when the automatic deferred-batch claim (`internal/queue/claim_batch.go`, near line 53) also claims a video's error rows.”

*Updated 2026-12-09 (implementation `1f11887`):* AC6 and AC7 are **implemented**, with verification partly open. A retried failed video whose newest production routing decision matched and failed (ARS-018 §13.1) now completes that decision: the receiving run writes no route decision, evaluates no exclusion, duplicate or route, fetches no metadata, and sends only the additions without a recorded success, under the original decision (`internal/state/final_outcome.go`, `internal/queue/retry.go`, `internal/pipeline/retry.go`). The user's Errors-queue retry (AC7) claims the video's Errors and deferred rows. An automatic retry (AC6) reaches a failed video through a deferred item, because the automatic claim does not claim Errors rows (`internal/queue/retry.go:488–492`): for example after a stopped retry hands the video over or a retry is deferred for quota. If the original decision cannot be read or is incomplete, nothing is sent and the video stays in Errors with `original_decision_unavailable`. Tests: `TestK26_RetryCompletesOriginalDecision` (both paths), `TestK28a_QuotaAfterFirstSendThenNextRunCompletes`, `TestK29_UnreadableOriginalDecision`, `TestK30_SendSafety`, `TestK34_StopDuringInFlightContinuationSend`, `TestK37a_RunStoppingFaultInContinuation`, `TestK38_ClaimInFlightAtUpgrade` (`internal/pipeline/failed_after_decision_integration_test.go`), and the state and queue tests K23, K24, K25 and K31. Still open: several ARS-018 §13.9 tests (K28 b–c, K34 i, K35, K36, K37 b–e and some variants), the §13.8 release counts on a production copy, and the send-guard approval's condition; see [ARS-018 §13.10](../../architecture/spec/ars-018-final-outcomes-are-never-reprocessed.md). Independent review follows.

## Related requirements

[BR-039](br-039-final-outcomes-are-never-reprocessed.md) makes accepted, rejected, excluded and unavailable-on-YouTube outcomes final, which agrees with AC1 for those videos. [BR-013](br-013-quota-limited-work-deferral.md) AC3, [BR-035](br-035-stop-active-run.md) AC14 and [BR-037](br-037-requeue-stranded-videos.md) send previously observed videos that have no final outcome (deferred, handed off or re-queued) to later production runs, which evaluate them under their own configuration. Where those videos were never evaluated, this is a first evaluation, not a re-evaluation; where they were evaluated, amended AC1 allows it under BR-039 AC6. [BR-014](br-014-failed-work-retention-and-retry.md) AC6's automatic retry of a failed action is governed by AC6 here, and BR-014 AC3's retry by the user by AC7.

## Resolved conflicts

This conflict was between this requirement's legacy text and a later accepted requirement. It was found after the 2026-12-09 merge.

- **Evaluated videos without a final outcome — resolved 2026-12-09 in favour of [BR-039](br-039-final-outcomes-are-never-reprocessed.md) AC6 (user decision 2026-12-09, reply “accept recommended”).** AC1 here: “previously observed videos are not automatically re-evaluated.” BR-039 AC6: a video without a final outcome that is not partly done “MAY be evaluated again by the run that processes it, under that run's configuration”. A video that was evaluated and then deferred (for example for quota) is previously observed and has no final outcome. Under BR-039 AC6 a later production run may evaluate its routes again under a changed configuration, which AC1 forbade, as did the Statement's “Production runs after a configuration change apply the new configuration only to newly discovered videos.” The Related requirements paragraph covered only videos that were never evaluated. The user decided that BR-039 AC6 qualifies AC1. AC1 and the Statement were amended accordingly, with their superseded wording kept beside them; BR-039 AC6 was not changed for this conflict.

## Decided questions

- **Automatically retried failures — decided 2026-12-09 (user decision 2026-12-09, reply “accept recommended”).** The question was: a video whose route evaluation finished but whose action failed may be retried automatically ([BR-014](br-014-failed-work-retention-and-retry.md) AC6); does that retry re-evaluate routes under the configuration current at retry time, or complete the original decision, as BR-039 does for partly done videos? Decision: it completes the original routing decision and does not re-evaluate the video under the current configuration. Recorded as AC6.
- **Retries the user starts — decided 2026-12-09 (user decision 2026-12-09).** After AC6, a retry the user starts on a failed video was not covered and could still re-evaluate a video that is not partly done under BR-039 AC6. Decision: it also completes the original routing decision, as the automatic retry does. Recorded as AC7.
