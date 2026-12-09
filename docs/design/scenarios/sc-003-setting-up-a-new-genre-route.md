---
type: scenario
title: "SC-003: Setting Up a New Genre Route (Desktop, 5 minutes)"
description: "Design scenario SC-003 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-003]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# SC-003: Setting Up a New Genre Route (Desktop, 5 minutes)

**Context:** The user has been manually listening to a new genre (lo-fi hip-hop) and wants to automate discovery of it.

**Goal:** Create a route that catches lo-fi hip-hop videos and adds them to a dedicated playlist.

**Task sequence:**
1. User navigates to Routes — sees existing routes in evaluation order, each showing route name and short UUID suffix (e.g., "Music Discovery (a3f5b2c1)", "Ambient (b7e9d4f2)")
2. User clicks "New Route" — Route Editor opens
3. User enters name: "Lo-Fi Discoveries"
4. User adds condition: title contains "lo-fi" AND condition: duration_seconds >= 120
5. User adds exclusion: channel name "Spam Channel" (known repetitive uploader)
6. User configures action: add to playlist "Lo-Fi Beats" (selected from YouTube playlists)
7. User sets evaluation order: drags route to position 3 (after "Music Discovery" and "Ambient")
8. User toggles "Final" off (default — other routes should still evaluate)
9. User clicks "Save" — route is created; the new route appears in the Route list with its assigned short UUID suffix (e.g., "Lo-Fi Discoveries (c1d8e3a9)")
10. User clicks "Dry Run" — confirms the dialog
11. Dry-run processes 42 pending videos against draft configuration (including new route)
12. Results show: 5 videos would match the new route, 3 overlap with existing routes, 2 are new catches
13. User is satisfied — the route is already saved

**Outcome:** New route created, dry-run validated it catches expected content, no conflicts with existing routes.

**Edge condition:** If the dry-run showed 0 new catches, the user would revisit conditions before saving. The dry-run must clearly show which videos matched which routes to make this assessment possible.

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
