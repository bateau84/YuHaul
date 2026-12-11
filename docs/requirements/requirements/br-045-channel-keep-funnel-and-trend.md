---
type: requirement
title: BR-045 — Channel Keep Funnel and Trend
description: Per channel, show picked up → delivered → kept, both keep rates, duplicates and a small recent-versus-before trend, all sortable, labelled as YuHaul's own figures, with no threshold or flag
tags: [requirement, statistics, channels, usefulness, retention, trend, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-045 — Channel Keep Funnel and Trend

**Status:** proposed 2026-12-10 as "Low Usefulness and Declining Yield Conditions"; replaced 2026-12-11 by this requirement after the owner's decisions D-1 to D-4, and revised the same day for the owner's "count once" storage decision (BR-046) and Q-5 (a duplicates figure replaces the High duplicate rate advisory). Ready for realization. The *kept* figures and the keep rates read *not measured* until keep data exists under [BR-046](br-046-keeper-playlists-as-keep-signal.md), whose fetch mechanism is pending the architect's decision; everything else here can be built now. *Realization (2026-12-11):* ARS-022 WP1 on branch `feat/insights-figures-wp1` (not merged and not released; release gate not yet met: the owner's channel-figures timing on a copy of the production database is owed before merge) implements AC1–AC3, AC5a–AC11 with kept, both keep rates and the keep trend reading *not measured*; AC4 and the measured keep figures wait for WP4.
**Priority:** MUST

**In plain words.** For each channel the owner sees how its videos flow: how many YuHaul **picked up**, how many it **delivered** into playlists, and how many the owner **kept**. Two keep rates follow: kept out of everything picked up, and kept out of what was delivered. A duplicates figure shows how many of its videos matched an earlier copy. A small trend shows whether the channel's delivery rate is going up or down lately. Nothing is flagged; the owner judges. For example (Proximity's first three counts are the owner's; the other values are illustrative):

| Channel | Picked up | Delivered | Kept | Kept / picked up | Kept / delivered | Duplicates | Trend (delivered / picked up) |
|---|---|---|---|---|---|---|---|
| Proximity | 2,269 | 2 | 0 | 0.0 % | 0.0 % (0 of 2) | 1,904 (83.9 %) | ↓ 0.3 % → 0.0 % |
| Lofi Girl | 410 | 120 | not measured | not measured | not measured | 12 (2.9 %) | ↑ 22 % → 31 % |

## Statement

The system SHALL show, for every channel in the Insights channel table, the number of videos picked up, delivered and kept for a stated period, the two keep rates (kept of picked up, kept of delivered), the number and share of picked-up videos that are duplicates, and a trend of the delivery rate comparing a recent period with the period before it. It SHALL apply no threshold and raise no flag on any of these, SHALL make clear that these figures are calculated by YuHaul and not provided by YouTube, and every one of these columns SHALL be sortable with unknown values last.

## Acceptance criteria

1. **Who is counted.** The figures of a period concern the channel's videos *picked up* in that period: the videos YuHaul discovered from that channel in scheduled or Run Now runs that have ended (completed, failed or stopped), including videos found by a scan that was cut short ([BR-044](br-044-truthful-channel-figures-and-advice.md) AC2, owner decision 2026-12-11). *Delivered* and *kept* are counted among those same videos, whenever the delivery or keeping happened up to now. So delivered ≤ picked up and kept ≤ picked up always hold.
2. **Picked up.** The number of distinct videos in AC1's set. A video is attributed to the channel YuHaul picked it up from ([BR-022](br-022-user-retention-and-value-signals.md) AC4).
3. **Delivered.** The number of those videos that have at least one recorded successful playlist addition by a production run. A deferred, failed, uncertain or simulated addition does not deliver a video. A video delivered to several playlists counts once.
4. **Kept.** The number of those videos that have been counted as kept under [BR-046](br-046-keeper-playlists-as-keep-signal.md) (counted once, and kept for good once counted), as of the time of the latest check. When keep data is not measured, *kept* reads *not measured* with BR-046's reason.
5. **Two keep rates.**
   - *Kept / picked up* = kept ÷ picked up.
   - *Kept / delivered* = (videos both delivered and kept) ÷ delivered. A video kept without having been delivered (the owner found it elsewhere) counts in the first rate but not in the second, so this rate never exceeds 100 %.
   - Each rate is *not measured* when kept is not measured, and *no data* when its denominator is 0 ([BR-044](br-044-truthful-channel-figures-and-advice.md) AC3). Each rate is shown with the counts it is built from (BR-044 AC4).
5a. **Duplicates.** The number of AC1's videos for which duplicate detection recorded at least one match with an earlier video ([BR-008](br-008-exact-and-fuzzy-duplicate-detection.md), [BR-010](br-010-duplicate-provenance-for-discovery-credit.md)), and that number as a share of picked up, shown with its counts. A video that was not checked for duplicates (for example because every route excluded it, BR-008 AC7) is not a duplicate. Share is *no data* when picked up is 0. No threshold or flag applies (Q-5, owner decision 2026-12-11).
6. **Stated period.** The table states the period of AC1. The owner can change it ([BR-021](br-021-source-and-channel-usefulness-statistics.md) AC4); the default is *all time*. The keep data's "as of" time is stated as BR-046 AC6 requires.
7. **Trend.** Each channel shows its delivery rate (delivered ÷ picked up, both counted as in AC1–AC3) for a *recent* period ending now and for the *earlier* period immediately before it, with the counts behind each rate and the direction of change: up, down or unchanged, by the plain comparison of the two rates. Example: "↓ 12 % (9 of 75) → 3 % (1 of 33)". When either period has no picked-up videos, the trend reads *no data*. The trend's periods do not depend on the table period of AC6. Picked up in each trend period uses the same basis as AC1 (ended production runs, cut-short scans included); the "discovery finished" rule of [BR-023](br-023-historical-statistics-over-time.md) AC12–AC13 does not apply to the trend (owner decision 2026-12-11).
   - Defaults: recent = last 30 days; earlier = the 90 days before that. The owner can change both lengths; the system never changes them by itself ([BR-031](br-031-user-authority-over-policy-decisions.md)).
   - The owner can switch the trend to a keep rate. Because a video is counted as kept once, on the date of the check that first sees it ([BR-046](br-046-keeper-playlists-as-keep-signal.md) AC3), this trend uses counted-at dates: for each period, the number of videos of the channel whose counted-at date falls in the period, divided by the number of the channel's videos picked up in the period, with both counts shown. It measures keeping activity in the period, not the share of that period's pick-ups that were kept, so it can exceed 100 %. Videos counted by the first completed check of a newly designated keeper playlist are left out of this trend (they are kept and counted in AC4, but their counted-at date shows when YuHaul first looked, not when the owner kept them); each channel's trend says, for that channel, how many of its videos were left out of each period (per channel, not only page-wide). When kept is not measured, or no check had completed before a period ended, that period reads *not measured*.
   - *Wording replaced 2026-12-11:* the switch was first defined as "kept / picked up" for each period, before the owner's count-once decision gave kept videos a counted-at date.
8. **No threshold, no flag.** None of these figures triggers a badge, colour, label or advisory, whatever its value ([BR-044](br-044-truthful-channel-figures-and-advice.md) AC5).
9. **Sortable, unknown last.** Picked up, delivered, kept, both keep rates, duplicates (count and share) and the trend are each sortable ascending and descending. Rows whose value is *not measured* or *no data* come after all rows with a value, in both directions. The trend sorts by its change (recent rate minus earlier rate). Rows with equal values keep a stable order by channel name.
10. **Same numbers everywhere.** The channel detail view, where it shows these figures, shows the same values as the table for the same period.
11. **YuHaul's own figures are labelled as such.** Every page or view that shows these figures (the channel table and the channel detail) contains a statement that they are calculated by YuHaul from its own records and checks and are not provided by YouTube. The statement is visible without any interaction (not in a tooltip, collapsed section or separate page), comes before the figures in reading order, and is in text at least as prominent as the figures. A design may repeat it, for example after a long table. Falsified by: a page or view showing these figures without that statement, or with it only behind an interaction or after the figures.
   *Clarified 2026-12-11 after design review:* the earlier wording "no such statement in view" could be read as "visible on screen at every scroll position"; the requirement is the statement on the page, before the figures, as above.

## Verification semantics

- Seed a channel with 10 picked-up videos in the period: 4 with a recorded production addition (one of them added to two playlists), 1 with only a deferred addition, 1 added only in a dry run; keep data marks 2 of the 4 delivered and 1 undelivered video as kept. Expect picked up 10, delivered 4, kept 3, kept / picked up 30 % (3 of 10), kept / delivered 50 % (2 of 4) (AC1–AC5).
- With no keep data: kept and both rates read *not measured* with the reason; picked up, delivered and the delivery-rate trend are shown (AC4–AC5, AC7).
- A channel with picked-up videos only in the earlier trend period: trend *no data*. 9 of 75 earlier and 1 of 33 recent: "↓ 12 % (9 of 75) → 3 % (1 of 33)" (AC7).
- Change the trend lengths in Settings; the next view uses them and nothing else changes (AC7).
- No value of any figure produces a badge or judgement wording (AC8).
- In the same seeded channel, 3 picked-up videos have a recorded duplicate match and 1 was excluded by every route: duplicates 3 (30 %) (AC5a).
- Switch the trend to the keep rate: with 4 videos counted on dates inside the recent period and 2 picked up in it, the recent value reads 200 % (4 of 2); videos counted by a keeper's first completed check are left out and that channel's trend shows how many of its own videos were left out of each period (AC7).
- Sort each column both ways: *not measured* and *no data* rows are always last; ties are ordered by channel name (AC9).
- The channel table and detail view each contain the own-figures statement, visible without interaction and before the figures in reading order (AC11).

## Derived from

- Anchor: youtube-discovery-routing.md AC21 (channel usefulness statistics), AC22 (retention signals), AC24 (useful trends visualized), AC31 (user decides).
- **Owner decisions 2026-12-11** (relayed by the parent session): **D-2** "show the numbers per channel so the owner judges: picked up (discovered) → delivered → kept, and both keep rates: kept / picked up and kept / delivered. No threshold, no flag. Example: Proximity 2,269 picked up → 2 delivered → 0 kept." — Statement, AC1–AC5, AC8. **D-3 = A** "a small per-channel trend instead: a recent period compared with before (e.g. '↓ from 12 % to 3 %' or a tiny graph); no threshold, no flag" — AC7. The owner asked the specifier to choose the periods and the rate, adjustable if sensible. **D-4** no minimum sample — every channel listed (BR-044 AC4).
- **Owner decision 2026-12-11** (critic's finding 2 on ARD-012): videos from cut-short scans count as picked up once their run has ended; the discovery-finished rule is not used for channel figures or the channel trend — AC1, AC7. Earlier AC1 relied on BR-044 AC2's former "discovery finished" rule.
- **Owner decision Q-5 = A (2026-12-11):** retire the High duplicate rate advisory and show a per-channel duplicates figure, count and share of picked-up videos, sortable, no flag — AC5a, AC9.
- **Owner storage decision "count once" (2026-12-11, [BR-046](br-046-keeper-playlists-as-keep-signal.md)):** the owner asked that a keep-rate trend be defined on counted-at dates — AC7.
- AC11: [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) §II.2 ("Be honest and transparent … do not mislead or confuse users in the way you use and present data") and §III.E.3.a (honesty about data use); figures computed by YuHaul must not be mistaken for YouTube data. External obligation, not an owner choice.
- The parent session's note that the channel table gains column sorting (PR #19) and that new columns must sort with unknown values last — AC9.
- *Specification choices:*
  - AC1 counts delivered and kept among the videos picked up in the period (a cohort), so the three numbers describe the same videos and the rates stay within 0–100 %.
  - AC3 counts a video as delivered on a recorded successful production addition, consistent with [BR-032](br-032-processing-outcome-distinction.md) and [OC-002](../obligation-contracts/oc-002-route-evaluation-outcome-semantics.md): an attempt is not a delivery.
  - AC5 reads the owner's "kept / delivered" as "of the delivered videos, the share kept", so that a video the owner kept without YuHaul delivering it cannot push the rate above 100 %.
  - AC6 defaults to all time, matching the owner's example, which reads as lifetime counts.
  - AC7 leaves the backlog counted by a keeper's first check out of the keep-rate trend so the designation day does not show as a false jump.
  - AC7 uses the delivery rate by default because it is always measured and costs no quota, and because a recent keep rate is biased low: the owner needs time to keep what was just delivered. Periods 30 and 90 days give a recent view against a longer, steadier baseline. All three choices are adjustable.
  - AC9 sorts the trend by its change and keeps ties stable by name.

## Depends on

- [BR-044](br-044-truthful-channel-figures-and-advice.md) (true periods, counted runs, measured signals, no judgement)
- [BR-046](br-046-keeper-playlists-as-keep-signal.md) (what "kept" means and when it is measured)
- [BR-021](br-021-source-and-channel-usefulness-statistics.md) (channel statistics, configurable periods)
- [BR-023](br-023-historical-statistics-over-time.md) (which runs count; its discovery-finished rule does not apply to channel figures)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (only the owner changes settings)
- [BR-008](br-008-exact-and-fuzzy-duplicate-detection.md) and [BR-010](br-010-duplicate-provenance-for-discovery-credit.md) (duplicate matches)
