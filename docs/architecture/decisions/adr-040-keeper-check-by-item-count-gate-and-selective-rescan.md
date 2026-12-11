---
type: decision
title: ADR-040 — Keeper Check by Item-Count Gate and Selective Rescan
description: A daily keeper check reads every keeper's item count in one playlists.list call and reads page by page only the keepers whose count changed, that have not been fully read for 7 days, or that were never read; each eligible video is marked once; calls use their own quota operation types and a hard daily keeper limit at admission.
tags: [architecture, decision, yuhaul, keeper-playlists, retention, quota, youtube-api]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** proposed 2026-12-11. The owner accepted the daily check with a weekly full read as the default on 2026-12-11. Revised the same day after critic review of `a28adab` (verdict sound with changes): fit check before a full read, own keeper loop, application-context checks, policy coverage, and a counting re-check in the mark statement. Not implemented. Part of [ARD-012](../design/ard-012-channel-figures-and-keeper-keep-signal.md); exact contract in [ARS-022](../spec/ars-022-channel-figures-and-keeper-playlists.md) §3–§4.

## Decision

YuHaul checks keeper playlists **once a day, and when the owner asks**. A check first calls `playlists.list` with `part=contentDetails` and the IDs of all counting keepers (up to 50 per call, 1 unit). It then reads, page by page with `playlistItems.list` (`part=contentDetails`, 1 unit per 50 items), only the keepers whose item count changed, that have not been fully read for 7 days or more, or that have never been read completely. Each page commits, in one transaction, a counted mark for every video on the page that YuHaul picked up by a scheduled or manual production run that has ended (whatever its scan outcome; owner decision 2026-12-11), that YuHaul did not itself add (or possibly add) to that playlist, and that has no mark yet. The page is then forgotten. Keeper calls are recorded under two new ledger operation types, `keeper_playlists_list` and `keeper_playlist_items_list`. `Ledger.Acquire` refuses them once the keeper units for the quota day would exceed the owner's keeper limit (default 5 % of the daily limit).

**Main reason.** On a normal day it costs 1 unit and stores nothing but marks. It is the only option found that skips unchanged playlists, which BR-046 AC9 expects, without keeping membership, which AC8 forbids.

**Price.** A same-day swap (one video removed, another added) leaves the count unchanged. The added video is then counted only at the weekly full read, up to 7 days late. A video that was already in a keeper when YuHaul picked it up is also counted only at the next full read. *Kept as of* is the time of the last check, including count-only checks.

**Example (cost).** Three keepers with 1,500 items in total. First check: 1 + 30 = 31 units, all marks `initial_backlog = 1`. A quiet day: 1 unit. The owner adds 2 videos to one keeper of 600 items: 1 + 12 = 13 units. The weekly full read of all three: 31 units. Average about 6 units a day, against a default limit of 500.

## Problem

[BR-046](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) leaves the fetch mechanism, the cadence and the cheap skipping of unchanged playlists and already-counted videos to the architect (AC9). Constraints: count once (AC3–AC4), no membership beyond the check (AC8), titles at most 30 days (AC8), a hard daily limit in its own accounting category (AC9), no call while no keeper counts (AC9), and visible freshness (AC7).

Research inputs (researcher, 2026-12-11, from the public YouTube Data API documentation; not observed against the live API): `activities.list mine=true` no longer reports likes or favorites (since 2026-08-06), reports only upload, subscription and playlistItem activity, and does not document completeness. `playlists.list` returns `contentDetails.itemCount` for up to 50 IDs per unit. `playlistItems.list` has no "added by" field and no "changed since" filter. ETag 304 answers probably still cost quota.

Source facts (read 2026-12-11): `quota.Operation` already names call categories and `Ledger.Acquire` admits under one mutex (`internal/quota/quota.go:195–360`). `youtube.Client.ListPlaylistItems` requests `snippet,contentDetails` (`internal/youtube/client.go:549–562`). The ledger has no purpose column. The insert response's playlist item ID is not stored.

## Decision drivers

1. Correct count-once marks: never count YuHaul's own work, and never count twice.
2. Cheap on unchanged days, and bounded on any day.
3. No stored membership or titles. Statistics held no longer than 30 days unless reconfirmed.
4. Freshness the owner can see, and an *as of* time that never overstates a read.
5. Small change to the existing ledger and client, plus one small keeper loop.

## Options and comparison

| Option | Mechanism | Cost per day (3 keepers, 1,500 items) | Fails on | Result |
|---|---|---|---|---|
| **A. Count gate + selective rescan + weekly full read (chosen)** | Described above. | 1 unit normally; up to 31 | Same-day swaps are seen up to 7 days late. | Meets every driver. |
| B. Full read of every keeper every check | No gate; read all pages daily. | 31 units every day | Not cheap when nothing changed. AC9 expects unchanged playlists to be skipped. | Simpler, but rejected on driver 2. It remains the fallback if the gate proves unreliable (see Confirmation). |
| C. `activities.list` as the signal | Read the owner's playlistItem activities. | Small | Completeness undocumented; activity types reduced in 2026. A missed activity is a missed keep, with no way to notice. | Rejected (driver 1). Not even used as a hint: a hint that can be wrong would still need A to be correct. |
| D. Store a membership snapshot and diff | Keep the last list of IDs per keeper. | Same as B, or less with the gate | Holds membership beyond the check. | Forbidden by AC8. |
| E. Check at the end of each production run | Hook after `CompleteRun`. | 1 unit per run | No checks when the owner runs nothing; couples keeper failures to run completion. | Rejected. The keeper loop covers both cases. |
| F. Conditional requests with ETags | Send `If-None-Match`. | Probably the same as B | 304 answers are documented as probably still charged; the ETag would be another stored YouTube value. | Rejected: no saving shown. |
| G. Resume a cut-short read from a saved page token | Store `nextPageToken` and continue the next day. | Same as A | The token is opaque YouTube data whose validity across a day is undocumented; it needs storage and expiry; a resumed read spans days, so *as of* becomes ambiguous. | Rejected in favor of the fit check (rule 4a), which needs no state. Revisit if keepers routinely exceed the limit the owner is willing to set. |

**Excluding YuHaul's own additions.** Rule 3(b) of BR-046 is per video and playlist: any recorded addition of that video to that playlist excludes it there. `executed_action` and `playlist_send_guard` already record this (succeeded, uncertain, or a held guard). Storing the inserted playlist item ID would identify YuHaul's own *item*, but the requirement asks about the video and playlist, not the item. **Do not start storing it.**

**Accounting category.** New operation types rather than a new purpose column: `operation_type` is already the ledger's category (`quota.Operation`), and the existing quota breakdown shows it without change. A purpose column would need a migration and a value from every writer.

## Rules this decision sets

1. **Preconditions.** No YouTube call unless: the agreement is current and the agreed policy declares the data use `keeper_playlists` ([ADR-041](adr-041-terms-and-privacy-agreement-gate.md)); an account is bound; at least one keeper counts; and no check is in flight. Single flight: a second request waits for the running check and returns its result. Every check runs on the application context and joins the shutdown drain. A manual request only waits for it, so a client or ingress timeout never interrupts a check.
2. **Due rule (keeper loop).** The keeper service has its own one-minute ticker. It is started after the HTTP listener and does not depend on the production scheduler, its `Enabled` flag or startup resume. On each tick it first clears item counts older than 30 days, whatever the other state. Then it starts a check if rule 1 holds and: the oldest `last_completed_at` among counting keepers is NULL or 24 h old or more; no keeper attempt started in the last hour; and the keeper units used in the current quota bucket are below the effective keeper limit.
3. **Gate.** `playlists.list`, `part=contentDetails`, `id` = up to 50 counting keeper IDs per call, ordered by oldest `last_completed_at` first (never-completed first). A keeper missing from the response is `not_accessible` for this check.
4. **Read selection.** Read a keeper in full if `item_count` is NULL, differs from the gate's count, `first_completed_at` is NULL, or `last_full_scan_at` is NULL or 7 days old or more. Otherwise the keeper completes with the gate alone.
4a. **Fit check.** A selected full read needs `max(1, ⌈itemCount/50⌉)` units. If that plus one gate unit exceeds the whole daily keeper limit, the keeper is `limit_too_low`: nothing is spent, and the check moves on. If it exceeds what is left today, the keeper is skipped as `quota_limit_reached` and the check moves on. A read is therefore never started unless it can finish today, so one large keeper cannot spend the limit every day without completing, nor starve the others. `GET /api/keepers` shows the units each keeper needs.
5. **Marking.** Per page, one transaction runs the mark statement of [ARS-022 §3.4](../spec/ars-022-channel-figures-and-keeper-playlists.md#34-mark-statement). `initial_backlog` is 1 when the keeper's `first_completed_at` was NULL when its read started. The statement re-checks, in the same transaction, that the keeper is still designated and still counts.
6. **Completion.** After a keeper's last page (or a gate-only completion), one transaction sets `last_completed_at`, `first_completed_at` if NULL, `last_full_scan_at` (full read only), `item_count` and `item_count_fetched_at`.
7. **Stopping.** A refusal by the keeper limit ends the check with `quota_limit_reached`. A refusal by the daily budget or a YouTube quota error ends it with `quota_exhausted`. Shutdown ends it with `interrupted`. A provider or transport failure on one keeper marks that keeper `failed` and moves on to the next. Finished pages stay committed.
8. **Statistic lifetime.** `item_count` older than 30 days is cleared at each keeper-loop tick and at check start, so the stored statistic never needs §III.E.4.b reconfirmation.
9. **Keeper limit.** Effective keeper units per quota day = the owner's setting if present, else ⌊5 % × daily limit⌋ when the daily limit is positive, else 500. Capped at the daily limit when that is positive. `0` disables keep checking.
10. **Logging.** As [ADR-039](adr-039-saved-playlist-list-with-explicit-refresh.md) rule 8: quota refusals at most one INFO line per check; provider failures WARN; local faults ERROR. Never log a keeper's video IDs.

## Consequences

- **Positive.** Quiet days cost 1 unit. Marks are idempotent, so retries and crashes are safe. No membership and no titles are stored. Keeper calls are visible as their own rows in the quota breakdown.
- **Negative.** Freshness lags for same-day swaps and for videos picked up after they were already in a keeper (at most 7 days). Two new operation types must be handled wherever operation types are listed (quota view, ARS-012 charging, which already prices unknown types at 1).
- **Neutral.** One new client method (or a parts parameter) so that keeper reads request `contentDetails` only. A small keeper loop with its own ticker, started after the listener and drained at shutdown; the production scheduler is unchanged.
- **Compatibility.** No ledger migration. Older images do not know the new operation types; they only read them for the quota view, where unknown types are shown as they are.

## Confirmation

- **Before relying on the gate (coder, first integration against real YouTube or the recorded fake):** a `playlists.list` call with `id=<private keeper>` and `part=contentDetails` returns the playlist and an `itemCount` that changes after an add. If private playlists are omitted, or the count does not change, switch to option B for the affected keepers (rule 4 becomes "always read"). Record the observation in ARS-022's implementation record.
- **Tests:** ARS-022 §9 items K1–K23 (marking, exclusion, idempotence, gate skip, weekly read, limits, failures, statistic expiry).
- **Revisit when:** the owner finds the 7-day swap lag too slow (shorten the forced read); keepers exceed 50 (more gate calls; still fine); YouTube adds a reliable "changed since" filter or a per-item "added by" field; or the compliance answer to BR-046 AC10 changes what may be stored.

## Satisfies

- [BR-046 — Keeper Playlists as the Keep Signal](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC3–AC9: mechanism, cadence, cheap skips, own category, limit.
- [BR-018 — API Consumption Accounting](../../requirements/requirements/br-018-api-consumption-accounting-and-visibility.md) AC1: every keeper call is a ledger row.
- [BR-022 — User Retention and Value Signals](../../requirements/requirements/br-022-user-retention-and-value-signals.md) AC8: YuHaul's own additions are never counted.

## Derived from

- [ARD-012 — Channel Figures and the Keeper-Playlist Keep Signal](../design/ard-012-channel-figures-and-keeper-keep-signal.md)
- [BR-046 — Keeper Playlists as the Keep Signal](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md)
- Researcher findings, 2026-12-11 (relayed; summarized in Problem).

## Depends on

- [ADR-033 — Atomic Quota Admission and Single-Attempt Transport](adr-033-atomic-quota-admission-and-single-attempt-transport.md)
- [ADR-032 — Read Adapter Owns Actual-Call Accounting](adr-032-read-adapter-owns-actual-call-accounting.md)
- [ADR-041 — Terms and Privacy Agreement Gate](adr-041-terms-and-privacy-agreement-gate.md)
