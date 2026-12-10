---
type: user-story
title: "US-101: Glance at the depot and know if anything needs me"
description: The owner opens YuHaul and, within seconds, sees what was delivered, whether anything needs them, and when the next haul runs, presented in a way they enjoy.
tags: [user-story, redesign, board, yu]
timestamp: 2026-12-09T00:00:00Z
relationships:
  design: docs/design/design-spec/depot-board-redesign.md
---

# US-101: Glance at the depot and know if anything needs me

- **Actor and context:** the YuHaul owner, usually on a phone, often in the morning, with no particular problem in mind.
- **Trigger:** they open YuHaul.
- **Desired outcome:** they know whether anything needs them, what was delivered in the latest haul, and when the next haul is. They enjoy the moment rather than reading a dashboard.
- **Observable success:** without scrolling past the board on a 360 × 740 phone, they can read Yu's mood label, the board's route rows and queue rows, and the first item in "Just delivered". The mood is "needs you" if, and only if, the account needs reconnecting or errors are waiting.
- **Source:** owner review on 2026-12-09 ("the design is very boring… not good UX"), the choice of the Depot Board with Yu, and design spec Scenario 1 (morning check-in) in the [admin interface design](../design-spec/yuhaul-admin-ui-design.md).

## Design specification

Part of the [Depot Board redesign](../design-spec/depot-board-redesign.md), which amends the presentation of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md).
