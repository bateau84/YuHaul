---
type: user-story
title: "US-001: Connect YouTube Account"
description: "User story US-001 of the YuHaul admin interface design specification."
tags: [design, user-story, us-001]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-001: Connect YouTube Account

- **Actor:** YuHaul administrator (the single user)
- **Context:** First-time setup, or reconnection because renewal authorization is missing or confirmed rejected. Routine access expiry with available renewal is not a reconnection task.
- **Trigger:** User navigates to Settings > Account and clicks "Connect YouTube Account" or the existing "Reconnect" action when required
- **Desired outcome:** YouTube account is authenticated via OAuth2; YuHaul can discover subscriptions and manage playlists
- **Observable success:** Account status confirms usable authorization for the intended account. Scheduled/manual production work renews expired access automatically, including after restart and between calls; failure preserves work and distinguishes temporary unavailability from reconnection required. Connection success is not a promise that a run or playlist action has succeeded.
- **Source:** AC 1; [BR-034](/docs/requirements/requirements/br-034-automatic-youtube-token-refresh.md), [OC-006](/docs/requirements/obligation-contracts/oc-006-refresh-authorization-and-call-safety.md)

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
