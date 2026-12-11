---
type: specification
title: ARS-025 — Schedule Zone, Save Mark, Cron Slot Resolution and the Next-Run API
description: Exact contract for ADR-043 — the scheduler_settings keys schedule_zone and schedule_saved_at, zone-name validation, the settings PUT/GET and overview fields, the zone check endpoint, wall-clock cron resolution across daylight-saving changes, the server-zone description, log attributes, compatibility and tests.
tags: [architecture, specification, scheduling, time-zone, dst, settings, api, overview]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted specification, 2026-12-11; recheck fix the same day: `@every` is never stopped by the zone (§2, §5.2 steps 3–4, test 13e) and the clock-step-backwards bound is recorded (§5.5). Revised earlier the same day after critic review of `4788005` (SOUND WITH CHANGES): `schedule_status.state` (§2, §5.3), write-locked saves and a conditional slot claim (§1.1, §5.2, §5.5), validation of every field before any write (§3), the empty-segment rule (§3.1) and zone equivalence in the check endpoint (§4). Implemented on branch `feat/schedule-browser-timezone-impl` (2026-12-11, not yet merged or released). Realizes [ADR-043](../decisions/adr-043-schedule-zone-storage-and-wall-clock-slots.md). Conformance evidence: §9.1.

## Purpose and scope

The scheduler, the settings API, the overview API and the web must agree on four things: which zone the schedule's times of day are in, when a save makes earlier times handled, which instant a cron time of day becomes on a clock-change night, and how the next run time and zone are reported.

*Example.* The owner's browser reports `Europe/Oslo`. `GET /api/settings/schedule-zone-check?zone=Europe%2FOslo` answers `recognised: true`, so Settings offers "Use this browser's time zone (Europe/Oslo)". The owner saves; the web sends `PUT /api/settings` with `"schedule_zone": "Europe/Oslo"`. The server writes the zone and `schedule_saved_at` in one transaction and answers with `schedule_status.zone = {"source": "saved", "name": "Europe/Oslo", "utc_offset_seconds": 3600}` and `next_run_at = "2027-01-11T12:00:00+01:00"`. A request with `"schedule_zone": "Mars/Olympus"` gets `400 {"error":"invalid_setting","field":"schedule_zone","reason":"unknown_time_zone"}` and nothing changes.

In scope: `internal/scheduler` (store, parser, scheduler), `internal/config` settings handlers, the overview provider and `cmd/server` wiring. The Settings and Board presentation belongs to the design specification; the web consumes the fields defined here.

## Implements

- [ADR-043 — Schedule Zone in Scheduler Settings, Wall-Clock Slot Resolution and a Durable Save Mark](../decisions/adr-043-schedule-zone-storage-and-wall-clock-slots.md)

## Satisfies

| Authority | Where |
|---|---|
| [BR-016](../../requirements/requirements/br-016-configurable-scheduled-runs.md) AC7, AC7.4 | §5.2, §6 |
| BR-016 AC7.1 | §3, §4, §8 |
| BR-016 AC7.2, AC7.3 | §2, §7 |
| BR-016 AC7.5, AC6 | §2 (including `state`), §5.3 |
| BR-016 AC7.6, AC4a | §1, §3 step 4, §5.2, §5.5 |
| BR-016 AC7.7, AC5 | §1 |
| BR-016 AC4e | §5.4 |
| BR-016 AC7.8 (added at `ad98c85`) | §2 `state`, §5.2 steps 3, 4 and 7, §5.3 |

## 1. Storage

Table `scheduler_settings (key, value)` from migration `005_scheduler`. No migration.

| Key | Value | Absent means |
|---|---|---|
| `schedule_expression` | unchanged | unchanged |
| `schedule_enabled` | unchanged | unchanged |
| `handled_slot` | unchanged: newest real scheduled time acted on, UTC RFC 3339 nano | unchanged |
| `schedule_zone` (new) | A name that passed §3.1 when it was saved, stored exactly as received | No zone saved yet: the server's local zone applies (§7) |
| `schedule_saved_at` (new) | UTC instant, `time.RFC3339Nano`, of the most recent save that changed `schedule_expression`, `schedule_enabled` or `schedule_zone` | No such save recorded: no lower bound |

Invariants:

1. `schedule_zone` is written only by `Store.SaveSchedule` (§1.1), only from a request field `schedule_zone`. Nothing deletes it; there is no "clear" operation.
2. `schedule_saved_at` is written in the same transaction as the change it records, and only when that transaction changes at least one of the three schedule keys.
3. A `schedule_saved_at` value that does not parse is a read error (as for `handled_slot`); the scheduler starts nothing on that check and logs ERROR.
4. `SaveSchedule` and `ClaimSlot` are the only writers of the schedule keys, `schedule_saved_at` and `handled_slot` in production, and each takes SQLite's write lock **before it reads** (§1.1), so they are serialized and each sees the other's committed result.

### 1.1 Store operations

- `Snapshot(ctx) (Snapshot, error)` reads `schedule_expression`, `schedule_enabled`, `schedule_zone`, `schedule_saved_at` and `handled_slot` with **one** `SELECT key, value FROM scheduler_settings WHERE key IN (…)`, so the values come from one database snapshot. `Snapshot` holds `Expression string`, `Enabled bool`, `Zone string`, `ZoneSaved bool`, `SavedAt time.Time` (zero when absent), `HandledSlot time.Time` (zero when absent).
- **Write-lock-first transactions.** Both writers below take SQLite's write lock with the transaction's first statement, before any read: either a no-op write first (as `discovery.Engine.beginWriteTx` does, `internal/discovery/engine.go:122-141`) or `BEGIN IMMEDIATE` on a dedicated connection (as `metadata.inWriteTx` does, `internal/metadata/searchindex.go:525-575`). Reason: under WAL a deferred transaction that reads and then upgrades fails at once with `SQLITE_BUSY` when another writer committed in between, without waiting for `busy_timeout`, and it could act on a value it read before the other commit.
- `SaveSchedule(ctx, u ScheduleUpdate, now func() time.Time) (changed bool, err error)` where `ScheduleUpdate{Expression *string; Zone *string}`. In one write-lock-first transaction: take the lock; **then** call `now()` once to get the save moment `at` (so `at` is later than every claim committed before this save, §5.5); read the current three keys; if `u.Expression != nil`, the new expression is `*u.Expression` and the new enabled flag is `*u.Expression != ""` (today's rule); if `u.Zone != nil`, the new zone is `*u.Zone`. `changed` is true when the expression string, the enabled flag or the zone (including absent → present) differs from the stored value. Write only the changed keys; if `changed`, write `schedule_saved_at = at.UTC()`. Commit.
- `ClaimSlot(ctx, seen Snapshot, slot time.Time) (claimed bool, err error)` replaces the minute check's use of `SetHandledSlot`. In one write-lock-first transaction: re-read `schedule_expression`, `schedule_enabled`, `schedule_zone` (presence and value), `schedule_saved_at` and `handled_slot`. If any of the first four differs from `seen`, or the stored `handled_slot` is at or after `slot`, write nothing and return `claimed=false`. Otherwise write `handled_slot = slot.UTC()`, commit, and return `claimed=true`.
- `GetSchedule` and `HandledSlot` keep their behavior. `SetHandledSlot` and `SetSchedule` stay as seeding helpers for tests only; production code paths must use `ClaimSlot` and `SaveSchedule`.

## 2. Read model: `schedule_status`

One JSON object, produced by `Scheduler.Status` (§5.3) and served identically by both endpoints:

- `GET /api/settings` and the `PUT /api/settings` response: new key `schedule_status`. The existing `schedule` string stays.
- `GET /api/overview`: new key `schedule_status`.

```json
{
  "state": "on",
  "enabled": true,
  "next_run_at": "2027-01-11T12:00:00+01:00",
  "zone": {
    "source": "saved",
    "name": "Europe/Oslo",
    "utc_offset_seconds": 3600
  }
}
```

| Field | Type | Rule |
|---|---|---|
| `state` | string | Whether the schedule can start hauls, decided in this order (first match wins): `off` — `enabled` is false; `expression_invalid` — the stored expression does not parse (only possible for a value written before validation existed or outside the API); `zone_unavailable` — the expression is a **cron** expression and a saved zone cannot be loaded (§5.2 step 4); `no_upcoming_time` — the cron expression has no slot within the parser's one-year search horizon (for example `0 0 31 2 *`); `on` — otherwise. An `@every` schedule does not depend on a zone (BR-016 AC7), so it is `on` whenever it is enabled and parses, even with an unloadable saved zone. Every state except `on` and `off` means **scheduled hauls are not starting** and the minute check is logging ERROR; the web must say so rather than look healthy. A client must treat an unknown value like `zone_unavailable` (not starting, reason unknown). |
| `enabled` | boolean | `schedule_enabled` is true and `schedule_expression` is non-empty (the owner's setting, independent of `state`). |
| `next_run_at` | string or `null` | Non-null **exactly when `state` is `on`**. The next scheduled start the scheduler will consider (§5.3), as RFC 3339 with seconds, written with the **schedule zone's offset at that instant** (offset zero is written `Z`). So the text before the offset is the wall-clock time in the schedule zone, and the whole string is one unambiguous instant. It says when a start is due, not that it will start (AC4d). |
| `zone.source` | `"saved"` or `"server"` | `"saved"` when `schedule_zone` exists; otherwise `"server"`. |
| `zone.name` | string or `null` | `"saved"`: the stored name. `"server"`: the server zone's IANA name from §7, or `null` when it cannot be known. |
| `zone.utc_offset_seconds` | integer or `null` | The zone's UTC offset at response time (east positive). `null` only when a saved zone cannot be loaded (whatever the expression, so the web can still show that the saved zone is unusable). |

Instants for an `@every` schedule whose saved zone cannot be loaded (`next_run_at`, the logged `slot`) are written in UTC (`Z`), since there is no zone offset to use.

The GET responses never contain a top-level key named `schedule_zone`. (The current web resends the whole GET object on every save; a returned `schedule_zone` would come back and could restore a stale zone. This protects the **zone** only: a stale tab that resends an old `schedule` expression still overwrites the expression, a pre-existing last-writer-wins behavior that AC7 does not address.)

## 3. `PUT /api/settings`

New optional body field `"schedule_zone": string`. Absent or `null` means "do not change the zone". Any other JSON type fails decoding with the existing `400 invalid request body`. Unknown fields stay ignored (including `schedule_status` sent back by the web).

Processing order (normative):

1. Decode.
2. Validate **every field before any write**: the existing trend-day checks; `schedule` with `scheduler.ParseSchedule` when present and non-empty (zone argument irrelevant for syntax; pass `time.UTC`); `schedule_zone` with §3.1 when present; `quota_limit ≥ 0` when present (existing response `400 {"error":"quota_limit must be non-negative"}`, moved here from after the schedule write). Any failure answers its error and writes nothing. `duplicate_threshold` has no refusal (the service clamps it to [0, 1]) and `duplicate_behavior` is ignored, so neither needs a check. A field added later must join this step.
3. If `schedule` or `schedule_zone` is present: `SaveSchedule(ctx, {Expression, Zone}, clock)` with the handler's clock function (`time.Now` in production, injectable in tests). A failure answers `500 {"error":"failed to update schedule"}` and the transaction leaves all three keys unchanged.
4. The save mark moves only when step 3 reports `changed` (ADR-043 "For the owner").
5. The remaining settings are written as today. A *write* failure after step 2 (a database error, answered 500) can still leave earlier writes in place; only the schedule keys are atomic among themselves. That is unchanged and outside AC7.
6. Answer `200` with the settings response (§2).

| Request | Response | Effect |
|---|---|---|
| `{"schedule_zone":"Europe/Oslo"}` | 200 | zone saved; mark moves if the zone differed |
| `{"schedule":"0 6 * * *"}` from any browser | 200 | expression saved; zone untouched |
| whole GET object resent unchanged | 200 | nothing changes; mark does not move |
| `{"schedule_zone":"Mars/Olympus","quota_limit":5000}` | `400 {"error":"invalid_setting","field":"schedule_zone","reason":"unknown_time_zone"}` | nothing changes, quota included |
| `{"schedule_zone":"Local"}`, `""`, `"posix/Europe/Oslo"`, `"/etc/localtime"`, `"Europe//Oslo"` | same 400 | nothing changes |
| `{"schedule":"0 7 * * *","quota_limit":-1}` | `400 {"error":"quota_limit must be non-negative"}` | nothing changes, schedule included |

### 3.1 Zone-name validation (`scheduler.ValidZoneName(name) (*time.Location, error)`)

A name is recognised when all hold:

1. 1–64 characters from `A–Z a–z 0–9 _ + - /`, made of non-empty segments separated by single `/` (so no leading, trailing or doubled `/`, e.g. `Europe//Oslo` is refused even though the file lookup would find it).
2. Not `Local`, `localtime` or `posixrules`, and not starting with `posix/` or `right/` (system-directory variants that are not plain IANA zones; `right/` zones count leap seconds).
3. `time.LoadLocation(name)` succeeds.

The scheduler package imports `_ "time/tzdata"` so step 3 never depends on the image's zone files.

## 4. `GET /api/settings/schedule-zone-check?zone=<name>`

Read-only; lets the web decide whether to offer "Use this browser's time zone". Mounted on the same settings mux.

- `zone` present and non-empty: `200 {"zone": <name as given>, "recognised": <bool>, "utc_offset_seconds": <int or null>, "equivalent_to_schedule_zone": <bool or null>}`.
  - `recognised` is the §3.1 result; the offset is the zone's current offset when recognised, else `null`.
  - `equivalent_to_schedule_zone` is `true` when the given zone and the schedule zone in use (saved, or the server location when none is saved) have the same UTC offset at every instant from the response time through ten years later, so switching would change no scheduled instant; `false` otherwise; `null` when the given zone is not recognised or a saved zone cannot be loaded. Compare by walking both zones' periods with `ZoneBounds()` from now, not by name. Link aliases are therefore equivalent (Chrome reports `Asia/Calcutta` where Firefox reports `Asia/Kolkata`), and so are distinct zones with the same future rules (`Europe/Oslo` and `Europe/Berlin`).
  - The field is a fact for the web, not a rule: whether Settings hides "Use this browser's time zone" for an equivalent zone is a design and requirements decision (BR-016 AC7.1 says the action appears when the browser's IANA zone *differs*, which a name-level reading would still offer).
- `zone` missing or empty: `400 {"error":"invalid_setting","field":"zone","reason":"missing"}`.

## 5. Scheduler

### 5.1 Construction and wiring

- `ParseSchedule(expr string, zone *time.Location) (ScheduleParser, error)`. `@every` ignores `zone`. A nil zone is a programming error (return an error).
- New option `WithServerLocation(*time.Location)` (default `time.Local`) so tests do not depend on the host's zone. The server-zone description (§7) is computed once in `NewScheduler`.
- `cmd/server/main.go`: construct the scheduler right after `scheduler.NewStore` and before `config.NewHandler`, still after `metadata.PrepareSearchIndex` (guarded by `prepare_search_index_order_test.go`). Wire it into the config handler (a `ScheduleStatusProvider` interface: `Status(ctx, now) (scheduler.Status, error)`) and into the overview provider. `Start` stays where it is.

### 5.2 Minute check (`tick`) — changes to today's algorithm

1. `snap := store.Snapshot(ctx)`; on error log ERROR and return.
2. Disabled or empty expression: return.
3. Parse first: `parser := ParseSchedule(snap.Expression, …)`; failure: log ERROR as today and start nothing (`state = expression_invalid`). The zone is bound in step 4, so the implementation may parse the fields and bind the zone separately (for example `ParseSchedule` returning a value with a cron/interval kind and a `WithZone(loc)` step); the observable order is what is normative.
4. Zone, **for cron expressions only**: if `snap.ZoneSaved`, `ValidZoneName(snap.Zone)` (the location may be cached by name). Failure: log ERROR `scheduler: saved schedule zone cannot be loaded` with `schedule_zone`, start nothing, **never fall back** to the server zone (`state = zone_unavailable`). Otherwise the server location. An `@every` schedule skips this step and is never stopped by the zone.
5. `anchor`: unchanged (newest run started by the schedule or Run Now, else this process's start; then the later of that and `snap.HandledSlot`). The existing WARNs stay.
6. `floor := later of anchor and snap.SavedAt`. If `snap.SavedAt` is after `now`, log WARN `scheduler: schedule save mark is in the future; check the system clock` with `schedule_saved_at` and `now`.
7. The due slot is the newest slot in `(floor, now]`:
   - cron: iterate `parser.Next` starting from `floor`;
   - `@every`: `n := (now − anchor) / interval`, `slot := anchor + n·interval`; due when `n ≥ 1` and `slot > floor`. The phase stays on `anchor`; the mark only filters.
   - A parser search failure (no slot within the horizon) logs ERROR as today and starts nothing (`state = no_upcoming_time`).
8. `claimed := store.ClaimSlot(ctx, snap, slot)` replaces today's `SetHandledSlot`. An error: log ERROR and start nothing (today's rule). `claimed == false`: log INFO `scheduler: schedule changed during this check; nothing started` with `slot` and start nothing; the next check recomputes from a fresh snapshot.
9. Unchanged: classify `slot`/`catch_up` by comparison with the process start, apply the catch-up gates, start the run.

### 5.3 `Status(ctx, now) (Status, error)`

Uses the same `Snapshot`, zone selection, parser and anchor as §5.2, and decides `state` in the §2 order. Before `Start` has run, the process-start part of the anchor is `now`.

- Disabled or empty expression → `off`. Expression fails to parse → `expression_invalid`. Cron expression and saved zone fails §3.1 → `zone_unavailable`. (A saved zone that fails §3.1 always gives `zone.utc_offset_seconds = null`, also for `@every`, which stays `on`.)
- `lower := latest of anchor, snap.SavedAt and now`.
- cron: `next := parser.Next(lower)` (strictly after `lower`); a search failure → `no_upcoming_time`.
- `@every`: the smallest `anchor + k·interval` with `k ≥ 1` that is after `lower` (always exists).
- Otherwise `state = on` and `next_run_at` is formatted per §2. These four outcomes are values, not errors; only a store error returns an error, and the endpoint answers 500 as for its other read failures.

### 5.5 Why a save and a minute check cannot produce an unplanned or repeated haul

Let a save commit with save moment `at`, and let a minute check compute `slot` from snapshot `seen` at time `now` (`slot ≤ now`).

- **The check's claim commits first.** The save takes the lock after that commit and only then reads `at`, so `slot ≤ now < at`. The slot was acted on before the change (AC7.6 "already acted on before the change"); the run may start just after the save commits, but its claim was durable before it. Every slot considered later is after `at` (§5.2 step 6), so the claimed slot is never acted on again.
- **The save commits first.** If `seen` predates the save, `ClaimSlot` re-reads a different `schedule_saved_at` (or schedule field) and claims nothing, so no slot computed under the old schedule or zone starts. If `seen` already includes the save, `slot > at` by construction.
- **Two checks** (for example across a fast restart) cannot both claim one slot: the second sees `handled_slot ≥ slot`.

The argument assumes the save's clock and the scheduler's clock are the same non-decreasing wall clock (one process, `time.Now`).

**If the wall clock steps backwards** (critic recheck, 2026-12-11), the effect is bounded by the size of the step and is logged; it never repeats a haul:
- *No repeat.* `handled_slot` bounds every later computation (the anchor is at least `handled_slot`), so a claimed slot is never claimed again, whatever `at` reads.
- *Delay.* A save mark, newest run start or `handled_slot` that is now in the future holds back every slot until the clock passes it again; the existing WARNs (`newest production run starts in the future`, `newest handled scheduled time is in the future`, `schedule save mark is in the future`) are logged on each check meanwhile.
- *Skip.* If the step falls between a claim and a later save, the save moment can read earlier than the claimed slot; the floor is still at least that slot, so slots of the new schedule between the save moment and the claimed slot are skipped. They lie within the step.

### 5.4 Log attributes

The lines `scheduler: starting scheduled run`, `scheduler: catch-up skipped, production run already active` and `scheduler: catch-up skipped, quota exhausted` carry:

| Attribute | Value |
|---|---|
| `cause` | `slot` or `catch_up` (unchanged) |
| `slot` | string: the slot as RFC 3339 (seconds) with the schedule zone's offset at that instant, e.g. `2027-03-28T03:00:00+02:00` |
| `schedule_zone` | the saved name; for source `server`, the §7 name, or `""` when unknown |
| `schedule_zone_source` | `saved` or `server` |

## 6. Cron slot resolution

Supported syntax is unchanged (five fields; `*`, `*/n`, single values).

**Normative rules.** For a cron expression and zone `Z`:

1. A *wall slot* is a civil date and minute (`YYYY-MM-DD hh:mm`) whose fields match the expression, evaluated on the civil calendar (day-of-week of the civil date).
2. Each wall slot `w` resolves to exactly one instant `r(w)`: the earliest instant at which `Z`'s wall clock shows `w` or later, searching from a point safely before `w` (for example `w` read as UTC minus 26 hours). Consequences:
   - `w` occurs once → that instant;
   - `w` occurs twice (repeated hour) → its first occurrence; the second occurrence is not a slot;
   - `w` does not occur (skipped hour) → the first instant after the gap (the transition instant).
3. The schedule's slots are the set `{ r(w) }`; several wall slots resolving to the same instant are one slot.
4. `Next(after)` returns the smallest slot strictly after `after`. A wall slot whose `r(w)` is at or before `after` is never returned, including when `after` lies in the second occurrence of a repeated hour.
5. The search horizon stays one year of civil time (today's bound); beyond it `Next` returns an error.

**Recommended algorithm (non-normative).** Start at the civil minute of `after` in `Z` (truncated), step through civil minutes held as UTC-labelled `time.Time` values (UTC has no transitions), test the fields, and for each match compute `r(w)`: take the candidate offsets of `Z` around `w` (the offsets in force at `w − 26h` and `w + 26h` read as instants), form `w − offset` for each, keep those whose `In(Z)` wall clock equals `w`, and take the earliest; if none qualifies, `w` is in a gap and `r(w)` is the transition instant, found from `ZoneBounds()` of `(w − earlier offset).In(Z)`. Return the first `r(w) > after`. Do not rely on `time.Date` in `Z` for non-existent or repeated times; its choice there is unspecified.

**Europe/Oslo examples (2027)** — clocks go forward on 28 March at 02:00 CET (01:00Z) and back on 31 October at 03:00 CEST (01:00Z):

| Expression | Resolved slots |
|---|---|
| `30 2 * * *` | 27 Mar `02:30+01:00`; **28 Mar `03:00+02:00` (01:00Z)**; 29 Mar `02:30+02:00` |
| `30 2 * * *` | **31 Oct `02:30+02:00` (00:30Z) only**; 1 Nov `02:30+01:00` (01:30Z) |
| `*/30 2 * * *` | on 28 Mar, one slot at `03:00+02:00` |
| `0 */6 * * *` | 28 Mar: `00:00+01:00`, `06:00+02:00` (5 h later), `12:00+02:00`, `18:00+02:00`; 31 Oct: `00:00+02:00`, `06:00+01:00` (7 h later), `12:00+01:00`, `18:00+01:00` |

## 7. Server zone description

Computed once at scheduler construction from the server location `L` (`time.Local` in production):

1. `n := L.String()`.
2. `n == "UTC"` → name `"UTC"`.
3. `n == "Local"` → path `/etc/localtime`; `n` starting with `/` → path `n`; otherwise `n` is the `TZ` zone name Go loaded → candidate `n`.
4. For a path: `filepath.EvalSymlinks(path)`; if the result contains `/zoneinfo/`, the candidate is the part after the last `/zoneinfo/`; otherwise there is no candidate.
5. A candidate is accepted when it passes §3.1 and its location's offset equals `L`'s at the construction instant and at that instant plus 182 days. Otherwise the name is `null`.

The UTC offset reported for source `server` is always `L`'s offset at response time; that is the authority on what the schedule does. The name is display only and never used for slot computation. In the owner's container (no `TZ`, Alpine) `L` is UTC, reported as `"UTC"`.

## 8. Compatibility

- **Upgrade:** no new keys exist, so `source = "server"` and slots use `time.Local` as before. On a server whose local zone has daylight saving, §6 replaces the old skip/double behavior.
- **Older web build:** ignores `schedule_status`; never sends `schedule_zone`; behaves as today.
- **New web build:** sends `schedule_zone` only from the explicit "Use this browser's time zone" action. Its whole-object resend carries `schedule_status` (ignored) and never a `schedule_zone` (the GET does not emit one).
- **Rollback** to an older binary: the new keys are ignored; the schedule returns to the server zone. Rolling forward again restores the saved zone and the mark.
- `GET /api/settings` keeps `schedule` (string). `GET /api/overview` keeps all existing keys.
- `schedule_status.state` and `equivalent_to_schedule_zone` are additive; a client written before a new `state` value exists must treat it as "not starting" (§2).

## Security

No new trust boundary: the endpoints sit behind the existing ingress authentication. A zone name reaches only `time.LoadLocation` after the §3.1 character check, which excludes path separators at the start, `.` and `..`, so it cannot name an arbitrary file.

## 9. Conformance verification

Owned by the implementing coder change. All clock-dependent tests use an injected clock and an explicit location; none may depend on the host's `TZ`.

**Parser (`internal/scheduler`)**

1. Every row of the §6 table, as `Next` sequences in `Europe/Oslo`.
2. Rule 4: `30 2 * * *`, `Next(2027-10-31T01:15:00Z)` (02:15 CET, second occurrence) is `2027-11-01T01:30:00Z`.
3. `time.UTC` behaves as the existing parser tests expect (they keep passing with the zone argument added).
4. `@every 6h` gives the same slots for any zone.

**Store**

5. `SaveSchedule` writes zone and mark in one transaction; an unchanged update returns `changed=false` and leaves `schedule_saved_at` unchanged; a changed expression, enabled flag or zone moves it. The zone and mark survive closing and reopening the database (AC7.7).

**Scheduler (controlled clock, server location UTC)**

6. Zone `Europe/Oslo`, `0 */6 * * *`: the morning run starts for slot `05:00Z` on a January date and `04:00Z` on a July date (AC7).
7. No zone saved: slots follow the server location (06:00Z); `Status` reports `source=server`, `name="UTC"`, offset 0 (AC7.3).
8. Spring-forward day, `30 2 * * *` in Oslo: exactly one run, logged `slot=2027-03-28T03:00:00+02:00`. Fall-back day: exactly one run, logged `slot=2027-10-31T02:30:00+02:00`; nothing at 01:30Z. `0 */6 * * *` across both days: one run per local slot (AC7.4).
9. Zone switch at 06:30 Oslo (`2027-01-11T05:30:00Z`) from no saved zone (UTC) to `Europe/Oslo`, with the 00:00Z run in history: no run at the save; a new scheduler on the same database (restart) at 05:32Z starts nothing and logs no `catch_up`; nothing at 06:00Z; one run at 11:00Z logged `slot=2027-01-11T12:00:00+01:00 schedule_zone=Europe/Oslo schedule_zone_source=saved` (AC7.6, AC4a).
10. No repeat across a zone change: the 06:00 Oslo slot (05:00Z) runs; at 05:30Z the zone changes to `Europe/Paris` (same instants); 05:00Z is not acted on again.
11. A schedule disabled for a week and re-enabled starts nothing until its next slot after the save.
12. `schedule_saved_at` in the future logs the WARN and starts nothing until the clock passes it.
13. A stored zone that cannot be loaded (write `Mars/Olympus` directly): ERROR on each check, no run, no fallback to the server zone; `schedule_status` = `{state: "zone_unavailable", enabled: true, next_run_at: null, zone: {source: "saved", name: "Mars/Olympus", utc_offset_seconds: null}}` in both endpoints.
13a. Expression `0 0 31 2 *` (no slot within a year): ERROR on each check, no run; `state = "no_upcoming_time"`, `next_run_at = null`, `enabled = true`.
13b. A stored expression that does not parse (written directly): ERROR, no run, `state = "expression_invalid"`.
13c. `state = "on"` if and only if `next_run_at` is non-null, over all the scheduler tests above (assert in a shared helper).
13d. In each failure state of 13–13b, Run Now still starts a run (AC7.8).
13e. `@every 6h` with an unloadable saved zone (write `Mars/Olympus` directly): runs still start on the interval from the anchor; `state = "on"`, `next_run_at` non-null and written in UTC (`Z`), `zone.utc_offset_seconds = null`; no `saved schedule zone cannot be loaded` ERROR. The same zone with a cron expression gives `zone_unavailable` (test 13).
14. Server-zone description (§7) as a table test over a pure function taking `L.String()`, a symlink resolver and the offset check: `UTC`; `Europe/Oslo` from `TZ`; `/etc/localtime → /usr/share/zoneinfo/Europe/Oslo`; a regular-file `/etc/localtime` (null name); a link whose zone's offsets disagree with `L` (null name).

**HTTP**

15. §3 table rows, each asserting the stored keys afterwards (quota unchanged on the refused zone row; schedule expression, `schedule_saved_at` and quota unchanged on the `quota_limit: -1` row).
16. Round trip: `GET /api/settings` body sent back unchanged as the `PUT` body → 200; `schedule_zone` and `schedule_saved_at` unchanged; the GET body has no top-level `schedule_zone` key. Variant: with the scheduler stopped after a slot passed unrun, the unchanged resend happens, then a restart still makes the one catch-up run (BR-016 AC4a note, AC7.6 note).
17. §4: `Europe/Oslo` → recognised with offset; `Etc/Unknown` and `Europe//Oslo` → not recognised; missing `zone` → 400. With `Asia/Kolkata` saved, `Asia/Calcutta` → `equivalent_to_schedule_zone: true` (both names are in Go 1.26's embedded database); with `Europe/Oslo` saved, `Europe/London` → `false` and `Europe/Berlin` → `true`; with an unrecognised zone → `null`.
18. `schedule_status` equal in `GET /api/settings` and `GET /api/overview`; `next_run_at = null` when disabled.
19. **Composition:** with the real scheduler wired into both handlers, read `next_run_at`, advance the clock past it, run the minute check, and assert the logged `slot` string equals the earlier `next_run_at`.

**Logs (AC4e)**

20. The three §5.4 lines carry `slot` with an offset, `schedule_zone` and `schedule_zone_source`, for both sources.

**Interleaving (§5.5)** — deterministic, using a test hook between the minute check's snapshot and its claim, and a held write transaction:

21. *Save between snapshot and claim.* Zone none (server UTC), `0 */6 * * *`, last run 00:00Z, clock `06:00:30Z` so the 06:00Z slot is due. The hook saves `schedule_zone = Europe/Oslo` before the claim. The claim returns false: no run, `handled_slot` unchanged, the INFO line logged. Later checks start nothing until 11:00Z (12:00 Oslo).
22. *Claim before save.* The check claims 06:00Z and commits; the save then runs. `schedule_saved_at` is after 06:00Z, the run for 06:00Z exists once, and no later check acts on 06:00Z again.
23. *Save moment read after the lock.* A test holds the write lock in its own transaction; `SaveSchedule` is called in a goroutine with a clock the test advances while the lock is held; after release, the stored `schedule_saved_at` equals the clock value after the advance, not before.
24. *Two claims for one slot.* Two `ClaimSlot` calls with the same snapshot and slot: exactly one returns true.

### 9.1 Conformance evidence (2026-12-11, branch `feat/schedule-browser-timezone-impl`)

| Tests | Where |
|---|---|
| 1–4, and a brute-force oracle of rule 2 over nine zones (Europe/Oslo, Australia/Lord_Howe, America/Santiago, America/St_Johns, Antarctica/Troll, America/Havana, Asia/Tehran, America/New_York, Pacific/Chatham) and five expressions for 2027 | `internal/scheduler/cron_zone_test.go` |
| 5, 23, 24, and a claim refused after a schedule change | `internal/scheduler/store_zone_test.go` |
| 6–14, 13a–13e (13c asserted by the shared `status()` helper), 20–22 | `internal/scheduler/scheduler_zone_test.go` |
| 15–17, and 13 and 18 over `GET /api/settings` | `internal/config/schedule_zone_settings_test.go` |
| 18, 19 (real scheduler wired into both endpoints; the logged slot equals the earlier `next_run_at`) | `cmd/server/schedule_status_test.go` |
| 8, 9, 13, 13a, 13d, 13e through the real binary (`TZ=UTC`, disposable database, file-driven test clock) | `cmd/server/schedule_zone_composition_integration_test.go` (`-tags integration`) |

Two deliberate mutations were caught: ignoring the save mark in the minute check failed tests 9, 11, 12 and 21; ignoring schedule changes in `ClaimSlot` failed test 21 and the store's refused-claim test. Test 16's variant (an unchanged resend, then a restart that still makes its catch-up) is covered in parts: the unchanged resend leaves the mark unchanged (test 16) and an unchanged mark never filters a catch-up (`TestScheduler_CatchUpAfterDowntime`); it is not one combined test.
