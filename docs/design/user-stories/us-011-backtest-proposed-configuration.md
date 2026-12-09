---
type: user-story
title: "US-011: Backtest Proposed Configuration"
description: "User story US-011 of the YuHaul admin interface design specification."
tags: [design, user-story, us-011]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-011: Backtest Proposed Configuration

**Status:** Accepted future target; comparison with earlier same-YuHaul production outcomes, including comparison-derived new/lost/net results, is deferred from first-use launch. Story text retained unchanged.

- **Actor:** YuHaul administrator evaluating routing changes against history
- **Context:** User wants to know what a configuration change would have caught or lost over the past 30 days
- **Trigger:** User navigates to Backtest, modifies proposed routes, selects date range, clicks "Run Backtest"
- **Desired outcome:** System replays retained historical observations against proposed configuration; results show new catches, lost catches, and net change
- **Observable success:** Comparison view shows actual vs proposed outcomes; user can inspect individual video differences; user can apply or discard the proposed configuration
- **Source:** AC 27

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
