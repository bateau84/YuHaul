---
type: specification
title: ARS-022 — Channel Figures and Keeper Playlists
description: Exact schema, migrations, keeper check algorithm, quota keeper class, channel figures read model, wire types and HTTP contracts for the reworked Insights channel table, keeper designation and keep checking; removal of advisories and the old retention model.
tags: [architecture, specification, yuhaul, statistics, channels, keeper-playlists, quota, api, migration]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** proposed 2026-12-11, revised the same day after critic review of `a28adab` (findings 1 and 4–10) and again for the owner's decisions on finding 2 (cohort by ended run), the advisory-notes export and carried-over designations. WP1 implemented on branch `feat/insights-figures-wp1` (release gate met 2026-12-11 (owner-run on the production database: table slowest 861 ms); ships with PR #25 as v1.8.0; §10); WP2–WP4 not implemented. Realizes [ARD-012](../design/ard-012-channel-figures-and-keeper-keep-signal.md) and [ADR-040](../decisions/adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md). The agreement gate that every endpoint here sits behind is [ARS-023](ars-023-terms-and-privacy-agreement.md).

## 1. Purpose and scope

The server and the web client must agree on four things: which rows a channel figure counts, how a figure that is not measured or has no data travels, how keeper designations and route targets exclude each other, and how a keeper check spends quota and writes marks. For example, a channel with 10 picked-up videos of which 4 were delivered, while no keeper has been checked yet, is sent as `picked_up: 10`, `delivered: 4`, and `kept: {"status":"not_measured","reason":"no_completed_check"}`. The client shows *not measured* and sorts that row last.

**Out of scope:** the visual design (designer), the policy text (owner and designer), and §III.D.2.c, §III.E.4.g and §III.E.4.b follow-ups (ARD-012).

**Work packages and release order.** These are architecture constraints, not a task plan.

| Package | Contents | Needs |
|---|---|---|
| WP1 | Stop retained increments; remove advisories and `retention_signal`; read model and new channels API with kept *not measured*; trend settings; slow-read log; production-copy timing as a release gate (§2.1, §5.1, §5.4, §6, §7) | — |
| WP2 | Keeper registry, route guard, `PATCH` enable/disable and the web toggle's switch to it, keeper endpoints without checks, migration of designations (§2.2, §5.2, §5.3) | WP1's migration if it is applied first; otherwise §2.2 drops `retention_signal` itself |
| WP3 | Agreement gate ([ARS-023](ars-023-terms-and-privacy-agreement.md)) | The final policy text before release |
| WP4 | Keeper check with fit check, keeper loop (own ticker, shutdown drain), keeper quota class, kept figures and keep trend (§3, §4, §5.2 `check`) | WP2. **May be released only in or after the release that ships WP3 with a policy text that covers keeper checking** (BR-047 AC5). |

Migration numbers are assigned at integration, in package order, as the next free numbers after the highest number on `main` (`033` on 2026-12-11).

## 2. Schema

All timestamps written by this specification are UTC text in `state.RunTimestampLayout`, so that they compare correctly as text with `run.started_at`. Readers decode with the same layouts as `video.discovered_at` (RFC 3339, and Go's `time.Time.String()` for older rows).

### 2.1 Migration "retire channel advisories" (WP1)

```sql
DROP TABLE IF EXISTS advisory;
DROP TABLE IF EXISTS retention_signal;
DELETE FROM settings WHERE key IN (
  'advisory_low_usefulness_threshold',
  'advisory_high_duplicate_rate_threshold',
  'advisory_declining_yield_threshold');
ALTER TABLE channel DROP COLUMN total_retained;
```

Existing advisory rows, including the owner's logged action text, are deleted, and so are the never-written retention signals.

**Export of the owner's advisory notes (owner decision 2026-12-11).** Before the deploy that applies this migration, the owner can save every "action taken" note to a file. The WP1 coder writes the following into the release's section of [docs/user-docs/upgrade-notes.md](../../user-docs/upgrade-notes.md), as a step between "take the backup" and "deploy". The command is exact:

```sh
sqlite3 -readonly -batch -header -csv /data/yuhaul.db \
  "SELECT a.id AS advisory_id, c.channel_id, c.channel_name, a.advisory_type, a.status,
          a.generated_at, a.acted_upon_at, a.action_taken
     FROM advisory a LEFT JOIN channel c ON c.id = a.channel_id
    WHERE a.action_taken IS NOT NULL AND trim(a.action_taken) <> ''
    ORDER BY a.acted_upon_at, a.id;" > yuhaul-advisory-notes.csv
```

The note must also say:

- Replace `/data/yuhaul.db` with your database path (`YUHAUL_DB_PATH`). Run the command with YuHaul stopped, or on the backup copy. `-readonly` makes it write nothing.
- The output is one CSV file with a header line. A file with only the header means there were no notes to keep.
- It contains the owner's own notes and channel names from YouTube. Keep it private; YuHaul does not read it back.
- The command needs the `advisory` table, so it works only on a database from before this migration. The backup copy keeps working for this after the upgrade.

*Checked 2026-12-11 by the architect* with the local `sqlite3` CLI on a disposable database built from migrations 001 and 007, holding one advisory with a note (containing a comma) and one without. The command exited 0 and wrote the header and exactly one row, with the note correctly quoted. After `DROP TABLE advisory` it exited 1 with `Error: in prepare, no such table: advisory`, and the shell redirect left an empty file. That is not a check on a copy of the production database; the WP1 coder repeats it on one (test M3). The note should say that an empty file after an error means the database was already migrated, so the notes must be read from the backup copy. `channel.total_discovered` and `channel.total_routed` stay, and the channel figures no longer read them. No down migration exists.

### 2.2 Migration "keeper playlists" (WP2)

```sql
DROP TABLE IF EXISTS retention_signal;

CREATE TABLE keeper_playlist (
    playlist_id           TEXT PRIMARY KEY CHECK (playlist_id <> ''),
    designated_at         TEXT NOT NULL,
    item_count            INTEGER CHECK (item_count IS NULL OR item_count >= 0),
    item_count_fetched_at TEXT,
    first_completed_at    TEXT,
    last_completed_at     TEXT,
    last_full_scan_at     TEXT,
    last_attempt_at       TEXT,
    last_attempt_outcome  TEXT CHECK (last_attempt_outcome IS NULL OR last_attempt_outcome IN
        ('completed','failed','not_accessible','quota_limit_reached','quota_exhausted','interrupted','limit_too_low')),
    last_attempt_reason   TEXT CHECK (last_attempt_reason IS NULL OR last_attempt_reason IN
        ('unreachable','auth','provider_error','invalid_response','local_fault')),
    CHECK ((item_count IS NULL) = (item_count_fetched_at IS NULL))
);

INSERT INTO keeper_playlist (playlist_id, designated_at)
SELECT playlist_id, designated_at FROM retention_playlist WHERE is_active = 1;

DROP TABLE retention_playlist;

CREATE TABLE kept_video (
    video_id        INTEGER PRIMARY KEY REFERENCES video(id) ON DELETE NO ACTION,
    counted_at      TEXT NOT NULL,
    initial_backlog INTEGER NOT NULL CHECK (initial_backlog IN (0, 1))
);
CREATE INDEX idx_kept_video_counted_at ON kept_video(counted_at);

CREATE TABLE keeper_check (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    last_started_at  TEXT,
    last_finished_at TEXT,
    last_outcome     TEXT CHECK (last_outcome IS NULL OR last_outcome IN
        ('completed','partial','failed','quota_limit_reached','quota_exhausted','interrupted','not_connected')),
    last_reason      TEXT CHECK (last_reason IS NULL OR last_reason IN
        ('unreachable','auth','provider_error','invalid_response','local_fault'))
);
INSERT INTO keeper_check (id) VALUES (1);
```

- Dropping `retention_playlist` deletes every stored keeper title (the gap noted in [ADR-039](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md) Open risks). Undesignated rows are not carried over.
- A carried designation that a current route targets is kept and counts for nothing (§5.3).
- **Confirmed by the owner, 2026-12-11.** Existing active retention-playlist designations are carried over as keepers by this migration. A carried-over keeper that is also a route target is a BR-046 AC2.2 overlap: right after the upgrade, before any save, `GET /api/keepers` shows it with `counting: false`, `not_counting_reason: "route_target"` and the conflicting routes. It is excluded from every keeper check (§3.1, §3.4), and the route keeps delivering to it. It starts counting at the next check after the owner gives the route action another playlist, deletes the route or undesignates the keeper. Test G3 covers this; test M2 adds a carried row that a live route targets.
- `last_attempt_reason` holds only the closed codes of §3.3, never provider text.
- **Nothing outside this specification writes `kept_video`.** No code path deletes from it. A future data-deletion requirement may.

### 2.3 Settings keys

| Key | Meaning | Absent means |
|---|---|---|
| `keeper_quota_units` | Owner-set keeper units per quota day, integer ≥ 0 | Default (§4.2) |
| `channel_trend_recent_days` | Recent trend window, integer 1–365 | 30 |
| `channel_trend_earlier_days` | Earlier trend window, integer 1–730 | 90 |

The bounds (recent 1–365, earlier 1–730) are the designer's proposal in the keeper section of the admin interface design, adopted as realization bounds; they are not a product promise.

## 3. Keeper check

### 3.1 Counting keeper

A keeper **counts** when no route that is not soft-deleted has an action targeting it:

```sql
NOT EXISTS (SELECT 1 FROM route_action ra JOIN route r ON r.id = ra.route_id
            WHERE r.deleted_at IS NULL AND ra.target_playlist_id = k.playlist_id)
```

Enabled and disabled routes both count as targets ([BR-046](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC2). Soft-deleted routes and ADR-012 proposal anchors (always soft-deleted) do not.

### 3.2 Preconditions and single flight

A check makes no YouTube request unless all of these hold when it starts:

- the agreement is current, and the agreed policy declares the data use `keeper_playlists` (ARS-023 §2, §3.3; enforces BR-047 AC5 in code);
- `auth.Service.Bind` returns a binding;
- at least one keeper counts;
- the effective keeper limit (§4.2) is above 0.

**Single flight.** At most one check runs in the process. A manual request that arrives while a check runs waits for it and returns that check's result.

**Ownership and lifetime (critic finding 8).** A check, whether the loop or `POST /api/keepers/check` starts it, runs in a goroutine on the keeper service's application context, which is the process context the scheduler uses. It is never run on a request context. The HTTP handler only waits for the result on its own request context. If the client or the ingress gives up, the handler returns without writing, and the check continues and records its own outcome. Only process shutdown cancels a check, which then ends `interrupted`. The keeper service's goroutines join the ADR-036 shutdown drain as a fourth item, after the scheduler, within the same 15 s bound.

**Keeper loop (critic finding 4).** The keeper service owns its own one-minute ticker. It is started in `cmd/server/main.go` right after the HTTP listener starts, independent of `openProducers`, startup resume and the schedule's `Enabled` flag, because keeper checks are reads, not production runs. Each tick, in this order:

1. Clear `item_count` and `item_count_fetched_at` where `item_count_fetched_at <= now − 30 days`. This runs whatever the agreement, connection or limit state.
2. Evaluate the due rule of [ADR-040](../decisions/adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md) rule 2 and start a check if it holds.

A disabled schedule therefore does not stop keep checking. The owner stops it with a keeper limit of 0.

### 3.3 Steps

1. Write `keeper_check.last_started_at = now`. Apply the 30-day clearing of the keeper loop's step 1 again. Load the counting keepers, ordered by `last_completed_at` ascending with NULL first, then by `playlist_id`. Set each keeper's `last_attempt_at = now`.
2. **Gate.** For each group of up to 50 keepers: `GET /playlists?part=contentDetails&id=<ids>&maxResults=50`, operation `keeper_playlists_list`. A keeper absent from the response gets `last_attempt_outcome = 'not_accessible'` and is skipped.
3. **Selection.** A returned keeper is read in full when `item_count IS NULL`, `item_count <> itemCount`, `first_completed_at IS NULL`, `last_full_scan_at IS NULL` or `last_full_scan_at <= now − 7 days`. Otherwise it completes with the gate (step 7, without `last_full_scan_at`).
4. **Fit check (critic finding 1).** Before a full read, compute `pages = max(1, ⌈itemCount / 50⌉)`, using the count the gate just returned. `L` is the effective keeper limit (§4.2), and `remaining` is `L` minus the keeper units consumed and held in the current quota bucket.
   - If `pages + 1 > L`, the read can never finish within one quota day, because a check also needs at least one gate unit. The keeper gets `last_attempt_outcome = 'limit_too_low'`; no page is requested and no unit is spent. The check continues with the next keeper.
   - Otherwise, if `pages > remaining`, the read cannot finish today. The keeper gets `quota_limit_reached`; no page is requested. The check continues with the next keeper, which may be small enough.
   - Otherwise the full read starts. If the playlist grew during the read, the ledger's keeper limit (§4.3) still stops it at the limit.

   This means a full read is never started unless it can finish in today's remaining units, so a large keeper cannot spend the limit every day without completing, and it does not starve smaller keepers. Resuming a read from a saved page token was rejected: the token is opaque YouTube data, its validity across a day is undocumented, and it would need its own storage and expiry.
5. **Full read.** Record `initial = (first_completed_at IS NULL)` before the first page. Page through `GET /playlistItems?part=contentDetails&playlistId=<id>&maxResults=50[&pageToken=…]`, operation `keeper_playlist_items_list`. For each page, run §3.4 in one write transaction with the page's `contentDetails.videoId` values, then drop them.
6. **Stop conditions.** A quota refusal by the ledger ends the whole check (§4.3). A provider or transport error on a keeper sets that keeper's outcome to `failed` (reason code) and continues with the next keeper. Context cancellation (shutdown) ends the whole check with `interrupted`. Every counting keeper of this check that has not completed gets the check's stop outcome.
7. **Completion of one keeper**, in one transaction: `last_completed_at = now_of_completion`, `first_completed_at = COALESCE(first_completed_at, now_of_completion)`, `last_full_scan_at = now_of_completion` (full read only), `item_count = itemCount`, `item_count_fetched_at = gate time`, `last_attempt_outcome = 'completed'`, `last_attempt_reason = NULL`.
8. **Finish:** `keeper_check.last_finished_at`, `last_outcome` and `last_reason`. `completed` means every counting keeper completed. `partial` means at least one keeper is `failed`, `not_accessible`, `limit_too_low` or skipped as `quota_limit_reached` by the fit check, and the check was not stopped. A stop gives `quota_limit_reached`, `quota_exhausted` or `interrupted`. `failed` means the gate call itself failed. `not_connected` is written only by a manual request.

**Outcome and reason codes.** These are closed sets. `last_attempt_reason` is set only with `failed`. The designer's sentences (keeper section of the admin interface design) map as follows:

| `last_attempt_outcome` | `last_attempt_reason` | Meaning shown |
|---|---|---|
| `quota_exhausted` | — | YouTube's quota was used up |
| `quota_limit_reached` | — | Paused: today's keeper-check limit is used up, or what is left today is too little for this playlist's full read (not an error) |
| `limit_too_low` | — | **New, needs designer copy:** this playlist needs `{units_needed}` units for one full read, more than the daily limit for keeper checks (`{limit}`) allows, so it is never read; raise the limit (`units_needed` from §5.2) |
| `not_accessible` | — | YouTube says this playlist doesn't exist or YuHaul can't read it |
| `failed` | `unreachable` (transport error or timeout) | YouTube couldn't be reached |
| `failed` | `auth` (authorization rejected or missing during the check) | YouTube isn't connected |
| `failed` | `provider_error`, `invalid_response`, `local_fault` | The reason is unavailable |
| `interrupted` | — | The reason is unavailable (YuHaul stopped during the check) |

`keeper_check.last_outcome = 'not_connected'` (manual request only) is shown as "YouTube isn't connected". The `reason` fields carry only these codes, never provider text ([ARS-019](ars-019-safe-diagnostic-contract.md)).

No list of a keeper's videos is kept in any table, log line or cache beyond the page transaction of step 5. Requests use `part=contentDetails` only, so no title is received.

### 3.4 Mark statement

Parameters: `:playlist_id`, `:counted_at` (now), `:initial` (0 or 1), and the page's video IDs.

```sql
INSERT INTO kept_video (video_id, counted_at, initial_backlog)
SELECT v.id, :counted_at, :initial
FROM video v
JOIN run r ON r.id = v.discovered_in_run_id
WHERE v.video_id IN (<page video ids>)
  AND <EndedProductionRun r>
  AND NOT EXISTS (
        SELECT 1 FROM executed_action ea JOIN run er ON er.id = ea.run_id
        WHERE ea.video_id = v.id AND ea.target_playlist_id = :playlist_id
          AND ea.action_type = 'playlist_insert'
          AND er.run_type IN ('manual','scheduled')
          AND (ea.outcome = 'succeeded'
               OR ea.outcome_reason = 'mutation_application_uncertain'
               OR (er.mutation_safety_version = 0 AND ea.outcome = 'failed')))
  AND NOT EXISTS (
        SELECT 1 FROM playlist_send_guard g
        WHERE g.video_id = v.id AND g.target_playlist_id = :playlist_id)
  AND EXISTS (
        SELECT 1 FROM keeper_playlist k
        WHERE k.playlist_id = :playlist_id
          AND <Counting k>)
ON CONFLICT (video_id) DO NOTHING;
```

`<EndedProductionRun r>` is the shared predicate of §6.1, and `<Counting k>` is the predicate of §3.1. The `EXISTS` re-checks, inside the page's write transaction, that the keeper is still designated and still counting (critic finding 6). If the owner undesignated it, or a route now targets it, while the check was reading, later pages mark nothing. The completion step 7 then updates no row, because the keeper row is gone or the keeper no longer counts; it is guarded by the same condition. The exclusion treats every addition YuHaul made or may have made to *this* playlist as YuHaul's own (BR-046 AC3(b), BR-022 AC8). An addition of the same video to another playlist does not exclude it. Known limit: a legacy version-0 run that crashed before writing any action row for a send is not detected. Keepers cannot be route targets, so this can only concern history from before the designation.

## 4. Quota ledger keeper class

### 4.1 Operation types

`quota.OpKeeperPlaylistsList = "keeper_playlists_list"` and `quota.OpKeeperPlaylistItemsList = "keeper_playlist_items_list"`, each 1 unit. Refused-call charging and outcome categories are unchanged ([ARS-012](ars-012-provider-quota-stop-pacific-reset.md) §2). They carry no run scope.

### 4.2 Effective keeper limit

```
L = keeper_quota_units                    if the setting is present
  = floor(0.05 × daily_limit)             if absent and daily_limit > 0
  = 500                                   if absent and daily_limit = 0 (unlimited)
effective = min(L, daily_limit)           if daily_limit > 0, else L
```

### 4.3 Admission

`Ledger.Acquire(ctx, op)` for a keeper operation additionally refuses (returns a nil hold, as for any quota refusal) when `keeper_consumed + keeper_held + 1 > effective`. `keeper_consumed` is the sum of `units_consumed` of the two keeper types in the current bucket date, and `keeper_held` is the units of open holds of the two types for that date. The computation runs under the ledger mutex in the same loop as the daily check, so concurrent keeper acquisitions cannot together exceed the limit. The daily-limit check still applies, so keeper units count toward the daily limit too.

After a refusal, the checker reads the keeper usage for the bucket. If `keeper_consumed + 1 > effective`, the outcome is `quota_limit_reached`; otherwise it is `quota_exhausted`. A YouTube `quotaExceeded`/`dailyLimitExceeded` answer is `quota_exhausted`.

## 5. HTTP contracts

All endpoints are behind the agreement gate (ARS-023 §3). Errors use the existing `{"error": "<code>", …}` envelope.

### 5.1 Channels (WP1; kept figures become measured with WP4)

`GET /api/analytics/channels[?from=YYYY-MM-DD&to=YYYY-MM-DD]`

- No `from` and no `to`: period `all_time`. Both: an inclusive range of UTC days, so a run counts when `from 00:00Z ≤ run.started_at < (to + 1 day) 00:00Z`. Only one of them, an unparsable date, or `from > to`: `400 {"error":"invalid_period"}`.
- `200`:

```json
{
  "period": {"kind": "all_time"},
  "trend_windows": {
    "recent":  {"from": "2026-11-11T09:00:00Z", "to": "2026-12-11T09:00:00Z", "days": 30},
    "earlier": {"from": "2026-08-13T09:00:00Z", "to": "2026-11-11T09:00:00Z", "days": 90}
  },
  "keep": {"status": "not_measured", "reason": "no_completed_check", "as_of": null,
           "keepers_not_yet_checked": 1, "keepers_not_counting": 0, "last_check": null},
  "channels": [ChannelFigures, …]
}
```

`period` is `{"kind":"range","from":"2026-11-01","to":"2026-11-30"}` for a range. `channels` contains one object per channel from which YuHaul has discovered at least one video: the distinct `video.channel_id` values, whatever the period and whether or not the account still subscribes ([BR-044](../../requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC4 as clarified 2026-12-11). Channels known only from imported history have no `video` row and are not listed. `channel_name` comes from the `channel` row when one exists, else `null`. The order is `channel_id`, and the client sorts.

`GET /api/analytics/channels/{channel_id}[?from&to]` returns the existing detail fields (`matched_routes` as in [ARS-001](ars-001-route-and-playlist-api-contracts.md), recent videos, duplicate provenance) plus `period`, `trend_windows`, `keep` and the channel's `ChannelFigures` under `figures`. Both endpoints use one function, so the values agree (BR-045 AC10). Unknown channel: `404`.

**Removed fields** (both endpoints): `total_discovered`, `total_routed`, `total_retained`, `yield`, `usefulness_rate`, `duplicate_rate`, `advisories`, `retention_signals`.

### 5.2 Keepers (WP2; `check` and attempt fields with WP4)

`GET /api/keepers` → `200`:

```json
{
  "keepers": [{
    "playlist_id": "PLk…", "name": "Keepers", "designated_at": "…",
    "counting": true, "not_counting_reason": null, "conflicting_routes": [],
    "last_completed_at": "…", "last_attempt": {"at": "…", "outcome": "completed", "reason": null},
    "item_count": 140, "units_needed": 3
  }],
  "check": {"in_progress": false,
            "last": {"started_at": "…", "finished_at": "…", "outcome": "completed", "reason": null}},
  "quota": {"limit_units": 500, "is_default": true, "used_units": 13, "quota_date": "2026-12-11",
            "daily_limit": 10000, "resets_at": "2026-12-12T08:00:00Z"}
}
```

- The client groups the two keeper operation types as one quota category, "Keeper checks". `resets_at` is the ledger's next reset time when it is known, else `null`.
- `name` comes from the servable saved playlist list ([ADR-039](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)); it is `null` when that list is not loaded or lacks the ID. Titles are never stored for keepers.
- A non-counting keeper has `"not_counting_reason": "route_target"` and `conflicting_routes: [{"route_id": "<uuid>", "name": "Lofi"}]`, using route UUIDs (ARS-004).
- `item_count` is the stored count (at most 30 days old), else `null`. `units_needed = max(1, ⌈item_count / 50⌉) + 1`, the units one check needs for a full read of this keeper including the gate, else `null`. The client compares it with `quota.limit_units` to explain `limit_too_low`.
- Keepers are ordered by `designated_at`, then `playlist_id`.

`POST /api/keepers` with body `{"playlist_id": "PLk…"}`. In one write transaction:

| Condition | Response |
|---|---|
| Empty or missing ID | `400 {"error":"invalid_playlist_id"}` |
| Already designated | `200` with the keeper, unchanged |
| ID not in the servable saved playlist list (including `not_loaded` and `not_connected`) | `409 {"error":"playlist_not_in_list"}` |
| A route that is not soft-deleted targets it (§3.1) | `409 {"error":"route_target","routes":[{"route_id","name"}]}` |
| Otherwise | `201` with the keeper; `designated_at = now` |

`DELETE /api/keepers/{playlist_id}`: `204`; `404` if not designated. Marks are never touched.

`POST /api/keepers/check` (WP4): runs a check synchronously under §3.2.

- `409 {"error":"not_connected"}`, `409 {"error":"no_counting_keeper"}`, `409 {"error":"keep_checking_disabled"}` (limit 0) or `409 {"error":"not_covered_by_policy"}` (the agreed policy does not declare `keeper_playlists`). No request is made in these cases.
- The handler waits on its request context for the check that runs on the application context (§3.2). A client disconnect or ingress timeout does not cancel or interrupt the check.
- Otherwise `200 {"outcome": "...", "reason": …, "keepers": [<keeper objects as in GET>]}` with the outcome of §3.3 step 7, including `quota_limit_reached` and `quota_exhausted`.

### 5.3 Route save guard (WP2)

[BR-046](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC2.1 refuses every save of the current configuration that has a route action targeting a keeper, including an unchanged action. AC2.2 keeps enable or disable, reorder, delete and undesignate allowed while a legacy overlap exists.

- **Save.** `POST /api/routes` and `PUT /api/routes/{route_uuid}`: inside the router store's write transaction, before any insert, if any submitted action's `target_playlist_id` is in `keeper_playlist`: `409 {"error":"keeper_playlist_target","playlist_ids":["PLk…"]}`. Nothing is written. This applies whether the action is new, changed or unchanged.
- **Enable or disable (new).** `PATCH /api/routes/{route_uuid}` with body exactly `{"is_enabled": true|false}`. It changes only `route.is_enabled` and `updated_at`, does not touch the route's conditions, actions or exclusions, and records a ConfigVersion as `PUT` does. It is not subject to the keeper guard. Errors: `400 {"error":"invalid route id"}` as for `PUT` ([ARS-001](ars-001-route-and-playlist-api-contracts.md)); `404 route not found` for an unknown **or soft-deleted** route, which is never re-enabled or changed; any other body field gives `400 {"error":"invalid_request"}`. The web route list's enable toggle (`web/src/views/RoutesView.tsx`, `toggleEnabled`) must use this endpoint instead of `PUT`, because a `PUT` re-inserts the actions and would be refused during an overlap.
- **Reorder** (`PUT /api/routes/reorder`) and **soft delete** do not write actions and are unaffected.
- **Write lock first (critic finding 7).** Route create, route update (`PUT`) and keeper designation each run on a dedicated connection that starts with `BEGIN IMMEDIATE`, following the existing pattern in `internal/metadata/searchindex.go`, and then read and check. A deferred transaction (`BeginTx(ctx, nil)`, today in `internal/router/store.go:59` and `:341`) reads under a snapshot and can fail with `SQLITE_BUSY` when it tries to write after the other side committed (WAL). That surfaces as a `500`. With the write lock taken first, the second writer waits up to the connection's `busy_timeout` (5 s, `internal/store/store.go`) and then reads the committed state, so the race ends in the clean `409` (`route_target` or `keeper_playlist_target`). If the lock is still not obtained after the timeout, the endpoint answers `503 {"error":"database_busy"}`, which is retryable and writes nothing, never `500`.
- **Restore a configuration version and apply a backtest proposal.** Checked on 2026-12-11: `config.Service.Restore` only appends a ConfigVersion copy, and runs capture their configuration from the current routes (`config.Service.ActiveVersionID`), so a restore does not change the current configuration. No operation applies a backtest proposal. `router.Store.CreateRoute` and `UpdateRoute` are the only writers of `route_action`. If restore or apply ever installs routes, it must write through those methods and so meets the same guard. That keeps BR-046 AC2.1's coverage of these operations without a separate check.
- **Showing an existing overlap.** The route editor and the keeper settings learn about an overlap from `GET /api/keepers` (`counting`, `conflicting_routes`), before any save. The route API itself does not change.

### 5.4 Settings (WP1 trend; WP4 keeper limit)

`GET /api/settings` adds `channel_trend_recent_days`, `channel_trend_earlier_days`, `keeper_quota_units` (effective integer) and `keeper_quota_units_is_default`. `PUT /api/settings` accepts:

- `channel_trend_recent_days`: an integer 1–365; `channel_trend_earlier_days`: an integer 1–730;
- `keeper_quota_units`: an integer ≥ 0 and ≤ the daily limit when the limit is positive, or `null` to return to the default.

Out of range: `400 {"error":"invalid_setting","field":"…"}`.

### 5.5 Removed endpoints (WP1, WP2)

These are unregistered and answer `404`: `GET /api/analytics/advisories`; `POST /api/analytics/advisories/{id}/dismiss|ignore|act`; `GET /api/analytics/channels/{id}/advisories`; `GET /api/analytics/channels/{id}/retention-signals`; `GET`/`POST /api/settings/retention-playlists`; `DELETE /api/settings/retention-playlists/{id}`.

## 6. Read model queries

### 6.1 Run predicates (revised 2026-12-11, owner decision on critic finding 2)

**Owner decision 2026-12-11.** A video counts in the channel figures (picked up, and so delivered, kept and duplicates) when the scheduled or manual production run that discovered it has **ended**, whatever that run's `discovery_scan_outcome`. *Discovery finished* is kept only for per-run trend totals that need a complete scan: `videos_discovered` and the acceptance rate in Analytics trends (BR-023 AC13). The specifier is recording the decision in BR-044 AC2 and BR-045 AC1 in parallel.

Two exported SQL fragments in `internal/stats`, each taking a run alias:

```sql
-- stats.EndedProductionRun(a): used by §3.4 (mark eligibility), §6.2 (cohort)
-- and by GetTemporalStats for its choice of runs.
<a>.run_type IN ('manual','scheduled')
AND <a>.status IN ('completed','failed','stopped')

-- stats.DiscoveryFinished(a): used only by GetTemporalStats, for
-- videos_discovered and the acceptance rate (BR-023 AC13), together with
-- EndedProductionRun.
CASE WHEN <a>.discovery_scan_outcome IS NOT NULL
     THEN <a>.discovery_scan_outcome = 'completed'
     ELSE <a>.status = 'completed' END
```

Together the two fragments are exactly what `GetTemporalStats` does today (`internal/stats/store.go:391–401`): it selects ended production runs and counts `videos_discovered` only from those whose discovery finished. Its behavior must not change; it only switches to the shared fragments. The superseded single fragment `stats.CountedRun` (ended **and** discovery finished, `a28adab`/`a67541e`) is not used for the cohort.

**What the cohort means per video**, relying on the facts that [ADR-042](https://github.com/bateau84/YuHaul/blob/59f288c03f92b052c597cd352df06ee0cb3b1214/docs/architecture/decisions/adr-042-discovery-survives-transient-read-faults.md#collaboration-what-cut_short-and-the-handoff-mean-for-each-video) (branch `fix/discovery-transient-faults`, `59f288c`, not merged; read-only here) records in its Collaboration section:

- A saved video has exactly one discovering run, `video.discovered_in_run_id`, and nothing later changes it. Discovery credit stays with the run that found it, so its channel figures are attributed to that run's `started_at` period.
- `cut_short` describes the run's scan, not the video: a saved video is complete in itself. A `cut_short` run's videos therefore count once the run has ended.
- A **handed-off** video (a `deferred_item` from the discovering run R after a discovery failure, a time-limit interruption or BR-002 AC10's resumed case) keeps `discovered_in_run_id = R`. It is picked up when R has ended. Its later delivery, by whichever production run evaluates it, counts toward *delivered* (§6.2 looks for a succeeded production addition by any run), and its keep counts toward *kept*.
- A video whose discovering run is still `running` or `interrupted` is not yet picked up. It counts once that run ends: it completes or stops, is discarded, or is marked as ended (all of these set an ended status). A time-limit-interrupted run that is never resumed or discarded keeps its videos out of the figures; that is the run's state, shown elsewhere, not a channel fact.
- Old run 14 (failed, no saved scan outcome) is ended, so its 62,866 videos are picked up for their channels under this rule. This closes ARD-012 finding F-1.

### 6.2 Channel aggregates

Run in one read transaction, so the two statements see one snapshot. `now` is taken once per request. Window bounds: recent `[now − R, now)`, earlier `[now − R − E, now − R)`. Period bounds as in §5.1. All bound parameters use `state.RunTimestampLayout`.

```sql
WITH cohort AS (
  SELECT v.id AS vid, v.channel_id, r.started_at,
         EXISTS (SELECT 1 FROM executed_action ea JOIN run er ON er.id = ea.run_id
                 WHERE ea.video_id = v.id AND ea.action_type = 'playlist_insert'
                   AND ea.outcome = 'succeeded' AND er.run_type IN ('manual','scheduled')) AS delivered,
         EXISTS (SELECT 1 FROM duplicate_match dm
                 LEFT JOIN title_fingerprint tf ON tf.id = dm.matched_fingerprint_id
                 WHERE dm.video_id = v.id
                   AND (tf.video_id IS NULL OR tf.video_id <> v.video_id)) AS duplicate,
         (kv.video_id IS NOT NULL) AS kept
  FROM video v
  JOIN run r ON r.id = v.discovered_in_run_id
  LEFT JOIN kept_video kv ON kv.video_id = v.id
  WHERE <EndedProductionRun r>
    [AND v.channel_id = :channel_id]
)
SELECT ch.channel_id, c.channel_name, c.last_discovered_at,
  SUM(in_p)                    AS picked_up,
  SUM(in_p * delivered)        AS delivered,
  SUM(in_p * kept)             AS kept,
  SUM(in_p * kept * delivered) AS kept_and_delivered,
  SUM(in_p * duplicate)        AS duplicates,
  SUM(in_r)                    AS recent_picked_up,
  SUM(in_r * delivered)        AS recent_delivered,
  SUM(in_e)                    AS earlier_picked_up,
  SUM(in_e * delivered)        AS earlier_delivered
FROM (SELECT DISTINCT channel_id FROM video [WHERE channel_id = :channel_id]) ch
LEFT JOIN channel c ON c.channel_id = ch.channel_id
LEFT JOIN (
  SELECT k.*,
    (:p_from IS NULL OR (k.started_at >= :p_from AND k.started_at < :p_to)) AS in_p,
    (k.started_at >= :r_from AND k.started_at < :r_to) AS in_r,
    (k.started_at >= :e_from AND k.started_at < :e_to) AS in_e
  FROM cohort k) x ON x.channel_id = ch.channel_id
GROUP BY ch.channel_id
ORDER BY ch.channel_id;
```

The second statement gives the keep-trend numerators per channel:

```sql
SELECT v.channel_id,
  SUM(kv.initial_backlog = 0 AND kv.counted_at >= :r_from AND kv.counted_at < :r_to) AS recent_kept,
  SUM(kv.initial_backlog = 1 AND kv.counted_at >= :r_from AND kv.counted_at < :r_to) AS recent_left_out,
  SUM(kv.initial_backlog = 0 AND kv.counted_at >= :e_from AND kv.counted_at < :e_to) AS earlier_kept,
  SUM(kv.initial_backlog = 1 AND kv.counted_at >= :e_from AND kv.counted_at < :e_to) AS earlier_left_out
FROM kept_video kv JOIN video v ON v.id = kv.video_id
[WHERE v.channel_id = :channel_id]
GROUP BY v.channel_id;
```

The bracketed `channel_id` filters are used by the detail endpoint. They sit inside the cohort and the base set, not after the aggregation (critic finding 5). In the critic's measurement, SQLite materialized `cohort` for every counted video and filtered afterwards, so one channel cost about as much as the whole table (1.05 s against 1.27 s on a synthetic production-size database).

**Implemented form (note of 2026-12-11, WP1).** The code (`channelFiguresSQL` in `internal/stats/figures.go`) does not run the statement above as written. It computes each cohort video's `delivered` and `duplicate` flags once into a `MATERIALIZED` CTE, aggregates those rows per channel (`GROUP BY channel_id`) into a second `MATERIALIZED` CTE, and then left-joins the base channel set to that per-channel result. The `kept` columns and the second statement are omitted until WP4. Why: on a synthetic production-size database (150,000 videos, 2,457 channels, 140 runs including one failed run of 60,000 videos), the statement as written took median 2.04 s and slowest 2.29 s for the table through the real handler, over the §6.4 gate. Profiling showed the two `EXISTS` probes cost about 0.1 s; the rest was SQLite indexing and grouping the whole materialized cohort for the per-channel join. A version without `MATERIALIZED` let SQLite flatten the CTE and repeat the delivered probe for every `SUM` that used it. The implemented form took median 1.28 s and slowest 1.33 s. With the sqlite3 CLI on the same database, both forms returned identical rows (same MD5 checksum of the full result), and every F-test passes on the implemented SQL. The detail variant keeps the channel filter inside the cohort (P1). See also §10.

The SQL is normative in what it counts. An implementation may restructure it if a test of every §9 F-case gives the same numbers. A channel with no cohort row gets zeros (`COALESCE`). The self-match filter matches [ADR-014](../decisions/adr-014-discovery-credit-requires-native-earliest-evidence.md)'s legacy self-match rule. A `duplicate_match` whose fingerprint row was deleted still counts as a recorded match.

### 6.3 Keep status

From `keeper_playlist` and §3.1, evaluated in the same transaction:

| Condition (first that holds) | `keep.status` | `reason` |
|---|---|---|
| No `keeper_playlist` row | `not_measured` | `no_keeper_designated` |
| No counting keeper | `not_measured` | `no_counting_keeper` |
| No counting keeper has `last_completed_at` | `not_measured` | `no_completed_check` |
| Otherwise | `measured` | — |

When measured: `as_of` = the minimum `last_completed_at` over counting keepers that have one, and `keepers_not_yet_checked` = the number of counting keepers with none. In every state, `keepers_not_counting` = the number of designated keepers that do not count. `last_check` = the `keeper_check` row plus `problems`: the counting keepers whose `last_attempt_outcome` is not `completed`, as `{playlist_id, name, outcome, reason, last_completed_at}`. `name` follows the §5.2 rule. For a keep-trend window, `measured` additionally requires that the minimum `first_completed_at` over counting keepers is before the window's end; otherwise that window is `not_measured` with reason `not_checked_before_period_end`.

### 6.4 Read cost and slow-read log (critic finding 5)

The critic's measurement on a synthetic database of production size gave about 1.27 s for the table and 1.05 s for one channel before the detail filter fix. *Re-checked 2026-12-11 after the cohort decision (§6.1):* that measurement used the earlier predicate. The new cohort is larger: every video of an ended production run, including `cut_short` runs and old failed runs such as run 14's 62,866 videos. Cohort cost grows roughly linearly with that count, because each cohort row runs the two `EXISTS` probes (delivered, duplicate) through the existing `video_id` indexes. The predicate itself is cheaper (no `CASE` over `discovery_scan_outcome`), and the run table is small. So the earlier figure is a lower bound, and the production-copy timing below is the decisive measurement. It must use the new predicate. This is below the revisit threshold of [ARD-012](../design/ard-012-channel-figures-and-keeper-keep-signal.md) (about 2 s), so computing figures when read stays the approach. The measurement is synthetic, so it does not settle the question for the owner's data:

- *Met 2026-12-11 (§10): owner-run on the production database, table slowest 861 ms, median 482 ms.* **Before WP1 ships (release gate, coder):** time `GET /api/analytics/channels` (all time, default trend windows) and one channel's detail on a copy of the production database, 10 requests each, and record the median and the slowest in the implementation record. If the slowest table request is 2 s or more, apply in this order and measure again: (1) a partial index `CREATE INDEX idx_executed_action_delivered ON executed_action(video_id) WHERE outcome = 'succeeded' AND action_type = 'playlist_insert'`; (2) an index on `run` covering the counted-run predicate and `started_at`; (3) only then return to the architect, because materialized per-channel aggregates would be a design change (a second truth to keep in step, which ARD-012 rejected).
- **Slow-read log:** like ADR-037's slow overview, each of the two endpoints writes one WARN `channel figures slow` when the handler took at least 2 s. The fields are `scope` (`table` or `detail`), `outcome` (`ok`, `error` or `client_aborted`), `total_ms`, `cohort_query_ms`, `keep_query_ms`, `channels` and `period_kind`. It never logs channel or video IDs. 2 s is an engineering diagnostic threshold, not a product latency promise.

## 7. Wire types

```
ChannelFigures = {
  "channel_id": string, "channel_name": string|null, "last_discovered_at": string|null,
  "picked_up": int, "delivered": int,
  "kept": Count,
  "kept_of_picked_up": Rate,      // kept / picked_up
  "kept_of_delivered": Rate,      // kept_and_delivered / delivered
  "duplicates": int,
  "duplicate_share": Rate,        // duplicates / picked_up
  "delivery_trend": Trend,        // recent_delivered/recent_picked_up vs earlier_…
  "keep_trend": Trend             // recent_kept/recent_picked_up vs earlier_…
}
Count = {"status":"measured","value":int}
      | {"status":"not_measured","reason":KeepReason}
Rate  = {"status":"measured","numerator":int,"denominator":int,"value":number}
      | {"status":"no_data","numerator":int,"denominator":0}
      | {"status":"not_measured","reason":KeepReason}
Trend = {"recent":Rate,"earlier":Rate,
         "direction":"up"|"down"|"unchanged"|null,
         "change":number|null,
         "left_out_initial_backlog":{"recent":int,"earlier":int}|null}
KeepReason = "no_keeper_designated"|"no_counting_keeper"|"no_completed_check"|"not_checked_before_period_end"
```

Rules:

1. A rate or count built on kept is `not_measured` whenever `keep.status` is `not_measured` (or, for a keep-trend window, when that window is not measured). This takes precedence over `no_data`. No numeric `value` is sent in `not_measured` or `no_data`.
2. Picked up, delivered and duplicates are always measured integers.
3. `value` is the exact quotient as a JSON number. Rates of `delivery_trend` and the two keep rates lie in [0, 1]. A `keep_trend` window may exceed 1 (BR-045 AC7).
4. `direction` is set only when both windows are `measured`. It is computed exactly, as the sign of `recent.numerator × earlier.denominator − earlier.numerator × recent.denominator` (positive `up`, negative `down`, zero `unchanged`). `change` = `recent.value − earlier.value`, else `null`.
5. `left_out_initial_backlog` is `null` for `delivery_trend`. For `keep_trend` it gives the per-window counts of `initial_backlog = 1` marks, so the interface can say that some were left out.
6. **Sorting (client):** each column's sort value is the integer, or `Rate.value` when measured, or `Trend.change` when set; otherwise it is unknown and sorts last in both directions, with ties by channel name ([BR-045](../../requirements/requirements/br-045-channel-keep-funnel-and-trend.md) AC9; existing `web/src/lib/channelSort.ts` pattern).

**Example.** BR-045's verification seed, with one completed check: `picked_up 10`, `delivered 4`, `kept {"status":"measured","value":3}`, `kept_of_picked_up {"status":"measured","numerator":3,"denominator":10,"value":0.3}`, `kept_of_delivered {"status":"measured","numerator":2,"denominator":4,"value":0.5}`.

## 8. Compatibility, security and release

- The API changes in §5 are breaking for the web client, which ships with them, and `web/src/api/mock.ts` changes in the same commit series ([ARS-001](ars-001-route-and-playlist-api-contracts.md) compatibility statement).
- A pre-migration image fails on the migrated schema (missing `advisory` and `retention_playlist`). Rollback is the pre-migration backup. The coder adds an entry to the [upgrade notes](../../user-docs/upgrade-notes.md) for each migration. The WP1 entry includes the advisory-notes export of §2.1. The WP2 entry says that active retention-playlist designations become keepers, and that any of them that a route delivers to shows as not counting until the overlap is resolved.
- No new secret, token or external host. Keeper reads use the existing bound authorization. The keeper and settings endpoints are behind ingress BasicAuth and the agreement gate.
- Logs never contain keeper video IDs or playlist item lists ([ARS-019](ars-019-safe-diagnostic-contract.md)).

## 9. Conformance verification

The coder owns these tests. Use real migrated SQLite and, for YouTube, the counting fake provider through the ADR-001 seam. None of them has been run.

**Migrations**

- M1. A database with advisory rows, `advisory_*` settings, retention signals and `total_retained` values → after §2.1, the tables, keys and column are gone and other channel columns are unchanged.
- M2. Active and inactive `retention_playlist` rows with titles → after §2.2 only the active IDs are in `keeper_playlist`, and no table holds a title from them. One carried active row is also the target of a live (disabled) route's action: after the migration, `GET /api/keepers` reports it `counting: false` with that route, and a check makes no request for it.
- M3. The advisory-notes export command of §2.1, run on a disposable pre-migration copy with one noted and one un-noted advisory, writes a header and exactly one data row; on a migrated database it exits 1 with `no such table: advisory` and the output file is empty. Repeat on a copy of the production database before writing the upgrade note.

**Figures (§5.1, §6, §7)**

- F1. BR-045's seed (10 picked up; 4 delivered, one to two playlists; 1 deferred-only; 1 dry-run-only addition; marks on 2 delivered and 1 undelivered) gives 10 / 4 / 3, 30 % (3 of 10) and 50 % (2 of 4).
- F2. *(Revised for the owner's cohort decision.)* Videos discovered by an ended manual or scheduled run count as picked up whatever its scan outcome: `completed`, `cut_short` and `no_source_scanned` runs, a `stopped` run, a failed run with no saved outcome (run-14 shape), and a run marked as ended or discarded. Videos of a `running` or `interrupted` run, a dry run, a replay or a backtest are not picked up until (for production runs) the run ends. A handed-off video is picked up for its discovering run's period, and its delivery by a later receiving run counts as delivered. Analytics trends' `videos_discovered` still excludes runs whose discovery did not finish (unchanged `GetTemporalStats` test). *Superseded wording:* "Videos discovered by a run with `discovery_scan_outcome = 'cut_short'`, by a running run, and by a failed run with no saved outcome are not picked up, and their later deliveries and marks change no figure. Videos of a `stopped` run whose scan completed count."
- F3. Period: runs inside and outside `[from, to]` by `started_at` are counted correctly; `period` echoes the range; no parameters means all time; invalid combinations give `400 invalid_period`.
- F4. Each `KeepReason` of §6.3 produces `not_measured` kept and keep rates, with no numeric value.
- F5. A channel discovered only before the selected period, and a channel whose videos all came from runs that have not ended (or from simulations, which create no `video` rows), are listed with 0 picked up and `no_data` rates. A channel the account no longer subscribes to is listed. A channel known only from an imported corpus (fingerprint rows, no `video` row) is not listed.
- F6. Duplicates: 3 videos with matches, plus a legacy self-match row and a video excluded by every route → `duplicates 3`, share 0.3.
- F7. Delivery trend with 30/90: earlier 9 of 75, recent 1 of 33 → `down`, exact. A window with 0 picked up → `no_data` and `direction null`. Changing the settings changes the windows and nothing else.
- F8. Keep trend: 4 marks counted in the recent window and 2 picked up → value 2.0; `initial_backlog` marks are left out and counted in `left_out_initial_backlog`; the earlier window is `not_measured` when the first completion came after its end.
- F9. The detail endpoint's `figures` equals the table row for the same parameters.
- F10. A production run that accepts videos writes no retained count (the column is gone), and kept stays `not_measured` without keepers.
- F11. After a production run no advisory is generated; every §5.5 endpoint answers `404`.

**Keepers and guard (§5.2, §5.3)**

- G1. Designating a playlist targeted by an enabled or a disabled route → `409 route_target` with the routes. One targeted only by a soft-deleted route → `201`.
- G2. Creating or saving a route whose action targets a keeper, including re-saving an unchanged overlapping action, → `409 keeper_playlist_target`, and nothing changes.
- G3. A migrated overlapping designation shows `counting: false` with the conflicting route, and a check does not read it. During the overlap, `PATCH` enable and disable, reorder, soft delete and undesignate succeed, and a production run still delivers to that playlist. After the action is given another playlist (or the route is deleted), the keeper shows `counting: true`, and the next check excludes the videos YuHaul delivered there.
- G6. `PATCH /api/routes/{uuid}` changes only `is_enabled` (conditions, actions and exclusions are byte-identical afterwards) and records a ConfigVersion; extra fields give `400`. Web: the route list toggle sends `PATCH`, never `PUT`.
- G7. Restoring a configuration version whose snapshot targets a keeper leaves the routes and `ActiveVersionID`'s captured configuration unchanged (guards the "restore does not install" premise of §5.3).
- G4. Designating an ID not in the saved list → `409 playlist_not_in_list`.
- G5. Undesignating keeps every mark and kept count.

**Keeper check (§3, §4)**

- K1. First check: eligible videos are marked once with `initial_backlog = 1`. The ledger has one `keeper_playlists_list` row and one `keeper_playlist_items_list` row per page.
- K2. The next check with an unchanged count makes exactly one gate call and advances `last_completed_at`.
- K3. With a changed count, the keeper is read in full; a newly added eligible video gets `initial_backlog = 0` and `counted_at` = the check time.
- K4. Not marked: a video YuHaul added to this keeper (succeeded), one with an uncertain row, one with a held guard, and one with a version-0 failed row. A video YuHaul added only to another playlist is marked.
- K5. A video with no `video` row, or discovered by a run that has not ended (`running`, `interrupted`), is not marked. Once its run ends, the next full read marks it. A video of a `cut_short` run that has ended is marked.
- K6. A video in two keepers gets one mark.
- K7. A marked video removed from the keeper keeps its mark after a full read.
- K8. With an unchanged count and `last_full_scan_at` 7 days old, the keeper is read in full.
- K9. Keeper limit 3, keeper needing 5 pages: exactly 3 keeper units in the bucket; outcome `quota_limit_reached`; marks from the pages read are kept; `last_completed_at` is unchanged; the next bucket continues. Concurrent keeper acquisitions never exceed the limit (ledger unit test).
- K10. Daily budget exhausted → `quota_exhausted`, ledger rows as ADR-033/ARS-012 require, and no ERROR log line.
- K11. Provider failure on page 2 of keeper A → A is `failed`, page-1 marks stay, keeper B completes, `as_of` does not move past A's previous completion, and the outcome is `partial`.
- K12. A keeper absent from the gate response → `not_accessible`.
- K13. No counting keeper, not connected, agreement not current, or limit 0 → zero provider requests.
- K14. Two concurrent manual checks → one request sequence, and both get the same result.
- K15. `item_count` fetched 30 days ago is cleared on the next tick, and the next check reads that keeper in full.
- K16. Gate and page requests carry `part=contentDetails` only; after a check, no table other than `kept_video`, `keeper_playlist` and `keeper_check` changed, and no log line contains a video ID.
- K17. The keeper loop (§3.2), not the production scheduler, starts a check when one is due; it does not start one within 1 hour of the last start, or when the keeper limit is used up.
- K18. Shutdown during a read → `interrupted`, and finished pages stay marked.
- K19. Fit check: keeper A has 3,000 items (60 pages) and keeper B 100 items. With a limit of 50, A gets `limit_too_low` with no `keeper_playlist_items_list` row for A and `units_needed` 61 in `GET /api/keepers`, and B completes the same day. With a limit of 100 and 30 units already used, A gets `quota_limit_reached` with no page request, B completes, and on the next quota day A completes.
- K20. Between page 1 and page 2 of keeper A's read: (a) undesignate A, so page 2 marks nothing and no `keeper_playlist` row is recreated; (b) in a second case, insert a live route action targeting A directly in SQL (a legacy-overlap fixture, bypassing the guard), so page 2 marks nothing and A's `last_completed_at` is unchanged.
- K21. A manual check whose HTTP client disconnects after 1 s still completes, records `completed`, and its marks are present. Shutdown during a manual check records `interrupted` and the drain finishes within the ADR-036 bound.
- K22. With the schedule disabled, and with an interrupted run whose startup resume is waiting for agreement, the keeper loop still clears a 30-day-old `item_count`. Once the agreement is current, it still starts a due check while the schedule is disabled.
- K23. A shipped policy whose `covers` lacks `keeper_playlists`: no keeper request from the loop, `409 not_covered_by_policy` from the manual endpoint. The same build with `keeper_playlists` declared and agreed checks normally.
- R1. Two concurrent writers on separate connections (designation of P and a route save targeting P), started together: exactly one succeeds and the other answers `409`, never `500`. With the write lock held by a third connection beyond `busy_timeout`: `503 database_busy` and nothing written.
- P1. The detail endpoint's query plan has the `channel_id` filter inside the cohort (EXPLAIN QUERY PLAN shows the `video.channel_id` index or filter before aggregation); a slow-read WARN is written at or above 2 s with only the allowed fields.

**Web (Vitest)**

- W1. `not_measured` and `no_data` render without a number, and sort last in both directions; the trend sorts by `change`.
- W2. No advisory element, count or action remains.
- W3. The keeper settings show the overlap as not counting and the refusal messages; the copy comes from the designer.

**Composition (assembled binary):** see [ARD-012 Verification](../design/ard-012-channel-figures-and-keeper-keep-signal.md#verification-and-remaining-uncertainty).

## 10. Implementation record

### WP1 (2026-12-11, branch `feat/insights-figures-wp1`, PR #25; release gate met 2026-12-11 (owner-run on the production database: table slowest 861 ms); ships with PR #25 as v1.8.0)

**Realized.** §2.1 as migration `034_retire_channel_advisories`; the `total_retained` increment, `state.Store.IncrementChannelRetainedTx`, the advisory generator hook and `internal/advisory` are removed; §5.1 and §7 in `internal/stats/figures.go` (wire types with `not_measured` and `no_data` carrying no value); §5.4 trend keys in `internal/channeltrend` and `GET`/`PUT /api/settings` (all-or-nothing validation, `400 invalid_setting` with `field`); the §5.5 advisory and retention-signal endpoints answer `404`; §6.1 fragments `stats.EndedProductionRun` and `stats.DiscoveryFinished`, which `GetTemporalStats` now uses (its existing tests pass unchanged); §6.4 slow-read WARN; the web table, cards, detail and Settings → Channel trend per the admin interface design. `cmd/figurestiming` times both endpoints read-only on a database copy.

**Choices within this specification.**

- **Keep status before the keeper registry.** §6.3 reads `keeper_playlist`, which WP2 creates. Until then the designations are the active `retention_playlist` rows (the rows §2.2 carries over), evaluated with the §3.1 counting predicate. So `keep.reason` is `no_keeper_designated`, `no_counting_keeper` or `no_completed_check`, and kept is never measured. The Settings retention section carries the anchor `#keeper-playlists` so the Insights links land on it; WP2 renames it.
- **Query restructured (§6.2 permits it).** The cohort's delivered and duplicate flags are computed once into a `MATERIALIZED` CTE and aggregated per channel before the join to the base set. The literal §6.2 shape indexed and grouped the whole materialized cohort, and, when restructured without `MATERIALIZED`, SQLite flattened the CTE and repeated the delivered probe per `SUM`. Both shapes return identical rows on the synthetic database (same checksum), and every F-test passes on the restructured SQL. The channel filter for the detail stays inside the cohort (P1).
- **Remedy (1) of §6.4 measured, not applied.** The partial index `idx_executed_action_delivered` changed nothing measurable (sqlite3 CLI: 1.08–1.23 s with it, 1.09 s without), because each video has at most a few action rows. It is not part of migration `034`.

**Review follow-ups (2026-12-11, PR #25).** The own-figures statement moved directly under the `h1`, before the Yu stage (General's decision on BR-045 AC11). The channel detail no longer fails with `500` when one of the ten newest videos has no final outcome (`video.final_outcome` NULL): `VideoSummary.final_outcome` is nullable and the client shows "Not decided yet". Without this, `figurestiming` would exit 1 on such a production copy. A trend with an empty period reads *no data* with the period named; *not measured* and *no data* are in the muted ink. `figurestiming` prints PASS or FAIL against the 2 s rule for the table's slowest request and exits 0 on PASS, 3 on FAIL and 1 when it could not time. Unknown words (*not measured*, *no data*) are muted wherever they appear, also inside a longer cell text such as the phone card's "0 · no data" and the keep trend's "not measured → not measured".

**Tests.** M1 `internal/store` `TestMigration034RetiresChannelAdvisories`; M3 run by hand with the `sqlite3` 3.46.1 CLI (recorded in the [upgrade notes](../../user-docs/upgrade-notes.md#database-version-34-channel-advisories-retired-v180)); F1–F7, F9 and P1 `internal/stats/figures_test.go` (F4 covers the three reasons reachable in WP1; F8's measured parts wait for WP4); F10 `internal/pipeline` `TestPipeline_ActionExecutionUpdatesChannelCounters` plus F1/F4; F11 `internal/server` `TestAnalyticsRoutesReachable` and `internal/stats` `TestHandler_RetiredEndpointsAreGone`; slow-read WARN `TestHandler_ChannelFiguresSlowReadWarn`; trend settings `internal/config` `TestChannelTrendSettings`; W1 and W2 `web/src/lib/channelSort.test.ts` and `web/src/views/ChannelsView.test.tsx`.

**More tests from the review:** single-day period (`from == to`) in Go (F3) and web; slow-read WARN `error` and `client_aborted` outcomes; the `<0.1%` threshold; no flow bar for a row with nothing picked up; statement position; a NULL final outcome on the detail. Mutation probes on the period order, the WARN outcome, the `<0.1%` threshold and the flow-bar guard were each caught.

**Timing (§6.4).** Synthetic database built from migrations 001–034: 150,000 videos from 2,457 channels, 140 runs (run 14 failed with no scan outcome and 60,000 videos; 10 cut-short runs), 25,500 action rows, 250,000 fingerprints, 55,500 duplicate matches. Through the real handlers with `figurestiming --runs=10` (modernc driver, one laptop core): before the restructuring the table took median 2.04 s, slowest 2.29 s (over the gate); after it, **table median 1.28 s, slowest 1.33 s**; detail of the channel with the most videos (546) median 1.04 s, slowest 1.09 s, of which the figures statement is about 5 ms and the rest is the existing duplicate-credit reads. **Release gate met (2026-12-11, owner-run on the production database: 106,555 videos from 87 channels, `figurestiming --runs=10`):** table (all time) median 482 ms, slowest 861 ms; detail of the largest channel median 84 ms, slowest 92 ms; verdict PASS (slowest table request under 2 s). No §6.4 remedy is needed.

## Satisfies

- [BR-044 — Truthful Channel Figures and Advice](../../requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC1–AC6, AC8
- [BR-045 — Channel Keep Funnel and Trend](../../requirements/requirements/br-045-channel-keep-funnel-and-trend.md) AC1–AC10
- [BR-046 — Keeper Playlists as the Keep Signal](../../requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC1–AC9
- [BR-022 — User Retention and Value Signals](../../requirements/requirements/br-022-user-retention-and-value-signals.md) AC8, AC9

## Derived from

- [ARD-012 — Channel Figures and the Keeper-Playlist Keep Signal](../design/ard-012-channel-figures-and-keeper-keep-signal.md)
- [ADR-040 — Keeper Check by Item-Count Gate and Selective Rescan](../decisions/adr-040-keeper-check-by-item-count-gate-and-selective-rescan.md)

## Depends on

- [ARS-023 — Terms and Privacy Agreement](ars-023-terms-and-privacy-agreement.md)
- [ARS-001 — Route, Playlist, and Run-Outcome API Contracts](ars-001-route-and-playlist-api-contracts.md)
- [ARS-012 — Run Quota Stop and Refused-Call Charging](ars-012-provider-quota-stop-pacific-reset.md)
- [ARS-019 — Safe Diagnostic Contract](ars-019-safe-diagnostic-contract.md)
