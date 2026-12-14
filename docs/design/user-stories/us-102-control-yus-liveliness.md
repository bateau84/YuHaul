---
type: user-story
title: "US-102: Control how lively Yu is"
description: The owner can keep Yu animated and seasonal, calm it down, or stop all motion, without losing any information.
tags: [user-story, redesign, yu, motion, accessibility, settings]
timestamp: 2026-12-14T00:00:00Z
relationships:
  design: docs/design/design-spec/depot-board-redesign.md
---

# US-102: Control how lively Yu is

- **Actor and context:** the YuHaul owner, or anyone using the owner's interface who is sensitive to motion or uses assistive technology.
- **Trigger:** the animation, outfit or sky is more (or less) than they want right now, or permanently.
- **Desired outcome:** they choose Still, Cozy or Lively. They turn seasonal outfits and the time-of-day sky on or off. They pause animation on any page with one button. Their system's reduced-motion preference is always respected.
- **Observable success:** after choosing Still, or with reduced motion enabled, nothing on any page animates, and the mood label and bubble still say the same as before. The choices are still in effect after a reload in the same browser.
- **Source:** the owner's comments on 2026-12-09 ("I will get tired of that much happening", "I love the cute figure, especially when it's animated", "it can change with the seasons"), and WCAG 2.2 SC 2.2.2.

**Browsing deliveries (owner approval, 2026-12-14).** When looking through several deliveries, the owner wants Yu's outfits, expressions and scenery to give each cover character without making the Board harder to read. They can recognise the same cover with motion off, pause while browsing and keep their place. Only the front postcard comes alive, never the whole stack.

## Design specification

Part of the [Depot Board redesign](../design-spec/depot-board-redesign.md), which amends the presentation of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md).
