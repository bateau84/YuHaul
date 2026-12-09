---
type: user-story
title: "US-019: Triage Failed Processing"
description: "User story US-019 of the YuHaul admin interface design specification."
tags: [design, user-story, us-019]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-019: Triage Failed Processing

- **Actor:** YuHaul administrator resolving processing failures
- **Context:** Videos failed during processing and need investigation
- **Trigger:** User navigates to Errors
- **Desired outcome:** Error queue shows failed items with error type, reason, and timestamp; user can retry or dismiss each item
- **Observable success:** Retry re-attempts processing; dismiss removes from active queue while preserving history; error details are specific enough to diagnose
- **Source:** AC 14

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
