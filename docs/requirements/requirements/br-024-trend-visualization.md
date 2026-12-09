---
type: requirement
title: BR-024 — Trend Visualization
description: Useful trends rendered graphically
tags: [requirement, statistics, visualization, trends, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-024 — Trend Visualization

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL present useful historical statistical trends graphically in the administration interface.

## Acceptance criteria

1. The administration interface presents a graphical representation of at least one useful historical statistic that makes its change over time discernible.
2. A presentation containing only numerical or tabular statistics, or a graphic that does not depict change over time, does not satisfy this requirement.
3. This requirement does not prescribe which statistics are useful, a chart form or framework, interaction controls, or a refresh cadence.

## Derived from

- Anchor: youtube-discovery-routing.md (AC24; v1 Scope states that the acceptance criteria above define v1)
- Trend Visualization, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC24). Its AC1–AC2 map to AC1–AC2. Its AC3–AC4 conflicted with AC3; the user decided on 2026-12-09 that AC3 wins, and they are kept as superseded under Resolved legacy conflicts below.

## Verified by

- With historical values over time for a useful statistic, observe that the administration interface presents a graphical representation from which change over time is discernible. A numerical/tabular-only presentation or a graphic without temporal change falsifies the requirement. No particular statistic, chart form/framework, interaction, or refresh cadence is required.

## Depends on

- [BR-023](br-023-historical-statistics-over-time.md) (historical statistics provide data for visualization)
- [BR-020](br-020-run-level-and-route-level-statistics.md) (run and route statistics; from legacy Trend Visualization)

## Resolved legacy conflicts

These clauses come from a superseded legacy requirement that was accepted. They conflicted with the accepted text named beside them. On 2026-12-09 the user decided that in each such conflict the newer accepted text wins (user decision 2026-12-09, reply “accept recommended”). The legacy clauses are kept word for word as history only; they are **superseded** and state no requirement. The accepted criteria named below were not changed by this decision.

- **Refresh and interaction — superseded 2026-12-09 by AC3 (user decision 2026-12-09).** Legacy Trend Visualization AC3: “Visualizations update to reflect newly processed data.” AC4: “The user can interact with visualizations to explore specific time ranges or data points.” Its test: “the visualizations update after new runs complete.” AC3 here, corrected on 2026-10-24 to match Anchor AC24, says this requirement prescribes no interaction controls and no refresh cadence. That correction did not record superseding the legacy clauses; the user's 2026-12-09 decision does. No refresh cadence or interaction control is required.

