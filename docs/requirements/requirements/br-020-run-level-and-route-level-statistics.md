---
type: requirement
title: BR-020 — Run-Level and Route-Level Statistics
description: Operational statistics available at run and route level
tags: [requirement, statistics, runs, routes, operational, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-020 — Run-Level and Route-Level Statistics

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL maintain and present operational statistics at both the run level and the route level, including video counts, evaluation outcomes, action execution counts, and timing.

## Acceptance criteria

1. Each run has a summary record with: videos discovered, videos evaluated, videos accepted/rejected/deferred/failed/excluded, actions executed, actions skipped, duration, and quota consumed.
2. Each route has accumulated statistics: videos matched, videos not matched, actions executed, and acceptance rate.
3. Run-level statistics are available for each historical run, not only the most recent.
4. Route-level statistics can be filtered or grouped by time period.
5. Statistics are durable and survive restarts.
6. The user can view statistics through the administration interface.
7. The Route List match count is the number of distinct videos matched by that route within the displayed time scope; repeated matched decisions for the same video and route count once.
8. Each run has a summary count of videos by processing state: completed (routed to at least one playlist), deferred (held for quota or operational reasons), not-yet-evaluated (routing did not reach this video), and failed (encountered an error requiring intervention). Per-route decision counts (accepted, rejected, skipped) and per-action outcome counts (succeeded, failed) are available as drill-downs. (From legacy Run-Level and Route-Level Statistics AC1.)
9. Each route within a run has statistics including videos matched, actions executed, and outcomes. (From legacy Run-Level and Route-Level Statistics AC2.)
10. Rejection counts at both run and route level are broken down by rejection reason (e.g., excluded channel, excluded title, non-matching conditions). (From legacy Run-Level and Route-Level Statistics AC3. Under [BR-032](br-032-processing-outcome-distinction.md) excluded is its own outcome, so the breakdown covers excluded as well as rejected videos.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC20)
- [Admin Interface Design Specification](../../design/design-spec/yuhaul-admin-ui-design.md), §Route List — Route row details (match count is the number of videos matched by the route)

The design names videos, rather than match decisions, as the counted items. This requirement specifies the ordinary entity-count reading: one video contributes at most once per route and displayed time scope.
- Run-Level and Route-Level Statistics, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC20). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: run summary contains expected fields with correct values.
- Unit test: route statistics accumulate across runs.
- Unit test: repeated matched decisions for the same video and route contribute one video to the Route List match count within the displayed time scope.
- Persistence test: statistics survive restart.
- UI test: statistics viewable in administration interface.
- Test (AC8–AC10): after a run the system reports run-level statistics matching actual processing outcomes and route-level statistics for each route, rejection counts include a breakdown by reason, and statistics from prior runs are available for comparison. (From legacy Run-Level and Route-Level Statistics.)

## Depends on

- BR-032 (outcome classification vocabulary)
- BR-015 (decision evidence provides underlying data)
- BR-011 (processing state persistence; from legacy Run-Level and Route-Level Statistics)
- BR-003 (route definition; from legacy Run-Level and Route-Level Statistics)
