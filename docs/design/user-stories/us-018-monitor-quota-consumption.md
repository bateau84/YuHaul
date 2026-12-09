---
type: user-story
title: "US-018: Monitor Quota Consumption"
description: "User story US-018 of the YuHaul admin interface design specification."
tags: [design, user-story, us-018]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-018: Monitor Quota Consumption

- **Actor:** YuHaul administrator managing API budget
- **Context:** YouTube quota is limited (10,000 units/day); user needs visibility
- **Trigger:** User views Overview or Analytics
- **Desired outcome:** Quota consumption is visible at a glance (current usage, remaining, reset time); quota ledger breaks down consumption by operation type
- **Observable success:** Overview shows quota bar with percentage; Analytics shows detailed ledger; when quota is exhausted, deferred work is clearly indicated
- **Source:** AC 18, 19

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
