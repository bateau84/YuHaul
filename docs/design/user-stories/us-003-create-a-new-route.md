---
type: user-story
title: "US-003: Create a New Route"
description: "User story US-003 of the YuHaul admin interface design specification."
tags: [design, user-story, us-003]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-003: Create a New Route

- **Actor:** YuHaul administrator defining content routing rules
- **Context:** User wants to route videos matching specific criteria to a YouTube playlist
- **Trigger:** User navigates to Routes and clicks "New Route"
- **Desired outcome:** A new route is created with a name, conditions (field + operator + value), exclusions, and a playlist action; the route is added to the evaluation order
- **Observable success:** New route appears in the route list at the correct position; conditions are saved; route is enabled by default
- **Source:** AC 3, 4

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
