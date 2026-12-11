---
type: design
title: ARD-012 — Channel Figures and the Keeper-Playlist Keep Signal
description: Channel figures are computed when read from YuHaul's own production evidence; keeper playlists are checked within a separate daily quota limit and each newly seen kept video is marked once; channel advisories and the old retention model are removed; all YouTube work waits for the owner's agreement to the current terms and privacy policy.
tags: [architecture, design, yuhaul, statistics, channels, retention, keeper-playlists, quota, compliance]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** proposed 2026-12-11. Critic review of `a28adab`: sound with changes. Findings 1 and 3–10 are applied, and finding 2 was decided by the owner the same day and applied (see the [architecture log](../log.md), 2026-12-11). The owner accepted the daily keeper check with a weekly full read and the wait of interrupted runs for agreement as defaults. Architecture is ready for downstream work. *Implementation (2026-12-11):* WP1 is implemented on branch `feat/insights-figures-wp1` (not merged and not released; release gate not yet met: the owner's channel-figures timing on a copy of the production database is owed before merge; see [ARS-022](../spec/ars-022-channel-figures-and-keeper-playlists.md) §10); WP2–WP4 are not implemented. Implemented conformance needs the checks in [Verification](#verification-and-remaining-uncertainty).

## Problem and proposed solution

The Insights channel table showed numbers that were not true. "Retained" was a copy of "routed", "90 days" covered all time, and every channel carried advisories ([BR-044](../../requirements/requirements/br-044-truthful-channel-figures-and-advice.md), "Why this exists"). The owner chose figures without judgement ([BR-045](../../requirements/requirements/br-045-channel-keep-funnel-and-trend.md)) and designated **keeper playlists** as the only keep signal ([BR-046](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md)). YouTube's Developer Policies also require terms of use and a privacy policy that the owner agrees to before YuHaul does anything ([BR-047](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)).

The design has five parts:

1. **Channel figures are computed when they are read.** One read model answers every question from rows YuHaul already writes: `video` (who was picked up, by which run), `run` (which runs count), `executed_action` (delivered), `duplicate_match` (duplicates) and one new table of counted marks (kept). No counter is maintained, so a figure cannot drift from its evidence. Any period and the two trend windows come from the same query.
2. **Keeper designations are local settings with a guard.** A keeper is a playlist ID in a new `keeper_playlist` table. The router store and the keeper store each refuse, inside their own write transaction, a write that would make one playlist both a keeper and a route target. A designation that overlapped a route target before this guard existed counts for nothing until the owner resolves it.
3. **A keeper check marks newly seen videos once.** Once a day, and when the owner asks, one `playlists.list` call reads each keeper's item count. Only a keeper whose count changed, whose last full read is 7 days old, or which has never been read completely, is read page by page. For each page, one transaction inserts a counted mark for each eligible video that is not marked yet, and the page is then forgotten. The calls use two new quota operation types, and the quota ledger refuses them beyond the owner's daily keeper limit. The decision and its alternatives are in [ADR-040](../decisions/adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md).
4. **The advisory system and the old retention model are removed.** Advisory generation, endpoints, tables and settings go. So do the unused `retention_signal` table, the fabricated `channel.total_retained` counter and the stored keeper titles.
5. **Nothing reaches YouTube before agreement.** The server ships the terms and privacy text, and the hash of that text is the policy version. An HTTP gate, the scheduler, startup resume and the keeper check each wait until the owner has agreed to that exact version. The keeper check also needs the agreed policy to declare the keeper data use. See [ADR-041](../decisions/adr-041-terms-and-privacy-agreement-gate.md).

**Example.** The owner agrees to the policy, designates "Keepers" (`PLk…`), and Settings refuses "Inbox" because route "Lofi" adds to it. That night the keeper loop's daily check costs 1 unit for the count, then 3 units to read the 140 items of "Keepers" for the first time. 31 of those items are videos picked up by ended production runs and not added there by YuHaul, so 31 marks are written with `initial_backlog = 1`. The table now shows, for Proximity, "2,269 picked up → 2 delivered → 0 kept", and for Lofi Girl "410 → 120 → 12", kept as of 02:10. On later nights the count is unchanged and the check costs 1 unit. When the owner adds a video, the next check rereads that keeper, marks the video with `initial_backlog = 0`, and the keep-rate trend counts it.

**Most important limits.**

- *Kept as of* is the time of the last check. Between full reads, a check that only compares counts cannot see the owner removing one video and adding another on the same day; the weekly full read catches that within 7 days.
- Picked up, delivered and kept count the videos discovered by scheduled or manual production runs that have **ended**, whatever their scan outcome (owner decision of 2026-12-11 on critic finding 2; [BR-044](../../requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC2 as the specifier amends it). Videos of a run that is still running or interrupted count once it ends. *Discovery finished* matters only for Analytics' per-run `videos_discovered` and acceptance rate.
- Whether YuHaul may keep the kept counts and counted marks long term is still the open compliance question of [ARD-002](ard-002-yuhaul-youtube-compliance.md) OQ-1 and OQ-2 ([BR-046](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC10). This design keeps them in one table so that any answer can be applied in one place.

## Satisfies

| Requirement | How | Where specified |
|---|---|---|
| [BR-044 — Truthful Channel Figures and Advice](../../requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC1–AC6, AC8 | Read model with explicit period, the shared counted-run predicate, measured/not measured/no data on the wire, every channel with a discovered video listed (AC4 as clarified 2026-12-11), no advisory component left, read-only figures. | ARS-022 §2, §5–§7 |
| [BR-045 — Channel Keep Funnel and Trend](../../requirements/requirements/br-045-channel-keep-funnel-and-trend.md) AC1–AC10 | Cohort query (picked up, delivered, kept, both rates, duplicates), trend windows from settings, both trends in one response, a sort value for each column, one query function for table and detail. AC11's statement and the visual design belong to the designer. | ARS-022 §5–§7 |
| [BR-046 — Keeper Playlists as the Keep Signal](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC1–AC9 | Keeper registry and guard (AC1–AC2), keeper check and counted marks (AC3–AC6), keep status (AC7), storage rules (AC8), keeper quota class (AC9). AC10 is recorded in ARD-002 and not answered. | ADR-040; ARS-022 §2–§4 |
| [BR-047 — Terms of Use and Privacy Policy](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) AC2, AC5 | Agreement storage, content-hash version, the four gates. AC1, AC3 and AC4 are text and interface work for the owner and the designer; the server serves the text. | ADR-041; ARS-023 |
| [BR-022 — User Retention and Value Signals](../../requirements/requirements/br-022-user-retention-and-value-signals.md) AC8, AC9 | Production stops writing `total_retained` and the column is dropped. Kept comes only from counted marks. YuHaul's own additions are excluded. | ARS-022 §2, §3.4 |
| [BR-021 — Source and Channel Usefulness Statistics](../../requirements/requirements/br-021-source-and-channel-usefulness-statistics.md) AC4 | The owner chooses the table period through the `from` and `to` query parameters. | ARS-022 §5 |
| [BR-031 — User Authority Over Policy Decisions](../../requirements/requirements/br-031-user-authority-over-policy-decisions.md) | No component changes a subscription, route, setting or playlist because of a figure. A keeper check makes no playlist change. | This design, invariant I-7 |
| [BR-018 — API Consumption Accounting](../../requirements/requirements/br-018-api-consumption-accounting-and-visibility.md) AC1 | Keeper calls are ledger rows with their own operation types. | ADR-040; ARS-022 §4 |

BR-023 AC10–AC13 (which runs count) are satisfied elsewhere, by the trends query in `internal/stats/store.go`. This design reuses its predicate (invariant I-1) and does not change it.

## Constraints

- One process, one SQLite database, one owner ([ARD-001](ard-001-yuhaul-system-architecture.md) Constraints). Concurrency within the process is real (scheduler, runs, HTTP), but every write is serialized by SQLite.
- YouTube calls go through the existing authorized read path with ledger admission ([ADR-032](../decisions/adr-032-read-adapter-owns-actual-call-accounting.md), [ADR-033](../decisions/adr-033-atomic-quota-admission-and-single-attempt-transport.md)).
- Authorized Data other than statistics may be held for at most 30 days ([ARD-002](ard-002-yuhaul-youtube-compliance.md) §III.E.4.c). Playlist titles are already handled by the saved playlist list ([ADR-039](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)).
- The bundled API has no external-client compatibility promise ([ARS-001](../spec/ars-001-route-and-playlist-api-contracts.md)). The web client and `web/src/api/mock.ts` change in the same release as the server.
- Migrations are up-only. Rollback means restoring the pre-migration backup ([ARS-010](../spec/ars-010-durable-source-failure-record.md#release-notes) practice).

## System structure and responsibilities

```mermaid
flowchart LR
  subgraph HTTP
    G[Agreement gate<br/>ADR-041] --> CH[GET /api/analytics/channels]
    G --> KP[/api/keepers/]
    G --> RT[/api/routes/]
  end
  SCH[Keeper loop tick] -->|due, agreed, covered| KC[Keeper checker]
  KP -->|POST /check| KC
  KC -->|keeper ops| QL[Quota ledger<br/>keeper class cap]
  QL --> YT[(YouTube API)]
  KC -->|marks| KV[(kept_video)]
  KC -->|state| KPT[(keeper_playlist)]
  KP --> KR[Keeper registry]
  RT --> RS[Router store]
  KR -. same-tx guard .- RS
  CH --> RM[Channel figures read model]
  RM --> DB[(video, run, executed_action,<br/>duplicate_match, kept_video)]
```

| Component | What it does | Why it is needed | Code home |
|---|---|---|---|
| **Channel figures read model** | Computes per channel, for a period and the two trend windows: picked up, delivered, kept, kept-and-delivered, duplicates, and the trend numerators and denominators, with two statements in one read transaction. It also derives the keep status. | BR-044 and BR-045. It replaces `channel` counters and advisories. | `internal/stats` |
| **Run predicates** | Two SQL fragments. `EndedProductionRun`: manual or scheduled, status completed, failed or stopped; it decides picked up. `DiscoveryFinished`: the scan completed (or, without a saved outcome, the run completed); it is used only for Analytics' `videos_discovered` and acceptance rate. | BR-044 AC2 (owner decision 2026-12-11), BR-023 AC10–AC13. The trends query, the read model and the keeper check embed the same fragments, so they cannot disagree. | `internal/stats` (exported fragments) |
| **Keeper registry** | Stores designations, refuses a designation that a current route targets, and reports whether each keeper counts. | BR-046 AC1–AC2. | new `internal/keepers` |
| **Router store guard** | Refuses a route create or update whose actions target a designated keeper, including an unchanged action. A new `PATCH /api/routes/{uuid}` changes only `is_enabled`, so enabling and disabling stay possible during a legacy overlap. | BR-046 AC2.1–AC2.2. `router.Store.CreateRoute` and `UpdateRoute` are the only writers of `route_action` (checked: the only `INSERT INTO route_action` is `internal/router/store.go:480`). Configuration restore only appends history, and no operation applies a backtest proposal (ARS-022 §5.3). | `internal/router`, `internal/server` |
| **Keeper checker** | Runs one check at a time: count gate, selective page reads, a mark per eligible video, per-keeper state. | BR-046 AC3–AC9. | `internal/keepers` |
| **Keeper quota class** | Two operation types, `keeper_playlists_list` and `keeper_playlist_items_list`, which `Ledger.Acquire` refuses once the keeper total for the quota day would exceed the keeper limit. | BR-046 AC9: own category and a hard daily limit at admission. | `internal/quota` |
| **Agreement gate** | Holds whether the owner agreed to the current policy version and which data uses that version covers. It gates HTTP, the scheduler, startup resume and keeper checks. | BR-047 AC2, AC5. | new `internal/legal` |
| **Keeper loop** | A one-minute ticker owned by the keeper service. Each tick it clears expired item counts and starts a due check. It starts after the listener, independent of the production scheduler, its `Enabled` flag and startup resume, and it joins the shutdown drain. | BR-046 AC8–AC9: expiry and checking must not depend on whether scheduled runs are enabled (critic finding 4). | `internal/keepers` |

The advisory package `internal/advisory`, its pipeline hook `WithAdvisoryGenerator`, the server's advisory handler and the stats advisory adapters are deleted. `stats.RecordRetentionSignal`, `UpdateChannelRetained` and `state.IncrementChannelRetainedTx` are deleted.

## Main flows

### Reading the channel table

1. The browser sends `GET /api/analytics/channels?from=…&to=…`. Without `from` and `to`, the period is all time.
2. The read model takes `now` once, reads the trend lengths from settings (defaults 30 and 90 days) and, in one read transaction, aggregates the cohort per `channel` row and the keep-trend marks. See [ARS-022 §6](../spec/ars-022-channel-figures-and-keeper-playlists.md#6-read-model-queries).
3. It derives the keep status from `keeper_playlist` and the route guard predicate. If keep is not measured, every kept figure and keep rate is sent as `not_measured` with the reason, whatever the marks say.
4. The response carries the period, the trend windows, the keep status and one object for each channel YuHaul has discovered at least one video from, whatever the period (BR-044 AC4). The client sorts. Unknown values sort last because the wire carries them as `not_measured` or `no_data`, never as numbers.

The detail endpoint calls the same function filtered to one channel, so the values match (BR-045 AC10).

### Designating a keeper

`POST /api/keepers {playlist_id}` takes the write lock first (`BEGIN IMMEDIATE` on a dedicated connection) and then checks two things: the ID is in the servable saved playlist list ([ADR-039](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)), and no route that is not soft-deleted (enabled or disabled) has an action targeting it. If both hold, it inserts the row. Saving a route runs the inverse check in its own transaction, also for an action that did not change, and takes the write lock first too. With the lock taken before the reads, the second writer waits and then sees the first one's commit, so a race ends in a clean `409`, not in the `500` that a deferred transaction's busy snapshot upgrade would give under WAL (critic finding 7; ARS-022 §5.3). During a legacy overlap the owner can still enable or disable the route (through `PATCH`, which writes no action), reorder or delete it, or undesignate the keeper. Production runs keep delivering to that playlist, and the keeper counts again once no live route action targets it ([BR-046](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC2.2). Undesignating deletes the `keeper_playlist` row and leaves every mark untouched (BR-046 AC4).

### A keeper check

Normative steps are in [ADR-040](../decisions/adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md) and [ARS-022 §3](../spec/ars-022-channel-figures-and-keeper-playlists.md#3-keeper-check). In brief:

1. **Preconditions (no call if any fails):** agreement current; an account is bound; at least one counting keeper; no check in flight.
2. **Count gate:** one `playlists.list` call with `part=contentDetails` and up to 50 keeper IDs. It returns `contentDetails.itemCount` and no titles.
3. **Selective read:** a keeper is read page by page (`playlistItems.list`, `part=contentDetails`) if its stored count is missing or different, its last full read is 7 days old or more, or it has never completed.
4. **Mark per page:** one transaction inserts `kept_video(video_id, counted_at, initial_backlog)` for each video on the page that (a) has a `video` row discovered by an ended production run, (b) has no recorded or uncertain YuHaul addition to this playlist, and (c) has no mark yet. The page's IDs are then dropped from memory.
5. **Keeper state:** after the last page, the keeper's `last_completed_at`, `last_full_scan_at` and the stored count are updated. A keeper whose count did not change completes with the gate alone.
6. **Stops:** the keeper limit, an exhausted quota, a provider failure or shutdown ends the check. Marks from finished pages stay, and the unfinished keepers keep their earlier *as of* time (BR-046 AC7).

**Triggers.** The keeper loop's one-minute tick starts a check when the preconditions hold, the oldest counting keeper completed 24 hours ago or more (or never), no attempt started in the last hour, and the keeper limit is not used up for the quota day. The owner can also start one with `POST /api/keepers/check`. Either way the check runs on the application context and joins the shutdown drain. The HTTP handler only waits for the result, so a client or ingress timeout never interrupts it (critic finding 8).

**Fit check.** Before reading a keeper in full, the check compares the pages it needs with the keeper limit. A keeper that cannot be read within a whole day's limit is `limit_too_low` and costs nothing. One that cannot finish in what is left today is skipped until the next quota day. Either way the check moves on to the other keepers, so one large keeper can neither burn the limit daily without completing nor starve the rest (critic finding 1; ADR-040 rule 4a).

### Agreement

At startup, the gate loads the latest agreement before the listener starts. Until the stored version equals the hash of the shipped documents, every `/api/` request except `GET /api/version`, `GET /api/legal` and `POST /api/legal/agreement` answers `403 agreement_required`. The scheduler marks any due slot handled and drops it, the keeper loop starts no check, and startup resume waits (ARS-023 §3.4). When the owner agrees, the gate opens for the rest of the process's life. See [ARS-023](../spec/ars-023-terms-and-privacy-agreement.md).

## Invariants and guarantees

| ID | Guarantee | Owner and enforcement | Falsified by |
|---|---|---|---|
| I-1 | Channel figures, keeper eligibility and Analytics trends select runs with one definition of an ended production run; only trends' `videos_discovered` also needs discovery finished. | All three embed `stats.EndedProductionRun`; `GetTemporalStats` alone adds `stats.DiscoveryFinished`. | A test where an ended `cut_short` run's video is missing from picked up or from keeper eligibility, or where that run's videos enter trends' `videos_discovered`. |
| I-2 | delivered ≤ picked up and kept ≤ picked up for every channel and period. | Delivered and kept are counted only inside the cohort join (ARS-022 §6.1). | A seeded channel where either exceeds picked up. |
| I-3 | A video is marked at most once and a mark is never removed by a check, undesignation or later absence. | `kept_video.video_id` is the primary key and inserts use `ON CONFLICT DO NOTHING`. No code path deletes from `kept_video` (deletion is reserved for the future data-deletion request, see follow-ups). | A second check that changes `counted_at`, or a row count that drops after undesignation. |
| I-4 | The kept count equals the number of marks (BR-046 AC6). | There is no stored counter. Kept is `COUNT(*)` over marks. | Not falsifiable by data; a code review finds a stored kept counter. |
| I-5 | A keeper is never a route target, and an overlapping legacy designation counts for nothing. | Same-transaction checks in the keeper registry and the router store, each taking the write lock first. The *counting* predicate is evaluated at read, at check start and again inside every mark transaction (critic finding 6). | A route save that persists an action to a keeper; a check that reads a non-counting keeper. |
| I-6 | Keeper calls never exceed the keeper limit for a quota day. | `Ledger.Acquire` sums keeper-class units consumed plus held for the bucket under its mutex. This is the same atomic admission as the daily limit ([ADR-033](../decisions/adr-033-atomic-quota-admission-and-single-attempt-transport.md)). | Ledger rows of the keeper types whose unit sum for one bucket exceeds the effective limit. |
| I-7 | Keep checking changes no playlist and figures change no setting. | The keeper checker only has read operations. The read model has no write path. | Any `playlist_items_insert` row or setting change caused by a check or a read. |
| I-8 | No keeper membership outlives the check; no keeper title is stored; a stored item count is never older than 30 days. | Page IDs live only in the page transaction. `playlists.list` uses `part=contentDetails`. The keeper loop's tick and the check start clear `item_count` older than 30 days. | A table or log that holds a keeper's video list; a `keeper_playlist` count with `item_count_fetched_at` older than 30 days. |
| I-9 | No YouTube request is made and no run starts before agreement to the current policy version. | Agreement gate at HTTP, scheduler, startup resume, keeper loop and manual check; keeper checks also need `Covers("keeper_playlists")` (ADR-041). | Any ledger row, or any run row created by the scheduler or Run Now, while `agreement.current` is false. |
| I-10 | The trend and table never show 0 or a substitute for an unmeasured figure. | The wire types `Measure` and `Rate` (ARS-022 §7) have no numeric value in the `not_measured` and `no_data` states. | A response with `status: not_measured` that carries a number. |

## Alternatives and trade-offs

**Figures computed when read (chosen) or kept as counters.** Counters on `channel` (the old design) can answer only all time. They need every writer to keep them in step, and they were wrong in production. Time-bucketed materialized counts would support periods, but they need a backfill, a rebuild path and a second truth to reconcile. A read-time query scans the videos of counted runs once per request. At the volumes QS-001 uses (150,000 videos) this is one indexed pass grouped by channel. No quality scenario sets a response target for this page. If the measured time becomes a problem, add a covering index first and materialize only after that. *Revisit when* the request takes longer than about 2 seconds on the owner's data.

*Re-examined 2026-12-11 after the critic's measurement.* On a synthetic database of production size, the table took about 1.27 s and one channel's detail 1.05 s. SQLite materialized the cohort of every counted video and applied the channel filter afterwards. Three changes follow:

- the detail query filters by channel inside the cohort (ARS-022 §6.2);
- a timing on a copy of the production database is a release gate for WP1, with a fixed order of index remedies (ARS-022 §6.4);
- both endpoints log one WARN at 2 s or more, as ADR-037's slow overview does.

The approach and the 2-second revisit threshold stay. The measured time is below the threshold. Materializing aggregates would bring back the second truth this design removes, and the measurement did not show that indexes cannot fix it. If the production timing is 2 s or more after the index remedies, the choice returns to the architect.

**A new keeper table (chosen) or reusing `retention_playlist` and `retention_signal`.** `retention_signal` stores membership per video and playlist with a `membership_source`, which BR-046 AC8 forbids keeping beyond the check. `retention_playlist.playlist_name` stores titles with no 30-day limit (ADR-039 open risk). Reusing them would mean keeping both shapes and guarding against their misuse. The migration copies active designations into `keeper_playlist` and drops both tables, which also removes the stored titles. The owner confirmed the carry-over on 2026-12-11. A carried-over keeper that a route delivers to shows as an overlap and does not count until resolved (BR-046 AC2.2; ARS-022 §2.2).

**No keeper titles (chosen) or titles with a 30-day refresh.** The keeper list shows names from the saved playlist list that ADR-039 already keeps for 30 days and per authorization. If that list is not loaded, the keeper is shown by ID, which BR-046 AC8 allows. A second title store would need its own expiry and refresh.

**Delete advisory data (chosen) or hide it.** BR-044 AC6 says earlier advisories are never shown again and their evidence is not evidence. Keeping invisible rows would leave a table that every future reader would have to know to ignore. The migration drops `advisory` and the `advisory_*` settings. The owner's logged "action taken" texts go with it. Before the upgrade, the upgrade note gives one read-only `sqlite3` command that exports them to a CSV file (owner decision 2026-12-11; [ARS-022](../spec/ars-022-channel-figures-and-keeper-playlists.md) §2.1). The pre-migration backup also keeps them.

**Kept counter (rejected).** BR-046 AC8 allows storing per-channel kept counts. Deriving the count from the marks stores less and makes AC6 hold by construction.

## Failure handling and security

- **Partial keeper check.** Each page commits on its own, so a crash or stop between pages keeps finished marks. That is allowed: "counts what it did see" (BR-046 AC7). The keeper's `last_completed_at` is written only after its last page, so *as of* never claims an unfinished read.
- **Crash after a provider response and before the page commit.** The page is lost, and the next check reads it again. Marks are idempotent (I-3), so nothing is double-counted.
- **Quota.** A keeper-limit refusal is `quota_limit_reached`, and a daily-budget or YouTube quota refusal is `quota_exhausted`. Either is at most one INFO line per check, never an ERROR, following [ADR-039](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md) rule 8. ARS-012's run stop does not apply, because keeper calls carry no run scope.
- **Not connected, or another account.** Not connected: no call and no keeper state change. Another account: the gate omits playlists it cannot see, and those keepers record `not_accessible`.
- **A run started before a designation.** A run captures its route targets at start (ARD-007). If the owner removes a route's action and designates that playlist while an older run is still adding to it, that run can add a video to the keeper. Step 4 (b) excludes YuHaul's own additions, so this cannot create a false keep.
- **Trust.** No new trust boundary. The keeper endpoints and the agreement endpoints sit behind the existing Traefik BasicAuth ingress ([ADR-010](../decisions/adr-010-traefik-basic-auth-ingress-boundary.md)). Policy text is served as data and rendered without raw HTML (ARS-023).

## Data lifecycle and the compliance boundary

| Data | Source | Held | Rule |
|---|---|---|---|
| Keeper designation (`playlist_id`, `designated_at`) | Owner's choice of a YouTube playlist ID | Until undesignated | Identifier, like route targets. |
| Keeper item count | YouTube statistic (`contentDetails.itemCount`) | At most 30 days | Kept as ordinary Authorized Data rather than under §III.E.4.b, so no authorization reconfirmation is needed. Cleared on the next tick after 30 days. |
| Keeper membership | YouTube | Only inside one page transaction | BR-046 AC8. |
| Keeper titles | — | Not stored | Shown from the ADR-039 saved list. |
| Counted marks and the kept counts derived from them | Derived by YuHaul from keeper checks | Long term | **Open compliance question.** BR-046 AC10, BR-023, [ARD-002](ard-002-yuhaul-youtube-compliance.md) OQ-1/OQ-2. Not answered here. |
| Agreement records | Owner | Long term | YuHaul-owned. |

The future follow-ups must not be made harder. Revocation deletion within 7 days (§III.D.2.c) and a user deletion request (§III.E.4.g) can delete `kept_video` and `keeper_playlist` in one statement each, because no other table refers to them. The 30-day reconfirmation for long-kept statistics (§III.E.4.b) is not needed for anything this design stores.

## Verification and remaining uncertainty

**Checked during design (2026-12-11, source on `fix/channel-advisories` rebased on `origin/main` `686d426`):** `video.discovered_in_run_id` exists and is indexed. `duplicate_match` is written only by the production pipeline (`internal/pipeline/pipeline.go:1319`). `route_action` has one writer. The quota ledger has `operation_type` and no purpose column. `Ledger.Acquire` serializes admission under one mutex. The scheduler ticks every minute and starts scheduled runs (`internal/scheduler/scheduler.go:140`). Startup resume runs in one background goroutine before producers open (`cmd/server/main.go:313–326`). The SQLite driver is `modernc.org/sqlite v1.58.0`, which supports `ALTER TABLE … DROP COLUMN`. The YouTube behavior of `playlists.list` with `id` and `part=contentDetails` comes from the researcher's reading of the public API documentation. It has not been observed against the live API.

**Implementation proof still needed (owner: coder; product acceptance: reviewer).** The test list is in ARS-022 §9 and ARS-023 §6. The composition check, which must use the assembled binary with fake YouTube through the ADR-001 seam, is:

1. Before agreement, every API path except the three exempt ones returns `403`, fake YouTube receives no request, the scheduler starts nothing and drops due slots, and the keeper loop starts no check.
2. After agreement: designate a keeper, trigger a check, and see the expected marks and ledger rows under the keeper types. A second check makes one gate call only.
3. Open Insights: the figures match a hand count of the seeded data.

**Remaining uncertainty.**

- Live `playlists.list` behavior for private keeper playlists by ID. Owner of the check: coder, in the first real run. If YouTube omits private playlists from an `id` query, the gate falls back to a full read of each keeper (the cost model in ADR-040 then applies to every check). This changes cost, not correctness.
- *Accepted by the owner, 2026-12-11, as defaults:* the cadence (daily, plus weekly full reads) and the startup-resume reading in ADR-041 (interrupted runs wait until agreement). *Earlier wording:* "The owner has not accepted the cadence (daily, plus weekly full reads) or the startup-resume reading in ADR-041. Neither blocks implementation."

### Findings for other owners

- **F-1 — resolved 2026-12-11 by the owner (critic finding 2).** A video now counts when the production run that discovered it has ended, whatever its scan outcome, so `cut_short` runs and old run 14 (62,866 videos) count, and handed-off videos keep their discovering run's credit ([ARS-022](../spec/ars-022-channel-figures-and-keeper-playlists.md) §6.1, reconciled with ADR-042's Collaboration section on `fix/discovery-transient-faults`, `59f288c`). *Original finding:* under the earlier rule, videos discovered by a run whose discovery did not finish were never picked up, so their later deliveries and keeps appeared in no channel figure, and "Proximity 2,269 picked up" would probably have read lower.
- **F-2 (ARD-002 compliance owner, not blocking).** `channel.channel_name` stores YouTube channel names with no 30-day limit (written in `internal/discovery/engine.go:910–913`). The channel table displays them. This is the same kind of gap as the keeper titles, but outside BR-046's scope.

- **F-3 (designer, not blocking implementation of the backend).** The critic's changes add states that need copy: a keeper outcome `limit_too_low` (this playlist needs `units_needed` units for one full read, more than the daily keeper limit), the manual check's `409 not_covered_by_policy`, and a route or keeper save's `503 database_busy` (retryable). See ARS-022 §3.3, §5.2 and §5.3.
- **Critic finding 2 (owner) — decided 2026-12-11:** count by ended discovering run; see F-1 and ARS-022 §6.1.

## Follow-ups not designed here

These were named by the specifier and are out of scope. The design leaves them easy to add.

- §III.D.2.c: revoking consent in YuHaul revokes the token at Google at once and deletes Authorized Data within 7 days; data reconfirmation after revocation through Google.
- §III.E.4.g: a user request to delete stored data, completed within 7 days.
- §III.E.4.b: 30-day authorization reconfirmation for statistics kept longer. Nothing in this design needs it.
- ADR-039 follow-up: a retried `POST` can repeat a paid refresh. `POST /api/keepers/check` has the same property but is bounded by the keeper limit.

## Derived from

- [BR-044 — Truthful Channel Figures and Advice](../../requirements/requirements/br-044-truthful-channel-figures-and-advice.md)
- [BR-045 — Channel Keep Funnel and Trend](../../requirements/requirements/br-045-channel-keep-funnel-and-trend.md)
- [BR-046 — Keeper Playlists as the Keep Signal](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md)
- [BR-047 — Terms of Use and Privacy Policy](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)
- [ARD-002 — YouTube API Compliance Analysis](ard-002-yuhaul-youtube-compliance.md)
- Researcher findings on reading keeper playlists economically (2026-12-11, relayed by the parent session; not a repository document): `activities.list` is at most a hint, `playlists.list` returns `contentDetails.itemCount` for up to 50 IDs per unit, `playlistItems.list` has no "added by" field and no incremental filter, and ETag 304 answers probably still cost quota.

## Depends on

- [ADR-040 — Keeper Check by Item-Count Gate and Selective Rescan](../decisions/adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md)
- [ADR-041 — Terms and Privacy Agreement Gate](../decisions/adr-041-terms-and-privacy-agreement-gate.md)
- [ARS-022 — Channel Figures and Keeper Playlists](../spec/ars-022-channel-figures-and-keeper-playlists.md)
- [ARS-023 — Terms and Privacy Agreement](../spec/ars-023-terms-and-privacy-agreement.md)
- [ADR-039 — Saved Playlist List With Explicit Refresh](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)
- [ADR-033 — Atomic Quota Admission and Single-Attempt Transport](../decisions/adr-033-atomic-quota-admission-and-single-attempt-transport.md)
- [ARD-001 — YuHaul System Architecture](ard-001-yuhaul-system-architecture.md)
