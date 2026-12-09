---
type: requirement
title: Route Conditions and Actions
description: Each route must support configurable conditions for matching and actions to execute on match.
tags: [requirement, routes, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-004](../requirements/br-004-route-conditions-and-playlist-actions.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table.

## Statement
Each route SHALL contain configurable conditions that determine whether a video matches the route and configurable actions that execute when a video matches.

## Acceptance criteria
1. The user can add, edit, and remove conditions on a route
2. Conditions evaluate video properties (such as title, channel, duration) against user-defined criteria
3. The user can add, edit, and remove actions on a route
4. When a video matches a route's conditions, the route's actions are executed
5. The system supports adding a video to a YouTube playlist as a route action

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 4)

## Verified by

- Test: a route with a title-contains condition matches a video whose title contains the specified text
- Test: a route with a playlist-add action adds the matched video to the specified playlist
- Test: editing a condition changes which videos match the route

## Depends on

- route-definition.md
- account-connection.md

## Superseded by

- [BR-004](../requirements/br-004-route-conditions-and-playlist-actions.md)
