---
type: requirement
title: BR-021 — Source and Channel Usefulness Statistics
description: Source and channel contribution to value measured
tags: [requirement, statistics, channels, sources, usefulness, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-021 — Source and Channel Usefulness Statistics

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL maintain and present statistics measuring how useful each source channel and video source is at producing content that the user values (routes accepted, playlist additions, retention signals).

## Acceptance criteria

1. Each channel has accumulated statistics: videos published, videos discovered, videos accepted by routes, videos added to playlists, acceptance rate.
2. Channel statistics include discovery credit attribution (first-discovered vs duplicate).
3. The user can rank or sort channels by usefulness metrics.
4. Channel statistics are available over configurable time periods, not only lifetime.
5. Channel statistics are durable and survive restarts.
6. The user can view channel statistics through the administration interface.
7. Each channel has statistics on how many of its videos were rejected or excluded, with counts broken down by rejection reason. (From legacy Source/Channel Statistics AC3.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC21)
- Source/Channel Statistics, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC21). Its AC1–AC2 map to AC1, AC3 becomes AC7, and AC6–AC7 map to AC4–AC6. Its AC4–AC5 depended on the designated-playlist retention signal; the user decided on 2026-12-09 that the accepted text wins, and they are kept as superseded under Superseded legacy retention criteria below.

## Verified by

- Unit test: channel statistics include publish count, discovery count, acceptance count.
- Unit test: channel ranking by acceptance rate works correctly.
- Persistence test: channel statistics survive restart.
- Test (AC1, AC4, AC6–AC7): after processing, each channel has statistics reflecting its discovered, accepted and rejected (or excluded, broken down by reason) video counts; channel statistics from prior runs are available for comparison and are viewable in the administration interface. (From legacy Source/Channel Statistics. Its retained count is kept, superseded, with the test under Superseded legacy retention criteria below.)

## Depends on

- [BR-010](br-010-duplicate-provenance-for-discovery-credit.md) (duplicate provenance provides discovery credit data)
- [BR-020](br-020-run-level-and-route-level-statistics.md) (run/route statistics provide underlying data)
- [BR-022](br-022-user-retention-and-value-signals.md) (retention signals; from legacy Source/Channel Statistics)
- [BR-011](br-011-processing-state-persistence.md) (processing state persistence; from legacy Source/Channel Statistics)
- [BR-003](br-003-multiple-ordered-route-definition.md) (route definition; from legacy Source/Channel Statistics)
- [BR-045](br-045-channel-keep-funnel-and-trend.md) (per-channel picked up → delivered → kept, keep rates and trend; added 2026-12-11)
- [BR-046](br-046-keeper-playlists-as-keep-signal.md) (keeper playlists as the keep signal; added 2026-12-11)

## Superseded legacy retention criteria

These clauses come from the superseded legacy Source/Channel Statistics requirement and were accepted. They measure usefulness by membership of the user's designated personal playlists, the retention signal that conflicted with [BR-022](br-022-user-retention-and-value-signals.md#superseded-legacy-designated-playlist-criteria).

**Resolved 2026-12-09 (user decision 2026-12-09, reply “accept recommended”):** the newer accepted text wins. Every clause below is **superseded** by AC1–AC7 here and BR-022's evidence-conditioned retention signals, and states no requirement; it is kept word for word as history only. Per-channel counts and usefulness measures based on designated-playlist membership are not required. Retention signals still inform usefulness as the Statement says, where BR-022 requires them. AC1–AC7 were not changed by this decision.

*Update 2026-12-11 (owner decisions D-1, D-2):* the owner now wants per-channel kept counts and keep rates based on designated **keeper** playlists. They are specified anew in [BR-045](br-045-channel-keep-funnel-and-trend.md) and [BR-046](br-046-keeper-playlists-as-keep-signal.md); the legacy clauses below stay superseded and are not revived. AC1–AC7 here are unchanged.

- Statement (part): per-channel usefulness is “how often channel content subsequently appears in the user's designated personal retention playlists.”
- AC4: “Each channel has statistics on how many of its videos were retained in the user's designated personal playlists.”
- AC5: “Each channel has a usefulness measure: the count and proportion of discovered videos that subsequently appear in personal playlists.”
- Tests: “after processing, each channel has statistics reflecting its discovered, accepted, rejected, and retained video counts”; “each channel has a usefulness measure showing how many discovered videos made it into personal playlists.”

