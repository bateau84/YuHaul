---
type: scenario
title: "SC-012: The 06:00 haul that ran at 07:00 (Desktop, then a phone abroad)"
description: "Design scenario SC-012: after the upgrade the owner sees that the schedule still uses the server's UTC, switches it to the browser's Europe/Oslo at 06:30 without starting a haul, later checks the Board from New York without moving the schedule, and a browser zone YuHaul doesn't recognise is refused with nothing changed."
tags: [design, scenario, sc-012, scheduling, time-zone]
status: accepted
timestamp: 2026-12-11T00:00:00Z
relationships:
  stories: [docs/design/user-stories/us-025-hauls-start-at-the-time-i-mean.md]
  design: docs/design/design-spec/yuhaul-admin-ui-design.md
---

# SC-012: The 06:00 haul that ran at 07:00 (Desktop, then a phone abroad)

**Context:** YuHaul runs in a container whose clock is UTC. The schedule is `0 6 * * *`, and the owner, who lives in Oslo, has seen the daily haul start at 07:00 (haul 111). YuHaul has just been upgraded to the release with the schedule's time zone; no zone has been saved yet. It is a December morning, 06:30 in Oslo, on a desktop browser set to Europe/Oslo.

**Goal:** Make the daily haul start at 06:00 Oslo time, without an unplanned haul, and know when the next haul is.

**Task sequence:**
1. The owner opens Settings → Schedule. Under the cron field: "Times are in the server's time zone (UTC). YuHaul uses it until you choose a time zone for the schedule and save." and "Next haul: tomorrow at 06:00 (UTC). In this browser's time zone, Europe/Oslo, that is tomorrow at 07:00." The owner now sees why hauls start at 07:00.
2. They tick **Use this browser's time zone (Europe/Oslo)**. The card adds "After you save, the schedule's times of day will be Europe/Oslo time (UTC+01:00 now).", "This is for the saved schedule. It changes when you save." and "Not saved yet." Nothing is saved yet.
3. They press **Save schedule**. It reads "Saving…", then "Saved. Times are now in Europe/Oslo. The next haul is today at 12:00." The zone line reads "Times are in Europe/Oslo (UTC+01:00 now)." and the checkbox is gone. No haul starts: 06:00 Oslo has passed and is skipped, as the note under the button says.
4. On the Board: "Next haul today at 12:00", and Yu: "All quiet. Next haul at 12:00." The next morning the haul starts at 06:00 Oslo time.
5. In February the owner is in New York and opens the Board on their phone: "Next haul tomorrow at 00:00 · America/New_York time" and Yu: "All quiet. Next haul tomorrow at 00:00, America/New_York time."
6. In Settings, "Times are in Europe/Oslo (UTC+01:00 now)." and "Next haul: tomorrow at 06:00 (Europe/Oslo). In this browser's time zone, America/New_York, that is tomorrow at 00:00." The checkbox **Use this browser's time zone (America/New_York)** is unticked. They correct the expression to `0 7 * * *` and save; the schedule zone stays Europe/Oslo.

**Observable success:** before the owner chooses a zone, nothing about when hauls start has changed and Settings says which zone is used; after choosing and saving, "06:00" means 06:00 in Oslo and no haul started because of the save; the Board and Yu give the next haul in the viewer's time and name the zone when it differs from the schedule's; viewing and saving from New York leave the zone unchanged.

**Failure and edge branches:**
- **The browser's zone is refused when saving** (a zone YuHaul doesn't recognise is normally never offered; this covers a refusal anyway): "Not saved. YuHaul doesn't recognise this browser's time zone ({zone}), so nothing was changed. Times are still in the server's time zone (UTC)." Focus moves to the message, the checkbox is replaced by a sentence saying this browser's zone can't be used, and an edited expression stays in the field to be saved on its own.
- **The save isn't confirmed** (the connection drops): "Could not confirm the save. The schedule and its time zone may or may not have changed. Press Save schedule to try again, or reload Settings to check." Saving again is safe and starts no haul.
- **Scheduling is off:** the Board says "Scheduling is off." and Yu "All quiet. Scheduling is off."; Settings says "Scheduling is off. No haul is scheduled."
- **The server can't load the saved zone** (YuHaul was rolled back to a version that doesn't know it): Yu is "Yu · needs you" with "I can't start scheduled hauls: this server can't load their time zone, Europe/Oslo." [Fix the schedule]; the Board reads "▲ Scheduled hauls stopped: the time zone can't be loaded". Settings opens with focus on "Scheduled hauls are stopped. …". In a browser set to Europe/Oslo it says this browser can't fix it and names the two ways out; in a browser in another recognised zone, ticking that zone and saving starts hauls again ("Saved. Times are now in {zone}. Scheduled hauls start again; …").
- **A schedule that never comes round:** the owner saves `0 6 31 2 *`. "Saved, but scheduled hauls are stopped: this schedule doesn't match any time in the next 12 months." is announced; the Board reads "▲ Scheduled hauls stopped: no time in the coming year"; Yu stays calm: "All quiet, but scheduled hauls are stopped: your schedule has no time in the coming year." [Fix the schedule].
- **Daylight saving:** on the last Sunday of March the 06:00 haul still starts at 06:00 Oslo time; the zone line then reads "UTC+02:00 now".

## Derived from

- [US-025: Hauls start at the time I mean](../user-stories/us-025-hauls-start-at-the-time-i-mean.md)
- [BR-016](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC6, AC7.1–AC7.6 (owner decision of 2026-12-11)
