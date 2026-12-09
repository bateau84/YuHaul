---
type: requirement
title: BR-028 — Historical Run Inspection
description: User can inspect historical runs and understand why videos were accepted, rejected, deferred, or failed
tags: [requirement, inspection, history, run-history, transparency, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-028 — Historical Run Inspection

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL allow the user to inspect historical runs and understand the full evaluation history for any video, including why it was accepted, rejected, excluded, deferred, or failed, using only persisted evidence.

## Acceptance criteria

1. The user can browse a list of all historical runs with summary statistics (video count, outcome distribution, duration, quota consumed).
2. The user can select a run and see the list of videos processed in that run with their individual outcomes.
3. The user can select a video within a run and see the detailed evaluation path: which routes were evaluated, which conditions matched or failed, and the resulting disposition.
4. For excluded videos, the exclusion rule that prevented evaluation is shown.
5. For duplicate videos, the original video and discovery provenance are shown.
6. For deferred videos, the deferral reason (e.g., quota) is shown.
7. For failed videos, the failure reason and retry count are shown.
8. The user can search for a video across all historical runs by video identifier or title.
9. All inspection data is derived from persisted evidence, not reconstructed from live API calls.
10. Run inspection does not require external log analysis or manual correlation. (From legacy Run Inspection AC5.)

For partial discovery, all-local scan failures, and restart when the only source is confirmed ineligible after saving a page, [BR-002 AC7–10](br-002-subscription-discovery-without-live-monitoring.md) governs the applicable discovery coverage and status shown on Run Detail. Those are run facts, not video outcomes.

## Derived from

- Anchor: youtube-discovery-routing.md (AC28)
- Run Inspection, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC28). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- UI test: run list shows summary statistics for each run.
- UI test: video detail shows full evaluation path.
- Unit test: search by video ID returns all historical run entries.
- Evidence test: inspection data is complete without live API calls.
- Test (AC2–AC9): the user can select a historical run and see each video's outcome with an explanation that identifies the specific route, condition or error responsible, and historical run data persists across application restarts. (From legacy Run Inspection.)
- Inspection test (AC10): for a run with accepted, rejected, deferred and failed videos, each video's outcome and reason is found in run inspection alone, without reading logs or matching records from another source.

## Depends on

- BR-015 (explainable decisions provide underlying evidence)
- BR-011 (processing state persistence provides run records)
- BR-032 (outcome classification vocabulary)
- BR-020 (run and route statistics; from legacy Run Inspection)
