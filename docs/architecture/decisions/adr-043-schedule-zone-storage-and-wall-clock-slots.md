---
type: decision
title: ADR-043 — Schedule Zone in Scheduler Settings, Wall-Clock Slot Resolution and a Durable Save Mark
description: The schedule's IANA zone is one optional key in scheduler_settings (absent means the server's local zone, as today); cron times are resolved from local wall-clock times with explicit gap and overlap rules; a save mark written with each real schedule or zone change makes earlier slots handled; one scheduler method supplies the next run time and zone to Settings and the Board.
tags: [architecture, decision, scheduling, time-zone, dst, settings, api]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical decision (architecture), 2026-12-11. Implemented on branch `feat/schedule-browser-timezone-impl` (2026-12-11, not yet merged or released): `internal/scheduler` (`cron.go`, `zone.go`, `settings.go`, `scheduler.go`), `internal/config/handlers.go`, the overview in `cmd/server/main.go`, and the web's Settings → Schedule and Board line; conformance evidence is in ARS-025 §9. Before it, cron fields were matched in the process's local zone. The exact contract is [ARS-025](../spec/ars-025-schedule-zone-settings-and-next-run-api.md). Critic review of `4788005`: SOUND WITH CHANGES (slot rules checked against a brute-force oracle in 14 zones); revised the same day: an explicit `schedule_status.state` so a broken schedule is visible, write-lock-first saves with a conditional slot claim, every PUT field validated before any write, empty zone-name segments refused, zone equivalence reported by the check endpoint, and the stale-tab claim narrowed to the zone. Nothing waits for the owner (see "For the owner").

## Decision

YuHaul will interpret the schedule in a stored IANA time zone chosen from the owner's browser (BR-016 AC7). Six parts work together:

1. **Where the zone lives.** One optional key, `schedule_zone`, in the existing `scheduler_settings` key–value table holds the IANA name (for example `Europe/Oslo`). No row means *none saved yet*: the schedule keeps using the server process's local zone (`time.Local`), exactly as today. No migration is needed.
2. **A durable save mark.** A second key, `schedule_saved_at`, holds the moment (UTC) of the most recent save that **changed** the schedule expression, its enabled flag or its zone. It is written in the same transaction as those values. The scheduler treats every scheduled time at or before this mark as handled: it starts nothing for it, now or after a restart, and never as a catch-up. `handled_slot` keeps its existing meaning (the newest real scheduled time acted on). The save and the minute check's record of a slot both take SQLite's write lock before reading; the save reads its moment only after taking the lock, and the minute check records a slot only if the schedule, zone and save mark are still the ones it computed from (otherwise it starts nothing and recomputes next minute). So a save can never race a check into an unplanned or repeated haul.
3. **Cron times are resolved from local wall-clock times.** The in-house parser walks civil (wall-clock) minutes in the schedule zone and turns each matching wall time into exactly one instant: a time inside a skipped hour becomes the first instant after the gap; a time inside a repeated hour becomes its first occurrence. `@every` schedules ignore the zone.
4. **Zone database.** Names are validated and loaded with Go's `time.LoadLocation`. The scheduler package imports `time/tzdata` itself, so a database is always present even without the image's `tzdata` package; the image keeps that package (Go prefers it, and it is refreshed at each image build).
5. **One owner of slot logic.** A new `Scheduler.Status(ctx, now)` returns the schedule's `state` (`on`, `off`, `zone_unavailable`, `expression_invalid`, `no_upcoming_time`), the next run instant (present exactly when `on`) and the zone in use. The failure states exist because a saved zone that no longer loads (for a cron expression), or an expression with no time within a year, stops hauls; without an explicit state every screen would still look healthy. An `@every` schedule does not depend on a zone, so an unloadable saved zone never stops it. `GET /api/settings` and `GET /api/overview` both call it, so the time shown is the time the scheduler will act on. The server's own zone is described as its IANA name when it can be known (from `TZ` or the `/etc/localtime` link), otherwise only by its current UTC offset.
6. **Logs.** Each scheduled start or skip logs the slot as an RFC 3339 instant with the schedule zone's offset, plus `schedule_zone` and `schedule_zone_source`.

**Main reason.** These are the smallest changes that make AC7's promises hold at the boundary that owns them: storage reuses a table that already holds the schedule; the save mark realizes AC4a's existing wording ("later than the most recent save of the schedule or its time zone") literally and keeps all slot arithmetic in the scheduler; and the wall-clock resolution is the only way the parser can express "once, at the first occurrence" and "once, just after the gap".

**Price.** The cron parser's search loop is rewritten (with its existing syntax unchanged). `ParseSchedule` gains a zone argument. `NewScheduler` moves earlier in `cmd/server/main.go` so the HTTP handlers can ask it for the next run. The API gains three read fields, one write field and one small check endpoint. Servers whose *local* zone has daylight saving also get the new gap/overlap rules before any zone is saved (today they skip or double a run on those two nights).

**Example.** The owner's container runs in UTC with schedule `0 */6 * * *` and no zone saved. Settings shows "Times are in the server's time zone (UTC)". At 06:30 Oslo time on 11 January 2027 (05:30 UTC) the owner chooses "Use this browser's time zone (Europe/Oslo)" and saves. The request writes `schedule_zone = Europe/Oslo` and `schedule_saved_at = 2027-01-11T05:30:00Z` in one transaction. The 06:00 Oslo slot (05:00 UTC) is at or before the mark, so it starts nothing, and a restart a minute later starts nothing either. The 06:00 UTC slot no longer exists. `next_run_at` reads `2027-01-11T12:00:00+01:00`; at 11:00 UTC the scheduler logs `cause=slot slot=2027-01-11T12:00:00+01:00 schedule_zone=Europe/Oslo schedule_zone_source=saved` and starts the haul.

## Problem

BR-016 was amended on 2026-12-11 after the owner's "06:00" haul started at 07:00 Oslo time: cron fields are matched in the container's zone (UTC), while the interface shows the browser's zone. Source read at `7307dda`:

- `internal/scheduler/cron.go:80-108`: `cronSchedule.Next` steps through absolute minutes and compares `t.Minute()`, `t.Hour()` and so on in `t`'s location. In a zone with daylight saving, a wall time in the skipped hour is never seen (the run is lost), and a wall time in the repeated hour is seen twice (two slots). Both break AC7.4.
- `internal/scheduler/scheduler.go:226-227`: the anchor is converted to `now.Location()`, which in production is `time.Local`; there is no stored zone.
- `internal/scheduler/settings.go`: `scheduler_settings` is a key–value table (`schedule_expression`, `schedule_enabled`, `handled_slot`), owned by migration `005_scheduler`.
- `internal/config/handlers.go:345-386`: `PUT /api/settings` writes the schedule when the body carries `schedule`; `settingsResponse` returns `schedule` as a string only. Neither the zone nor a next run time is exposed.
- `web/src/views/SettingsView.tsx:468, 609`: the web sends the **whole** settings object on every save (`{ ...settings, ...patch }`), including on every blur of the cron field. Anything the GET returns comes back in the next PUT.
- `cmd/server/main.go:561-626`: the overview provider has no schedule information; the Board cannot show "Next haul".
- `internal/quota/quota.go:20` already imports `time/tzdata`; the runtime image installs Alpine's `tzdata` (`Dockerfile`, runtime stage) and sets no `TZ`; no Kubernetes manifest sets `TZ` (searched `k8s/`).
- Go 1.26 (`time/zoneinfo_unix.go`, `initLocal`, read from the local 1.26.11 toolchain): `time.Local.String()` is `"Local"` when loaded from `/etc/localtime`, the `TZ` value when `TZ` names a zone, the path when `TZ` is a path, and `"UTC"` when `TZ=""`, `TZ=UTC`, or nothing could be loaded. `LoadLocation("")` and `LoadLocation("UTC")` return UTC and `LoadLocation("Local")` returns the local zone, so those strings need explicit rejection. `LoadLocation` searches `ZONEINFO`, then the system zoneinfo directories, then the embedded database.

## Satisfies

| Authority | How this decision meets it |
|---|---|
| [BR-016](../../requirements/requirements/br-016-configurable-scheduled-runs.md) AC7 | Cron times of day are evaluated in the stored IANA zone with its daylight-saving rules; `@every` ignores the zone (part 3). |
| BR-016 AC7.1 | The zone changes only when a `PUT /api/settings` body carries `schedule_zone`. The GET never returns a field of that name, so the web's whole-object resend cannot change the zone; saving the expression alone leaves it untouched. Every field, the zone included, is validated before anything is written, so a refusal changes nothing ([ARS-025 §3](../spec/ars-025-schedule-zone-settings-and-next-run-api.md#3-put-apisettings)). A check endpoint lets the web offer the action only for a zone the server recognises, and reports whether it is equivalent to the zone in use (ARS-025 §4). |
| BR-016 AC7.2, AC7.3 | `schedule_status.zone` gives source, IANA name (or `null` when the server's name is unknown) and the current UTC offset; no saved zone means `time.Local`, so an upgrade moves no run (part 1, part 5). |
| BR-016 AC7.4 | Wall-clock resolution: gap → first instant after the gap; overlap → first occurrence; one instant per wall slot (part 3, [ARS-025 §6](../spec/ars-025-schedule-zone-settings-and-next-run-api.md#6-cron-slot-resolution)). |
| BR-016 AC7.5, AC6 | `next_run_at`, run start times and logged slots are RFC 3339 instants with an offset; the browser converts them to its zone. `schedule_status.state` says why there is no next time: `off`, or a failure state meaning hauls are not starting (ARS-025 §2, §5). |
| BR-016 AC7.6, AC4a | `schedule_saved_at` bounds every slot computation, survives restarts and is written atomically with the change (part 2). Saves and slot claims are serialized by the write lock and the claim is conditional, so every slot acted on before a save is before the save moment and every slot considered afterwards is after it; none is acted on twice ([ARS-025 §5.5](../spec/ars-025-schedule-zone-settings-and-next-run-api.md#55-why-a-save-and-a-minute-check-cannot-produce-an-unplanned-or-repeated-haul)). |
| BR-016 AC7.7, AC5 | Both keys live in SQLite; absence of `schedule_zone` is itself the durable "none saved yet". |
| BR-016 AC4e | The start and skip log lines carry the slot with its offset and the zone (part 6). |
| BR-016 AC7.8 (added at `ad98c85`) | `schedule_status.state` reports `zone_unavailable`, `expression_invalid` or `no_upcoming_time` with no next time; the minute check logs ERROR, never falls back, and Run Now is unaffected (part 5). |
| BR-016 AC4b–d | Unchanged; the save mark only removes candidate slots. |

## Decision drivers

1. **No silent zone change** (AC7.1, AC7.3): neither an upgrade, nor a save from another browser, nor a stale browser tab may change the **zone**. (A stale tab resending an old expression still overwrites the expression; that last-writer-wins behavior predates AC7 and is not addressed here.)
2. **No unplanned or repeated run** across a save, a restart, a zone change, or a save that lands during a minute check (AC7.6, AC4).
3. **A schedule that cannot run must not look healthy** (AC6: the next run time is shown; a missing time must have a stated reason).
4. **Exact daylight-saving rules** (AC7.4), with real instants in the logs (AC4e).
5. **One source of truth for "next run"**, so the Board never shows a time the scheduler will not use (AC6).
6. **Least new machinery**: reuse `scheduler_settings`, the in-house parser and Go's zone database.

## Options and comparison

### Where the zone is stored

| Option | Assessment |
|---|---|
| **A. Optional `schedule_zone` key in `scheduler_settings`** (chosen) | Same table and transaction as the expression; absence is a natural, durable "none saved"; no migration; an older binary ignores the key. |
| B. New column or table via a migration | Adds a migration and rollback concern for one string with no relational need. |
| C. Process configuration (`TZ`, a flag or an environment variable) | Cannot be chosen from the browser or saved through Settings (fails AC7.1, AC7.7); changes every other use of local time in the process. |

### How "saving marks earlier slots handled" (AC7.6) is realized

| Option | Assessment |
|---|---|
| **A. `schedule_saved_at` written with each real change; the scheduler skips slots at or before it** (chosen) | Realizes AC4a's wording directly. Slot logic stays in one place. Atomic with the change. Keeps `@every` phase anchored on the run start, which is how AC4a defines an interval miss. |
| B. Handler computes the newest slot at or before the save and writes it to `handled_slot` | Duplicates slot logic in the config package; the `@every` anchor needs the scheduler's process start time, which the handler does not have; the handler and the minute check would both read-modify-write `handled_slot` and could race. |
| C. Write the save instant into `handled_slot` | Shifts every `@every` schedule's phase to the save moment and stores a value that is not a scheduled time in a field defined as one. |
| D. Move the mark on every PUT that carries `schedule`, changed or not | The web resends the schedule on every Settings save and on every blur of the cron field, so a quota change could drop a slot that fell due in the last minute before the scheduler's next check. Nothing in AC7.6 needs an unchanged save to do anything. |

### How cron times follow daylight saving (AC7.4)

| Option | Assessment |
|---|---|
| **A. Resolve wall-clock slots in the in-house parser** (chosen) | Walks civil minutes, matches fields on the wall clock, maps each match to one instant with explicit gap and overlap rules. Syntax and validation unchanged. |
| B. Adopt `robfig/cron` v3 | Accepts wider syntax (lists, ranges, names) that Settings would then silently allow; its gap and overlap behavior was not verified against AC7.4 here [unverified]; a new dependency for ~60 lines of logic. |
| C. Keep absolute-minute stepping and patch the two transitions | Absolute stepping never visits a skipped wall time and visits a repeated one twice; fixing that requires the same resolve step as A, scattered as special cases. |

### Zone database

| Option | Assessment |
|---|---|
| **A. `time.LoadLocation`, with `time/tzdata` imported by the scheduler package and the image's `tzdata` kept** (chosen) | Always works (the embedded copy is the floor); validation at save and evaluation at each check use the same lookup in the same process, so they agree. The scheduler does not depend on `internal/quota` happening to import `time/tzdata`. |
| B. Embedded database only (drop the image package) | Loses the fresher Alpine data refreshed at each image build; no requirement gained. |
| C. Image database only | Fails on a slimmer base image; the binary already embeds the data. |

A browser's ICU database can know a zone name newer than YuHaul's; that name is then reported as unrecognised and the action is not offered, as AC7.1 requires.

### How the web learns the next run and the zone

| Option | Assessment |
|---|---|
| **A. `Scheduler.Status`, called by the settings and overview handlers** (chosen) | One computation from the same snapshot the minute check uses. Requires constructing the scheduler before the handlers (it starts no goroutine until `Start`). |
| B. Each handler computes the next slot itself | Two copies of anchor, save-mark and zone logic that can drift; the `@every` anchor needs scheduler memory. |

### How the web knows whether to offer "Use this browser's time zone"

| Option | Assessment |
|---|---|
| **A. `GET /api/settings/schedule-zone-check?zone=…`** (chosen) | Stateless, read-only, one tiny handler; the server stays the authority on "recognised". |
| B. A `browser_zone` query parameter on `GET /api/settings` | Mixes viewer-specific data into the settings resource; the `PUT` response (same shape) would lack it unless repeated. |
| C. Offer the action and let the `PUT` refuse | Violates AC7.1 ("is not offered the action"). |

## Consequences

**Positive.**
- The 06:00 haul starts at 06:00 in the owner's zone, across both clock changes.
- Saving, re-enabling or switching zones never causes or repeats a haul; a schedule re-enabled after a week no longer fires a catch-up on the next check (AC7.6 now covers it).
- The Board can show "Next haul" (AC6, US-101) from the same value the scheduler acts on.
- No migration; rollback to an older binary ignores both new keys and returns to the server zone.

**Negative.**
- Cron search code is rewritten; it needs the transition tests in ARS-025 §9 to be trusted.
- `NewScheduler` moves before the HTTP handler construction (still after `PrepareSearchIndex`, which `cmd/server/prepare_search_index_order_test.go` checks).
- A save that changes the schedule drops a slot that fell due in the last minute but was not yet picked up by the scheduler's minute check. AC7.6 requires exactly that.
- The `slot` log attribute changes from a Go `time.Time` (rendered in the process zone) to an explicit RFC 3339 string in the schedule zone.

**Neutral.**
- On a server whose own local zone has daylight saving, the gap/overlap rules apply before any zone is saved. AC7.3 keeps the server's zone, not its double or missing run.
- The settings `PUT` keeps ignoring unknown fields; the new read-only fields come back harmlessly in the web's whole-object resend.

**Pre-existing defect folded in.** `PUT /api/settings` wrote the schedule before it validated `quota_limit` (`internal/config/handlers.go:376-397`), so a negative quota limit in the same body was refused after the schedule had been saved. After critic review ARS-025 §3 step 2 validates every field, `quota_limit` included, before any write, with a test.

**Failure states are reported, not prevented.** A save is not refused for an expression with no time within a year (`0 0 29 2 *` saved in March 2028 has its next slot in 2032, beyond the parser's one-year horizon). The scheduler logs ERROR and `state = no_upcoming_time` tells the owner; widening the horizon is a separate, cheap change if it is ever wanted.

## Confirmation

The decision is confirmed when the ARS-025 §9 tests pass on the implementing branch, in particular the failure-state tests (13–13c), the interleaving tests (21–24), the validate-before-write row (15), and: the Europe/Oslo spring-forward and fall-back cases (one run each, at 03:00 local and at the first 02:30), `0 */6 * * *` across both changes, the 06:30 Oslo zone switch with an immediate restart, the unchanged-resend round trip, and the composition test showing that the `next_run_at` served before a slot equals the slot the scheduler then logs. Production confirmation: after the owner saves Europe/Oslo, the next scheduled haul's log line shows `slot=…T06:00:00+01:00` (or `+02:00` in summer) and `schedule_zone=Europe/Oslo`.

Reconsider if: the owner wants zones other than the browser's (a list picker would reuse the same storage and check endpoint); a requirement asks to clear the saved zone back to the server zone (needs an explicit clear operation, which ARS-025 deliberately does not offer); or cron syntax is extended (the resolve step must then be re-tested with lists and ranges).

## For the owner

Nothing open. The one interpretation this decision made (only a save that *changes* the schedule, its on/off state or its zone counts as a save for AC4a and AC7.6) is now BR-016's accepted wording (notes added at `ad98c85`), as is the rule that AC7.4 applies to the server zone too (AC7.3 note).

## Derived from

- [BR-016 — Configurable Scheduled Runs](../../requirements/requirements/br-016-configurable-scheduled-runs.md) (AC4a, AC4e, AC4f, AC6, AC7–AC7.7, as amended 2026-12-11 at `7307dda`)
- [ARD-001 — YuHaul System Architecture](../design/ard-001-yuhaul-system-architecture.md) §Scheduling and Recovery (restart and missed times, `handled_slot`)
