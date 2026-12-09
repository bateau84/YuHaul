---
type: requirement
title: BR-025 — Configuration History for Statistics Interpretation
description: Route and configuration history sufficient to interpret historical statistics
tags: [requirement, configuration, history, statistics, traceability, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-025 — Configuration History for Statistics Interpretation

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL maintain sufficient configuration history so that the user can interpret historical statistics in the context of what routing rules, conditions, exclusions, and settings were active at the time those statistics were generated.

## Acceptance criteria

1. Changes to route configuration (conditions, actions, order, enabled/disabled) are recorded with timestamps and the previous state.
2. Changes to exclusion rules are recorded with timestamps and the previous state.
3. Changes to duplicate detection settings (threshold, algorithm) are recorded with timestamps.
4. The user can view the configuration snapshot that was active during any historical run.
5. Historical statistics can be viewed alongside the active configuration for the corresponding period.
6. Configuration history is durable and survives restarts.
7. The user can compare configuration differences between two time points.
8. Each configuration change records the full effective route configuration at the time of the change, not merely the nature of the change. (From legacy [Configuration History](../legacy/configuration-history.md) AC1.)
9. Configuration changes are linked to the runs that occurred under each configuration version, and the user can determine which configuration version was active during any historical run. (From legacy Configuration History AC2 and AC4.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC25)
- [Configuration History](../legacy/configuration-history.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC25). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: configuration change recorded with timestamp and previous state.
- Unit test: run record links to the active configuration snapshot.
- History test: configuration diff between two dates produces correct result.
- Persistence test: configuration history survives restart.
- Test (AC4, AC6, AC8–AC9): the user can view the full effective route configuration as it existed during a specific historical run; configuration changes are timestamped and ordered; configuration history persists across restarts. (From legacy Configuration History.)

## Depends on

- BR-003 (route configuration provides configuration items)
- BR-004 (conditions and actions provide configuration items)
- BR-007 (exclusion configuration provides configuration items)
- OC-003 (configuration snapshot contract)
