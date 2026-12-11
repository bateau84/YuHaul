---
type: decision
title: "ADR-047 — Quota Insights: Day Selection, Ledger Aggregation and the Next-Haul Fit Estimate"
description: The Insights · Quota page is served by one extended GET /api/analytics/quota that aggregates the quota ledger for a selected quota day in a few indexed queries (no new table or index); hours are quota-day hours sent as UTC instants and shown in the browser's zone; the next haul is the scheduler's next_run_at; the fit estimate is the median and range of the last 7 production hauls the design counts, leaving out hauls cut short by quota; past days are compared with today's limit.
tags: [architecture, decision, quota, insights, analytics, api, ledger, schedule, estimate]
timestamp: 2026-12-11T18:30:00Z
---

**Status:** accepted technical decision, 2026-12-11; implemented. The exact contract, queries and tests are in [ARS-026](../spec/ars-026-quota-insights-api.md), and §8 there lists where the implementation reads outside the read transaction and other notes. The human-facing design is the Insights · Quota section of the [Depot Board redesign](../../design/design-spec/depot-board-redesign.md); this decision covers only what the server computes and promises. `budget` and `breakdown` use the field names `budget.daily_limit`, `consumed_today`, `remaining`, `reset_at` and `breakdown[].operation_type`, `units_consumed`, `call_count`.

## Decision

1. **One endpoint, extended.** `GET /api/analytics/quota` gains an optional `date` (a quota day from the last 14) and four new top-level parts: `day` (everything about the selected quota day), `days` (the 14-day picker), `forecast` (the next-haul fit, today only) and nothing else. `budget` and `breakdown` keep their meaning: always today. The server does the grouping; the web only formats.
2. **Aggregation from the ledger as it is.** No new table, column or index. The selected day is read with one grouped query on the existing `idx_quota_ledger_date`, plus one small query for rows outside any haul; the picker with one grouped query over 14 dates; the estimate from at most 20 recent hauls through `idx_quota_ledger_run_id`. Every query is bounded by the rows of named dates or named runs.
3. **Hours are quota-day hours, sent as UTC instants, shown in the browser's zone.** The quota day runs from one reset to the next in the reset schedule's zone (midnight Pacific by default, ARS-012 §3). The server splits that interval into consecutive one-hour buckets starting at the day's start (23, 24 or 25 of them across daylight-saving changes) and sends each bucket's start as a UTC instant. The browser labels them in its own zone. With the default Pacific reset, bucket boundaries fall on whole hours in every whole-hour zone, so an Oslo browser sees 09:00, 10:00, …
4. **The next haul is the scheduler's next start.** It is `schedule_status.next_run_at` from `Scheduler.Status` ([ARS-025](../spec/ars-025-schedule-zone-settings-and-next-run-api.md) §2), the same value Settings and the Board show, and only when `state` is `on`. A manual press is never predicted.
5. **The fit estimate** is the median, minimum and maximum unit cost of the last 7 counted production hauls. The design spec (`depot-board-redesign.md`, "The fit states") counts scheduled or manual hauls that ended as completed, failed or stopped, not discarded. On top of that, hauls cut short by quota **can** be detected from stored facts, and they **are** left out (see "Item 3" below). Hauls the user stopped (`status = 'stopped'`) are left out too (decided 2026-12-11 at the designer's suggestion, `9f20df8`). A haul's cost is the sum of its ledger units, the same value as `run.quota_cost` (`state.Machine` stores `Ledger.ConsumedByRun`). With fewer than 3 counted hauls there is no estimate.
6. **Fit states** are computed by the server, using the design spec's thresholds: `scheduling_off`; `after_reset` (the next haul is at or after the reset and the full limit covers the largest cost); `no_estimate`; `fits` (left ≥ max); `tight` (min ≤ left < max); `not_enough` (left < min). When the next haul is after the reset but the full limit is below the largest cost, the state is `tight` or `not_enough` compared with the limit, flagged as after the reset. For a past day the forecast is absent, and the page shows that day's facts instead, which is the seventh state in the design.
7. **Rows with no recorded outcome** (batched discovery rows written by `RecordCalls`) are their own outcome group, `not_recorded`, shown as "result not recorded". They are never counted as successes or as failures.
8. **Past days use today's limit.** Daily limits are not stored historically. Each response states the limit it compares with and that it is the current one; the page must say so for past days.
9. **Keeper checks** are identified by ADR-040's operation types (`keeper_playlists_list`, `keeper_playlist_items_list`), which arrive with WP4. That is the "purpose marker" keeper checks need; it is not built here. Until WP4 the keeper activity has no rows and the API reports nothing for it.

**Example.** Today is quota day 11 Dec (09:00 11 Dec to 09:00 12 Dec in Oslo). At 15:40 the browser asks for `GET /api/analytics/quota`. The server reads 11 Dec's ledger rows once, grouped by run, operation, outcome, HTTP status and hour. It answers: 792 units in 157 calls; haul 112 (manual, 10:12–10:15, 471 units, 5 failed calls costing 54 units), haul 113 (scheduled, 319 units), and one playlist refresh at 09:42 (2 units); 24 hourly buckets starting at 08:00Z; and the 14-day list. The scheduler's next start is 18:00 Oslo. The last 7 counted hauls cost 288 to 905 units with a median of 400, and 9,208 units remain, so `forecast.state` is `fits`.

## Problem

The owner approved a richer Insights · Quota page (designer's draft, `quota.py`): Yu's bubble, a 14-day quota-day picker, fuel tiles with a bar split by activity, "Will the next haul fit?" with 7 states, an hour-by-hour chart split by activity with "now" and the next haul marked, "Who spent it" per haul and per playlist refresh, "Where it went" by activity then call type with units per call, and "Calls that didn't succeed" grouped by outcome. Today the endpoint returns only today's budget and a per-operation total.

Facts read on `origin/main` at `96d8dbd`:

- `quota_ledger` (migrations 001, 023): `date` (the quota day's label, ISO date in the reset zone), `operation_type`, `units_consumed`, `call_count`, `run_id` (nullable), `recorded_at`, `outcome_category` (`success`, `quota`, `transient`, `auth`, `permanent`, or NULL), `http_status`. Indexes `idx_quota_ledger_date(date)` and `idx_quota_ledger_run_id(run_id)`. Rows are kept forever (BR-023 retention preference).
- Every current writer stores `recorded_at` as an explicit UTC `time.Time` (`internal/quota/quota.go` lines 497, 563–565, 599–601; `l.now().UTC()`), which the modernc driver writes with `Time.String()` (`modernc.org/sqlite@v1.58.0/conn.go:236–244`), for example `2026-12-11 15:40:01.123456789 +0000 UTC`. The column default writes `2026-12-11T15:40:01Z`. Both start with the UTC second in `YYYY-MM-DD?HH:MM:SS` form.
- Each row costs at least 1 unit: `RecordCalls` skips `callCount <= 0`, every operation costs at least 1 (`UnitCost` prices unknown operations at 1), and a quota refusal costs 1 (`attemptUnits`). So a day has no more rows than units.
- Discovery records batched rows without an outcome (`internal/discovery/engine.go:187`, `RecordCalls`); guarded calls record one row per attempt with an outcome (`auth/service.go:438` → `Hold.Finalize`).
- `playlists_list` is called only by the Settings playlist refresh (`cmd/server/main.go:692`), outside any run.
- The quota day comes from the stored reset schedule or midnight `America/Los_Angeles` (`bucketDateFor`); `reset_at` may come from a provider-reported `reset_next_at` (`nextReset`).

## Satisfies

| Requirement | How |
|---|---|
| [BR-018](../../requirements/requirements/br-018-api-consumption-accounting-and-visibility.md) AC2, AC3 | `budget` and `day.operations`/`day.activities` for the current day. |
| BR-018 AC4 | `days` (14 quota days) and `date` selection. |
| BR-018 AC7, AC8 | `day.spenders` (per haul, by activity) and the per-haul costs used by the estimate. |
| [BR-019](../../requirements/requirements/br-019-quota-aware-processing.md) (quota awareness) | `forecast` tells the owner before a scheduled haul whether it is likely to run short. It changes no processing. |
| The accepted Insights · Quota design ([Depot Board redesign](../../design/design-spec/depot-board-redesign.md), Insights · Quota section, `5e13daa`) | Every panel's data, the fit states' thresholds and counted hauls. Copy, labels, friendly names and rounding stay with the designer. |

## Decision drivers

1. Every number on the page comes from the ledger's own rows, with no second store to keep in step.
2. Bounded work per request, proportional to the rows of the named days and hauls, on the existing indexes.
3. Correct day and hour boundaries across daylight-saving changes and in any browser zone.
4. The estimate must not say "fits" because it learned from hauls that ran out of quota.
5. No invented facts: unrecorded outcomes, past limits and keeper reads are shown as unknown or absent, not guessed.

## Options and comparison

### API shape

| Option | Why it wins or loses |
|---|---|
| **Extend `GET /api/analytics/quota` with `date` and new parts (chosen)** | One request per day selection; `budget`/`breakdown` stay compatible; all panels agree because they come from one read. |
| Several endpoints (days, day detail, forecast) | More round trips and a chance of panels disagreeing mid-haul. No benefit at this size. |
| Raw rows to the browser | Moves grouping rules (activities, outside-haul grouping, hours) into the web, where two implementers would differ; also unbounded payload. |

### Storage and indexing

| Option | Why it wins or loses |
|---|---|
| **Existing indexes, grouped queries (chosen)** | Rows of one date are contiguous by insertion order, so `idx_quota_ledger_date` lookups are cheap; per-request rows are bounded by the units used on 15 dates and by ≤ 20 hauls. |
| Covering index on `(date, …all columns)` | Avoids table lookups but roughly doubles the ledger's size, which grows forever. Not needed until measured. Revisit trigger below. |
| A daily/hourly summary table maintained on write | Second source of truth on the hot write path; must be backfilled and kept consistent. Rejected. |

### Hour buckets

| Option | Why it wins or loses |
|---|---|
| **Quota-day hours from the day's start, UTC instants, browser zone labels (chosen)** | Matches the quota day exactly (23/24/25 buckets), needs no zone data in the browser beyond its own, and labels read as the owner's local hours. |
| Browser-local clock hours | Splits the quota day at a different point than the reset for any zone with a non-whole-hour offset from the reset zone; the server cannot group without knowing the browser zone. |
| Pacific clock hours shown as Pacific | Correct but unreadable for the owner, who thinks in local time. |

### What counts toward the estimate (item 3)

| Option | Why it wins or loses |
|---|---|
| **The design's counted hauls, minus hauls cut short by quota (chosen)** | A haul cut short by quota spent only what was left, which biases the median low exactly when quota is tight and turns a real "won't fit" into "fits". Leaving them out removes that bias without changing the design's set otherwise. |
| The design's counted hauls as they are | Simple, but the bias above. |
| Only `completed` hauls | Removes more bias (failed and stopped hauls also stopped early), but narrows the design's accepted set (completed, failed or stopped). Not chosen; see Consequences for the residual bias. |
| Include cut-short hauls with a correction | No stored fact says how much more they would have needed. Rejected. |

## Answers to the owner's questions

### Item 2: which haul is "the next haul"

The next scheduled start, `next_run_at` from `Scheduler.Status(ctx, now)` when `state = on`. It is a time when a start is due (ARS-025 §2: "when a start is due, not that it will start"); the scheduler may skip it if a production haul is active then. A haul running now is not "the next haul". When `state` is anything other than `on`, there is no next haul and the forecast state is `scheduling_off`, with the estimate still given so the page can say what a haul started by hand has needed.

### Item 3: hauls cut short by quota (detection and exclusion)

**They can be detected.** Three stored facts cover every way quota cuts a haul short:

1. A provider quota refusal row: `quota_ledger.run_id = R AND outcome_category = 'quota'` (ARS-012 §1; the run's dispatch stop is derived from exactly this row, `quota.Ledger.runStopped`).
2. A video deferred for quota: `run_video_outcome.run_id = R AND final_outcome = 'deferred' AND deferred_reason = 'quota_exhausted'`. It is written for both a local budget refusal and a provider refusal, for sends (`internal/pipeline/pipeline.go:1139–1145`) and for detail reads (`internal/pipeline/discovery_handoff.go:266–267`).
3. Discovery cut short: `run.discovery_scan_outcome = 'cut_short'`, written by the pre-scan quota stop (`internal/discovery/engine.go:352–369`, local or provider refusal) and the in-loop quota stop. It is also written by the transient-outage stop (ARS-024 §4), so it is not quota-specific, but such a haul also understated its cost.

A haul that ran out of local budget before it found any video leaves only fact 3, which is why fact 3 is included.

**They are excluded.** Fact 3 cannot be split by cause, so a haul whose discovery was cut short for a transient outage is left out too; it understated its cost in the same way. The counted set is otherwise the design spec's: scheduled or manual production hauls that ended `completed`, `failed` or `stopped`, not discarded. Three technical readings of that set:

- **Discarded** means `status = 'failed'` with an `interrupt_reason` diagnostic whose operation is `discard_run` (ARS-014 §4). A legacy run ended by the user (`end_legacy_run`, ARS-016) is also left out: it was ended from outside, so its cost says nothing about a haul's needs.
- **Stopped by the user** (`status = 'stopped'`, BR-035 AC5) is left out explicitly. The discard and legacy-end rule above does not cover it: those runs end `failed` with a `discard_run` or `end_legacy_run` reason, while a Stop has its own status. A stopped haul ended when the user chose, not when its work was done, so like a cut-short haul it can understate what a haul needs. It stays a candidate, so it is reported in `left_out`. *(Added 2026-12-11 at the designer's suggestion.)*
- **Queue retries** (`initiated_by = 'queue_retry'`, stored as `run_type = 'manual'`) are left out: each is a retry of one video, not a haul the schedule would run. *To confirm with the designer (non-blocking).*
- **A cost of 0** (runs from before per-run attribution, or that failed before any call) is left out, since it would set `min` to 0.

`interrupted` runs have not ended and are not counted. The response reports how many examined hauls were left out, so the page can say so. Price: when many recent hauls were cut short the estimate draws on older hauls, or falls to `no_estimate`.

### Item 4: does "videos that don't fit wait in the holding bay until the reset" hold?

**Partly. Correct it.** What the pipeline actually does when quota runs out mid-haul:

- **Videos already found** whose details cannot be read, or that cannot be delivered, are deferred with reason `quota_exhausted` (references above). That is the holding bay: the user guide defines "Holding bay (deferred)" as videos waiting for a later haul, usually because quota ran out (`docs/user-docs/user-guide.md` line 30). The haul itself still completes (ARS-012 summary and §4).
- **Videos not yet found** are **not** in the holding bay. Discovery stops (`cut_short`), and a channel's scan point moves only when its last page commits (ARS-024 §5.2), so the channels and pages it did not reach are scanned again by a later haul.
- **Nothing happens at the reset itself.** Deferred items are eligible for the next new production haul at once (BR-035 AC13–AC14). A haul before the reset is refused by the local budget or, if YuHaul's count still shows headroom, sends one request that YouTube refuses and then stops (ARS-012 "Limits"). So the waiting videos are picked up by the first haul that has quota, normally the first haul after the reset, scheduled or started by hand.

Accurate copy says, in the designer's words: videos it finds but can't check or deliver wait in the holding bay, and the first haul after the reset picks them up; channels it doesn't reach are scanned by that haul. The designer owns the wording; this is the fact it must not contradict.

### Items 5, 6, 7

- **5:** `outcome_category IS NULL` → group `not_recorded` ("result not recorded"). Per-haul "didn't succeed" counts only `quota`, `transient`, `auth` and `permanent`; `not_recorded` is reported beside it so the page never says "none" when outcomes are simply unknown.
- **6:** `day.limit` is today's `daily_limit` with `limit_basis: "current"` for every day; the page must say that past days are compared with today's limit. Past days' start and end times are also computed with the current reset schedule; that is the same caveat.
- **7:** Keeper checks use ADR-040's operation types (WP4, ARS-022). The activity map in ARS-026 already names them so no API change is needed when WP4 ships; nothing else is built now. **Open WP4 item:** the keeper daily limit ("own limit 500 a day" in the draft) is a WP4 setting and is not in this API.

## Consequences

- **Positive.** One read per page view; panels always agree. No migration. The estimate is conservative where it matters.
- **Negative.** The page is only as good as the ledger: batched discovery rows have no outcome; legacy rows (before migration 023) have none either; past limits and past reset schedules are unknown. The response says so rather than guessing.
- **Negative.** Grouping playlist refreshes uses a time-gap rule (ARS-026 §4.4): two refresh presses less than 2 minutes apart show as one refresh. A refresh has no stored identity; adding one is a ledger change not justified for this page.
- **Residual bias.** Failed hauls stay counted, as the design says, although they also stopped early; a run of them pulls `min` and the median down. (Stopped hauls were left out on 2026-12-11.) **Revisit** with the designer if the owner sees `fits` for a haul that ran out.
- **Neutral.** The estimate ignores what a haul running right now will still spend, and assumes the next haul resembles recent ones. It says "should fit", never "will fit".
- **Revisit** the indexing only if production shows a need: the slow-read WARN of ARS-026 §6 recurring on a host that is not overloaded, or a production-shaped measurement above its 300 ms CPU target. Add the covering index then, not before. *(2026-12-11, PR #44 review finding 9: the timing target was redefined as CPU time on a production-shaped ledger, with a scale check on the worst-case synthetic one. Wall time on a shared host measured load, not the endpoint.)* **Revisit** the estimate rule if the owner reports a `fits` that ran out, using the response's `estimate` fields from that day.

## Confirmation

Ready for implementation: the API shape, aggregation rules, hour buckets, next-haul source, estimate rule, fit states and caveats are settled here and specified exactly in ARS-026, including its conformance tests (§7). Implemented conformance needs those tests to pass, the query-plan check to show index searches, and the timing figure measured on a synthetic production-size ledger. **Open for the designer (non-blocking):** the item-4 correction of the holding-bay sentence the design marks *(pending)*; confirming that queue retries are not counted as hauls; and the design's estimate rules, also marked *(pending)*, can now point here. The design spec was pushed (`5e13daa`) while this decision was written; this decision follows its thresholds, its counted set and its after-reset rule. Owner of implementation: the coder; review before merge.

## Derived from

- [BR-018 — API Consumption Accounting and Visibility](../../requirements/requirements/br-018-api-consumption-accounting-and-visibility.md)
- [ARS-012 — Run Quota Stop, Refused-Call Charging, Pacific Reset and Pre-Scan Quota Outcome](../spec/ars-012-provider-quota-stop-pacific-reset.md)
- [ARS-025 — Schedule Zone, Save Mark, Cron Slot Resolution and the Next-Run API](../spec/ars-025-schedule-zone-settings-and-next-run-api.md)
- [ARS-024 — Incremental Discovery Admission and Transient Read Recovery](../spec/ars-024-incremental-discovery-admission-and-transient-read-recovery.md)
- [ADR-040 — Keeper Check by Item-Count Gate and Selective Rescan](adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md)
