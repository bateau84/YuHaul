---
type: specification
title: ARS-026 — Quota Insights API (Day Selection, Spenders, Hours, Outcomes, 14-Day History and Next-Haul Fit)
description: Exact contract for the extended GET /api/analytics/quota of ADR-047. Request parameter date; response parts budget and breakdown (today, unchanged), day, days and forecast; the activity map, outcome groups, outside-haul grouping, hour buckets, estimate rule and fit states; the bounded ledger queries, the plan and timing checks, and the conformance tests.
tags: [architecture, specification, quota, insights, analytics, api, ledger, schedule, estimate]
timestamp: 2026-12-11T18:30:00Z
---

**Status:** accepted specification, 2026-12-11; implemented. Realizes [ADR-047](../decisions/adr-047-quota-insights-day-history-and-fit-estimate.md). `budget` and `breakdown` below use the field names the web reads and are otherwise unchanged. §8 records where the implementation lives and how it differs in detail.

## 1. What the two sides agree on

The web asks for one quota day; the server answers with everything the Insights · Quota page shows for that day, already grouped. The web formats numbers, times (in the browser's zone) and copy; it never regroups ledger data or prices calls.

**Example (today).** `GET /api/analytics/quota` at 2026-12-11T14:40:00Z (15:40 in Oslo):

```json
{
  "budget": {"daily_limit": 10000, "consumed_today": 792, "remaining": 9208, "reset_at": "2026-12-12T08:00:00Z"},
  "breakdown": [{"operation_type": "playlist_items_insert", "units_consumed": 650, "call_count": 13}, "…"],
  "day": {
    "date": "2026-12-11", "is_today": true,
    "starts_at": "2026-12-11T08:00:00Z", "ends_at": "2026-12-12T08:00:00Z", "reset_zone": "America/Los_Angeles",
    "limit": 10000, "limit_basis": "current",
    "units": 792, "calls": 157, "unplaced_units": 0,
    "first_quota_refusal": null,
    "activities": [
      {"activity": "discovery", "units": 140, "calls": 140},
      {"activity": "delivery", "units": 650, "calls": 13},
      {"activity": "playlist_list", "units": 2, "calls": 2},
      {"activity": "other", "units": 0, "calls": 0}
    ],
    "operations": [
      {"operation_type": "playlist_items_insert", "activity": "delivery", "unit_cost": 50, "units": 650, "calls": 13,
       "first_at": "2026-12-11T09:13:02Z", "last_at": "2026-12-11T11:02:40Z"}, "…"
    ],
    "spenders": [
      {"kind": "outside_haul", "activity": "playlist_list", "first_at": "2026-12-11T08:42:10Z", "last_at": "2026-12-11T08:42:11Z",
       "units": 2, "calls": 2, "failed": {"units": 0, "calls": 0}, "not_recorded": {"units": 0, "calls": 0},
       "activities": [{"activity": "playlist_list", "units": 2}]},
      {"kind": "haul", "run_id": 112, "run_type": "manual", "initiated_by": "run_now", "run_status": "completed",
       "first_at": "2026-12-11T09:12:05Z", "last_at": "2026-12-11T09:15:40Z", "units": 471, "calls": 81,
       "failed": {"units": 54, "calls": 5}, "not_recorded": {"units": 68, "calls": 68},
       "activities": [{"activity": "discovery", "units": 71}, {"activity": "delivery", "units": 400}]}, "…"
    ],
    "outcomes": [
      {"outcome": "transient", "units": 53, "calls": 4, "first_at": "…", "last_at": "…",
       "operations": [{"operation_type": "playlist_items_list", "http_status": 503, "units": 3, "calls": 3},
                      {"operation_type": "playlist_items_insert", "http_status": 500, "units": 50, "calls": 1}]}, "…"
    ],
    "hours": [{"starts_at": "2026-12-11T08:00:00Z", "activities": [{"activity": "playlist_list", "units": 2, "calls": 2}],
               "operations": [{"operation_type": "playlists_list", "units": 2, "calls": 2}]}, "… 24 entries …"]
  },
  "days": [{"date": "2026-11-28", "starts_at": "2026-11-28T08:00:00Z", "units": 612, "calls": 590, "quota_refusals": 0, "first_quota_refusal_at": null}, "… 14 entries, oldest first …"],
  "forecast": {
    "state": "fits", "schedule_state": "on", "next_haul_at": "2026-12-11T18:00:00+01:00",
    "next_haul_after_reset": false, "compared_with": "remaining",
    "remaining": 9208, "reset_at": "2026-12-12T08:00:00Z",
    "estimate": {"median": 400, "min": 288, "max": 905, "hauls": 7, "left_out": 1}
  }
}
```

**Example (past day).** `GET /api/analytics/quota?date=2026-12-08` returns the same `budget`, `breakdown` and `days`, a `day` for 8 Dec with `is_today: false` and `first_quota_refusal: {"at": "2026-12-08T14:12:31Z", "run_id": 105}`, and `"forecast": null`. **Failure:** `?date=2026-11-01` (older than 14 days) → `400 {"error": "invalid_date"}`.

Examples are illustrative; the rules below are normative.

## 2. Constraints

- **Read-only.** The endpoint never writes and never calls YouTube.
- **One consistent read.** All ledger and run queries for one response run inside one read transaction (`BEGIN` deferred on one `*sql.Conn`, or `db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})`), so every part reflects the same snapshot.
- **Bounded rows** (§6): only rows whose `date` is one of the 14 listed days, plus rows of at most 20 named runs.
- **Times** are RFC 3339 UTC with `Z`, seconds precision, except `forecast.next_haul_at`, which is passed through unchanged from `schedule_status.next_run_at` (zone offset kept, ARS-025 §2).
- **Behind the same access as today's analytics routes.** When the agreement gate of [ARS-023](ars-023-terms-and-privacy-agreement.md) applies to analytics, it applies here unchanged.
- **No identifiers beyond run IDs and operation names.** No video, channel or playlist identifiers or titles appear in the response.

## 3. Request

`GET /api/analytics/quota[?date=YYYY-MM-DD]`

- `today` is the current quota day label (`quota.Ledger.Budget(ctx).Date`, computed once per request at the request's `now`).
- `date` absent → `today`.
- `date` must match `^\d{4}-\d{2}-\d{2}$`, be a valid calendar date, and lie in `[today − 13 days, today]` (calendar-date arithmetic on the labels). Otherwise `400 {"error": "invalid_date"}` and nothing else.
- Unknown query parameters are ignored.

## 4. Response

### 4.1 `budget`, `breakdown`

Unchanged from `fix/quota-api-shape`: always the current quota day, whatever `date` says. `budget.reset_at` is `BudgetSnapshot.NextReset` (it honours a provider-reported `reset_next_at`).

### 4.2 Shared vocabulary

**Activity** of a row, from `operation_type` only:

| `activity` | `operation_type` values |
|---|---|
| `discovery` | `subscriptions_list`, `channels_list`, `playlist_items_list`, `videos_list`, `search_list` |
| `delivery` | `playlist_items_insert` |
| `playlist_list` | `playlists_list` |
| `keeper` | `keeper_playlists_list`, `keeper_playlist_items_list` (ADR-040; no rows exist before WP4) |
| `other` | any other value |

`day.activities` always lists `discovery`, `delivery`, `playlist_list` and `other`, in that order, with zeros where nothing was spent. `keeper` is listed only when the day has keeper rows (so the page needs no change when WP4 ships, and shows nothing for it before).

**Outcome group** of a row: `outcome_category` when not NULL (`success`, `quota`, `transient`, `auth`, `permanent`), else `not_recorded`. **Failed** means `quota`, `transient`, `auth` or `permanent`.

**`unit_cost`** is `quota.Operation(operation_type).UnitCost()`, the documented price. It can differ from `units / calls` because a quota refusal is charged 1 unit (ARS-012 §2).

**Row time.** `ts = replace(substr(recorded_at, 1, 19), 'T', ' ')`, the UTC second; `unixepoch(ts)` its Unix time. A row whose `unixepoch(ts)` is NULL is *unplaced*: it counts in every total but in no `first_at`/`last_at`, hour or outside-haul group, and its units are added to `day.unplaced_units` (0 for every current writer; see test Q12).

### 4.3 `day`

| Field | Type | Rule |
|---|---|---|
| `date` | string | The selected quota day label. |
| `is_today` | boolean | `date == today`. |
| `starts_at`, `ends_at` | string | The quota day's interval under the **current** effective reset schedule (stored schedule, else midnight `America/Los_Angeles`): `starts_at` = `date` at the schedule's time of day in its zone; `ends_at` = the next day's start. 23, 24 or 25 hours long. A provider-reported `reset_next_at` does not move these. |
| `reset_zone` | string | The schedule zone used. |
| `limit` | integer | Today's `daily_limit` (`quota.Ledger.DailyLimit`). `≤ 0` means unlimited, as in `CanAfford`. |
| `limit_basis` | string | Always `"current"`: past limits are not stored, so every day is compared with today's limit. |
| `units`, `calls` | integers | `SUM(units_consumed)`, `SUM(call_count)` over the day's rows. |
| `unplaced_units` | integer | See §4.2. |
| `first_quota_refusal` | object or `null` | The earliest placed row with `outcome_category = 'quota'`: `{"at": its ts, "run_id": integer or null}`. Ties on `ts`: the lowest `id`. |
| `activities` | array | §4.2, totals per activity. |
| `operations` | array | One entry per `operation_type` present, ordered by `units` descending then `operation_type`: `operation_type`, `activity`, `unit_cost`, `units`, `calls`, `first_at`, `last_at` (null when all its rows are unplaced). |
| `spenders` | array | §4.4, ordered by `first_at` ascending (entries with null `first_at` last, then by `run_id`). |
| `outcomes` | array | One entry per outcome group present, in the order `success`, `transient`, `permanent`, `quota`, `auth`, `not_recorded`: `outcome`, `units`, `calls`, `first_at`, `last_at`, and `operations` (per `operation_type` × `http_status`, `http_status` null when not stored; ordered by `units` desc, `operation_type`, `http_status` nulls first). |
| `hours` | array | §4.5. |

### 4.4 Spenders

- **`kind: "haul"`**: one entry per `run_id` with rows on that day. Fields: `run_id`, `run_type`, `initiated_by` (null for legacy runs), `run_status` (from `run`), `first_at`, `last_at`, `units`, `calls`, `failed {units, calls}`, `not_recorded {units, calls}`, `activities` (per activity with units > 0, in the §4.2 order). A run row that no longer exists (`run_id` set NULL by `ON DELETE SET NULL` is the only deletion path; a dangling ID is not expected) is reported with `run_type`, `initiated_by` and `run_status` null.
- **`kind: "outside_haul"`**: rows with `run_id IS NULL`, grouped into sessions. Take the day's placed outside-haul rows ordered by `ts`, then `id`. A row starts a new session unless it has the same `activity` as the current session and its `ts` is at most **120 seconds** after the session's latest `ts`. Each session has `activity` plus the same totals and `activities` as a haul (no run fields). Unplaced outside-haul rows form one extra session per activity with null times. A playlist refresh (paginated `playlists_list` calls a fraction of a second apart) is therefore one session; two presses within 2 minutes merge (ADR-047 Consequences).
- `failed` and `not_recorded` are reported separately so "nothing failed" is only claimed when `failed.calls = 0` **and** `not_recorded.calls = 0`.

### 4.5 Hours

`hours` has one entry per hour bucket `k = 0, 1, …` with `starts_at = day.starts_at + k h`, while `starts_at < day.ends_at`, including empty buckets (so 23, 24 or 25 entries). A placed row belongs to bucket `floor((unixepoch(ts) − unix(day.starts_at)) / 3600)`. A placed row outside `[starts_at, ends_at)` (possible only after a reset-schedule change) is counted in `unplaced_units` and in no bucket. Each entry: `starts_at`, `activities` (only activities with units > 0 in that bucket, in §4.2 order, each with `units` and `calls`) and `operations` (per `operation_type` with units > 0, ordered by `units` descending then name, each with `units` and `calls`). The web labels buckets in the browser's zone and draws "now" and `forecast.next_haul_at` itself.

### 4.6 `days`

Exactly 14 entries, `today − 13` to `today`, oldest first, including days with no rows: `date`, `starts_at` (as §4.3, current schedule), `units`, `calls`, `quota_refusals` (count of rows with `outcome_category = 'quota'`), `first_quota_refusal_at` (earliest placed such `ts`, or null). Whether a day is shown as "used up" is the page's rule over these facts and `day.limit` (with the §4.3 caveat); the server does not decide it.

### 4.7 `forecast`

`null` unless `day.is_today`. Otherwise:

| Field | Type | Rule |
|---|---|---|
| `schedule_state` | string | `Scheduler.Status(ctx, now).State` (ARS-025 §2). A web build must treat an unknown value as "not on". |
| `next_haul_at` | string or null | `Status.NextRunAt`, non-null exactly when `schedule_state = "on"`. |
| `remaining` | integer | `budget.remaining`. |
| `reset_at` | string | `budget.reset_at`. |
| `estimate` | object or null | §4.8. Present (when computable) in every state, so the page can quote it when scheduling is off. |
| `next_haul_after_reset` | boolean | `schedule_state = "on"` and `next_haul_at ≥ reset_at`, compared as instants. |
| `compared_with` | string or null | `"remaining"`, `"limit"` (when `next_haul_after_reset`), or null when no comparison was made. |
| `state` | string | First match (thresholds from the design spec's fit-state table): (1) `scheduling_off` if `schedule_state ≠ "on"`. (2) If `next_haul_after_reset`: `after_reset` when `estimate` is null, `day.limit ≤ 0` or `day.limit ≥ estimate.max`; otherwise `tight` when `day.limit ≥ estimate.min`, else `not_enough` (`compared_with = "limit"`). (3) `no_estimate` if `estimate` is null. (4) `fits` if `day.limit ≤ 0` or `remaining ≥ estimate.max`; `tight` if `remaining ≥ estimate.min`; else `not_enough` (`compared_with = "remaining"`). |

### 4.8 Estimate

1. **Candidates:** the 20 most recent ended production hauls by `run.id` descending: `run_type IN ('scheduled','manual')`, `COALESCE(initiated_by, '') <> 'queue_retry'`, `status IN ('completed','failed','stopped')`.
2. **Counted**, examined newest first, stopping after 7 are counted. A candidate is counted unless any of these holds:
   - it was stopped by the user: `status = 'stopped'` (added 2026-12-11; ADR-047 item 3);
   - it was discarded or ended by the user: `status = 'failed'` and `interrupt_reason` decodes (with the same `diag` decoder Run history uses) to operation `discard_run` or `end_legacy_run`;
   - it was cut short: `discovery_scan_outcome = 'cut_short'`, or a `quota_ledger` row with that `run_id` and `outcome_category = 'quota'` exists, or a `run_video_outcome` row with that `run_id`, `final_outcome = 'deferred'` and `deferred_reason = 'quota_exhausted'` exists;
   - its cost, `SUM(units_consumed) WHERE run_id = ?` over all dates (the value `run.quota_cost` stores at the end), is 0.
3. If fewer than 3 are counted: `estimate = null`.
4. Otherwise `hauls` = the number counted (3–7); `min`, `max`; `median` = the middle cost, or for an even count the mean of the two middle costs rounded half up (the web rounds for display, to the nearest 10 in the design); `left_out` = candidates examined and not counted before the 7th counted haul was found (or all examined uncounted ones when fewer than 7 are counted).

## 5. Failure behavior

| Case | Response |
|---|---|
| Invalid `date` (§3) | `400 {"error": "invalid_date"}` |
| Any store, ledger or scheduler read error | `500 {"error": "failed to load quota status"}` (today's message), logged with `diag.Encode(err, "unknown", "account_quota")` (an operation name already registered in `internal/diag`). No partial body. |
| Scheduler not wired (tests, tools) | `forecast.schedule_state = "off"`, `next_haul_at = null`. Not an error. |
| Request cancelled | The handler stops; no body is required. |

## 6. Performance and indexing

**Queries** (one read transaction; `?` bound parameters; no new index):

- **Q-day:** `SELECT run_id, operation_type, outcome_category, http_status, (unixepoch(ts) - :start) / 3600 AS bucket, SUM(units_consumed), SUM(call_count), MIN(ts), MAX(ts), MIN(CASE WHEN outcome_category = 'quota' THEN ts END) FROM (SELECT *, replace(substr(recorded_at,1,19),'T',' ') AS ts FROM quota_ledger WHERE date = :date) GROUP BY 1,2,3,4,5`. All `day` parts except outside-haul sessions and the refusal's run tie-break are composed in Go from these groups.
- **Q-outside:** `SELECT id, operation_type, outcome_category, ts, units_consumed, call_count FROM (… WHERE date = :date AND run_id IS NULL) ORDER BY ts, id`.
- **Q-refusal:** `SELECT run_id, ts FROM (… WHERE date = :date AND outcome_category = 'quota') WHERE unixepoch(ts) IS NOT NULL ORDER BY ts, id LIMIT 1` (only when Q-day found a quota group).
- **Q-runs:** `SELECT id, run_type, initiated_by, status FROM run WHERE id IN (…)` for the day's run IDs.
- **Q-days:** `SELECT date, SUM(units_consumed), SUM(call_count), SUM(outcome_category = 'quota'), MIN(CASE WHEN outcome_category = 'quota' AND unixepoch(ts) IS NOT NULL THEN ts END) FROM (… WHERE date BETWEEN :first AND :today) GROUP BY date`.
- **Q-estimate:** the candidate query on `run` (`ORDER BY id DESC LIMIT 20`), then per candidate, newest first, the three `EXISTS`/`SUM` probes of §4.8 on `quota_ledger(run_id)` and `run_video_outcome(run_id, …)` (its primary key), stopping after 7 qualify.

`unixepoch()` needs SQLite 3.38 or newer; the bundled modernc `v1.58.0` is SQLite 3.53.4.

**Bound on scanned rows.** Every ledger row costs at least 1 unit (ADR-047 Problem), so a date has at most as many rows as units were used on it. One request reads at most: the selected day's rows twice (Q-day, Q-outside's subset), the 14 days' rows once (Q-days), and the rows of at most 20 hauls (Q-estimate). At the default 10,000-unit limit that is under 200,000 row visits in the worst case and a few thousand on a typical day.

**Gates.**

- **Plan check (deterministic, must pass):** `EXPLAIN QUERY PLAN` of Q-day, Q-outside, Q-refusal and Q-days shows `SEARCH quota_ledger USING INDEX idx_quota_ledger_date`; the Q-estimate probes show `SEARCH … USING INDEX idx_quota_ledger_run_id` and a primary-key search on `run_video_outcome`. No `SCAN quota_ledger`. It runs twice: on a ledger without planner statistics, and on the same ledger after `ANALYZE`.
- **Cost is measured as CPU time, not wall time (decided 2026-12-11, PR #44 review finding 9).** The development and CI hosts run several suites at once and are never quiet, so wall time measures the host's load more than the endpoint: the same synthetic ledger gave a median of 1.23 s at load average 25.6 and 598 ms at 9.4. CPU time per request is far less sensitive to load. It is measured in the test process as the change in `getrusage(RUSAGE_SELF)` user plus system time across one request through the real handler. The test does not call `t.Parallel`, and it runs `runtime.GC()` before each request so that collection of the fixture's garbage is not charged to the request. Wall time is reported beside it and never asserted.
- **Timing gate (must pass, except under `-race`, where it is report-only):** on a file-backed **production-shaped** ledger, the median CPU time of 9 sequential requests through the real handler, both for today and for a past day, is **at most 300 ms**. The ledger has at least 30 days of history. Each day has one scheduled haul with 150 `playlist_items_insert` rows and 2,000 single-call read rows, 1 % of them `transient`, plus two `playlists_list` rows outside any haul: about 2,150 rows and 9,500 units a day. It is analyzed with `ANALYZE` before measuring, and has 20 completed hauls for the estimate. The author measured a median of 78 ms (max 133 ms) for today and 60 ms (max 93 ms) for a past day, on 104 such days at load average 6.6. 300 ms leaves about 4× headroom. That covers CPU inflation under contention, which ADR-027 Decision 11 observed at up to about 3×.
- **Scale check (must pass, except under `-race`):** on the worst-case synthetic ledger (14 days × 10,000 single-unit rows, the most a 10,000-unit day can hold, plus 20 hauls), the median CPU time of 5 requests for today is **at most 1.5 s**. That ledger has about 4.6 times the production row count per day, so linear cost predicts roughly 360 ms. The ceiling catches cost that grows faster than the rows read, not ordinary variation.
- **Production signal:** the handler logs one WARN, `quota insights slow read`, when a request takes 1 s or more of wall time, with `wall_ms`, `is_today` and `day_rows` (the number of ledger rows of the selected day). It never logs identifiers. Like the channel-figures WARN (ARS-022 §6.4), this is a diagnostic, not a latency promise.
- **Revisit:** add the covering index on `quota_ledger(date, run_id, operation_type, outcome_category, http_status, recorded_at, units_consumed, call_count)`, and re-run both checks, only when production shows a need: the slow-read WARN recurring on a host that is not overloaded, or a production-shaped measurement above 300 ms CPU. Not before; the index would roughly double the size of a ledger that is never pruned (ADR-047).

## 7. Conformance verification

All tests use a file-backed database at migration head and the real handler unless stated; times are injected.

| # | Test |
|---|---|
| Q1 | No `date`: `day.date = today`, `forecast` present; `budget` and `breakdown` equal today's values from the existing tests. |
| Q2 | `date` = today − 13 accepted; today − 14, tomorrow, `2026-02-30`, `11-12-2026` and empty value → `400 invalid_date`. |
| Q3 | Day bounds: default schedule on 2026-03-08 (US spring forward) has 23 hours and `hours` has 23 entries; 2026-11-01 has 25; 2026-12-11 has 24 starting `08:00Z`. A stored schedule `Europe/Oslo 00:00` moves `starts_at` accordingly. |
| Q4 | Hour placement: rows at `starts_at`, `starts_at + 59:59` and `+ 1 h` fall in buckets 0, 0, 1; both stored formats (`Time.String()` UTC and the column default `…T…Z`) place identically. |
| Q5 | Activities and operations: fixture with every operation type plus an unknown one; activity map per §4.2; `other` carries the unknown one; `keeper` absent without keeper rows and present with a `keeper_playlist_items_list` row; `unit_cost` of `playlist_items_insert` is 50 even for a quota-refused row charged 1. |
| Q6 | Spenders: two runs and outside-haul `playlists_list` rows at +0 s, +1 s, +100 s and +400 s → hauls in time order and two outside-haul sessions (0–100 s, 400 s); `run_type`, `initiated_by`, `run_status` joined; `failed` and `not_recorded` split correctly. |
| Q7 | Outcomes: rows of each category plus NULL → six groups in the §4.3 order; NULL is `not_recorded`; per-operation `http_status` split, null status kept. |
| Q8 | `first_quota_refusal`: two quota rows with the same `ts` → the lower `id`'s `run_id`; an outside-haul quota row → `run_id: null`. |
| Q9 | `days`: 14 entries oldest first, zero days included, `quota_refusals` and `first_quota_refusal_at` per day. |
| Q10 | Estimate, runs newest first: completed (cost 400); completed with a `quota` ledger row; completed with a `quota_exhausted` deferred outcome; completed with `discovery_scan_outcome = 'cut_short'`; a discarded run (`failed`, `discard_run` reason); a stopped run (cost 600); a queue retry and an `interrupted` run (not candidates); failed (288); failed (905); completed 350, 420, 500, 380 → counts 400, 288, 905, 350, 420, 500, 380: `median 400`, `min 288`, `max 905`, `hauls 7`, `left_out 5`. With only 2 counted → `estimate: null`. Even count (4 hauls 100, 200, 301, 400) → median 251 (half up of 250.5). A cost-0 completed run is not counted. |
| Q11 | Fit states, each through the real handler with a stub `Status` (estimate min 288, median 400, max 905, limit 10,000): `off` → `scheduling_off` with the estimate; remaining 9208 / 610 / 350 / 120 → `fits`, `tight`, `tight`, `not_enough`; no estimate → `no_estimate`; `daily_limit 0` → `fits`; next haul after `reset_at` → `after_reset` (`compared_with: "limit"`), and with limit 600 → `tight`, with limit 200 → `not_enough`, both `next_haul_after_reset: true`; past `date` → `forecast: null`. |
| Q12 | Writers: rows written through `RecordCalls`, `RecordAttempt` and `Hold.Finalize` are all placed (`unplaced_units = 0`); a row with `recorded_at = 'garbage'` is counted in totals and `unplaced_units` only. |
| Q13 | Composition: with the real scheduler wired as in `cmd/server`, `forecast.next_haul_at` equals `schedule_status.next_run_at` from `GET /api/settings` at the same `now`. |
| Q14 | Plan check and timing (§6). |
| Q15 | Read-only: row counts of every table are unchanged after a request; no YouTube client is constructed. |

**Open, non-blocking:** the designer's holding-bay sentence (marked *pending* in the design; ADR-047 item 4 gives the facts) and confirmation that queue retries are not counted as hauls.

## 8. Implementation notes

### 8.1 Where the conformance tests live

| Test | Where |
|---|---|
| Q1–Q12, Q15 | `internal/stats/quota_insights_test.go`: a file-backed database at migration head, the real handler and an injected clock. Q11 includes a next haul exactly at the reset, which counts as after it. |
| Q13 | `cmd/server/quota_insights_status_test.go`: the real scheduler and config handler wired as in `main.go`. |
| Q14 plan | `TestQuotaInsightsQ14QueryPlans`, run twice: without planner statistics and on a seeded ledger after `ANALYZE`. Every ledger read is a `SEARCH` on `idx_quota_ledger_date` or `idx_quota_ledger_run_id`, the deferral probe a search on `run_video_outcome`'s primary key, and nothing is a `SCAN quota_ledger`. |
| Q14 timing gate | `TestQuotaInsightsQ14TimingProductionShaped` (unix only, skipped with `-short`): 30 days of the §6 production shape, analyzed, 30 completed hauls; 9 requests each for today and a past day; CPU time per request from `getrusage(RUSAGE_SELF)` user plus system, after `runtime.GC()`, without `t.Parallel`; median at most 300 ms except under `-race`. Observed: today median 118 ms (max 144 ms), past day median 107 ms (max 118 ms), at load average about 6.5 on 8 CPUs. |
| Q14 scale check | `TestQuotaInsightsQ14TimingScale` (unix only, skipped with `-short`): 14 days × 10,000 single-unit rows plus 20 hauls, 5 requests for today, median CPU at most 1.5 s except under `-race`. Observed: median 909 ms (max 922 ms). |
| Slow-read WARN | `TestHandler_QuotaInsightsSlowReadWarn`: one `quota insights slow read` WARN per request at or above the threshold, with exactly `wall_ms`, `is_today` and `day_rows`, no identifiers, and nothing below the threshold. |

The covering index of §6 "Revisit" is not built.

### 8.2 Details of the implementation

- **What the read transaction covers.** Every `quota_ledger` and `run` read is inside it. The daily limit, the reset schedule, `reset_next_at` (all in `quota_settings`) and `Scheduler.Status` are read just before it opens. `budget.consumed_today` and `remaining` are computed from the transaction's own breakdown, so `budget`, `breakdown` and `day` always agree.
- **Empty `date`.** `?date=` with an empty value is `400 invalid_date` (Q2); an absent parameter means today.
- **Refresh when a haul ends.** The page reads again when the layout's overview read (`GET /api/overview`, made on navigation and every minute) shows the latest haul leave `running`. The page adds no polling of its own.

## Derived from

- [ADR-047 — Quota Insights: Day Selection, Ledger Aggregation and the Next-Haul Fit Estimate](../decisions/adr-047-quota-insights-day-history-and-fit-estimate.md)
- [ARS-025 — Schedule Zone, Save Mark, Cron Slot Resolution and the Next-Run API](ars-025-schedule-zone-settings-and-next-run-api.md) §2
- [ARS-012 — Run Quota Stop, Refused-Call Charging, Pacific Reset and Pre-Scan Quota Outcome](ars-012-provider-quota-stop-pacific-reset.md)
