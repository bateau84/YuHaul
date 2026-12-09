---
type: user-story
title: "US-006: Reorder Routes"
description: "User story US-006 of the YuHaul admin interface design specification."
tags: [design, user-story, us-006]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-006: Reorder Routes

- **Actor:** YuHaul administrator adjusting evaluation priority
- **Context:** Route evaluation is order-dependent; user needs to change the sequence
- **Trigger:** User drags a route to a new position, or uses Move Up/Down buttons
- **Desired outcome:** Route evaluation order updates; a ConfigVersion snapshot is created
- **Observable success:** Route list reflects new order; configuration history shows the reorder event
- **Source:** AC 3

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
