---
type: requirement
title: BR-030 — Temporary Failure Work Preservation
description: Temporary API, quota, authorization, and runtime failures do not silently lose eligible work
tags: [requirement, failure, resilience, work-preservation, priority:MUST]
timestamp: 2026-12-09T00:00:00Z
---

# BR-030 — Temporary Failure Work Preservation

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL ensure that temporary failures — including API errors, quota exhaustion, authorization lapses, and runtime crashes — do not silently lose eligible work, and that all work in progress at the time of failure is recoverable.

## Acceptance criteria

1. When a runtime crash or unexpected shutdown occurs, work in progress is recoverable from persisted state on next startup.
2. When a YouTube API call fails due to a transient error, the affected work item is retained for retry rather than dropped.
3. When access authorization expires mid-run, the system resolves available automatic renewal under [BR-034](br-034-automatic-youtube-token-refresh.md) and [OC-006](../obligation-contracts/oc-006-refresh-authorization-and-call-safety.md) before requiring interactive reauthorization. If recovery cannot safely continue, in-progress work is preserved/deferred (not lost) with the applicable renewal-unavailable or reconnect-required reason. Missing/rejected refresh authorization prompts reconnection; expiry alone does not. Renewal does not authorize blind replay of an uncertain playlist mutation.
4. When quota is exhausted mid-run, remaining work is deferred with a quota-exhaustion reason.
5. The system never silently discards a video that was in the processing pipeline at the time of failure.
6. The user can verify after a failure that all eligible work was preserved.
7. Failed work is recorded with a categorized failure reason: API error, authorization or runtime. Quota exhaustion is not a failure and is excluded from this categorization; it is an operational state handled by deferral under [BR-013](br-013-quota-limited-work-deferral.md). (From legacy [Failure Retention](../legacy/failure-retention.md) Statement and AC1–AC2.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC30)
- User's 2026-11-07 refresh amendment recorded in [BR-034](br-034-automatic-youtube-token-refresh.md); changes expiry remediation only, preserving the existing work-retention promise.
- [Failure Retention](../legacy/failure-retention.md), merged into this requirement on 2026-12-09 and superseded by it (Anchor AC30). Its AC1–AC2 become AC7, AC3 maps to AC5, and AC5 to [BR-032](br-032-processing-outcome-distinction.md) AC3. Its AC4 may conflict with accepted text and is kept under Unresolved legacy conflicts below.

## Verified by

- Resilience test: crash mid-run; on restart, all in-progress work is recovered.
- API failure test: transient API error retains work for retry.
- Auth test: mid-run access expiry renews when possible; unavailable renewal preserves remaining work with its safe reason, and missing/rejected refresh authorization offers reconnecting. Uncertain mutations remain protected under OC-006.
- Quota test: quota exhaustion mid-run defers remaining work with reason.
- Completeness test: no video is silently lost during any failure mode.
- Test (AC7): a video that fails because of a temporary API error is recorded with its failure category; a video that meets quota exhaustion is handled by deferral, not as a failure; failed work is inspectable and does not appear as a routing rejection. (From legacy Failure Retention.)

## Depends on

- BR-011 (processing state persistence)
- BR-013 (quota deferral)
- BR-014 (failed work retention)
- OC-001 (failure semantics contract)

## Unresolved legacy conflicts

These clauses come from a superseded legacy requirement that was accepted. They are kept word for word because they conflict with accepted text named beside them. The 2026-12-09 merge does not choose between the two; each conflict stays open for the product owner in the [index](../index.md#open-questions).

- **Who ends a failed item's retention.** Legacy Failure Retention AC4: “Failed work remains in an inspectable state until explicitly retried or removed by the user.” [BR-014](br-014-failed-work-retention-and-retry.md) AC6 makes transient failures eligible for automatic retry, and AC2 here retains them “for retry”. If “explicitly retried” means a retry by the user, an automatic retry that succeeds would end the item's retention without user action. The owner must say whether automatic retry satisfies the legacy clause.

