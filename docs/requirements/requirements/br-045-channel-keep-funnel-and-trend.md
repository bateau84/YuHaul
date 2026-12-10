---
type: requirement
title: BR-045 — Channel Keep Funnel and Trend
description: Per channel, show picked up → delivered → kept, both keep rates and a small recent-versus-before trend, all sortable, with no threshold or flag
tags: [requirement, statistics, channels, usefulness, retention, trend, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-045 — Channel Keep Funnel and Trend

**Status:** proposed 2026-12-10 as "Low Usefulness and Declining Yield Conditions"; replaced 2026-12-11 by this requirement after the owner's decisions D-1 to D-4. Ready for realization. The *kept* figures and the keep rates read *not measured* until keep data exists under [BR-046](br-046-keeper-playlists-as-keep-signal.md), whose retrieval mechanism is pending the architect's decision; everything else here can be built now.
**Priority:** MUST

**In plain words.** For each channel the owner sees how its videos flow: how many YuHaul **picked up**, how many it **delivered** into playlists, and how many the owner **kept**. Two keep rates follow: kept out of everything picked up, and kept out of what was delivered. A small trend shows whether the channel's delivery rate is going up or down lately. Nothing is flagged; the owner judges. For example (Proximity's first three counts are the owner's; the other values are illustrative):

| Channel | Picked up | Delivered | Kept | Kept / picked up | Kept / delivered | Trend (delivered / picked up) |
|---|---|---|---|---|---|---|
| Proximity | 2,269 | 2 | 0 | 0.0 % | 0.0 % (0 of 2) | ↓ 0.3 % → 0.0 % |
| Lofi Girl | 410 | 120 | not measured | not measured | not measured | ↑ 22 % → 31 % |

## Statement

The system SHALL show, for every channel in the Insights channel table, the number of videos picked up, delivered and kept for a stated period, the two keep rates (kept of picked up, kept of delivered), and a trend of the delivery rate comparing a recent period with the period before it. It SHALL apply no threshold and raise no flag on any of these, and every one of these columns SHALL be sortable with unknown values last.

## Acceptance criteria

1. **Who is counted.** The figures of a period concern the channel's videos *picked up* in that period: the videos YuHaul discovered from that channel in runs that count for "picked up" under [BR-044](br-044-truthful-channel-figures-and-advice.md) AC2. *Delivered* and *kept* are counted among those same videos, whenever the delivery or keeping happened up to now. So delivered ≤ picked up and kept ≤ picked up always hold.
2. **Picked up.** The number of distinct videos in AC1's set. A video is attributed to the channel YuHaul picked it up from ([BR-022](br-022-user-retention-and-value-signals.md) AC4).
3. **Delivered.** The number of those videos that have at least one recorded successful playlist addition by a production run. A deferred, failed, uncertain or simulated addition does not deliver a video. A video delivered to several playlists counts once.
4. **Kept.** The number of those videos that are kept as defined in [BR-046](br-046-keeper-playlists-as-keep-signal.md), as of the keep data's stated time. When keep data is not measured for the channel, *kept* reads *not measured* with BR-046's reason.
5. **Two keep rates.**
   - *Kept / picked up* = kept ÷ picked up.
   - *Kept / delivered* = (videos both delivered and kept) ÷ delivered. A video kept without having been delivered (the owner found it elsewhere) counts in the first rate but not in the second, so this rate never exceeds 100 %.
   - Each rate is *not measured* when kept is not measured, and *no data* when its denominator is 0 ([BR-044](br-044-truthful-channel-figures-and-advice.md) AC3). Each rate is shown with the counts it is built from (BR-044 AC4).
6. **Stated period.** The table states the period of AC1. The owner can change it ([BR-021](br-021-source-and-channel-usefulness-statistics.md) AC4); the default is *all time*. The keep data's "as of" time is stated as BR-046 AC6 requires.
7. **Trend.** Each channel shows its delivery rate (delivered ÷ picked up, both counted as in AC1–AC3) for a *recent* period ending now and for the *earlier* period immediately before it, with the counts behind each rate and the direction of change: up, down or unchanged, by the plain comparison of the two rates. Example: "↓ 12 % (9 of 75) → 3 % (1 of 33)". When either period has no picked-up videos, the trend reads *no data*. The trend's periods do not depend on the table period of AC6.
   - Defaults: recent = last 30 days; earlier = the 90 days before that. The owner can change both lengths; the system never changes them by itself ([BR-031](br-031-user-authority-over-policy-decisions.md)).
   - The owner can switch the trend to *kept / picked up* instead of the delivery rate. When kept is not measured, that trend reads *not measured*.
8. **No threshold, no flag.** None of these figures triggers a badge, colour, label or advisory, whatever its value ([BR-044](br-044-truthful-channel-figures-and-advice.md) AC5).
9. **Sortable, unknown last.** Picked up, delivered, kept, both keep rates and the trend are each sortable ascending and descending. Rows whose value is *not measured* or *no data* come after all rows with a value, in both directions. The trend sorts by its change (recent rate minus earlier rate). Rows with equal values keep a stable order by channel name.
10. **Same numbers everywhere.** The channel detail view, where it shows these figures, shows the same values as the table for the same period.

## Verification semantics

- Seed a channel with 10 picked-up videos in the period: 4 with a recorded production addition (one of them added to two playlists), 1 with only a deferred addition, 1 added only in a dry run; keep data marks 2 of the 4 delivered and 1 undelivered video as kept. Expect picked up 10, delivered 4, kept 3, kept / picked up 30 % (3 of 10), kept / delivered 50 % (2 of 4) (AC1–AC5).
- With no keep data: kept and both rates read *not measured* with the reason; picked up, delivered and the delivery-rate trend are shown (AC4–AC5, AC7).
- A channel with picked-up videos only in the earlier trend period: trend *no data*. 9 of 75 earlier and 1 of 33 recent: "↓ 12 % (9 of 75) → 3 % (1 of 33)" (AC7).
- Change the trend lengths in Settings; the next view uses them and nothing else changes (AC7).
- No value of any figure produces a badge or judgement wording (AC8).
- Sort each column both ways: *not measured* and *no data* rows are always last; ties are ordered by channel name (AC9).

## Derived from

- Anchor: youtube-discovery-routing.md AC21 (channel usefulness statistics), AC22 (retention signals), AC24 (useful trends visualized), AC31 (user decides).
- **Owner decisions 2026-12-11** (relayed by the parent session): **D-2** "show the numbers per channel so the owner judges: picked up (discovered) → delivered → kept, and both keep rates: kept / picked up and kept / delivered. No threshold, no flag. Example: Proximity 2,269 picked up → 2 delivered → 0 kept." — Statement, AC1–AC5, AC8. **D-3 = A** "a small per-channel trend instead: a recent period compared with before (e.g. '↓ from 12 % to 3 %' or a tiny graph); no threshold, no flag" — AC7. The owner asked the specifier to choose the periods and the rate, adjustable if sensible. **D-4** no minimum sample — every channel listed (BR-044 AC4).
- The parent session's note that the channel table gains column sorting (PR #19) and that new columns must sort with unknown values last — AC9.
- *Specification choices:*
  - AC1 counts delivered and kept among the videos picked up in the period (a cohort), so the three numbers describe the same videos and the rates stay within 0–100 %.
  - AC3 counts a video as delivered on a recorded successful production addition, consistent with [BR-032](br-032-processing-outcome-distinction.md) and [OC-002](../obligation-contracts/oc-002-route-evaluation-outcome-semantics.md): an attempt is not a delivery.
  - AC5 reads the owner's "kept / delivered" as "of the delivered videos, the share kept", so that a video the owner kept without YuHaul delivering it cannot push the rate above 100 %.
  - AC6 defaults to all time, matching the owner's example, which reads as lifetime counts.
  - AC7 uses the delivery rate by default because it is always measured and costs no quota, and because a recent keep rate is biased low: the owner needs time to keep what was just delivered. Periods 30 and 90 days give a recent view against a longer, steadier baseline. All three choices are adjustable.
  - AC9 sorts the trend by its change and keeps ties stable by name.

## Depends on

- [BR-044](br-044-truthful-channel-figures-and-advice.md) (true periods, counted runs, measured signals, no judgement)
- [BR-046](br-046-keeper-playlists-as-keep-signal.md) (what "kept" means and when it is measured)
- [BR-021](br-021-source-and-channel-usefulness-statistics.md) (channel statistics, configurable periods)
- [BR-023](br-023-historical-statistics-over-time.md) (which runs count)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (only the owner changes settings)
