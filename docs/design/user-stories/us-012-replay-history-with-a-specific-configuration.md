---
type: user-story
title: "US-012: Replay History with a Specific Configuration"
description: "User story US-012 of the YuHaul admin interface design specification."
tags: [design, user-story, us-012]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-012: Replay History with a Specific Configuration

**Status:** Accepted future target; per-video alongside-original comparison means an earlier same-YuHaul production outcome when available and is deferred from first-use launch. Distinct non-production replay labeling remains in scope. Story text retained unchanged.

- **Actor:** YuHaul administrator re-evaluating history
- **Context:** User wants to see what a historical configuration would have produced on the same observations
- **Trigger:** User selects a configuration version and date range in Backtest > Replay mode
- **Desired outcome:** System reprocesses retained observations through the selected configuration; replay outcomes are labeled distinctly from production outcomes
- **Observable success:** Replay results show each video's replay outcome alongside its original production outcome (if available); replay is clearly marked as non-production
- **Source:** AC 27

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
