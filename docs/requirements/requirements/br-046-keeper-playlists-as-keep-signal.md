---
type: requirement
title: BR-046 — Keeper Playlists as the Keep Signal
description: A picked-up video is kept when it is in one of the owner's designated keeper playlists and YuHaul did not put it there; keep data shows how fresh it is, stays within a visible quota limit and follows YouTube's 30-day data rules
tags: [requirement, retention, keeper-playlists, statistics, quota, compliance, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-046 — Keeper Playlists as the Keep Signal

**Status:** proposed 2026-12-11 from the owner's decision D-1. The observable behavior below is ready. **How keep data is retrieved, cached and refreshed is not decided:** a researcher is investigating economical options and the architect will decide. AC7–AC9 constrain that decision; they do not choose it. AC8's default limit is a specification choice the owner may change (see the [index](../index.md#open-questions)).
**Priority:** MUST

**In plain words.** The owner keeps the videos they like in a few playlists of their own and tells YuHaul which ones these are: the **keeper playlists**. A video YuHaul picked up counts as *kept* when it is in one of them, unless YuHaul itself put it there. YuHaul checks the keeper playlists economically, never spending more than a set share of the day's YouTube quota, and shows how fresh its keep data is. It follows YouTube's rule that most data from the API may be kept for at most 30 days, so stale keep data turns into *not measured*, not into a wrong number. For example: the owner designates "Keepers" and "Car mix". YuHaul delivered video V from channel Proximity to route playlist "Inbox"; the owner later copies it into "Keepers". After the next completed check, Proximity's kept count includes V, with "kept as of 11 Dec 09:12".

## Statement

The system SHALL let the owner designate keeper playlists, SHALL count a picked-up video as kept when keep data no older than the compliance limit shows it in a designated keeper playlist that is not a route playlist and YuHaul did not add it there, SHALL show how current that data is, and SHALL obtain it within an owner-visible daily quota limit and within YouTube's data-retention rules.

## Acceptance criteria

### Designation

1. **Owner designates.** The owner can designate and undesignate keeper playlists among the playlists of the connected YouTube account. Only the owner changes the designation ([BR-031](br-031-user-authority-over-policy-decisions.md)); it survives restarts.
2. **Route playlists never count.** A playlist that any enabled or disabled route in the current configuration adds videos to cannot be designated; the attempt is refused with the reason. If a designated keeper playlist later becomes a route's target, membership in it stops counting at once and the designation is shown as not counting, with the reason, until the route no longer targets it or the owner undesignates it.

### What counts as kept

3. **Kept.** A video is kept when (a) YuHaul picked it up from a channel ([BR-045](br-045-channel-keep-funnel-and-trend.md) AC1–AC2), (b) the latest keep data within the compliance limit (AC7) shows it in at least one designated keeper playlist that counts under AC2, and (c) for at least one such playlist, YuHaul has no recorded addition of that video to that playlist. A playlist addition by YuHaul, to any playlist, is never on its own a sign of keeping ([BR-022](br-022-user-retention-and-value-signals.md) AC8).
4. **No longer kept.** When keep data shows that a video is no longer in any counting keeper playlist, it is no longer kept from that data's time on. When the owner undesignates a playlist, membership in it stops counting at once.
5. **Picked-up videos only.** Videos in keeper playlists that YuHaul never picked up count for no channel.

### Freshness and missing data

6. **Freshness is visible.** Wherever kept figures are shown, the time of the keep data they rest on is shown ("kept as of …"). If designated playlists were last checked at different times, the oldest of those times is shown. Kept figures and the keep rates read *not measured* with one of these reasons:
   - no keeper playlist is designated, or none counts (AC2);
   - no check of the designated keeper playlists has completed yet;
   - the keep data has passed the compliance limit (AC7) and was not refreshed.
   A check that failed or was cut short leaves the previously stored data and its time in place, within AC7, and the failure is visible; it never makes a video count as not kept.

### Compliance

7. **YouTube's 30-day rule.** Keep data obtained from YouTube (which videos are in which keeper playlist) and keeper playlist titles are refreshed or deleted no later than 30 calendar days after retrieval, as the accepted [compliance analysis](../../architecture/design/ard-002-yuhaul-youtube-compliance.md) requires for non-statistical API data. A kept figure never rests on membership data older than that; such figures read *not measured* (AC6). A keeper playlist whose title is not held is shown by its playlist ID or as "name unavailable". Titles of designated playlists already stored beyond 30 days when this requirement is realized are refreshed or deleted as part of it (the known gap in the existing designated retention-playlist data).

### Quota

8. **Bounded and visible quota.** Keep checking uses at most an owner-set number of quota units per quota day. Default: 5 % of the configured daily quota limit (500 units of 10,000), changeable by the owner. When the limit is reached, keep checking stops until the next quota day, and kept figures follow AC6–AC7. Every keep-checking call is counted in API consumption accounting ([BR-018](br-018-api-consumption-accounting-and-visibility.md)) under its own visible category, so the owner can see what keep data costs per day. Keep checking makes no playlist change of any kind.
9. **Economy, not a mechanism.** The system does not spend quota on keep data that cannot change a shown figure: no checking while no keeper playlist counts. *Mechanism pending the architect:* when and how often checks run, what is cached, and how unchanged playlists are detected cheaply. Whatever is chosen must satisfy AC6–AC8; in particular it must keep data within 30 days for the kept figures to stay measured, inside the AC8 limit.

## Verification semantics

- Designate a playlist that a route targets: refused with the reason. Make a designated keeper a route target: its membership stops counting at once and the reason is shown (AC1–AC2).
- With a counting keeper containing a picked-up video that YuHaul added only to "Inbox": kept. A picked-up video YuHaul added to that keeper itself (before it was a keeper): not kept on the strength of that playlist. A video never picked up: no channel's kept count changes (AC3, AC5).
- Remove a kept video from all keepers; after the next completed check it is no longer kept. Undesignate a keeper: its members stop counting immediately (AC4).
- No designation, no completed check, and data older than 30 days each give *not measured* with the matching reason; a failed check keeps the earlier data and time and shows the failure (AC6–AC7).
- No keeper membership datum or keeper playlist title is held longer than 30 days after retrieval (AC7).
- Set the limit to 50 units with keeper playlists needing more: keep-checking calls in the quota accounting stop at 50 units for that quota day, appear under their own category, and no playlist is changed (AC8).
- With no counting keeper playlist, no keep-checking call is made (AC9).

## Derived from

- Anchor: youtube-discovery-routing.md AC22 (retention signals where reliable provider evidence permits), AC19 (avoid unnecessary external expenditure), AC18 (consumption visible), AC31 (user decides).
- **Owner decision D-1 (2026-12-11, relayed by the parent session)**, option B extended: "kept" means the video is in one of the owner's designated keeper playlists; it may be cached in YuHaul's database "for the most part"; it must be done economically, "without spending the whole quota"; videos YuHaul itself added to route playlists never count as kept ("exclude activities that involve playlists used in routes"); the retrieval mechanism is not decided. Statement, AC1–AC3, AC8–AC9.
- The owner's choice re-establishes designated-playlist membership as a retention signal, which the user had superseded as a *primary and unconditional* signal on 2026-12-09 ([BR-022](br-022-user-retention-and-value-signals.md#superseded-legacy-designated-playlist-criteria)). The superseded legacy clauses are not revived; this requirement states the accepted meaning anew.
- Accepted [compliance analysis ARD-002](../../architecture/design/ard-002-yuhaul-youtube-compliance.md) (30-day refresh or deletion of non-statistical API data, titles included) — AC7. The parent session named the gap that stored retention-playlist names are YouTube titles kept beyond 30 days and asked that it be resolved here.
- *Specification choices:*
  - AC2 reads "playlists used in routes" as targets of any route in the current configuration, enabled or not, and AC3(c) additionally excludes membership that YuHaul's own recorded addition caused, so a former route playlist cannot carry YuHaul's deliveries into the kept count.
  - AC4 makes "kept" current (a removal un-keeps), because the 30-day rule requires refreshing membership anyway and a figure "as of" a time should say what is true then.
  - AC5 keeps kept ≤ picked up so the keep rates of BR-045 stay meaningful.
  - AC8's default of 5 % of the daily limit: enough for a full read of several thousand keeper videos per day (1 unit per 50 videos), small enough that routing keeps almost all of the day's quota. The owner may change it.

## Depends on

- [BR-022](br-022-user-retention-and-value-signals.md) (retention signals, no fabrication)
- [BR-045](br-045-channel-keep-funnel-and-trend.md) (where kept figures are shown)
- [BR-018](br-018-api-consumption-accounting-and-visibility.md) (consumption accounting)
- [BR-019](br-019-quota-aware-processing.md) (quota-aware processing)
- [BR-001](br-001-secure-youtube-account-connection.md) (the connected account's playlists)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (only the owner changes settings)
