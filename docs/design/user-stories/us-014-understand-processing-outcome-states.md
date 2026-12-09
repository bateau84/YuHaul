---
type: user-story
title: "US-014: Understand Processing Outcome States"
description: "User story US-014 of the YuHaul admin interface design specification."
tags: [design, user-story, us-014]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-014: Understand Processing Outcome States

- **Actor:** YuHaul administrator interpreting run results
- **Context:** Videos can be in multiple outcome states; the user needs to distinguish them
- **Trigger:** User views Run Detail or Decision Detail
- **Desired outcome:** The three-layer outcome model is visible: processing state, per-route decisions, and per-action execution; summary badges use distinct visual treatment for each state
- **Observable success:** Accepted, rejected, deferred, failed, and not-yet-evaluated are all visually distinct; not-yet-evaluated never appears as a negative routing decision; the user can tell at a glance what happened
- **Source:** AC 32

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
