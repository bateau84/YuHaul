---
type: scenario
title: "SC-007: Automatic Access Renewal and Account Recovery (Desktop or Mobile)"
description: "Design scenario SC-007 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-007]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# SC-007: Automatic Access Renewal and Account Recovery (Desktop or Mobile)

**Context:** A scheduled or manually initiated production run needs YouTube access after access-token expiry, including after application restart or between calls during a run. The account was previously authorized.

**Goal:** Continue authorized work without unnecessary reconnection, or understand the actual recovery needed without losing work or repeating an uncertain playlist change.

**Task sequence — available renewal:**
1. Production work encounters expired access, or the provider rejects the access used. The system attempts available renewal before demanding reconnection.
2. If the user inspects account status while renewal is unresolved, it shows "Renewing YouTube access", not usable-access success or "Disconnected — token expired". Ordinary successful background renewal needs no modal or user action.
3. After renewal and its durable save succeed, account status shows "Connected" for the intended account. Eligible work continues subject to operation-safety checks; the UI reads actual run/action evidence rather than inferring success from renewal.

**Observable success:** Scheduled and manual production entry paths continue with renewed access without interactive authorization solely for expiry. Repeat after restart and expiry between calls. Later calls use recovered authorization; work and action outcomes remain truthful.

**Failure/recovery branches:**
- **Missing or confirmed rejected renewal authorization:** Overview and Settings show "Reconnect required" with a safe explanation. The user follows the existing Reconnect OAuth flow, returns to Settings > Account and sees the confirmed result. Cancellation or failure leaves recovery needed and failed work inspectable; it never claims Connected. Successful reconnection restores account access, not historical run/action success.
- **Temporary provider/network failure:** Show "YouTube access temporarily unavailable" and explain that renewal could not complete. Do not claim consent was revoked or require reconnecting. The user can inspect the affected run/work and return later; later production work resolves authorization again. No new retry schedule, countdown or manual refresh control is promised.
- **Renewal save failure:** Show "Could not save renewed YouTube access" with "Access renewal is unavailable. Try again later." Do not claim durable renewal success or rejected consent. Reconnect becomes necessary only on actual evidence that renewal authorization is missing/rejected.
- **Uncertain playlist action:** Even after refresh or reconnect succeeds, retain the unresolved action and its explicit unknown-application explanation. “Playlist Action Confirmation — Authorization Pending and Unknown Application” below defines the exact run/decision wording, including guard-only and unavailable evidence. Renewal, reconnection and clicking Retry are not evidence that repeating it is safe. Existing retry/idempotency checks govern continuation; absent safe-replay evidence, work remains unresolved rather than silently repeated or marked successful.
- **Newer user authority:** If the user disconnects or replaces the account while renewal is in flight, a late result does not restore the old account or show its success. Already issued external calls are not promised cancellable.

**Outcome:** Either access recovers without unnecessary interaction, or the user sees the supported reason and recovery path. No pending work is silently discarded; failed runs remain failed, and a retained error is cleared only by its actual resolution or the user's explicit existing removal action, not by account renewal alone.

**Source:** US-001, [BR-034](/docs/requirements/requirements/br-034-automatic-youtube-token-refresh.md), [OC-006](/docs/requirements/obligation-contracts/oc-006-refresh-authorization-and-call-safety.md). These are design checks, not executed acceptance evidence.

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
