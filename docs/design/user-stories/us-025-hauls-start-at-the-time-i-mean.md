---
type: user-story
title: "US-025: Hauls start at the time I mean"
description: "User story US-025: the owner sets a time of day for scheduled hauls and the hauls start at that time on their own clock, they can see which time zone the schedule uses and when the next haul is, and nothing changes zone unless they choose it."
tags: [design, user-story, us-025, scheduling, time-zone]
status: accepted
timestamp: 2026-12-11T00:00:00Z
relationships:
  design: docs/design/design-spec/yuhaul-admin-ui-design.md
---

# US-025: Hauls start at the time I mean

- **Actor:** the YuHaul owner (the only user), usually at home in one time zone, sometimes travelling; YuHaul itself runs on a server or container whose clock may be in another zone, often UTC.
- **Trigger:** they set or check the schedule, for example "06:00 every day", or notice that a haul started at a different hour than they expected.
- **Desired outcome:** hauls start at the time of day they meant, on their own clock, including across daylight-saving changes. They can see which time zone the schedule uses and when the next haul is, in their own time. The zone changes only when they deliberately choose it, never because they looked at YuHaul from another place, and changing it never starts or repeats a haul.
- **Observable success:** Settings names the schedule's zone and gives the next haul in that zone and, when different, in the browser's zone; after choosing "Use this browser's time zone" and saving, a "06:00" schedule starts at 06:00 in that zone; the Board says when the next haul is in the viewer's time, naming the zone when it differs; viewing or saving from a browser in another zone without choosing it leaves the zone unchanged.
- **Source:** owner decision of 2026-12-11, "the schedule should use the browser's time zone", after the owner's "06:00" haul started at 07:00 Oslo time (haul 111) because the schedule was matched in the container's UTC; [BR-016](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC6 and AC7.

## Design specification

[YuHaul admin interface design](../design-spec/yuhaul-admin-ui-design.md), “Settings → Schedule and Its Time Zone”; the Board's "Next haul" in the [Depot Board redesign](../design-spec/depot-board-redesign.md) §6.3 and §9.1. Scenario: [SC-012](../scenarios/sc-012-the-six-oclock-haul-that-ran-at-seven.md).

## Derived from

- [BR-016 — Configurable Scheduled Runs](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC6 and AC7 (owner decision of 2026-12-11)
