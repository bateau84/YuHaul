---
type: user-story
title: "US-026: Know what comes from YouTube, and watch a video there"
description: "User story US-026: wherever YuHaul shows YouTube titles, channel names or playlist names, the owner can see at a glance that they come from YouTube, can find out exactly what comes from YouTube and what YuHaul drew or counted itself, and can open any listed video on YouTube without losing the way to its journey."
tags: [design, user-story, us-026, youtube-attribution, compliance]
status: accepted
timestamp: 2026-12-11T00:00:00Z
relationships:
  design: docs/design/design-spec/yuhaul-admin-ui-design.md
---

# US-026: Know what comes from YouTube, and watch a video there

- **Actor:** the YuHaul owner (the only user), on a phone most mornings and on a desktop when tuning routes.
- **Trigger:** they look at a page that lists videos, channels or playlists, for example the Board's Just delivered or a haul's video list, and either wonder where a title or picture came from, or want to watch one of the videos.
- **Desired outcome:** they can tell, without doing anything, that the names on the page come from YouTube. Where YuHaul shows its own picture, they can also tell that YuHaul drew it. If they want the details, they can ask for them on any device, including by keyboard or a screen reader. They can open any listed video on YouTube in one step, while clicking the title still opens its journey in YuHaul.
- **Observable success:** each section that shows YouTube data carries the short label "from YouTube", or "from YouTube · art by YuHaul" where YuHaul's generated cover art is shown. Its ⓘ button opens a short explanation by hover, focus, click or tap, and Escape closes it. Each listed video has "Watch on YouTube ↗", which opens the video on YouTube in a new tab. The title still opens the journey. No YouTube logo appears anywhere.
- **Source:** owner decisions of 2026-12-11: text-only attribution with no logo, a separate "Watch on YouTube" link with titles still opening the journey, and later the same day the short label with details on demand. Derived from [BR-048](/docs/requirements/requirements/br-048-youtube-attribution-and-own-content-disclosure.md), which rests on the YouTube API Services Developer Policies §III.F.2.

## Design specification

[YuHaul admin interface design](../design-spec/yuhaul-admin-ui-design.md), “YouTube Attribution — Source Label and Watch on YouTube”; the Board, haul, Journey and Insights placements in the [Depot Board redesign](../design-spec/depot-board-redesign.md) §9 and §11. Scenario: [SC-013](../scenarios/sc-013-where-did-this-title-come-from.md).

## Derived from

- [BR-048 — YouTube Attribution and Own-Content Disclosure](/docs/requirements/requirements/br-048-youtube-attribution-and-own-content-disclosure.md) (owner decisions of 2026-12-11)
