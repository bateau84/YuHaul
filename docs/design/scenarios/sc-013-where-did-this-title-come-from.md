---
type: scenario
title: "SC-013: Where did this title come from? (Phone, then keyboard and screen reader)"
description: "Design scenario SC-013: on a phone the owner sees 'from YouTube' on Just delivered, taps the ⓘ to read what comes from YouTube, opens one video on YouTube and another's journey; on a desktop with a keyboard and screen reader the same information is read on focus, Escape closes the popover, and a video whose title YuHaul no longer holds is still offered on YouTube by its ID."
tags: [design, scenario, sc-013, youtube-attribution, accessibility]
status: accepted
timestamp: 2026-12-11T00:00:00Z
relationships:
  stories: [docs/design/user-stories/us-026-know-what-comes-from-youtube.md]
  design: docs/design/design-spec/yuhaul-admin-ui-design.md
---

# SC-013: Where did this title come from? (Phone, then keyboard and screen reader)

**Context:** haul 112 delivered six videos this morning. The owner opens YuHaul on a 360 px wide phone. Later they use a desktop with a keyboard and a screen reader.

**Goal:** know which parts of what they see come from YouTube, watch one video on YouTube, and still reach another video's journey.

**Task sequence:**
1. On the Board, under the departures board, the **Just delivered** heading has the muted label **"from YouTube ⓘ"** at its right. Each video shows a parcel icon. The first video's title is visible above the bottom bar.
2. The owner taps **ⓘ**. A small popover opens under it: *"Titles and channel names come from YouTube."* Tapping anywhere else closes it.
3. Under the first video, "Chill Nation · → route 03", they tap **Watch on YouTube ↗**. The video opens on YouTube in a new tab, and YuHaul stays open in its own tab.
4. Back in YuHaul, they tap the second video's title. Its **Journey** opens. The label "from YouTube ⓘ" sits under the page heading "Journey of Late Night Jazz Mix", before Yu's bubble, and the header has its own **Watch on YouTube ↗**.
5. On a desktop they open haul 112. "Video outcomes" has **"from YouTube ⓘ"** at the right of the heading. They press Tab to reach the ⓘ. The screen reader says *"About the sources, button, collapsed. Titles, channel names and durations come from YouTube."* The popover is open while the button has focus. Escape closes it and focus stays on ⓘ.
6. The next Tab goes to the first row's title link, and the one after to *"Watch on YouTube: Angrybaby - WALK INTO MY MEMORIES (opens in a new tab), link"*. Clicking anywhere else on the row still opens the journey.

**Observable success:** every section that shows YouTube titles or channel names visibly says "from YouTube". The details are reachable by tap, hover, focus and click, are read on focus, and close with Escape or a tap outside. Each video opens on YouTube from its own link, and its title still opens the journey. No YouTube logo appears.

**Failure and edge branches:**
- **With Yu cover art** (the postcard and cover-art design): Just delivered and the Journey read **"from YouTube · art by YuHaul ⓘ"**, visible without tapping. The popover adds *"Cover art is drawn by YuHaul."* On the phone the Board's label takes its own line under the heading, and the first title is still above the bottom bar.
- **Only video IDs:** Re-queue stranded videos lists blocked videos by ID only. It has no label, and each video still has Watch on YouTube.
- **Paging with the popover open:** on Videos, pinning the popover and then going to the next page of results closes it.
- **The title isn't held any more** (older than YuHaul keeps titles): the row reads "Video title unavailable" with its video ID, and the link is still there, named *"Watch on YouTube: video dQw4w9WgXcQ (opens in a new tab)"*.
- **Nothing delivered:** "Nothing delivered in haul 112." There is no label, because no YouTube data is shown. The label returns as soon as a video is listed.
- **Hover by mistake on a desktop:** the popover opens on hover. The pointer can move onto it without closing it, and it closes when the pointer leaves both, or with Escape, without moving the pointer.
- **Insights · Channels:** the label reads **"names from YouTube ⓘ"**, and its popover says *"Channel names come from YouTube. The figures are YuHaul's own."* This way the label is never read as saying that the counts come from YouTube.
- **A video YouTube no longer has** (Unavailable on YouTube): Watch on YouTube is still offered. YouTube then shows its own "video unavailable" page.

## Derived from

- [US-026: Know what comes from YouTube, and watch a video there](../user-stories/us-026-know-what-comes-from-youtube.md)
- [BR-048](/docs/requirements/requirements/br-048-youtube-attribution-and-own-content-disclosure.md) AC1–AC6 (owner decisions of 2026-12-11)
