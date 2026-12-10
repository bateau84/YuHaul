---
type: requirement
title: BR-046 — Keeper Playlists as the Keep Signal
description: A picked-up video found in one of the owner's keeper playlists, not put there by YuHaul, is counted once as kept for its channel and stays kept; only counters and counted marks are stored long term; quota is bounded and visible; long-term storage of the derived counts stays an open compliance question
tags: [requirement, retention, keeper-playlists, statistics, quota, compliance, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-046 — Keeper Playlists as the Keep Signal

**Status:** proposed 2026-12-11 from the owner's decision D-1; revised the same day with the owner's storage decision ("count once", option A), and the decision that a keeper playlist can never be a route target. Whether the kept counts may be stored long term is the existing open compliance question named in AC10; this requirement does not settle it. The observable behavior below is ready. **The architect decides** how keeper playlists are read (the fetch mechanism), how often within the quota limit (cadence), and the shape of what is stored (storage shape); AC6–AC9 constrain those choices. A researcher is investigating economical fetch options for the architect.
**Priority:** MUST

**In plain words.** The owner keeps the videos they like in a few playlists of their own and tells YuHaul which ones these are: the **keeper playlists**. When YuHaul sees, in one of them, a video it picked up and did not put there itself, it adds one to that video's channel's *kept* count and remembers that the video has been counted. It never counts that video again, and the video stays kept even if the owner later removes it. YuHaul keeps only these counts and marks for the long term, not the list of what is in which playlist. It checks economically, within a set share of the day's YouTube quota, and shows when it last checked. For example: the owner designates "Keepers". YuHaul delivered video V from channel Proximity to route playlist "Inbox"; the owner copies V into "Keepers" on Monday. Tuesday's check counts V once: Proximity's kept count goes from 0 to 1, "kept as of 15 Dec 09:12". In January the owner tidies "Keepers" and removes V; Proximity still shows 1 kept.

## Statement

The system SHALL let the owner designate keeper playlists, which can never be route targets. When a check of a keeper playlist shows a video that YuHaul picked up and did not itself add to that playlist, and that video has not been counted before, the system SHALL count it once as kept for the channel it was picked up from and SHALL keep it counted thereafter. It SHALL show when keep data was last checked, SHALL obtain it within an owner-visible daily quota limit, and SHALL store from it long term only the per-channel kept counts and the per-video counted marks, handling all other YouTube data within YouTube's retention rules.

## Acceptance criteria

### Designation

1. **Owner designates.** The owner can designate and undesignate keeper playlists among the playlists of the connected YouTube account. Only the owner changes the designation ([BR-031](br-031-user-authority-over-policy-decisions.md)); it survives restarts.
2. **A keeper playlist is never a route target (owner decision 2026-12-11).** *Overlap* means: a designated keeper playlist is also the target of an action of a route in the current configuration, enabled or disabled.
   1. **No new overlap.** Designating a playlist that is already a route target is refused with the reason, and the designation is unchanged. Any operation that would save the current configuration with a route action targeting a designated keeper is refused with the reason, and the saved configuration is unchanged ([BR-004](br-004-route-conditions-and-playlist-actions.md)). This covers saving a route in the route editor, restoring a configuration version, and applying a backtest proposal; it applies whether the action is new, changed or unchanged. So a route whose saved action already targets a keeper cannot be saved again until the owner either gives that action another playlist or removes the playlist from the keepers.
   2. **Existing overlap** (only possible in data from before this requirement): it is shown to the owner where keepers are designated and where that route is edited, with the reason, before any save. The keeper does not count (AC3) while the overlap lasts. YuHaul does not resolve it by itself ([BR-031](br-031-user-authority-over-policy-decisions.md)): the route keeps its action, and production runs keep delivering to that playlist under the existing rules. Operations that do not save route actions stay allowed: enabling or disabling the route, changing route order, deleting the route, and undesignating the keeper. The overlap ends when no route action targets the keeper, or the playlist is no longer a keeper; counting then starts with the next check, and AC3(b) still excludes the videos YuHaul had delivered to it.
   *Clarified 2026-12-11 after design review:* the earlier wording ("saving a route action that adds to a designated keeper playlist is refused"; existing overlaps "not used for counting until the owner resolves the overlap") is made explicit; refusing a save of an unchanged overlapping action is the intended reading of "never a route target", and the allowed operations are stated.

### Counting once

3. **Counted once.** A video is counted as kept when a check of a counting keeper playlist (AC2) shows it in that playlist and all of these hold: (a) YuHaul picked it up from a channel ([BR-045](br-045-channel-keep-funnel-and-trend.md) AC1–AC2); (b) YuHaul has no recorded addition of that video to that playlist; (c) the video has not been counted before. It then adds 1 to the kept count of the channel it was picked up from, and the video is marked as counted with the date of that check (its *counted-at* date). A playlist addition by YuHaul is never on its own a sign of keeping ([BR-022](br-022-user-retention-and-value-signals.md) AC8).
4. **Stays kept.** A counted video stays kept: removing it from the keeper playlist, undesignating the playlist, or a later check that no longer shows it never lowers a kept count or removes a counted mark. A video in two keeper playlists is counted once. *Owner decision 2026-12-11; replaces the earlier proposal that a removal un-keeps a video.*
5. **Picked-up videos only.** A video in a keeper playlist that YuHaul has not picked up counts for no channel and is not marked. If YuHaul picks it up later and a later check still shows it in a counting keeper playlist, it is counted then.
6. **Counts and marks agree.** For every channel, the kept count equals the number of that channel's videos marked as counted. Falsified by: a channel whose kept count differs from its counted marks.

### Freshness and missing data

7. **Freshness is visible.** Wherever kept figures are shown, the time of the latest check is shown ("kept as of …"); when designated keeper playlists were last completely checked at different times, the oldest of those times is shown. Kept figures and the keep rates read *not measured* with the reason when no keeper playlist is designated or none counts (AC2), or when no check has completed yet. After the first completed check, a channel with no counted video shows 0 kept, which is then a true count. A check that failed or was cut short counts what it did see under AC3, leaves the "as of" time of the unchecked playlists unchanged, and shows the failure.

### Storage and YouTube data rules

8. **What is stored, and for how long** (owner's storage decision A, 2026-12-11):
   - Stored long term: the per-channel kept counts and the per-video counted marks with their counted-at dates. The marks identify videos by the video IDs YuHaul already holds for its own work.
   - Not stored beyond the check that uses it: which video is in which keeper playlist (playlist membership).
   - Any other data YuHaul holds from YouTube for this purpose is refreshed or deleted within 30 calendar days of retrieval (YouTube API Services Developer Policies III.E.4.c). In particular, keeper playlist titles are never held longer than 30 days; a keeper playlist whose title is not held is shown by its playlist ID or as "name unavailable". Titles of designated playlists already stored beyond 30 days when this requirement is realized are refreshed or deleted as part of it (the known gap in the stored retention-playlist names).
   - YouTube-provided statistics, such as a playlist's item count, may be kept longer under III.E.4.b, provided YuHaul reconfirms at least every 30 days that it is still authorized to access them.

### Quota

9. **Bounded and visible quota.** Keep checking uses at most an owner-set number of quota units per quota day. Default: 5 % of the configured daily quota limit (500 units of 10,000), changeable by the owner. When the limit is reached, keep checking stops until the next quota day. Every keep-checking call is counted in API consumption accounting ([BR-018](br-018-api-consumption-accounting-and-visibility.md)) under its own visible category. Keep checking makes no playlist change of any kind, and makes no call while no keeper playlist counts. *Pending the architect:* the fetch mechanism, the cadence of checks within this limit, and how already-counted videos and unchanged playlists are skipped cheaply.

### Open compliance question

10. **Long-term storage of the kept counts stays an open question.** The per-channel kept counts and the counted marks are computed by YuHaul from its keeper-playlist checks. Whether such figures, derived from YouTube API data, may be stored long term is the compliance question that is already open and tracked: the [BR-023](br-023-historical-statistics-over-time.md) "Retention meaning and boundary" table (channel retained counts based on playlist membership: "indefinite retention and any derived-data authorization remain unresolved") and its compliance/provider-authority open item, and the [compliance analysis ARD-002](../../architecture/design/ard-002-yuhaul-youtube-compliance.md) open questions OQ-1 and OQ-2. This requirement neither answers that question nor claims compliance on this point. If the answer limits how long the counts may be kept, the affected criteria here are revisited.

## Verification semantics

- Designate a playlist a route targets: refused, designation unchanged. Save a route, restore a configuration version or apply a backtest proposal with an action targeting a keeper: refused, configuration unchanged, also when the action was already saved before. With a pre-existing overlap: the warning shows before Save; the keeper does not count; the route still delivers in production; enable/disable, reorder, delete and undesignate succeed; after the overlap ends, the next check counts, excluding videos YuHaul delivered there (AC2).
- A picked-up video YuHaul added only to "Inbox" appears in a keeper: counted once, kept count +1, counted-at = check date. The next checks do not count it again. A video YuHaul itself added to that keeper: not counted. A video never picked up: not counted; once picked up and still in the keeper, counted at the next check (AC3, AC5).
- Remove a counted video from the keeper, or undesignate the playlist: the kept count and the mark stay (AC4). A video in two keepers: counted once (AC4).
- For every channel, kept count = number of its counted marks (AC6).
- No designation, or no completed check: *not measured* with the reason; after a completed check, a channel with nothing counted shows 0; a failed check keeps the earlier "as of" for unchecked playlists and shows the failure (AC7).
- Storage review: no keeper membership list is held after a check completes; no keeper title is held more than 30 days after retrieval; statistics held longer have an authorization reconfirmation no older than 30 days (AC8).
- With the limit set to 50 units, keep-checking calls in quota accounting stop at 50 for that quota day under their own category; no playlist is changed; with no counting keeper, no keep-checking call is made (AC9).
- The requirement and the index point the long-term storage of the kept counts to the existing open compliance question, without a compliance claim (AC10).

## Derived from

- Anchor: youtube-discovery-routing.md AC22 (retention signals where reliable provider evidence permits), AC19 (avoid unnecessary external expenditure), AC18 (consumption visible), AC31 (user decides).
- **Owner decision D-1 (2026-12-11)**, option B extended: kept means the video is in one of the owner's designated keeper playlists; cached "for the most part"; economical, "without spending the whole quota"; "exclude activities that involve playlists used in routes"; mechanism not decided — Statement, AC1–AC3, AC9.
- **Owner decision 2026-12-11 on keeper playlists and route targets:** a keeper playlist can never be a route target (owner: "no") — AC2. Refusing a route action that targets a keeper is a necessary consequence of "never".
- **Owner storage decision A, "count once" (2026-12-11, the owner's own design):** count each newly visible video once toward its source channel, remember it and ignore it later; once counted, always kept; store long term only the counters and counted marks; no membership beyond the check; refresh or delete other YouTube data within 30 days (III.E.4.c); no keeper titles beyond 30 days; statistics longer under III.E.4.b with 30-day reconfirmation — AC3–AC4, AC8.
- AC10 references the existing open compliance question in BR-023 and ARD-002 (OQ-1, OQ-2); it adds no new decision.
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) §III.E.4.b and III.E.4.c (retrieved 2026-12-11) and the accepted [compliance analysis ARD-002](../../architecture/design/ard-002-yuhaul-youtube-compliance.md).
- The owner's choice re-establishes designated-playlist membership as a retention signal, which the user had superseded as a *primary and unconditional* signal on 2026-12-09 ([BR-022](br-022-user-retention-and-value-signals.md#superseded-legacy-designated-playlist-criteria)). The superseded legacy clauses are not revived.
- *Specification choices:*
  - AC2.2 handles overlaps from before this requirement by not counting the keeper and by refusing only saves of route actions until the owner resolves the overlap, rather than changing either setting automatically ([BR-031](br-031-user-authority-over-policy-decisions.md)); operations that cannot create or extend an overlap stay allowed so the owner can still manage the route.
  - AC3(b) also excludes a video YuHaul added to that very playlist, for history from before the designation.
  - AC5 keeps kept ≤ picked up so the keep rates stay meaningful, and lets a video picked up later still be counted.
  - AC6 makes the counts checkable against the marks.
  - AC7's "as of" uses the oldest complete check, so the shown time is never more recent than the data.
  - AC9's default of 5 %: enough for a full read of several thousand keeper videos a day (1 unit per 50 videos), small enough that routing keeps almost all of the day's quota. The owner may change it.

## Depends on

- [BR-022](br-022-user-retention-and-value-signals.md) (retention signals, no fabrication)
- [BR-045](br-045-channel-keep-funnel-and-trend.md) (where kept figures are shown; disclosure)
- [BR-047](br-047-terms-of-use-and-privacy-policy.md) (the privacy policy must cover keep checking before it starts)
- [BR-004](br-004-route-conditions-and-playlist-actions.md) (route actions)
- [BR-018](br-018-api-consumption-accounting-and-visibility.md) (consumption accounting)
- [BR-019](br-019-quota-aware-processing.md) (quota-aware processing)
- [BR-001](br-001-secure-youtube-account-connection.md) (the connected account's playlists)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (only the owner changes settings)
