---
type: user-story
title: "US-007: Adjust Fuzzy Match Threshold"
description: "User story US-007 of the YuHaul admin interface design specification."
tags: [design, user-story, us-007]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-007: Adjust Fuzzy Match Threshold

- **Actor:** YuHaul administrator tuning duplicate sensitivity
- **Context:** Fuzzy matching threshold controls how similar titles must be to count as duplicates
- **Trigger:** User adjusts the threshold slider in Settings > Duplicate Detection
- **Desired outcome:** New threshold is persisted and applied to all subsequent duplicate detection
- **Observable success:** Slider shows current value; toast confirms save; subsequent runs use the new threshold
- **Source:** AC 8

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
