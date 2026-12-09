---
type: requirement
title: Responsive Administration Interface
description: The administration interface must be usable on both desktop and mobile devices.
tags: [requirement, interface, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-029](../requirements/br-029-responsive-administration-interface.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table.

## Statement
The system SHALL provide a web-based administration interface that is usable on both desktop and mobile devices.

## Acceptance criteria
1. The administration interface is accessible through a web browser
2. The interface layout adapts to different screen sizes including desktop and mobile
3. All core administration functions are accessible on both desktop and mobile
4. The interface is navigable using touch input on mobile devices

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 29)

## Verified by

- Test: the interface renders and is functional in a desktop web browser
- Test: the interface renders and is functional in a mobile web browser viewport
- Test: all administration functions (route management, run inspection, statistics) are accessible on mobile

## Depends on

- None

## Superseded by

- [BR-029](../requirements/br-029-responsive-administration-interface.md)
