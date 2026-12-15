---
type: scenario
title: "SC-103: Reduced motion and a screen reader"
description: A person with reduced motion enabled and a screen reader uses the Board and Settings; nothing moves, Yu's state is spoken as text, and no information is lost.
tags: [scenario, redesign, accessibility, motion, screen-reader]
timestamp: 2026-12-14T00:00:00Z
relationships:
  stories: [docs/design/user-stories/us-102-control-yus-liveliness.md]
  design: docs/design/design-spec/depot-board-redesign.md
---

# SC-103: Reduced motion and a screen reader

**Situation:** the operating system has reduced motion enabled, YuHaul's Motion setting is Lively, a production haul is running, and it is Christmas.

**Steps and observable results:**

1. The person opens `/`. Yu is drawn in the static Hauling pose with the Santa hat. No snow falls, no wheels spin, board numbers don't flip, and the phase list shows no pulsing dot.
2. The screen reader reads, in order: the page heading "Board"; "Yu · hauling"; the bubble "Haul 43 is on the road: Checking duplicates."; the departures table with its caption, headers and status words; the active-haul region with its phase text and "Status checked at…"; Haul Now (disabled, as today). Nothing is read for the drawing.
3. When the phase changes, the existing live status announces it once. Yu's bubble updates but is not announced a second time.
4. In Settings → Yu & looks, the Motion radio group reads "Motion, Lively, selected, 3 of 3". A note says that the system's reduced-motion setting is in effect.
5. They turn reduced motion off in the operating system and reload. Yu animates (Lively). They press the **Pause animation** toggle: everything stops, its icon changes from ⏸ to ▶, and it is reported as "Pause animation, pressed".

There is no Pause animation toggle in steps 1–4: reduced motion already keeps Yu still, so there is nothing to pause.

**Success condition:** in steps 1–4 no element has a running animation. Every piece of state that Yu's pose conveys is also present as text. Pause animation stops all motion for the rest of the browser session.

**Postcard variation (2026-12-14).** After the haul delivers several videos, the person returns to the Board with reduced motion still on. They use Next to reach a jazz delivery. The switch is immediate, focus stays on Next and they hear the position and title once. There is no spoken illustration. With reduced motion off, Lively selected and Pause released, only the front postcard's artwork moves. They pause mid-gesture and choose Previous. Neither the turn nor the new illustration moves. Resuming starts only the selected postcard's art within the stack. Opening its title shows the same illustration at rest in Journey. The person can identify and open the intended delivery without ever enabling motion.

## Design specification

Part of the [Depot Board redesign](../design-spec/depot-board-redesign.md), which amends the presentation of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md).
