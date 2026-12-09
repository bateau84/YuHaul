---
type: user-story
title: "US-008: Inspect Duplicate Provenance"
description: "User story US-008 of the YuHaul admin interface design specification."
tags: [design, user-story, us-008]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-008: Inspect Duplicate Provenance

- **Actor:** YuHaul administrator understanding discovery credit
- **Context:** When the same content appears from multiple channels, the user needs to know which channel was the original discoverer
- **Trigger:** User navigates to Analytics > Channels > [channel] > [video]
- **Desired outcome:** Video detail shows whether this channel holds discovery credit (first source) or relevance credit (also published by others)
- **Observable success:** Per-video provenance badge shows "First discovered" or "Also published by [other channels]"; channel-level summary shows discovery credit vs relevance credit counts
- **Source:** AC 10

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
