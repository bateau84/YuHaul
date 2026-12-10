---
type: user-story
title: "US-017: Review Channel Advisory"
description: "User story US-017 of the YuHaul admin interface design specification. Superseded 2026-12-11: channel advisories are retired; the owner reads channel figures instead (US-016)."
tags: [design, user-story, us-017, superseded]
status: superseded
timestamp: 2026-12-11T00:00:00Z
---

# US-017: Review Channel Advisory

**Superseded 2026-12-11.** YuHaul raises no channel advisory of any type ([BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC6; owner decisions D-2, D-3 and Q-5). The owner judges each channel from its figures instead ([US-016](us-016-evaluate-channel-usefulness.md)). The text below is kept as history only and states no design.

- **Actor:** YuHaul administrator acting on system suggestions
- **Context:** System has identified a channel with low usefulness
- **Trigger:** User clicks a channel with an advisory badge
- **Desired outcome:** Advisory shows evidence-backed suggestion with supporting metrics; user can take action, dismiss, or ignore
- **Observable success:** Advisory text is specific and evidence-based; "Take action" opens the relevant external action (e.g., YouTube unsubscribe page); dismiss/ignore are distinct actions; no autonomous policy changes occur
- **Source:** AC 31

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification. The Advisory System that realized it was retired on 2026-12-11.

## Superseded by

- [US-016: Evaluate Channel Usefulness](us-016-evaluate-channel-usefulness.md)
