---
type: user-story
title: "US-010: Run a Dry-Run with Draft Configuration"
description: "User story US-010 of the YuHaul admin interface design specification."
tags: [design, user-story, us-010]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-010: Run a Dry-Run with Draft Configuration

- **Actor:** YuHaul administrator previewing changes before committing
- **Context:** User has unsaved route edits and wants to see what would happen
- **Trigger:** User clicks "Dry Run" and confirms the dialog
- **Desired outcome:** System processes pending videos against draft (unsaved) route configuration without mutating playlists, duplicate corpus, or statistics
- **Observable success:** Dry-run results show "Would have" language for actions; production state is unchanged; user can save the draft configuration if satisfied
- **Source:** AC 26

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
