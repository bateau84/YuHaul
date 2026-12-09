---
type: requirement
title: BR-032 — Processing Outcome Distinction
description: Outcomes distinguish rejected, deferred, failed, and not-yet-evaluated; absence of processing is never negative
tags: [requirement, outcomes, classification, semantics, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-032 — Processing Outcome Distinction

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL distinguish between rejected, deferred, failed, and not-yet-evaluated work in all processing outcomes, and SHALL NOT represent the absence of processing as a negative routing decision.

## Acceptance criteria

1. Each processed video is classified into exactly one outcome category: accepted, rejected, excluded, deferred, failed, or unavailable on YouTube. *Unavailable on YouTube* is final and is used only where a requirement assigns it, currently [BR-037](br-037-requeue-stranded-videos.md) AC13 and AC18 for a re-queued video that YouTube no longer returns. It is not a rejection or a failure. (Amended 2026-11-11.)
2. Videos that have not yet been evaluated are classified as not-yet-evaluated, not as rejected.
3. The absence of processing (e.g., a video not yet reached in the queue) is never represented as a rejection or negative outcome.
4. Outcome categories are consistently used across run history, statistics, inspection UI, and decision evidence.
5. The user can filter run history by outcome category.
6. Outcome semantics are durable and consistent across runs.
7. Accepted, rejected, excluded and unavailable on YouTube are final outcomes; deferred, failed and not-yet-evaluated are not. A final outcome is never changed or reprocessed, as [BR-039](br-039-final-outcomes-are-never-reprocessed.md) requires. (Added 2026-11-12.)
8. The system keeps outcomes at three levels: (a) the video/run processing state, the overall lifecycle stage of a video (discovered, evaluating, evaluated, acted, completed, deferred, or not-yet-evaluated); (b) per-route decision outcomes: accepted, rejected (with reason), or skipped (due to exclusion or disabled route); and (c) per-action execution outcomes: succeeded, failed (with error), or deferred (with reason). The distinction between these three levels is visible in run inspection and statistics. (From legacy Outcome Distinction Statement and AC1, AC3, AC5, AC9.)
9. A per-route decision of skipped due to an earlier final route match is recorded at the route level: the video was evaluated by the matching route, and only subsequent routes were skipped. Such a video is not not-yet-evaluated. (From legacy Outcome Distinction AC2, second part, and AC4.)
10. A video accepted by one route and rejected by another shows both per-route outcomes independently. A video whose action fails due to a transient error shows a per-action failure outcome while its per-route outcomes are preserved. A video deferred due to quota shows a deferred processing state and per-action deferred outcomes for unexecuted actions. (From legacy Outcome Distinction AC6–AC8.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC32)
- [Admin Interface Design Specification](../../design/design-spec/yuhaul-admin-ui-design.md), §View: Run Detail (AC5's filter by outcome type)
- AC1 amendment, the *unavailable on YouTube* category: the user's decision of 2026-11-11 that a re-queued video that YouTube no longer returns gets that final outcome and stays visible in run details and outcome counts as its own category ([BR-037](br-037-requeue-stranded-videos.md), Derived from). AC4–5 then apply to it as to every other category.
- AC7: the user's decision of 2026-11-12 that a final outcome is never overwritten or reprocessed, relayed in the requirements assignment; the normative home is [BR-039](br-039-final-outcomes-are-never-reprocessed.md).
- Outcome Distinction, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC32). Its three-level model becomes AC8–AC10. The first part of its AC2 conflicted with accepted text; the user decided on 2026-12-09 that the accepted text wins, and it is kept as superseded under Resolved legacy conflicts below.

## Verified by

- Unit test: unprocessed video is classified as not-yet-evaluated.
- Unit test: no video is classified as rejected without an actual route evaluation producing rejection.
- Consistency test: outcome categories match across history, statistics, and inspection views, including unavailable on YouTube as its own category.
- UI test: selecting an outcome category in a historical run filters its video-outcome list to matching items; clearing the filter restores the full list.
- Semantics test: absence of processing never appears as negative outcome.
- Test (AC8–AC10): a video accepted by a final route shows accepted at that route and skipped at later routes, not not-yet-evaluated; a video accepted by route A and rejected by route B shows both; a video deferred due to quota shows deferred state with per-action deferred outcomes; a video that met an API error shows a per-action failure with its per-route outcomes preserved; these distinctions appear in run inspection and statistics views. (From legacy Outcome Distinction.)

## Depends on

- BR-011 (processing state persistence; from legacy Outcome Distinction)
- BR-020 (run and route statistics show the three tiers; from legacy Outcome Distinction)
- BR-028 (run inspection shows the three tiers; from legacy Outcome Distinction)

## Resolved legacy conflicts

These clauses come from a superseded legacy requirement that was accepted. They conflicted with the accepted text named beside them. On 2026-12-09 the user decided that in each such conflict the newer accepted text wins (user decision 2026-12-09, reply “accept recommended”). The legacy clauses are kept word for word as history only; they are **superseded** and state no requirement. The accepted criteria named below were not changed by this decision.

- **Quota-stopped videos: deferred or not-yet-evaluated — superseded 2026-12-09 by [OC-002](../obligation-contracts/oc-002-route-evaluation-outcome-semantics.md) Guarantee 5, [BR-013](br-013-quota-limited-work-deferral.md) AC2 and AC10 here (user decision 2026-12-09).** Legacy Outcome Distinction AC2, first part: “`not-yet-evaluated` means the video has not begun or completed routing for operational reasons (quota exhaustion, interruption, or other system-level reasons).” Its test: “a video not yet processed due to quota exhaustion is labeled as not-yet-evaluated.” [OC-002](../obligation-contracts/oc-002-route-evaluation-outcome-semantics.md) Guarantee 5, [BR-013](br-013-quota-limited-work-deferral.md) AC2 and legacy Quota Deferral AC2 classify such a video as deferred, and AC10 here (legacy AC8) shows a deferred processing state for it. The legacy document disagreed with itself on this point. A video stopped by quota exhaustion is deferred, not not-yet-evaluated.

