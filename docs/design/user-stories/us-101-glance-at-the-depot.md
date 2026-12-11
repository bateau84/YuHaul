---
type: user-story
title: "US-101: Glance at the depot and know if anything needs me"
description: The owner opens YuHaul and, within seconds, sees what was delivered, whether anything needs them, and when the next haul runs, presented in a way they enjoy.
tags: [user-story, redesign, board, yu]
timestamp: 2026-12-11T00:00:00Z
relationships:
  design: docs/design/design-spec/depot-board-redesign.md
---

# US-101: Glance at the depot and know if anything needs me

- **Actor and context:** the YuHaul owner, usually on a phone, often in the morning, with no particular problem in mind.
- **Trigger:** they open YuHaul.
- **Desired outcome:** they know whether anything needs them, what was delivered in the latest haul, and when the next haul is. They enjoy the moment rather than reading a dashboard.
- **Observable success:** without scrolling past the board on a 360 × 740 phone, they can read Yu's mood label, the board's route rows and queue rows, and the first item in "Just delivered", identified by its title (at least the title's first line; the card's picture may continue below). This holds on every day of the year, seasonal decoration included, and when the Next haul line names a time zone. The layout that keeps it is in the Depot Board redesign §9.1, “The phone fold (US-101)”. The mood is "needs you" if, and only if, the account needs reconnecting or errors are waiting.
- **When the next haul is (amended 2026-12-11):** the desired outcome always included knowing when the next haul is, but no observable success said so, because the browser could not know the time correctly (the server matched the schedule in its own, unexposed time zone). [BR-016](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC6 and AC7 (owner decision of 2026-12-11) now require the server to report the next scheduled start in a stored schedule zone, which closes that open capability. Added observable success: on the Board they can read "Next haul {day} at {clock}" in their own time, with the zone named when it differs from the schedule's, or "Scheduling is off."; Yu's Ready bubble says the same ([Depot Board redesign](../design-spec/depot-board-redesign.md) §6.3, §9.1). Designed, not yet implemented; it depends on the server-side read (architect). *Also 2026-12-11:* the mood is "needs you" if, and only if, the account needs reconnecting, errors are waiting, or scheduled hauls are stopped because this server can't load the schedule's time zone (admin design DD-28). A schedule with no time in the coming year is shown on the Board ("▲ Scheduled hauls stopped: no time in the coming year") but is not a needs-you reason.
- **Source:** owner review on 2026-12-09 ("the design is very boring… not good UX"), the choice of the Depot Board with Yu, and design spec Scenario 1 (morning check-in) in the [admin interface design](../design-spec/yuhaul-admin-ui-design.md).

## Design specification

Part of the [Depot Board redesign](../design-spec/depot-board-redesign.md), which amends the presentation of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md).
