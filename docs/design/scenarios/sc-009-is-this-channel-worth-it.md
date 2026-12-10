---
type: scenario
title: "SC-009: Is this channel worth it? (Desktop and phone)"
description: "Design scenario SC-009: the owner reads a channel's picked up → delivered → kept figures, keep rates, duplicates and trend, first before keep data exists and then after, and decides about the subscription without YuHaul judging or changing anything."
tags: [design, scenario, sc-009, channels, insights]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# SC-009: Is this channel worth it? (Desktop and phone)

**Context:** The owner subscribes to 61 channels. Proximity sends many videos, nearly all duplicates. No keeper playlist is chosen yet. The owner is at a desktop; later they check again on a phone. (Proximity's first three counts are the owner's own; the other values are illustrative.)

**Goal:** Decide whether Proximity is worth keeping as a subscription, from facts, without YuHaul deciding for them.

**Task sequence:**
1. The owner opens Insights. Yu says "All time: I picked up 14,906 videos from 61 channels and delivered 1,212. I don't know yet which ones you kept." with "Choose keeper playlists". The page says the figures are YuHaul's own, not YouTube's, and that the period is all time.
2. The keep line reads "Kept: not measured. No keeper playlist is chosen, so YuHaul doesn't know which videos you kept." The table is sorted by Picked up, highest first. Proximity's row: 2,269 picked up, 2 delivered, kept *not measured*, both keep rates *not measured*, 1,904 duplicates, 83.9%, delivery trend "↓ 0.3% → 0.0%" with "7 of 2,100 → 0 of 169". A thin bar under the name shows how little got through. No row is coloured or flagged.
3. The owner chooses a keeper playlist (SC-010). After YuHaul's first complete check, the keep line reads "Kept as of today at 06:12." and Proximity shows 0 kept, "0.0%" with "0 of 2,269" and "0.0%" with "0 of 2".
4. The owner sorts by Kept of picked up. Channels whose keep rates are *not measured* or *no data* are at the end in both directions; channels with equal rates are in name order.
5. The owner opens Proximity. The page shows the same numbers for the same period, and the Trend region lists "90 days before: 2,100 picked up, 7 delivered, 0.3%" and "Last 30 days: 169 picked up, 0 delivered, 0.0%" with their dates, then "Down from 0.3% to 0.0%."
6. The owner switches the period to Last 90 days; the figures and the period sentence change together, and "Back to channels" returns to the list with the same period and sort.
7. The owner unsubscribes on YouTube. In YuHaul nothing changes.

**Observable success:** every figure states its period and is shown with its counts; unknown values read *not measured* or *no data*, never 0; every channel is listed, including one with 3 picked-up videos; nothing judges a channel; the statement that these are YuHaul's own figures is on the page; the list and the detail agree; YuHaul makes no change to subscriptions, routes or playlists.

**Failure and edge branches:**
- **A channel with nothing picked up in the period:** listed with 0s and *no data* rates ("0 picked up").
- **Trend without enough data:** a channel with videos only in the earlier period shows *no data* with "nothing picked up in the last 30 days".
- **The latest keeper check didn't finish:** the keep line shows the earlier "as of" time and the reason; figures are not hidden.
- **The figures can't be read:** the existing fetch-error region with Retry; Yu is offline; no figure is shown from guesswork.
- **Phone:** the same content as cards, with a "Sort by" row of chips; a card reads "2,269 picked up → 2 delivered → kept not measured".

## Derived from

- [US-016: Evaluate Channel Usefulness](../user-stories/us-016-evaluate-channel-usefulness.md)
- [BR-044 — Truthful Channel Figures and Advice](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md)
- [BR-045 — Channel Keep Funnel and Trend](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md)
