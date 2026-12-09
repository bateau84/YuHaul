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

This requirement holds the accepted legacy [Historical Re-evaluation Semantics](../legacy/historical-reevaluation.md) requirement, which had no numbered counterpart. It was given a number on 2026-12-09 without changing its meaning. For example, the user tightens route “Lofi” on Monday; Tuesday's scheduled run applies the new rule to the videos it newly discovers, and last week's rejected videos stay rejected unless the user starts a replay or backtest.

## Statement

The system SHALL NOT silently reprocess previously observed or rejected videos when a route configuration changes. Historical re-evaluation is available only as an explicit user-triggered operation (replay or backtest). Production runs after a configuration change apply the new configuration only to newly discovered videos.

## Acceptance criteria

1. When a route configuration changes, subsequent production runs evaluate only newly discovered videos against the updated route — previously observed videos are not automatically re-evaluated.
2. The user can explicitly trigger re-evaluation of historical videos through a replay or backtest operation.
3. Explicit replay re-processes retained historical observations through the current routing configuration, producing outcomes that are recorded as replay results distinct from production results.
4. The user can see whether a video's outcome was produced by a production run, a replay, or a backtest.
5. Re-evaluation behavior is documented and visible to the user.

## Derived from

- [Historical Re-evaluation Semantics](../legacy/historical-reevaluation.md), given this number on 2026-12-09 and superseded by it (Anchor AC25). Its Statement and AC1–AC5 are carried here word for word.

## Verified by

- Test (AC1): after a route configuration change, a subsequent production run does not re-evaluate previously observed videos.
- Test (AC3): explicit replay re-processes historical videos and records replay outcomes distinct from production.
- Test (AC4): run inspection distinguishes production outcomes from replay and backtest outcomes.

## Depends on

- [BR-025](br-025-configuration-history-for-statistics-interpretation.md) (configuration history identifies which configuration applied)
- [BR-027](br-027-historical-backtesting.md) (backtest and replay are the explicit re-evaluation operations)

## Related requirements

[BR-039](br-039-final-outcomes-are-never-reprocessed.md) makes accepted, rejected, excluded and unavailable-on-YouTube outcomes final, which agrees with AC1 for those videos. [BR-013](br-013-quota-limited-work-deferral.md) AC3, [BR-035](br-035-stop-active-run.md) AC14 and [BR-037](br-037-requeue-stranded-videos.md) send previously observed videos that have no final outcome (deferred, handed off or re-queued) to later production runs, which evaluate them under their own configuration. Where those videos were never evaluated, this is a first evaluation, not a re-evaluation.

## Open questions

- **Automatically retried failures.** A video whose route evaluation finished but whose action failed may be retried automatically ([BR-014](br-014-failed-work-retention-and-retry.md) AC6). Whether that retry re-evaluates routes under the configuration current at retry time, which AC1 would forbid, or completes the original decision, as BR-039 does for partly done videos, is not stated by either source. Owner: product owner. Non-blocking for the rest of this requirement.
