---
type: requirement
title: BR-026 — Dry-Run Evaluation
description: Dry-run evaluates routes without mutating external YouTube state
tags: [requirement, dry-run, evaluation, external-state, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-026 — Dry-Run Evaluation

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL support dry-run evaluation mode in which routes are evaluated against videos and outcomes are recorded, but no external YouTube state is mutated (no playlist additions, no API calls that modify data).

## Acceptance criteria

1. The user can initiate a dry-run from the administration interface.
2. During dry-run, the system evaluates videos against all routes and records what actions would have been taken.
3. During dry-run, no YouTube API calls that mutate external state are executed (playlist adds, playlist removes).
4. Read-only API calls (video listing, channel enumeration) may be executed during dry-run to obtain necessary metadata.
5. Dry-run outcomes are recorded and visible in the run history with a dry-run indicator.
6. Dry-run results can be compared with actual run results to validate route configuration.
7. Dry-run does not affect idempotency state: videos processed in dry-run are not marked as already-processed.
8. Dry-run results include which routes matched, which actions would have executed, and the overall outcome for each video, and remain available for inspection after completion. (From legacy [Dry-Run Evaluation](../legacy/dry-run.md) AC4–AC5.)
9. Dry-run processing does not add titles to the production duplicate reference corpus and does not increment production run/route statistics. (From legacy Dry-Run Evaluation AC7–AC8.)
10. Dry-run hypothetical results may be persisted but must remain distinctly identifiable as hypothetical, never mixed with production results. (From legacy Dry-Run Evaluation AC10.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC26)
- [Dry-Run Evaluation](../legacy/dry-run.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC26). Its AC1, AC3, AC6 and AC9 map to AC1, AC3 and AC7; AC4–AC5, AC7–AC8 and AC10 become AC8–AC10. Its pending-workload scope (Statement, AC2, AC11) conflicts with accepted text and is kept under Unresolved legacy conflicts below.

## Verified by

- Unit test: dry-run records what actions would be taken without executing them.
- Integration test: no playlist mutation API calls during dry-run.
- Unit test: dry-run does not affect idempotency state.
- History test: dry-run marked as dry-run in run history.
- Test (AC8–AC10): after a dry run, no video is marked as processed in production state, the production duplicate corpus and production run/route statistics are unchanged, and the dry-run results are persisted and identifiable as hypothetical. (From legacy Dry-Run Evaluation.)

## Depends on

- BR-003–BR-006 (route evaluation logic)
- BR-015 (decision evidence for dry-run outcomes)

## Unresolved legacy conflicts

These clauses come from a superseded legacy requirement that was accepted. They are kept word for word because they conflict with accepted text named beside them. The 2026-12-09 merge does not choose between the two; each conflict stays open for the product owner in the [index](../index.md#open-questions).

- **Which videos a dry run evaluates.** Legacy Dry-Run Evaluation Statement: routing rules are applied “to the current pending workload (newly discovered videos not yet processed)” and “Dry-run does not operate on previously rejected or previously processed videos.” AC2: “During a dry-run, the system evaluates only the current pending workload against all routing rules and reports outcomes.” AC11: “Dry-run does not reprocess previously rejected or previously processed videos.” Its test: “a dry-run does not reprocess videos that were already processed or rejected in prior runs.” Legacy [Historical Backtesting](../legacy/backtesting.md) AC9 repeats that dry-run evaluates current pending workload. [BR-039](br-039-final-outcomes-are-never-reprocessed.md) AC12 says dry runs MAY evaluate videos that have a final outcome “as BR-026 … allow[s]”, which these legacy clauses forbid. AC2 here names no video scope.

