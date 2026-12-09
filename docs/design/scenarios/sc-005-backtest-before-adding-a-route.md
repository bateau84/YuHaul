---
type: scenario
title: "SC-005: Backtest Before Adding a Route (Desktop, 10 minutes)"
description: "Design scenario SC-005 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-005]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# SC-005: Backtest Before Adding a Route (Desktop, 10 minutes)

**Status:** Retained future-target comparison scenario supporting US-011/US-012. Comparison-dependent results and checks are deferred from first-use launch; the historical baseline means earlier same-YuHaul production outcomes, not the old cron application. Scenario text retained unchanged.

**Context:** The user wants to add a route for "Jazz Covers" but isn't sure if it would catch meaningful content given their current subscriptions.

**Goal:** Evaluate the proposed route against 30 days of historical observations before committing.

**Task sequence:**
1. User navigates to Backtest
2. User selects "Hypothetical Backtest" mode
3. User adds a proposed route in the draft editor: condition "title contains 'jazz' OR title contains 'cover'"
4. User selects date range: last 30 days
5. User clicks "Run Backtest" — SSE stream shows progress
6. Backtest completes — results view shows:
   - New catches: 23 videos (would have matched under proposed config but didn't historically)
   - Lost catches: 0 (no existing route would be disrupted)
   - Net change: +23
7. User inspects individual new catches — sees titles, channels, and which routes they would match
8. User clicks "Apply" — the proposed route configuration is saved as a new route
9. User navigates to Routes — new "Jazz Covers" route appears in the list

**Outcome:** User validated the route against history before committing, gaining confidence in the configuration change.

**Edge condition:** If the backtest showed lost catches, the user would need to evaluate whether the trade-off is acceptable. The comparison view must make lost catches as visible as new catches.

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
