---
type: scenario
title: "SC-102: Why was this video turned away, and test-drive a fix"
description: The owner follows a turned-away video's journey, sees which condition failed on which route, edits that route's delivery sheet and test-drives the unsaved change without touching playlists.
tags: [scenario, redesign, journey, routes, dry-run]
timestamp: 2026-12-09T00:00:00Z
relationships:
  design: docs/design/design-spec/depot-board-redesign.md
---

# SC-102: Why was this video turned away, and test-drive a fix

**Situation:** in haul 42 the video "Lo-fi Drift" (Focus Sounds, 6:40) was rejected. Route 01 failed "title contains music". Route 02 Ambient failed "duration longer than 10 min" and passed "channel name equals Focus Sounds". Route 03 failed "channel name equals Pop Central".

**Steps and observable results:**

1. On a desktop the owner opens Hauls → Haul 42, chooses the "Turned away" filter chip, and opens "Journey ›" for "Lo-fi Drift".
2. The journey shows, in order: Picked up (published time); "Route 01 · New Discoveries: didn't match" with "Title contains "music" → no"; "Route 02 · Ambient: didn't match" with "Duration longer than 10 min → no (6:40)" and "Channel name equals "Focus Sounds" → yes"; "Route 03 · Rotation: didn't match"; then the end of the road, "Turned away. Nothing was added to any playlist."
3. Yu's bubble reads: "Lo-fi Drift was turned away: no route matched. It came closest on Ambient: duration longer than 10 min was not met." The owner presses "Open Ambient's sheet".
4. In the delivery sheet they change 10 min to 5 min and press **Test drive this sheet**, without saving.
5. YuHaul opens the new test-drive haul, labelled as a simulation. No playlist is changed. Returning to the sheet, the unsaved edit is still there, under the existing unsaved-changes behavior.
6. They press **Save sheet**.

**Success condition:** every stop and evidence line on the journey equals the recorded decision and condition audits. The test drive used the unsaved draft and did not add anything to a playlist. The route is saved only at step 6.

**Failure branch:** if the test drive cannot start, the existing dry-run error handling applies, and the sheet with its unsaved edit stays as it was.

## Design specification

Part of the [Depot Board redesign](../design-spec/depot-board-redesign.md), which amends the presentation of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md).
