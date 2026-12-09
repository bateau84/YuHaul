---
type: requirement
title: BR-021 — Source and Channel Usefulness Statistics
description: Source and channel contribution to value measured
tags: [requirement, statistics, channels, sources, usefulness, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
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
7. Each channel has statistics on how many of its videos were rejected or excluded, with counts broken down by rejection reason. (From legacy [Source/Channel Statistics](../legacy/source-channel-statistics.md) AC3.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC21)
- [Source/Channel Statistics](../legacy/source-channel-statistics.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC21). Its AC1–AC2 map to AC1, AC3 becomes AC7, and AC6–AC7 map to AC4–AC6. Its AC4–AC5 depend on the unreconciled retention-signal meaning and are kept under Legacy criteria awaiting retention reconciliation below.

## Verified by

- Unit test: channel statistics include publish count, discovery count, acceptance count.
- Unit test: channel ranking by acceptance rate works correctly.
- Persistence test: channel statistics survive restart.
- Test (AC1, AC7): after processing, each channel has statistics for its discovered, accepted, rejected and excluded videos, with rejections broken down by reason, and channel statistics from prior runs are viewable in the administration interface. (From legacy Source/Channel Statistics.)

## Depends on

- [BR-010](br-010-duplicate-provenance-for-discovery-credit.md) (duplicate provenance provides discovery credit data)
- [BR-020](br-020-run-level-and-route-level-statistics.md) (run/route statistics provide underlying data)

## Legacy criteria awaiting retention reconciliation

These clauses come from the superseded legacy [Source/Channel Statistics](../legacy/source-channel-statistics.md) requirement and were accepted. They are kept word for word. They measure usefulness by membership of the user's designated personal playlists, which is the retention signal whose meaning is still open in [BR-022](br-022-user-retention-and-value-signals.md#legacy-criteria-awaiting-reconciliation). They are neither withdrawn nor reconciled by the 2026-12-09 merge.

- Statement (part): per-channel usefulness is “how often channel content subsequently appears in the user's designated personal retention playlists.”
- AC4: “Each channel has statistics on how many of its videos were retained in the user's designated personal playlists.”
- AC5: “Each channel has a usefulness measure: the count and proportion of discovered videos that subsequently appear in personal playlists.”
- Test: “each channel has a usefulness measure showing how many discovered videos made it into personal playlists.”

