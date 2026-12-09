---
type: user-story
title: "US-013: Inspect Why a Video Was Rejected"
description: "User story US-013 of the YuHaul admin interface design specification."
tags: [design, user-story, us-013]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-013: Inspect Why a Video Was Rejected

- **Actor:** YuHaul administrator debugging routing gaps
- **Context:** User expected a video to match but it didn't
- **Trigger:** User navigates to Runs > [run] > [video] or Analytics > Channels > [channel] > [video]
- **Desired outcome:** Decision Detail shows the complete evidence trail: every route evaluated, every condition result (matched/not matched), and the final outcome
- **Observable success:** Evidence trail is readable top-to-bottom in evaluation order; each condition shows its result with a visual indicator; outcome is explained in plain language
- **Source:** AC 15, 28

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
