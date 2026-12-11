---
type: scenario
title: "SC-002: Investigating a Specific Rejection (Desktop, 3 minutes)"
description: "Design scenario SC-002 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-002]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# SC-002: Investigating a Specific Rejection (Desktop, 3 minutes)

**Context:** The user remembers a video from a specific channel that should have matched their "New Discoveries" route but didn't appear in the playlist.

**Goal:** Understand exactly why the video was rejected and decide whether to adjust routes.

**Task sequence:**
1. User navigates to Analytics > Channels
2. User searches or scrolls to find the channel — sees it has 12 picked up, 8 delivered and its kept figures *(wording updated 2026-12-11 for the channel figures of BR-045; it read "12 discoveries, 8 routed, 2 retained")*
3. User clicks the channel — channel detail shows recent videos
4. User finds the specific video — it shows "Rejected" badge
5. User clicks the video — Decision Detail opens
6. Evidence trail shows:
   - Route 1 "Music Discovery (a3f5b2c1)": condition "title contains [genre keyword]" — NOT MATCHED (red X). The video's title uses a different keyword.
   - Route 2 "Ambient (b7e9d4f2)": condition "duration > 10min" — NOT MATCHED (red X). Video is 4 minutes.
   - Result: rejected (no route matched)
7. User realizes the genre keyword in their route is too narrow
8. User navigates to Routes > Music Discovery and adds an alternative keyword condition
9. User saves the route

**Outcome:** User understands the rejection reason and adjusts routing. The evidence trail made the cause unambiguous.

**Edge condition:** If the video were deferred (not rejected), the user would see "Deferred: quota exhausted" instead of the condition trail. The design must distinguish "not evaluated" from "evaluated and rejected."

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
