---
type: scenario
title: "SC-010: Choosing a keeper playlist (Desktop)"
description: "Design scenario SC-010: the owner designates a keeper playlist from the saved playlist list, cannot choose a route's delivery playlist, sees an older overlap as not counting, sets the keeper-check limit, and later cannot make a keeper a delivery playlist."
tags: [design, scenario, sc-010, keeper-playlists, settings, quota]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# SC-010: Choosing a keeper playlist (Desktop)

**Context:** The owner's account is connected and the saved playlist list is from today at 08:40. Routes deliver to "New Discoveries" (route 01) and "Ambient" (route 02, parked). Before this change the owner had marked "Ambient" as a retention playlist. The daily quota limit is 10,000 units.

**Goal:** Let YuHaul count the videos the owner keeps, without spending much quota and without mixing up keeper and delivery playlists.

**Task sequence:**
1. From Insights the owner follows "Choose keeper playlists" to Settings → Keeper playlists. Two sentences explain what a keeper playlist is and that YuHaul only reads it.
2. The list already shows "Ambient · ⚠ Not counting: route 02 · Ambient (11111111) delivers to this playlist." with "Open route 02". The summary says "1 of your keeper playlists isn't counted."
3. The owner opens "Add a keeper playlist". "Keepers" and "Favourites 2026" can be chosen; "New Discoveries — route 01" is listed under "Delivery playlists of routes (can't be keepers)" and can't be chosen.
4. The owner adds "Keepers". A toast says "Keeper playlist added"; the row reads "Keepers · ✓ Counting · Not checked yet"; focus returns to the picker.
5. The owner removes "Ambient" from the keepers. The toast says videos already counted stay kept.
6. Under "Daily limit for keeper checks" the owner reads "500 units a day … 5% of your daily quota limit of 10,000" and "Used today: 0 of 500 units", and leaves it.
7. The next morning the row reads "Checked today at 06:12" and Insights shows kept figures as of then.
8. Later the owner opens route 03's delivery sheet. In "Deliver to", "Keepers — keeper" is listed under "Keeper playlists (can't be delivery playlists)" and can't be chosen.

**Observable success:** a route's delivery playlist can't be chosen as a keeper and a keeper can't be chosen as a delivery playlist, and the reason is visible in both pickers; the older overlap is shown as not counting with the route that causes it; keeper checks stay within the limit and appear as "Keeper checks" in the quota breakdown; YuHaul changes no playlist.

**Failure and edge branches:**
- **A route started delivering to the chosen playlist in another tab:** Add is refused with "{playlist} can't be a keeper playlist: route {nn} · {name} ({id}) delivers to it…" and the option moves to the disabled group.
- **Today's keeper-check limit is used up:** the row shows "Paused: today's keeper-check limit is used up. Checking continues after {time}."; no error.
- **A check couldn't finish:** "The check on {time} didn't finish: YouTube couldn't be reached. Counts from this playlist are as of {time}."
- **Not connected:** the keeper list stays; "Connect your YouTube account to choose keeper playlists." replaces the picker.
- **A route that already delivers to a keeper** (an older overlap kept as is): its delivery sheet warns before Save that it can't be saved while it delivers there.

## Derived from

- [US-023: Tell YuHaul where I keep the videos I like](../user-stories/us-023-tell-yuhaul-where-i-keep-videos.md)
- [BR-046 — Keeper Playlists as the Keep Signal](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md)
