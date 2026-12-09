---
type: user-story
title: "US-009: Start a Processing Run"
description: "User story US-009 of the YuHaul admin interface design specification."
tags: [design, user-story, us-009]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-009: Start a Processing Run

- **Actor:** YuHaul administrator triggering content discovery
- **Context:** User wants to process pending videos now rather than waiting for the next scheduled run
- **Trigger:** User clicks "Run Now" in the header or Overview
- **Desired outcome:** A processing run starts; the user can follow its recorded phase and saved status, then inspect its outcomes without mistaking API spending for playlist success.
- **Observable success:** The acknowledged run opens in Run Detail; recorded phase/status remain visible through discovery even before selected inputs are known. A saved terminal status replaces active progress, and recorded video/action outcomes explain the result. Start acknowledgement, Accepted, and quota usage are not playlist-insertion confirmations.
- **Source:** AC 2, 17

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
