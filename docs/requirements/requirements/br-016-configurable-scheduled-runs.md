---
type: requirement
title: BR-016 — Configurable Scheduled Runs
description: User configures when processing runs execute on a schedule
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
   - a. A scheduled time is *missed* when the most recent scheduled time at or before now is later than the start of the newest production run that the schedule or Run Now started. This is read from the saved run history, not from memory, so it survives restarts. Queue retries and simulations do not count as such a run. For an interval schedule ("every 6 hours"), a time is missed when at least one interval has passed since that run's start.
   - b. If no such production run exists at all, nothing is caught up; the first run happens at the next scheduled time.
   - c. At most one catch-up run starts, however many scheduled times were missed.
   - d. No catch-up run starts while a production run is active, or when the day's quota is already used up (its work would only be deferred). The missed time is then dropped and the next scheduled time applies as usual.
   - e. Each scheduled start is logged with its cause: `slot` (a scheduled time passed while YuHaul was running) or `catch_up`, with the scheduled time it stands for. The logged time is always a real scheduled time.
   - f. Times of day in the schedule are in the server process's local time zone.

   *Example:* the schedule is daily at 06:00. YuHaul restarts at 10:00 after the 06:00 run: no run starts until 06:00 tomorrow. YuHaul was down from Monday 05:00 to Thursday 10:00: one catch-up run starts about a minute after Thursday's start (logged as `catch_up` for Thursday 06:00), then the next run is Friday 06:00.

   *Superseded wording (kept for history):* "If a scheduled run time is missed (e.g., application was down), the system handles the missed run according to user preference (run immediately on next start, skip, or run at next scheduled time)." The owner chose one fixed behavior (option B) instead of a user preference; no setting is offered.
5. The schedule configuration is persisted across restarts.
6. The user can view the current schedule and the next scheduled run time.

## Derived from

- Anchor: youtube-discovery-routing.md (AC16)
- AC4: owner decision of 2026-12-11 (option B: catch up once only after a missed time), following the restart incident of that day.
- Scheduled Runs, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC16). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Unit test: schedule configuration persists across restart.
- Integration test: run executes at configured time.
- Test: missed run handled per user preference. *Superseded 2026-12-11 by the AC4 tests below.*
- Test (AC4): with a controlled clock, a restart after the scheduled time already ran starts nothing on the first check; downtime spanning one or several scheduled times starts exactly one catch-up run, logged as `catch_up` for the newest missed time; no catch-up without a prior run, while a run is active, or with quota used up, and the next scheduled time still runs; a catch-up dropped for quota stays dropped after a restart with quota restored; interval schedules behave the same way (`internal/scheduler/scheduler_test.go`, `internal/state/production_activity_test.go`).
- Test (AC1–AC3): after configuring a schedule a run starts at the scheduled time; modifying the schedule changes when subsequent runs execute; disabling it prevents automatic runs. (From legacy Scheduled Runs.)

## Implementation status

- 2026-12-11: AC4 implemented on branch `fix/scheduler-restart-catch-up`; see [ARD-001 §Scheduling and Recovery](../../architecture/design/ard-001-yuhaul-system-architecture.md). Before it, every process start ran a haul on the first scheduler check (incident 2026-12-11, run 109, logged `scheduled_for=0001-01-01T06:00:00Z`). AC6 (showing the next scheduled time) is unchanged by this work.

## Depends on

- None
