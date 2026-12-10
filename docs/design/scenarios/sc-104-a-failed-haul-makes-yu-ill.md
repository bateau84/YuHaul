---
type: scenario
title: "SC-104: A failed haul makes Yu ill"
description: "Design scenario SC-104 (Depot Board redesign): a scheduled haul fails during discovery with no identified cause; the Board and the haul's page show Yu ill with truthful bubbles, the failure region says the cause wasn't identified and where it failed, and Yu recovers once a later haul finishes."
tags: [design, scenario, sc-104, yu, mood, run-detail, redesign]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# SC-104: A failed haul makes Yu ill

**Context:** At 00:35 scheduled haul 109 starts and fails at 00:41 while discovering new videos. Its stored reason is `diag:v1 phase=discovery operation=discover code=unknown_error`. Nothing is in Errors and quota is left. The owner opens YuHaul at night on a desktop; the Christmas outfit is on.

**Goal:** See at once that the last haul ended badly, find where and why as far as YuHaul knows, and know what happens next.

**Scenario:**
1. On the Board, Yu wears the Santa hat, looks pale with droopy eyes and a thermometer floating beside it, and sways slowly. The label reads "Yu · ill". The bubble says "Haul 109 failed while discovering new videos." with [Open haul 109]. There is no "Still up?" greeting.
2. The owner opens haul 109. The label still reads "Yu · ill". The bubbles say "Haul 109 failed while discovering new videos." and "I couldn't tell what went wrong." with [Read why].
3. [Read why] moves focus to the "Haul failed" region, which reads: "YuHaul didn't identify the cause of this failure. It failed while discovering new videos. YuHaul won't resume this haul. The next scheduled haul or Haul Now starts a new one. If this keeps happening, the support code under Technical details helps when reporting it." It does not say that a reason was withheld.
4. The owner opens Technical details and copies the support code.
5. Opening Routes or Settings, Yu is ready again: Ill belongs to the haul, not to every page.
6. The next morning scheduled haul 110 completes. The Board's Yu is no longer ill. Haul 109's page still shows Yu ill, because that page describes haul 109.

**Failure / edge condition:**
- With reduced motion on, Yu shows the same ill pose without swaying, and every fact is in the label and bubbles.
- If haul 109 had a reason that was truly withheld, Yu's second bubble and the region would say "A reason was recorded…, but it can't be shown safely." and nothing about where it failed beyond the last recorded step.
- If the owner had discarded the haul, the bubble would say "You discarded haul 109, so it's saved as failed and won't be resumed. …", with no cause sentence.
- If the account needed reconnecting, Yu would be "needs you" instead, with that lead bubble first, and the haul page bubbles would still describe the failure.

**Observable outcome:** the owner knows the last haul failed, at which step, that YuHaul didn't identify why, that it won't be resumed and what runs next, without any invented cause and without the failure following them to unrelated pages.

## Derived from

- [US-101: Glance at the depot and know if anything needs me](../user-stories/us-101-glance-at-the-depot.md)
- [Depot Board redesign](../design-spec/depot-board-redesign.md) §6.2, §6.3, §7 (owner request 2026-12-11: "Watching a failed haul, Yu should be 'Ill', since it's not a good end-state")
