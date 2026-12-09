---
type: requirement
title: BR-014 — Failed Work Retention and Retry
description: Failed work retained in inspectable error queue with retry and removal options
tags: [requirement, failure, retry, error-queue, resilience, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-014 — Failed Work Retention and Retry

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL retain failed work in an inspectable error queue, providing the user with the ability to retry, inspect the failure reason, or remove failed work.

## Acceptance criteria

1. When a processing action fails (API error, network error, quota error after retry, or other transient/permanent failure), the work item is recorded in an error queue with the failure reason and timestamp.
2. The user can inspect the error queue and see each failed item's video, route, action, failure reason, and number of retry attempts.
3. The user can manually retry a failed work item.
4. The user can remove a failed work item from the queue, accepting that it will not be retried.
5. The error queue is durable and survives application restarts.
6. The system distinguishes transient failures (eligible for automatic retry) from permanent failures (requiring user intervention).
7. Resolving or dismissing an error-queue entry removes it from the active queue but preserves the failure history; the record remains available for historical inspection. (From legacy Error Queue Statement and AC5–AC6.)

*Consistency note 2026-12-09 (user decisions 2026-12-09; AC3 and AC6 unchanged):* when a failed video's routes were already evaluated, a retry under AC3 (by the user) or AC6 (automatic) completes the original routing decision and does not evaluate exclusions or routes again ([BR-043](br-043-no-silent-reevaluation-after-configuration-change.md) AC6–AC7, [BR-039](br-039-final-outcomes-are-never-reprocessed.md) AC7). “Re-attempts processing” in the tests below means this.

These criteria govern failed video processing work. A permanent uploads-source error is a distinct read-only Errors entry under [OC-001](../obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md); it does not use these controls or require intervention before the next eligible discovery poll.

## Derived from

- Anchor: youtube-discovery-routing.md (AC14)
- Error Queue, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC14). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: failed work item appears in error queue with reason.
- Unit test: manual retry re-queues the item.
- Unit test: removal prevents further retry.
- Persistence test: error queue survives restart.
- Classification test: transient vs permanent failure distinguished.
- Test (AC1, AC3, AC7): a video that fails API access is added to the error queue with its failure reason; retrying re-attempts processing; resolving removes the item from the active queue while its failure record remains available for historical inspection. (From legacy Error Queue.)

## Depends on

- BR-011 (processing state persistence)
- OC-001 (failure semantics contract)
