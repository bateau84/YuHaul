---
type: scenario
title: "SC-101: Christmas morning, quota used up"
description: On 9 December at 08:40 the owner opens YuHaul after the overnight haul used up the quota. Yu wears Christmas clothes on a morning sky, is asleep because the quota is gone, and the board and Just delivered show the results.
tags: [scenario, redesign, yu, seasons, quota]
timestamp: 2026-12-09T00:00:00Z
relationships:
  stories: [docs/design/user-stories/us-101-glance-at-the-depot.md]
  design: docs/design/design-spec/depot-board-redesign.md
---

# SC-101: Christmas morning, quota used up

**Situation:** the device date is 9 December and the local time is 08:40. Haul 42 finished at 06:02: 42 picked up, 3 delivered (2 by route 01, 1 by route 03), 12 deferred because quota ran out. Quota remaining is 0 and resets at 09:00. There are no errors, and the account is connected. Route 02 last matched 14 days ago. Settings are at their defaults.

**Steps and observable results:**

1. The owner opens `/` on a phone. The Yu stage shows the morning sky, snow, and Yu with a Santa hat and scarf, eyes closed, with "z" floating. The label reads **"Yu · out of fuel"**.
2. The bubble reads: "Morning! I've used up today's YouTube quota. 12 video(s) are in the holding bay. I'll take them after 09:00."
3. On the phone the board header reads "Haul 42" with "🎄 15 DAYS" at its right (a screen reader hears "15 days to Christmas Eve"); the string lights sit on the board's top edge. The rows read: 01 +2 ● ON TIME, 02 0 ▲ NOTHING IN 14 DAYS, 03 +1 ● ON TIME, Holding bay 12 ◷ AFTER 09:00, Errors 0 ● CLEAR.
4. Just delivered, directly under the board, lists three videos. Tapping one opens its journey, ending "Added to the playlist of route 01 · New Discoveries ({short id})." No YouTube request is made to show it.
5. At 23:10 the same day, with quota restored and no haul running, Yu's screen glows in a night sky (with the Classic look, its headlights are on; 2026-12-11), its eyes are open, and the label reads **"Yu · ready"**.

**Success condition:** the mood shown at each step matches the priority rules (out of fuel at 08:40, ready at 23:10, never asleep only because it is night). The outfit is Christmas. Every count equals the haul's recorded counts.

**Edge:** if Seasonal outfits is off, step 1 shows the same mood and sky with no hat, scarf or snow, and the board has no lights or countdown.

**December 24–25 variation (owner-approved):** On either date in the device's local calendar, the owner opens the Board on a phone with quota used up. Yu wears the Santa suit and sleeps; exactly one round reindeer waits on Yu's right, facing away, carrying a gift sack with slack reins. The same out-of-fuel label and truthful quota information remain readable. The full scene and page props have their own visible space; when needed the stage grows and the owner scrolls to the first postcard rather than losing it behind the bottom bar. When a haul is actually selected as Hauling under the mood priority, the reindeer pulls with taut reins. Still and reduced motion retain a stationary pose. With Seasonal outfits off, the suit, animal and sack disappear while the same mood and status remain, and the ordinary fold rule applies. On December 23 and 26, the ordinary Christmas outfit and fold rule return. These are intended outcomes, not evidence of an implemented or verified stage.

## Design specification

Part of the [Depot Board redesign](../design-spec/depot-board-redesign.md), which amends the presentation of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md).
