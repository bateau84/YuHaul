---
type: requirement
title: Subscription Discovery
description: The system must discover newly published videos from the user's subscribed YouTube channels without continuous monitoring.
tags: [requirement, discovery, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-002](../requirements/br-002-subscription-discovery-without-live-monitoring.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table.

## Statement
The system SHALL discover newly published videos from channels the user is subscribed to on YouTube, operating through scheduled or on-demand polling rather than continuous live monitoring.

## Acceptance criteria
1. The system retrieves the list of channels the user is subscribed to via the YouTube API
2. The system identifies videos published by those channels since the last discovery run
3. Newly discovered videos are made available for downstream processing (routing, duplicate detection)
4. The system does not continuously poll or maintain persistent connections to YouTube during idle periods

“Since the last discovery run” means since the channel's own last known state, not a run-wide time: its saved completed-coverage cutoff, a recognized legacy scan floor, or, for a channel with neither, the initial upload lookback. [BR-002 AC12–16](../requirements/br-002-subscription-discovery-without-live-monitoring.md) defines these.

For a channel whose uploads scan failed, it does not mean treating that run as successful coverage. [BR-002 AC6–9](../requirements/br-002-subscription-discovery-without-live-monitoring.md) governs the next eligible poll, coverage, and when saved observations from successful pages can be routed.

For restart after saving a page when the only source is confirmed ineligible, see [BR-002 AC10](../requirements/br-002-subscription-discovery-without-live-monitoring.md). In that case, no further uploads poll is made for the ineligible source, but the saved upload observations are not cancelled.

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 2)

## Verified by

- Test: after a new video is published by a subscribed channel, the system discovers it within the next scheduled or manual run
- Test: no persistent YouTube API connections exist between runs

## Depends on

- account-connection.md

## Superseded by

- [BR-002](../requirements/br-002-subscription-discovery-without-live-monitoring.md)
