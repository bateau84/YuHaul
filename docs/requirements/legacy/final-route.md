---
type: requirement
title: Final Route
description: A route can be marked as final, terminating further evaluation after a successful match.
tags: [requirement, routes, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-006](../requirements/br-006-final-route-termination.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table.

## Statement
The system SHALL allow a route to be marked as final. When a video matches a final route, the system SHALL NOT evaluate that video against any subsequent routes.

## Acceptance criteria
1. The user can mark a route as final
2. When a video matches a final route, evaluation of that video stops after the final route's actions execute
3. Routes evaluated before the final route are not affected by the final route designation
4. A final route that does not match a video does not block evaluation of subsequent routes

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 6)

## Verified by

- Test: a video matching a final route is not evaluated against routes ordered after it
- Test: a video not matching a final route continues to be evaluated against subsequent routes
- Test: a final route at position 3 does not affect evaluation at positions 1 and 2

## Depends on

- route-definition.md
- multi-route-matching.md

## Superseded by

- [BR-006](../requirements/br-006-final-route-termination.md)
