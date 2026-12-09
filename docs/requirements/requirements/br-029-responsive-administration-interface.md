---
type: requirement
title: BR-029 — Responsive Administration Interface
description: Administration interface usable on desktop and mobile
tags: [requirement, interface, responsive, desktop, mobile, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-029 — Responsive Administration Interface

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL provide an administration interface that is functional and usable on both desktop and mobile screen sizes.

## Acceptance criteria

1. The administration interface renders and is interactive on screen widths from 320px (mobile) to 2560px+ (desktop).
2. Core operations (viewing runs, inspecting videos, managing routes, viewing statistics) are accessible on both desktop and mobile.
3. Navigation adapts to screen size (e.g., collapsible menu on mobile, full sidebar on desktop).
4. Tables and data displays are scrollable or adapt layout for narrow screens.
5. Touch interactions (tap, swipe) work correctly on mobile devices.
6. No core functionality is unavailable solely due to screen size.
7. The administration interface is accessible through a web browser. (From legacy [Responsive Administration Interface](../legacy/responsive-administration.md) AC1.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC29)
- [Responsive Administration Interface](../legacy/responsive-administration.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC29). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- UI test: interface renders at 320px, 768px, 1024px, and 2560px widths.
- Functional test: core operations accessible at each breakpoint.
- Touch test: touch interactions work on mobile viewport.
- Test (AC1–AC2, AC7): the interface renders and is functional in a desktop web browser and in a mobile web browser viewport, and all administration functions (route management, run inspection, statistics) are accessible on mobile. (From legacy Responsive Administration Interface.)

## Depends on

- None
