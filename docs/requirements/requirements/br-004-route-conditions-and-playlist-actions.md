---
type: requirement
title: BR-004 — Route Conditions and Playlist Actions
description: Each route contains configurable conditions that, when satisfied by a video, trigger one or more playlist actions
tags: [requirement, routes, conditions, actions, playlist, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-004 — Route Conditions and Playlist Actions

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL allow each route to contain configurable conditions and actions, and execute the route's configured playlist actions when the route's configured condition composition is satisfied by a video.

## Acceptance criteria

1. A route can contain one or more conditions that are evaluated against video metadata (title, channel, duration, publication date, or other available metadata).
2. Each condition supports configurable matching semantics (exact, contains, pattern, threshold-based) as appropriate to the condition type.
3. Conditions within a route are composed conjunctively (AND) by default; the user can select disjunctive (OR) composition where supported.
4. A route specifies one or more playlist actions (add to playlist, with target playlist identified) to execute when conditions are satisfied.
5. Playlist actions reference user-configured YouTube playlists by a user-meaningful identifier.
6. Conditions and actions are modifiable without requiring a new route; changes persist and take effect on the next evaluation.
7. Route configuration is preserved across runs and restarts.
8. Before a route is saved, each action must have a supported action type and its required parameters. In v1, the available action is **Add to playlist**, and a target playlist must be selected; a save missing the action type or target playlist is rejected with a validation error.
9. The user can set each route's condition composition to ALL (AND) or ANY (OR). Under ALL, a video matches only when every condition in the route is satisfied. Under ANY, a video matches when at least one condition in the route is satisfied. The default is ALL. (From legacy [Condition Composition Semantics](../legacy/condition-composition.md) Statement and AC1–AC3, AC6; makes AC3's “where supported” explicit for every route.)
10. The composition mode is visible in route configuration and in decision evidence, and is applied consistently across all route evaluations. (From legacy Condition Composition Semantics AC4–AC5.)
11. The user can add, edit and remove conditions on a route, and add, edit and remove actions on a route. (From legacy [Route Conditions and Actions](../legacy/route-conditions-actions.md) AC1 and AC3.)

## Derived from

- [Anchor](../../anchors/youtube-discovery-routing.md) (AC4)
- [Admin Interface Design Specification](../../design/design-spec/yuhaul-admin-ui-design.md), §Route Editor — Action configuration UI and Validation rules
- [Route Conditions and Actions](../legacy/route-conditions-actions.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC4). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.
- [Condition Composition Semantics](../legacy/condition-composition.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC4). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: route with two conditions evaluates conjunctively; video satisfying one but not both does not trigger action.
- Unit test: route with OR composition triggers action when any condition is satisfied.
- Integration test: satisfied route conditions cause playlist action against configured playlist.
- Route-editor validation test: an action without a supported type or target playlist cannot be saved and produces a validation error.
- Persistence test: route configuration survives restart.
- Test (AC1, AC11): a route with a title-contains condition matches a video whose title contains the specified text; editing a condition changes which videos match. (From legacy Route Conditions and Actions.)
- Test (AC4): a route with an add-to-playlist action adds the matched video to the specified playlist. (From legacy Route Conditions and Actions.)
- Test (AC9–AC10): a route set to ALL matches only when all conditions are satisfied; a route set to ANY matches when any single condition is satisfied; changing the mode from ALL to ANY changes which videos match; the mode is shown in the decision evidence of inspected runs. (From legacy Condition Composition Semantics.)

## Depends on

- [BR-003 — Multiple Ordered Route Definition](br-003-multiple-ordered-route-definition.md) (route ordering provides evaluation sequence)
