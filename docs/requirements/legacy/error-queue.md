---
type: requirement
title: Error Queue
description: Failed work must be retained in an inspectable error queue with retry and resolution options; resolution preserves historical evidence.
tags: [requirement, errors, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-014](../requirements/br-014-failed-work-retention-and-retry.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table.

## Statement

The system SHALL retain failed work in an inspectable error queue that exposes the failure reason and allows the user to retry or resolve the failed item. Resolution or dismissal of an error queue entry preserves the historical evidence of the failure; removing an entry from the active queue does not erase the historical record.

## Acceptance criteria

1. Videos that fail during processing are added to an error queue
2. Each error queue entry records the failure reason and the video identity
3. The user can inspect the error queue and see all failed items with their reasons
4. The user can retry a failed item, re-attempting its processing
5. The user can resolve or dismiss a failed item from the active error queue
6. Resolving or dismissing an error queue entry preserves the failure history; the record remains available for historical inspection

These criteria apply to failed video processing items. Permanent uploads-source entries are inspectable in Errors but are read-only, as specified in [OC-001](../obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md).

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 14)

## Verified by

- Test: a video that fails API access is added to the error queue with the failure reason
- Test: retrying a failed item re-attempts processing
- Test: resolving an item removes it from the active error queue
- Test: after resolving, the failure record remains available for historical inspection

## Depends on

- processing-state-persistence.md

## Superseded by

- [BR-014](../requirements/br-014-failed-work-retention-and-retry.md)
