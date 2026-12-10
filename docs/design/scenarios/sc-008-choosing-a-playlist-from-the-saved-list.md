---
type: scenario
title: "SC-008: Choosing a playlist from the saved list (Desktop and phone)"
description: "Design scenario SC-008: the owner chooses route and retention playlists from YuHaul's saved playlist list, loads or refreshes it from YouTube only by pressing a button, and keeps working when quota is used up, the account is not connected or YouTube fails."
tags: [design, scenario, sc-008, playlists, quota]
status: accepted
timestamp: 2026-12-10T00:00:00Z
---

# SC-008: Choosing a playlist from the saved list (Desktop and phone)

**Context:** The owner's YouTube account is connected. This change has just been deployed, so no playlist list is saved yet. Route 01 · New Discoveries already delivers to a playlist. Later the same day, YouTube quota is used up (quota resets at 09:00 local time).

**Goal:** Choose the right playlist for a route and for retention, without any YouTube quota being spent unless the owner asks for it, and without being told something false about a playlist.

**Task sequence:**
1. The owner opens route 01's delivery sheet. Under "Deliver to" the line says "Your playlist list isn't loaded yet. YuHaul keeps a saved copy for 30 days, so opening pages uses no YouTube quota." with the button "Load playlists from YouTube". The route's Playlist picker shows "Playlist PLa1b2…" with no claim that it is unavailable. Opening the sheet sent no request to YouTube.
2. The owner changes a condition and presses Save sheet. The route saves with its playlist unchanged.
3. The owner presses "Load playlists from YouTube". The button reads "Loading…" and keeps focus; a screen reader hears "Loading playlists from YouTube…" and then "Loaded 42 playlists from YouTube." The line now reads "Playlists from YouTube as of today at 08:40." with "Refresh from YouTube", and the picker shows "New Discoveries".
4. The owner opens Backtest and Settings → Retention playlists. Both pickers show the same 42 playlists immediately, with the same time. Neither page asked YouTube.
5. In the afternoon, with quota used up, the owner creates "Winter Jazz" on YouTube, returns to the sheet and presses "Refresh from YouTube". The message says "YouTube quota is used up for today, so the list wasn't refreshed. Try again after 09:00. The list from today at 08:40 still works." All 42 playlists stay selectable.
6. The next morning the owner presses "Refresh from YouTube" again; "Winter Jazz" appears and can be chosen.

**Observable success:** Opening any of the three pages sends no request to YouTube and records no quota; the only YouTube requests are the ones in steps 3, 5 and 6. Every picker on a page changes together after a load. The saved route playlist is kept and saved unchanged when no list is loaded. The list's time is visible whenever a list is loaded. The quota refusal leaves the list usable and names when to try again.

**Failure and edge branches:**
- **Not connected:** every picker's line says "YouTube isn't connected, so there are no playlists to choose from." with "Connect YouTube account" (Settings keeps its own connect sentence). There is no load button, and nothing on these pages sends a request to YouTube.
- **YouTube or network failure on refresh:** "Couldn't get the list from YouTube. Try again later." with "View account status"; the earlier list still works. The message does not claim the account is the cause.
- **No answer from YuHaul:** "Couldn't confirm whether the list was refreshed. Showing the saved list as YuHaul has it now." followed by one free read of the saved list, never a second refresh.
- **The account has no playlists:** "Your YouTube account had no playlists as of {time}. Create one on YouTube, then refresh this list." with a new-tab link to YouTube and "Refresh from YouTube". Returning to the tab does not refresh by itself.
- **The saved playlist is not in a loaded list:** "Playlist {id} (not in the list)" with "This playlist isn't in the list from {time}. If you created it on YouTube after that, refresh the list. If it no longer exists on YouTube, choose another playlist."
- **Phone (360 px):** the line wraps with the button beneath it, at least 44 px tall; no horizontal scrolling.

**Outcome:** The owner sets up routes and retention playlists at any quota level, spends quota only by pressing a load or refresh button, and always knows how old the list is.

**Source:** Owner direction of 2026-12-10 (viewing never spends YouTube quota), [ADR-039](/docs/architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md), [US-003](../user-stories/us-003-create-a-new-route.md) and [US-018](../user-stories/us-018-monitor-quota-consumption.md). A design check, not executed acceptance evidence.

## Design specification

Realized by “Playlist Pickers — Saved List and Explicit Refresh” and DD-21 in the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists this scenario.
