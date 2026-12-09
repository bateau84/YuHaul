---
type: requirement
title: BR-018 — API Consumption Accounting and Visibility
description: External API consumption tracked and visible to the user
tags: [requirement, api, quota, accounting, visibility, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-018 — API Consumption Accounting and Visibility

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL track and present external YouTube API consumption so the user can see how much quota has been used, by which operations, and when.

## Acceptance criteria

1. Every YouTube API call is accounted for with the operation type, quota cost, and timestamp.
2. Cumulative quota consumption is visible for the current quota window.
3. The user can view API consumption broken down by operation type (channel enumeration, video listing, playlist mutation, etc.).
4. The user can view API consumption history across multiple quota windows.
5. The system exposes remaining quota estimate when available from the YouTube API.
6. API consumption data is durable and survives restarts.
7. The system records resource consumption per run, broken down by operation type, and reports quota bucket reset timing where the YouTube API provides this information. (From legacy Quota Accounting AC2 and AC4.)
8. The system maintains cumulative resource consumption across runs. (From legacy Quota Accounting AC3. AC2 covers only the current quota window.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC18)
- Quota Accounting, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC18). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: API call recorded with operation type, cost, and timestamp.
- History test: consumption visible across quota windows.
- Persistence test: consumption data survives restart.
- Test (AC1–AC8): after a run the system reports consumption by operation type, not only total call count; cumulative consumption is available across runs; remaining capacity and reset timing are reported when the API provides them; consumption data persists across restarts. (From legacy Quota Accounting.)

## Depends on

- OC-001 (YouTube API quota semantics)
