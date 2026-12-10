---
type: user-story
title: "US-016: Evaluate Channel Usefulness"
description: "User story US-016: the owner sees, per channel and for a period they choose, how many videos YuHaul picked up, delivered and the owner kept, with both keep rates, duplicates and a small trend, and judges each channel themselves. Revised 2026-12-11."
tags: [design, user-story, us-016, channels, insights]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# US-016: Evaluate Channel Usefulness

*Revised 2026-12-11* after the owner's decisions D-1 to D-4 and Q-5 ([BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md), [BR-045](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md)). The earlier text is kept below as history.

- **Actor:** the YuHaul owner, deciding whether a subscription still earns its place; on a desktop to compare, on a phone for a glance.
- **Context:** some channels send many videos and the owner keeps almost none of them. In the owner's words: "just visualize it, that a channel produces a lot of videos, and I only keep 1 % of it."
- **Trigger:** the owner opens Insights → Channels, or one channel's page.
- **Desired outcome:** for every channel and for a period they name (all time by default), the owner sees how many videos YuHaul picked up, how many it delivered and how many the owner kept; the share kept of picked up and of delivered, each with its counts; how many were duplicates; and whether the channel's delivery rate is going up or down lately. The owner can sort by any of these.
- **Observable success:** Proximity reads 2,269 picked up → 2 delivered → 0 kept, with 0.0% (0 of 2,269) and 0.0% (0 of 2), its duplicates and its trend, for the stated period and "kept as of" time. A figure YuHaul doesn't have reads *not measured* with the reason, never 0. Every channel is listed, however small. Nothing marks a channel as good or bad, and the page says these are YuHaul's own figures, not YouTube's. Nothing on the page changes a subscription, route or playlist.
- **Source:** Anchor AC21, AC22, AC24, AC31; owner decisions D-1 to D-4 and Q-5 of 2026-12-11.

## Earlier text (2026-12-09, superseded 2026-12-11)

- **Actor:** YuHaul administrator assessing subscription value
- **Context:** User wants to know which channels produce content they actually keep
- **Trigger:** User navigates to Analytics > Channels
- **Desired outcome:** Channel list shows usefulness metrics (discovered, routed, retained, usefulness rate); channel detail shows retention signal provenance (user-driven vs YuHaul-routed)
- **Observable success:** Channel usefulness is quantified; retention provenance distinguishes genuine user retention from system-routed membership; advisory badges appear for low-usefulness channels
- **Source:** AC 21, 22, 31

## Design specification

Realized by “Channel Figures — Insights · Channels and Channel Detail” in the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md). Scenario: [SC-009](../scenarios/sc-009-is-this-channel-worth-it.md).

## Derived from

- [BR-044 — Truthful Channel Figures and Advice](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md)
- [BR-045 — Channel Keep Funnel and Trend](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md)
