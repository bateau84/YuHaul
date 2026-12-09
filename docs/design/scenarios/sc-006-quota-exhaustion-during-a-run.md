---
type: scenario
title: "SC-006: Quota Exhaustion During a Run (Desktop, observed passively)"
description: "Design scenario SC-006 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-006]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# SC-006: Quota Exhaustion During a Run (Desktop, observed passively)

**Context:** A scheduled run starts with 2,100 quota units remaining. The run discovers 85 new videos.

**Goal:** Process as many videos as possible without losing eligible work.

**Task sequence:**
1. Run starts — Overview shows "Run in progress" with a link to its saved status and recorded phase; SSE may prompt earlier status reads
2. At video 34, quota is exhausted
3. Run transitions remaining 51 videos to "deferred" state
4. Run completes with summary: 34 processed (22 accepted, 10 rejected, 2 failed), 51 deferred
5. Overview shows: quota bar at 10,000/10,000 (exhausted), deferred count: 51
6. Errors > Deferred tab shows 51 items with "Quota exhausted" reason and next-eligibility: "Eligible when quota resets (estimated 6 hours)"
7. User sees no errors — this is operational state, not failure
8. Next scheduled run picks up deferred items when quota is available

**Outcome:** No eligible work was lost. Deferred items are preserved and will be retried automatically.

**Edge condition:** If a video failed (not deferred), it would appear in the Error tab with a specific error type (e.g., "YouTube API error: video not found"). The design must clearly distinguish "deferred because quota" from "failed because error."

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
