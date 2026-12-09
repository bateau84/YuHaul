---
type: user-story
title: "US-005: Set Route as Final"
description: "User story US-005 of the YuHaul admin interface design specification."
tags: [design, user-story, us-005]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-005: Set Route as Final

- **Actor:** YuHaul administrator controlling evaluation flow
- **Context:** User wants a route to terminate further evaluation after a successful match (e.g., a "catch-all" route)
- **Trigger:** User toggles the "Final" flag on a route in the editor
- **Desired outcome:** After this route matches a video, subsequent routes in evaluation order are skipped for that video
- **Observable success:** Route shows "Final" badge; in Decision Detail, videos matched by this route show subsequent routes as "skipped (final route matched)"
- **Source:** AC 6

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
