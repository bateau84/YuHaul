---
type: requirement
title: BR-022 — User Retention and Value Signals
description: User retention signals are required when reliable provider evidence permits measurement
tags: [requirement, statistics, retention, signals, value, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-022 — User Retention and Value Signals

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL measure user-retention and value signals when reliable evidence from the YouTube provider permits measurement, to assess whether discovered content is ultimately valued by the user. This obligation applies only to signals supported by reliable provider evidence; it does not imply that YouTube exposes any particular signal.

## Acceptance criteria

1. When YouTube API provides reliable data sufficient to determine playlist retention (videos added to playlists that remain in playlists after a configurable period), the system measures that retention.
2. When YouTube API exposes reliable watch or engagement data for videos added to playlists, the system measures whether those videos are subsequently watched or engaged with. This criterion does not assume the API exposes such data.
3. Unavailability or unreliability of one signal excludes only that signal: the system still measures other retention/value signals for which reliable provider evidence is available, and degrades gracefully for the unavailable signal.
4. Retention signals are associated with the route and channel that discovered the content.
5. The user can view retention metrics through the administration interface.
6. Retention data is durable and survives restarts.
7. The system does not fabricate retention signals when provider data is unreliable or unavailable.

## Derived from

- Anchor: youtube-discovery-routing.md (AC22)
- [Retention/Value Signals](../legacy/retention-signals.md) and [Retention-Signal Configuration and Provenance](../legacy/retention-signal-configuration.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC22). Retention/Value Signals AC4 maps to AC2, AC5 to AC4, AC6 to AC6 and AC7 to AC3 and AC7. Their designated-playlist clauses are kept under Legacy criteria awaiting reconciliation below.

## Verified by

- With reliable playlist-retention evidence for a video, the corresponding retention metric is recorded and associated with the route and channel that discovered the video.
- With reliable watch/engagement evidence, the corresponding signal is recorded; when that evidence is absent or unreliable, no watch/engagement signal is shown or inferred.
- With reliable evidence for one signal and unavailable or unreliable evidence for another, the supported signal is still measured and the unsupported signal is not represented as a zero or negative value.
- A recorded retention signal remains available after an application restart.

## Depends on

- [BR-010](br-010-duplicate-provenance-for-discovery-credit.md) (discovery provenance links retention to discovery route)
- [BR-021](br-021-source-and-channel-usefulness-statistics.md) (channel statistics provide context)

## Legacy criteria awaiting reconciliation

These clauses come from two superseded legacy requirements that were accepted. They are kept word for word. The index already recorded them as conflicting with this requirement: they make designated-playlist membership the primary and unconditional retention signal, while the Statement here requires a signal only when reliable provider evidence permits, and they call retention data durable while the retention policy is unsettled. The 2026-12-09 merge does not reconcile them; see Open questions below and the [index](../index.md#open-questions).

From [Retention/Value Signals](../legacy/retention-signals.md):

- Statement: “The primary automatic retention signal is whether a video subsequently appears in the user's designated retention/rotation playlists — personal playlists that the user has specifically designated as retention signals, independent of YuHaul's own routing actions. Membership caused by YuHaul itself (i.e., the system routing a video to a playlist) does NOT count as a retention signal. Where the content provider supplies reliable retention or engagement data, the system MAY capture supplementary signals.”
- AC1: “The user can designate specific playlists as retention/rotation playlists (the canonical source of retention signals).”
- AC2: “A video's presence in a designated retention playlist is recorded as a retention signal only when the membership was not caused by YuHaul's own routing action.”
- AC3: “The system distinguishes YuHaul-routed membership from external/user-driven membership for every playlist-video pair.”
- Tests: “a video routed by YuHaul to Playlist X does not count Playlist X membership as a retention signal for that video”; “a video manually added by the user to a designated retention playlist IS recorded as a retention signal”; “when supplementary retention data is unavailable, no false or placeholder signals are recorded”; “captured retention data persists for historical analysis.”

From [Retention-Signal Configuration and Provenance](../legacy/retention-signal-configuration.md):

- Statement: “The system SHALL allow the user to designate specific playlists as retention/rotation playlists whose membership serves as a retention signal. The system SHALL distinguish membership caused by YuHaul's own routing action from membership caused by external or user-driven action. Membership caused by YuHaul itself SHALL NOT count as a retention signal. Retention signals from designated playlists are the primary input for usefulness metrics.”
- AC1: “The user can designate any playlist as a retention/rotation playlist through the administration interface.”
- AC2: “For every video in a designated retention playlist, the system records whether the membership was caused by YuHaul routing the video to that playlist or by an external/user-driven action.”
- AC3: “A video routed by YuHaul to a designated retention playlist does NOT generate a retention signal from that playlist.”
- AC4: “A video added to a designated retention playlist by the user or an external process DOES generate a retention signal.”
- AC5: “Retention signals from designated playlists are the primary input for usefulness metrics in source/channel statistics.”
- AC6: “The designation of playlists as retention/rotation playlists is persisted across runs.”
- AC7: “The provenance (YuHaul-routed vs. user-driven) is retained alongside the retention signal for audit and inspection.”
- Tests: “the user can designate a playlist as a retention playlist through the admin interface”; “a video routed by YuHaul to a designated retention playlist does not generate a retention signal”; “a video manually added to a designated retention playlist by the user generates a retention signal”; “the provenance of each retention signal (YuHaul-routed vs. user-driven) is recorded and visible”; “usefulness metrics in channel statistics use only genuine retention signals.”

## Open questions

- Anchor AC22 does not specify which YouTube-provider signals or what evidence threshold qualifies as reliable. This affects which signal types trigger this conditional MUST, not whether the obligation is mandatory when reliable evidence is available. No particular YouTube API capability is presumed.
