---
type: requirement
title: BR-022 — User Retention and Value Signals
description: User retention signals are required when reliable provider evidence permits measurement
tags: [requirement, statistics, retention, signals, value, priority:MUST]
timestamp: 2026-12-10T00:00:00Z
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
8. **YuHaul's own work is not retention.** A video being accepted, or added to a playlist by YuHaul's own route action, is not a retention signal and is never counted, shown or used as one. Until a retention signal is measured under AC1–AC2 for a channel, that channel's retained count and any rate derived from it are shown as *not measured*, never as 0 and never as a copy of the accepted or added count. Retained counts recorded earlier that were incremented together with routing successes are not retention evidence and are not shown as such. (Added 2026-12-10; see the note below.)

*Added 2026-12-10 (AC8).* A necessary consequence of the Statement ("whether discovered content is ultimately valued by the user") and AC7: a playlist addition YuHaul itself made says nothing about the user's later valuation. The 2026-12-10 diagnosis found that production increments the channel's retained count together with its routed count on every acceptance (`internal/pipeline/pipeline.go:1274-1280`, on `origin/main` `197c300`), so "retained" always equalled "routed". No new signal source is chosen here; which source, if any, is owner decision D-1 in the [index](../index.md#open-questions) and [BR-045](br-045-low-usefulness-and-declining-yield-conditions.md) AC3.

## Derived from

- Anchor: youtube-discovery-routing.md (AC22)
- Retention/Value Signals and Retention-Signal Configuration and Provenance, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC22). Retention/Value Signals AC4 maps to AC2, AC6 to AC6 and AC7 to AC3 and AC7. Its AC5 differed from AC4 here, and their designated-playlist clauses conflicted with the Statement here. The user decided on 2026-12-09 that the accepted text wins; those clauses are kept as superseded under Superseded legacy designated-playlist criteria and Resolved legacy conflicts below.

## Verified by

- With reliable playlist-retention evidence for a video, the corresponding retention metric is recorded and associated with the route and channel that discovered the video.
- With reliable watch/engagement evidence, the corresponding signal is recorded; when that evidence is absent or unreliable, no watch/engagement signal is shown or inferred.
- With reliable evidence for one signal and unavailable or unreliable evidence for another, the supported signal is still measured and the unsupported signal is not represented as a zero or negative value.
- A recorded retention signal remains available after an application restart.
- After a production run accepts and adds videos for a channel with no measured retention signal, the channel's retained count reads *not measured*, not 0 and not the accepted count (AC8).

## Depends on

- [BR-010](br-010-duplicate-provenance-for-discovery-credit.md) (discovery provenance links retention to discovery route)
- [BR-021](br-021-source-and-channel-usefulness-statistics.md) (channel statistics provide context)
- [BR-020](br-020-run-level-and-route-level-statistics.md) (run and route statistics; from legacy Retention/Value Signals)
- [BR-001](br-001-secure-youtube-account-connection.md) (the connected account gives access to playlists; from legacy Retention/Value Signals and Retention-Signal Configuration)
- [BR-003](br-003-multiple-ordered-route-definition.md) (routes to which signals are attributed; from legacy Retention/Value Signals and Retention-Signal Configuration)

## Superseded legacy designated-playlist criteria

These clauses come from two superseded legacy requirements that were accepted. The index recorded them as conflicting with this requirement: they make designated-playlist membership the primary and unconditional retention signal, while the Statement here requires a signal only when reliable provider evidence permits, and they call retention data durable while the retention policy is unsettled.

**Resolved 2026-12-09 (user decision 2026-12-09, reply “accept recommended”):** the newer accepted text wins. Every clause below is **superseded** by the Statement and AC1–AC7 here and states no requirement; it is kept word for word as history only. Designating playlists as retention/rotation playlists, and treating their membership as the primary or unconditional retention signal, are not required. The Statement and AC1–AC7 were not changed by this decision. Two questions stay open and are not settled by it: which provider signals and evidence count as reliable (Open questions below), and the retention-data lifecycle against the compliance analysis ([index](../index.md#open-questions)).

From Retention/Value Signals:

- Statement: “The system SHALL measure user-retention and value signals for videos that were accepted by routes. The primary automatic retention signal is whether a video subsequently appears in the user's designated retention/rotation playlists — personal playlists that the user has specifically designated as retention signals, independent of YuHaul's own routing actions. Membership caused by YuHaul itself (i.e., the system routing a video to a playlist) does NOT count as a retention signal. Where the content provider supplies reliable retention or engagement data, the system MAY capture supplementary signals.”
- AC1: “The user can designate specific playlists as retention/rotation playlists (the canonical source of retention signals).”
- AC2: “A video's presence in a designated retention playlist is recorded as a retention signal only when the membership was not caused by YuHaul's own routing action.”
- AC3: “The system distinguishes YuHaul-routed membership from external/user-driven membership for every playlist-video pair.”
- Tests: “a video routed by YuHaul to Playlist X does not count Playlist X membership as a retention signal for that video”; “a video manually added by the user to a designated retention playlist IS recorded as a retention signal”; “when supplementary retention data is unavailable, no false or placeholder signals are recorded”; “captured retention data persists for historical analysis.”

From Retention-Signal Configuration and Provenance:

- Statement: “The system SHALL allow the user to designate specific playlists as retention/rotation playlists whose membership serves as a retention signal. The system SHALL distinguish membership caused by YuHaul's own routing action from membership caused by external or user-driven action. Membership caused by YuHaul itself SHALL NOT count as a retention signal. Retention signals from designated playlists are the primary input for usefulness metrics.”
- AC1: “The user can designate any playlist as a retention/rotation playlist through the administration interface.”
- AC2: “For every video in a designated retention playlist, the system records whether the membership was caused by YuHaul routing the video to that playlist or by an external/user-driven action.”
- AC3: “A video routed by YuHaul to a designated retention playlist does NOT generate a retention signal from that playlist.”
- AC4: “A video added to a designated retention playlist by the user or an external process DOES generate a retention signal.”
- AC5: “Retention signals from designated playlists are the primary input for usefulness metrics in source/channel statistics.”
- AC6: “The designation of playlists as retention/rotation playlists is persisted across runs.”
- AC7: “The provenance (YuHaul-routed vs. user-driven) is retained alongside the retention signal for audit and inspection.”
- Tests: “the user can designate a playlist as a retention playlist through the admin interface”; “a video routed by YuHaul to a designated retention playlist does not generate a retention signal”; “a video manually added to a designated retention playlist by the user generates a retention signal”; “the provenance of each retention signal (YuHaul-routed vs. user-driven) is recorded and visible”; “usefulness metrics in channel statistics use only genuine retention signals.”

## Resolved legacy conflicts

These clauses come from a superseded legacy requirement that was accepted. They conflicted with the accepted text named beside them. On 2026-12-09 the user decided that in each such conflict the newer accepted text wins (user decision 2026-12-09, reply “accept recommended”). The legacy clauses are kept word for word as history only; they are **superseded** and state no requirement. The accepted criteria named below were not changed by this decision.

- **What a retention signal is associated with — superseded 2026-12-09 by AC4 (user decision 2026-12-09).** Legacy Retention/Value Signals AC5: “Retention signals are associated with the specific video and route that matched.” AC4 here associates a signal with “the route and channel that discovered the content”. The legacy clause names the video and the route that matched it; AC4 names the discovering route and channel and does not name the video. Where the route that matched a video differs from the route and channel credited with discovering it ([BR-010](br-010-duplicate-provenance-for-discovery-credit.md)), the two clauses attribute the same signal differently. Under the decision a signal is attributed to the route and channel that discovered the content, as AC4 says.

## Open questions

- **Which retention source, if any, at what quota cost — owner decision D-1 (2026-12-10).** Options and recommendation are in the [index](../index.md#open-questions). Until it is decided, AC8 applies and no retention-based advisory is shown ([BR-044](br-044-truthful-current-channel-advisories.md) AC3).
- Anchor AC22 does not specify which YouTube-provider signals or what evidence threshold qualifies as reliable. This affects which signal types trigger this conditional MUST, not whether the obligation is mandatory when reliable evidence is available. No particular YouTube API capability is presumed.
