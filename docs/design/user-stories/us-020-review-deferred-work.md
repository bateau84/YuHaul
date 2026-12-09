---
type: user-story
title: "US-020: Review Deferred Work"
description: "User story US-020 of the YuHaul admin interface design specification."
tags: [design, user-story, us-020]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-020: Review Deferred Work

- **Actor:** YuHaul administrator checking quota-deferred items
- **Context:** Some videos were deferred due to quota exhaustion
- **Trigger:** User navigates to Errors > Deferred tab
- **Desired outcome:** Deferred items show video, channel, deferral reason, and next-eligibility indicator; user can retry when quota allows or dismiss
- **Observable success:** Deferred items are clearly distinguished from errors; next-eligibility shows when the item will be retried; manual retry is available if quota permits
- **Source:** AC 13, 30

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
