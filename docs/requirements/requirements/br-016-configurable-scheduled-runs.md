---
type: requirement
title: BR-016 — Configurable Scheduled Runs
description: User configures when processing runs execute on a schedule, interpreted in a stored IANA time zone chosen from the owner's browser
tags: [requirement, scheduling, runs, configuration, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-016 — Configurable Scheduled Runs

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL allow the user to configure a schedule for processing runs, including interval, time-of-day, and day-of-week as appropriate.

## Acceptance criteria

1. The user can set a run schedule through the administration interface (e.g., every N hours, daily at a specific time, weekly on specific days).
2. Scheduled runs execute at or near the configured time without requiring manual intervention.
3. The user can modify or disable the schedule at any time.
4. **Missed scheduled times (owner decision 2026-12-11).** Starting YuHaul never starts a run by itself. When YuHaul starts, it runs once only if a scheduled time was missed while it was down; otherwise it waits for the next scheduled time. Routine restarts therefore cost no quota, and a long outage does not skip hauls. In detail:
   - a. A scheduled time is *missed* when the most recent scheduled time at or before now is later than the start of the newest production run that the schedule or Run Now started, and later than the most recent save of the schedule or its time zone (AC7.6). This is read from the saved run history, not from memory, so it survives restarts. Queue retries and simulations do not count as such a run. For an interval schedule ("every 6 hours"), a time is missed when at least one interval has passed since that run's start.
     *Note 2026-12-11 (critic review):* a "save of the schedule or its time zone" here and in AC7.6 means a save that changes the schedule expression, its on/off state or the schedule zone. Resending an unchanged schedule (for example a form that saves on leaving a field) is not such a save and moves nothing.
   - b. If no such production run exists at all, nothing is caught up; the first run happens at the next scheduled time.
   - c. At most one catch-up run starts, however many scheduled times were missed.
   - d. No catch-up run starts while a production run is active, or when the day's quota is already used up (its work would only be deferred). The missed time is then dropped and the next scheduled time applies as usual.
   - e. Each scheduled start is logged with its cause: `slot` (a scheduled time passed while YuHaul was running) or `catch_up`, with the scheduled time it stands for. The logged time is always a real scheduled time, and it is logged as an unambiguous instant (with its UTC offset or in UTC) together with the schedule's time zone.
   - f. Times of day in the schedule are in the schedule's time zone (AC7).
     *Amended 2026-12-11 (owner decision: the schedule uses the browser's time zone).* Superseded wording: "Times of day in the schedule are in the server process's local time zone." 

   *Example:* the schedule is daily at 06:00. YuHaul restarts at 10:00 after the 06:00 run: no run starts until 06:00 tomorrow. YuHaul was down from Monday 05:00 to Thursday 10:00: one catch-up run starts about a minute after Thursday's start (logged as `catch_up` for Thursday 06:00), then the next run is Friday 06:00.

   *Superseded wording (kept for history):* "If a scheduled run time is missed (e.g., application was down), the system handles the missed run according to user preference (run immediately on next start, skip, or run at next scheduled time)." The owner chose one fixed behavior (option B) instead of a user preference; no setting is offered.
5. The schedule configuration is persisted across restarts.
6. The user can view the current schedule and the next scheduled run time. The next scheduled run time is one instant, computed in the schedule's time zone (AC7) and shown in the time zone of the browser viewing it, labelled so it cannot be mistaken for another zone when the two differ. This applies wherever it is shown, including the Board's "Next haul {time}" (US-101), which this makes possible. With the schedule disabled, no next run time is shown and the interface says scheduling is off. The time shown is when the next scheduled start is due; it does not promise that the run will start (AC4d, quota and an active run still apply).
   *Amended 2026-12-11:* the earlier text ended at "the next scheduled run time"; the zone rules were added with AC7.
7. **The schedule's time zone (owner decision 2026-12-11).** Times of day in a schedule (for example `0 */6 * * *`, "daily at 06:00") are interpreted in one stored time zone, the *schedule zone*, an IANA zone such as `Europe/Oslo`, including that zone's daylight-saving rules. Interval schedules ("every 6 hours") do not depend on a zone.
   1. **Chosen from the browser, explicitly.** The schedule zone becomes the time zone of the browser that saves it when the owner chooses to use that browser's zone. Settings shows the schedule zone in use and, when the viewing browser's IANA zone differs from it, the action "Use this browser's time zone ({zone})". The new zone takes effect only when the schedule is saved with it. Saving the schedule expression alone never changes the schedule zone, and neither does viewing Settings or the Board from a browser in another zone. A browser that cannot report an IANA zone, or reports one YuHaul does not recognise, is not offered the action; an attempt to save an unrecognised zone is refused with the reason and nothing changes.
   2. **Shown where the schedule is set.** Settings states the schedule zone next to the schedule (for example "Times are in Europe/Oslo (UTC+01:00 now)"), and the next scheduled run time in that zone and, if different, in the browser's zone.
   3. **Existing installations.** Until the owner first saves a schedule zone, the schedule keeps today's behavior: it is interpreted in the server process's local time zone, so upgrading changes no run time by itself. Settings says so, naming the server zone as YuHaul knows it (its IANA name if known, otherwise "server time" with its current UTC offset), and offers "Use this browser's time zone ({zone})". Example: the owner's container runs in UTC; after the upgrade Settings shows "Times are in the server's time zone (UTC)" and the 06:00 haul still starts at 07:00 Oslo time until they choose Europe/Oslo and save.
      *Note 2026-12-11 (critic review):* keeping the server's zone does not keep the old clock-change behavior. AC7.4's rules apply to whichever zone is in use, so a server whose local zone has daylight saving no longer skips or doubles a run at a clock change.
   4. **Clock changes in the schedule zone.** Scheduled times are local wall-clock times in the schedule zone, so a step schedule such as every 6 hours from midnight runs at 00:00, 06:00, 12:00 and 18:00 local time on both sides of a change, and the real interval across the change is 5 or 7 hours.
      - A scheduled time that does not exist (in the skipped hour when clocks go forward, for example 02:30 in Europe/Oslo on the last Sunday of March) is due once, at the first instant after the gap (03:00 local).
      - A scheduled time that occurs twice (in the repeated hour when clocks go back) is due once, at its first occurrence; the second occurrence is not a new scheduled time.
      - In both cases the logged scheduled time is that real instant (AC4e).
   5. **Display in another zone.** Run start times, logged scheduled times and the next run time are instants and are shown in the viewing browser's zone; only the schedule's own times of day are in the schedule zone.
   6. **Changing the zone or the schedule never causes a run by itself and never repeats one.** When the schedule or its zone is saved, scheduled times at or before the moment of saving are treated as handled: they start nothing, now or after a restart, and no catch-up (AC4) is made for them. The first scheduled time considered is the first one after the save, computed in the new zone. A scheduled time already acted on before the change is never acted on again. Example: at 06:30 Oslo time (05:30 UTC) the owner switches from UTC to Europe/Oslo. The 06:00 Oslo time has just passed and does not run; the next haul is 12:00 Oslo time; the 06:00 UTC slot (07:00 Oslo) no longer exists.
      *Note 2026-12-11 (critic review):* "saved" means a change of the schedule expression, its on/off state or the zone, as in AC4a; an unchanged resend treats nothing as handled.
   7. **Durable.** The schedule zone, or the fact that none is saved yet, survives restarts (AC5).
   8. **Scheduled hauls never stop silently (added 2026-12-11, critic review).** While the schedule is on, if YuHaul cannot start scheduled runs because the saved schedule zone cannot be loaded (for example it is missing from the zone database) or because the schedule expression has no upcoming scheduled time, Settings and the Board both say that scheduled hauls are stopped and why, instead of showing a next run time. The reason names the cause in plain words (the zone and that it could not be loaded, or that the schedule never comes round). YuHaul does not fall back to another zone or expression by itself ([BR-031](br-031-user-authority-over-policy-decisions.md)); the notice stays until the owner saves a working schedule or zone, or the cause goes away. The condition is also logged. Run Now is unaffected.

## Derived from

- Anchor: youtube-discovery-routing.md (AC16)
- AC4: owner decision of 2026-12-11 (option B: catch up once only after a missed time), following the restart incident of that day.
- AC7, and the AC4a, AC4e, AC4f and AC6 amendments: owner decision of 2026-12-11, "the schedule should use the browser's time zone", after the owner's "06:00" haul started at 07:00 Oslo time (haul 111 started 07:00:30) because the cron was matched in the container's UTC while the interface shows the browser's zone. The architecture had noted that the server's zone is not exposed (`internal/scheduler/cron.go:80-108`), which also kept "Next haul {time}" off the Board (US-101).
  - *Specification choices* (the owner may change them; none blocks): the zone changes only by the explicit "Use this browser's time zone" action and a save, never by saving from or viewing in another browser (AC7.1), which follows the parent session's lean and the owner's "never change silently"; reading "the browser that saved it" as "auto-adopt on every save" would let any browser in another zone move every haul silently. Existing installations keep the server zone until the first save (AC7.3), because the server cannot know the owner's browser zone without a browser and an upgrade must not move hauls by itself. DST: a skipped time runs once just after the gap and a repeated time once at its first occurrence (AC7.4), so no scheduled time is lost or doubled. Saving treats past times as handled (AC7.6), so a zone switch cannot trigger an unplanned haul or a second haul for the same moment.
  - Out of scope: choosing a zone other than the browser's from a list; time zones for anything other than the schedule.
- Scheduled Runs, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC16). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: schedule configuration persists across restart.
- Integration test: run executes at configured time.
- Test: missed run handled per user preference. *Superseded 2026-12-11 by the AC4 tests below.*
- Test (AC4): with a controlled clock, a restart after the scheduled time already ran starts nothing on the first check; downtime spanning one or several scheduled times starts exactly one catch-up run, logged as `catch_up` for the newest missed time; no catch-up without a prior run, while a run is active, or with quota used up, and the next scheduled time still runs; a catch-up dropped for quota stays dropped after a restart with quota restored; interval schedules behave the same way (`internal/scheduler/scheduler_test.go`, `internal/state/production_activity_test.go`).
- Test (AC7, AC6, AC4 amendments), with a controlled clock and zone database:
  - Stored zone `Europe/Oslo`, schedule `0 */6 * * *`, server process in UTC: runs start at 06:00 Oslo time (05:00 UTC in winter, 04:00 UTC in summer) (AC7).
  - No stored zone after upgrade: runs keep the server zone's times; Settings names the server zone and offers "Use this browser's time zone" (AC7.3).
  - A browser in America/New_York views Settings and the Board: the schedule zone stays Europe/Oslo; the next run time is shown in New York time, labelled; saving the cron expression from that browser leaves the zone unchanged; choosing the action and saving changes it (AC6, AC7.1, AC7.5).
  - An unrecognised zone is refused and nothing changes (AC7.1).
  - Spring-forward day with a 02:30 daily schedule: one run at 03:00 local. Fall-back day with a 02:30 daily schedule: one run, at the first 02:30. `0 */6 * * *` across both changes: one run per local slot (AC7.4).
  - Switch zone at 06:30 Oslo (05:30 UTC) from UTC to Europe/Oslo: no run starts on the switch, none after an immediate restart, the next run is 12:00 Oslo; a slot acted on before the switch is not acted on again (AC7.6, AC4a).
  - Logged scheduled times carry an offset or UTC and the schedule zone (AC4e). The zone survives a restart (AC7.7).
  - Resending the unchanged schedule after its newest slot changes nothing: a missed slot is still caught up after a restart (AC4a, AC7.6).
  - No saved zone, server local zone with daylight saving: one run per local slot across both clock changes (AC7.3, AC7.4).
  - Saved zone missing from the zone database, or an expression with no upcoming time (for example 30 February): Settings and the Board say scheduled hauls are stopped and why, show no next run time, nothing starts on schedule, a log entry is written, and Run Now still works (AC7.8).
- Test (AC1–AC3): after configuring a schedule a run starts at the scheduled time; modifying the schedule changes when subsequent runs execute; disabling it prevents automatic runs. (From legacy Scheduled Runs.)

## Implementation status

- 2026-12-11: AC4 implemented on branch `fix/scheduler-restart-catch-up`; see [ARD-001 §Scheduling and Recovery](../../architecture/design/ard-001-yuhaul-system-architecture.md). Before it, every process start ran a haul on the first scheduler check (incident 2026-12-11, run 109, logged `scheduled_for=0001-01-01T06:00:00Z`). AC6 (showing the next scheduled time) is unchanged by this work. AC7 (schedule time zone, AC7.1–AC7.8), the AC4a/e/f and AC6 amendments of 2026-12-11 are implemented on branch `feat/schedule-browser-timezone-impl` (not yet merged or released); evidence in [ARS-025](../../architecture/spec/ars-025-schedule-zone-settings-and-next-run-api.md) §9.1. Before it, cron fields were matched in the process's local time zone.

## Depends on

- [BR-029](br-029-responsive-administration-interface.md) (Settings and Board in the administration interface)
