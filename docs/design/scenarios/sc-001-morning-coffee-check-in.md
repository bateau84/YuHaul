---
type: scenario
title: "SC-001: Morning Coffee Check-in (Mobile, 90 seconds)"
description: "Design scenario SC-001 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-001]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# SC-001: Morning Coffee Check-in (Mobile, 90 seconds)

**Context:** The user is having coffee, phone in hand, before starting their day. YuHaul last ran 6 hours ago during the overnight scheduled window.

**Goal:** Confirm the system is healthy and see if anything interesting was discovered overnight.

**Task sequence:**
1. User opens YuHaul in mobile browser — Overview loads
2. User sees: last run 6h ago, 42 videos processed, 3 accepted, 12 deferred (quota), 0 errors. Quota bar: 8,400/10,000 used today (84%)
3. User taps "Runs" in bottom nav — run list shows latest run at top with "3 accepted" badge
4. User taps the latest run — Run Detail shows the 3 accepted videos: title, channel, target playlist
5. User taps "Errors" in bottom nav — error queue is empty, deferred tab shows 12 items from quota exhaustion
6. User closes the browser tab

**Outcome:** User confirms system is operating normally. Total time: ~90 seconds. No action needed.

**Edge condition:** If the error queue were not empty, the user would tap into the error detail to assess urgency. The design must make error detail accessible in ≤2 taps from the Errors list.

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
