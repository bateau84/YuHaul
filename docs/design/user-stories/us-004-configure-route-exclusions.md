---
type: user-story
title: "US-004: Configure Route Exclusions"
description: "User story US-004 of the YuHaul admin interface design specification."
tags: [design, user-story, us-004]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-004: Configure Route Exclusions

- **Actor:** YuHaul administrator refining route behavior
- **Context:** User wants to exclude specific channels, videos, titles, words, or durations from a route without affecting other routes
- **Trigger:** User opens a route editor and adds exclusion rules
- **Desired outcome:** Exclusion rules are saved with the route; excluded videos are skipped by this route but remain eligible for other routes
- **Observable success:** Exclusion list shows added entries; excluded videos do not match this route in subsequent runs; other routes still evaluate excluded videos
- **Source:** AC 7

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
