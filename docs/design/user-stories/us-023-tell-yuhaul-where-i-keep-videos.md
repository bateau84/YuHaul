---
type: user-story
title: "US-023: Tell YuHaul where I keep the videos I like"
description: "User story US-023: the owner designates keeper playlists so YuHaul can count, per channel, the videos the owner kept, sees whether each playlist is counted and when it was checked, and caps the quota checking may spend."
tags: [design, user-story, us-023, keeper-playlists, settings]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# US-023: Tell YuHaul where I keep the videos I like

- **Actor:** the YuHaul owner, who keeps the videos they like in a few playlists of their own; setting this up once on a desktop and glancing at it later.
- **Context:** Insights shows kept figures as *not measured* because YuHaul doesn't know which videos the owner kept.
- **Trigger:** the owner follows "Choose keeper playlists" from Insights, or opens Settings → Keeper playlists.
- **Desired outcome:** the owner chooses the playlists that hold the videos they keep, knowing that YuHaul only reads them and never changes them, that a playlist can't be both a keeper and a route's delivery playlist, and how much YouTube quota the checks may use each day.
- **Observable success:** each chosen playlist shows whether it is counted and when it was last checked completely; a route's delivery playlist can't be chosen as a keeper, and a keeper can't be chosen as a delivery playlist, with the reason shown; an overlap that already existed is shown as "Not counting" with the route that causes it; keeper checks never use more than the daily limit the owner set; after the first complete check, Insights shows kept figures "as of" that time.
- **Source:** Anchor AC18, AC19, AC22, AC31; owner decision D-1 and the "count once" storage decision of 2026-12-11.

## Design specification

Realized by “Keeper Playlists — Settings, Delivery Sheet and Quota” in the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md). Scenario: [SC-010](../scenarios/sc-010-choosing-a-keeper-playlist.md).

## Derived from

- [BR-046 — Keeper Playlists as the Keep Signal](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md)
