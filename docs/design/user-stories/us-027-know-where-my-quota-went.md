---
type: user-story
title: "US-027: Know where my quota went and whether the next haul will fit"
description: "User story US-027: the owner can see, for today or any of the last 14 quota days, how much YouTube quota YuHaul used, which hauls and activities used it, which calls cost what, how much went on calls that didn't succeed, and whether the next haul is likely to fit in what is left."
tags: [design, user-story, us-027, quota, insights]
status: accepted
timestamp: 2026-12-11T00:00:00Z
relationships:
  design: docs/design/design-spec/depot-board-redesign.md
---

# US-027: Know where my quota went and whether the next haul will fit

- **Actor:** the YuHaul owner (the only user), on a phone for a glance or on a desktop when tuning routes.
- **Trigger:** Yu says it has used up today's quota or is getting low, or the owner wonders what a route change or a refresh costs, and opens Insights · Quota.
- **Desired outcome:** they understand where today's quota went, in plain words: which haul or activity spent it, which kinds of calls cost the most, and how much went on calls that didn't succeed. They know whether the next haul is likely to fit before the reset. They can look back at any of the last 14 quota days to see why one ran out.
- **Observable success:**
  - The page states the daily limit, used, left and the reset time, and gives a fit answer naming the next haul's time.
  - Each haul that spent quota is listed with its units and links to its haul page.
  - Every call is named in plain words with its units per call, grouped by activity.
  - Failed and refused calls are counted separately.
  - Choosing a past day shows the same information for that day, including when the quota ran out.
  - Nothing is shown that YuHaul's ledger doesn't hold.
- **Source:** owner request of 2026-12-11 ("show more detail on what the quota is spent on: which calls, which actions, and so on") and the owner's approval of the draft on 2026-12-11 ("OK, yes, B": everything in one version).

## Design specification

[Depot Board redesign](../design-spec/depot-board-redesign.md) §9.7 "Insights · Quota". Scenario: [SC-014](../scenarios/sc-014-why-did-the-quota-run-out-on-tuesday.md).
