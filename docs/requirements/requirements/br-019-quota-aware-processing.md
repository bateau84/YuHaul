---
type: requirement
title: BR-019 — Quota-Aware Processing
description: Processing avoids unnecessary external API expenditure
tags: [requirement, quota, efficiency, cost-awareness, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-019 — Quota-Aware Processing

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL minimize unnecessary external API expenditure by avoiding redundant calls, caching reusable results, and short-circuiting processing when the outcome is already determined.

## Acceptance criteria

1. The system does not re-query data that was successfully fetched in the current run and is still within a freshness window.
2. The system avoids querying channels or videos that have already been fully processed in the current run.
3. The system short-circuits evaluation for a video whose outcome is already determined (e.g., already added to playlist, already excluded) without consuming additional API quota.
4. The user can observe the efficiency gains (calls avoided) in the run statistics.
5. Efficiency behavior is configurable (e.g., freshness windows can be adjusted).
6. The system does not make API calls for videos already fully processed. (From legacy Quota-Aware Processing AC1. This is not limited to the current run, unlike AC2.)
7. The system does not make redundant API calls for information already obtained and cached within a run. (From legacy Quota-Aware Processing AC2. AC1 forbids a re-query only while the data is within its freshness window and says nothing about data whose window has passed; this clause is kept word for word and does not choose when cached information stops making a call redundant.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC19)
- Quota-Aware Processing, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC19). Its AC1 becomes AC6, its AC2 becomes AC7 (AC1 covers it only within a freshness window) and its AC3 to [BR-013](br-013-quota-limited-work-deferral.md) AC1. Its AC4 conflicted with accepted text; the user decided on 2026-12-09 that the accepted text wins, and it is kept as superseded under Resolved legacy conflicts below.

## Verified by

- Unit test: cached data is reused without re-querying within freshness window.
- Unit test: already-processed video is skipped without additional API calls.
- Efficiency test: run with no new videos produces minimal API calls.
- Test (AC6; BR-013 AC1): re-running on already-processed videos produces no new API calls; the system does not exceed configured quota limits; when quota is low it defers rather than making incomplete API calls. (From legacy Quota-Aware Processing.)

## Depends on

- BR-011 (processing state persistence enables skip-ahead)
- BR-018 (consumption tracking proves efficiency)
- BR-013 (quota-limited deferral; from legacy Quota-Aware Processing)

## Resolved legacy conflicts

These clauses come from a superseded legacy requirement that was accepted. They conflicted with the accepted text named beside them. On 2026-12-09 the user decided that in each such conflict the newer accepted text wins (user decision 2026-12-09, reply “accept recommended”). The legacy clauses are kept word for word as history only; they are **superseded** and state no requirement. The accepted criteria named below were not changed by this decision.

- **Keeping quota for higher-priority work — superseded 2026-12-09 by [BR-037](br-037-requeue-stranded-videos.md) AC17 (user decision 2026-12-09).** Legacy Quota-Aware Processing AC4: “Processing decisions consider remaining quota and avoid expenditure that would leave insufficient quota for higher-priority work.” The user decided on 2026-11-11 (BR-037 AC17) that a re-queued backlog may use each day's whole quota, that new uploads wait, and that no quota is reserved. The legacy clause did not say which work is higher priority; the 2026-12-09 decision confirms that BR-037 AC17 replaces it, so no quota is reserved for other work.

