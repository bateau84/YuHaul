---
type: requirement
title: Condition Composition Semantics
description: The system must define how multiple conditions within a route are composed with explicit AND/OR semantics.
tags: [requirement, routes, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-004](../requirements/br-004-route-conditions-and-playlist-actions.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table.

## Statement

The system SHALL define explicit composition semantics for multiple conditions within a route, specifying whether conditions are combined with ALL (AND) or ANY (OR) logic, and SHALL apply those semantics consistently during evaluation. The user SHALL be able to toggle the composition mode per route.

## Acceptance criteria

1. The user can set the composition logic for conditions within a route to either ALL (AND) or ANY (OR)
2. ALL composition: a video matches only when every condition in the route is satisfied
3. ANY composition: a video matches when at least one condition in the route is satisfied
4. The composition mode is visible in route configuration and decision evidence
5. The composition semantics are applied consistently across all route evaluations
6. The default composition mode is ALL

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 4)

## Verified by

- Test: a route set to ALL matches only when all conditions are satisfied
- Test: a route set to ANY matches when any single condition is satisfied
- Test: changing the composition mode from ALL to ANY changes which videos match
- Test: composition mode is reflected in decision evidence for inspected runs

## Depends on

- [route-conditions-actions.md](route-conditions-actions.md)

## Superseded by

- [BR-004](../requirements/br-004-route-conditions-and-playlist-actions.md)
