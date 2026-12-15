---
type: guide
title: Using YuHaul
description: How to read the Depot Board, what Yu's moods mean, the depot words used on screen, where each page is, and how hauls, the holding bay, Insights and Settings behave in the current release.
tags: [user-guide, web-ui, depot-board, yu, operations]
timestamp: 2026-12-15T00:00:00Z
---

# Using YuHaul

This guide describes the current web interface. Where something is planned but not released yet, it says **coming**.

YuHaul checks the channels you subscribe to on a schedule, tests each new video against your routes, and adds the videos that pass to YouTube playlists. Each check is called a **haul**. The home page, the **Board**, shows the latest haul like a departures board, with **Yu**, an orange old-school TV on a rolling cart, telling you in words how things stand.

![The Board on a desktop: Yu needs a YouTube connection. Haul 117 has one delivery, four turned away and one with no entry; a No entry link opens that filter. Just delivered shows a postcard with Yu cover art.](../assets/screenshot-board-desktop.png)

## The words on screen

YuHaul uses a few moving-company words for places and counts. Precise wording (errors, confirmations, reasons) stays plain.

| On screen | Meaning |
|---|---|
| **Haul** | One processing run: pick up new videos, check them against the routes, add the ones that pass to playlists. "Haul 42" is run 42. |
| **Haul Now** | Start a production haul now instead of waiting for the schedule. |
| **Test drive (dry run)** | Evaluate the routes without changing anything on YouTube. Replay and backtest keep their names. |
| **Picked up** | Videos discovered in a haul. |
| **Delivered** | Added to a route's playlist. |
| **Turned away** | No route matched. |
| **No entry** | Excluded by a no-entry list (ignored channel, word, video and so on). |
| **Holding bay (deferred)** | Videos waiting for a later haul, usually because today's YouTube quota ran out. Waiting is never the same as turned away. |
| **Returned (failed)** | A playlist action that failed. These are listed on the Errors page. |
| **Last stop** | A route marked final: if it adds a video, later routes are skipped. |
| **On the road / Parked** | A route that is switched on / off. |
| **Journey** | The page that explains one video's path through the routes in one haul. |
| **Fuel** | The gauge in the top bar: how much of today's YouTube quota is left. |

## Finding your way

| Item | What is there |
|---|---|
| **Board** | Yu, the departures board, Just delivered, **Haul Now** and **Test drive**. |
| **Routes** | The route order and each route's delivery sheet (conditions, no-entry list, playlist). |
| **Hauls** | Every haul, each haul's counts and videos, and each video's journey. |
| **Videos** | Search by title, video ID or YouTube link. |
| **Insights** | Tabs: **Channels** (default), **Trends** and **Quota**. |
| **⚙ Settings** | Account, schedule, discovery, quota, duplicate detection, retention playlists, data (importing old titles), channel trend periods, Yu & looks, and links to Test drives & backtest and Change history. |

On a phone the bottom bar holds Board, Routes, Hauls, Videos and **More**; More opens Insights and Settings. The fuel gauge moves into the page header.

**What comes from YouTube.** Every list or page that shows video titles, channel names or playlist names says so with a small muted label beside its heading: **from YouTube ⓘ**, or **names from YouTube ⓘ** on Insights and next to playlist names, where the figures are YuHaul's own. Hover, focus, click or tap the **ⓘ** to read exactly which parts come from YouTube; Escape or a tap elsewhere closes it. Each video also has **Watch on YouTube ↗**, which opens the video on YouTube in a new tab. The title still opens the video's journey. Just delivered and the journey page read **from YouTube · art by YuHaul ⓘ**, because their pictures are YuHaul's own cover art; in Just delivered, **Watch on YouTube ↗** is on the top postcard.

**Errors** has no menu item. Open it from the board's **Holding bay**, **Errors** or **Returned** rows, or from Yu's **Open errors** button. Its tabs are "Errors" and "Holding bay (deferred)".

## The Board

From top to bottom:

1. **Yu** with a mood label and one or two speech bubbles (see [Yu](#yu)).
2. **The departures board** for the latest finished production haul (scheduled or Haul Now; test drives never count). One row per route in evaluation order, with the number of videos it delivered in that haul and a status:
   - **● ON TIME**: it delivered in that haul.
   - **○ QUIET**: it delivered nothing this time but matched something in the last 14 days.
   - **▲ NOTHING IN {d} DAYS**: its last match was 14 or more days ago.
   - **PARKED**: switched off; listed last and dimmed.

   Below the routes: **Holding bay**, **Errors** (● CLEAR or ▲ NEEDS YOU) and **Turned away / No entry** with separate counts. Every row is a link. The last row opens Turned away when that count is positive, or when both counts are zero; when only No entry has a count, it opens No entry. If both counts are positive, the desktop **No entry →** link opens that filter instead. On a phone, choose the other filter on the haul page.
3. **Just delivered**: a stack of postcards, one per video that haul delivered, so the Board stays the same size whether the haul delivered 1 video or 100. The top postcard shows the video's title (a link to its journey), channel and length, the route that added it, and a postmark with the route number and the haul's date. **‹ Previous** and **Next ›** flip through the stack (the ← and → keys work while one of them has focus), on a desktop the next three titles are listed under **Up next** (choosing one brings that postcard to the top), and **All {n} in haul {id} ›** opens the haul filtered to Delivered. While a haul is running, this place shows the haul's phases and a stop control instead.

   The picture on each postcard is **Yu cover art**, not a YouTube image: Yu posing as the video's poster boy, with an expression, a prop, headwear and a background chosen from words in the title, the route name and the channel (jazz, lo-fi, drum & bass, and so on), and varied by the video's ID. The theme is a guess from those words. With the same title, channel, route names, Yu look and outfit, the same video gets the same resting picture on any device running the same version. It can change if YuHaul no longer holds the video's title (titles are kept for 30 days without a refresh), if a route that delivered it is renamed, or when a new YuHaul version changes the pictures. It is drawn in your browser, so it costs no quota and works offline. In a season Yu wears the season's outfit on the cards, and a small stamp shows the season. The journey page shows the same picture in its header.

   **Yu After Hours** *(since `v1.18.0`)*. Some pictures give Yu a costume, an expression and a setting made for their kind of music (not every card wears one; which cards do varies with the video's ID), and one larger prop stands beside Yu. The top postcard's picture also moves once the card has settled (not while it flips). With **Cozy** that is a gentle detail, such as a blink where the picture's expression allows one or a slow movement in the scenery. With **Lively** Yu also makes a gesture for the kind of music, and the prop moves too if it is one of the props that can (a record, a mirror ball, a speaker, a banjo's note and a few others; the rest stay still). The cards behind it and the journey page never move, and **Still**, **Pause animation** and a device's reduced-motion setting show the picture at rest at once, even in the middle of a flip. Before `v1.18.0`, postcard pictures did not move.
4. **Haul Now** and **Test drive (dry run)**, the latest haul's status line and today's quota.

Under the board's header, **Next haul** says when the next scheduled haul is due, in your browser's time zone, for example "Next haul today at 12:00". When your browser's clock differs from the schedule's zone at that time it adds the zone ("Next haul tomorrow at 00:00 · America/New_York time"). It says "Scheduling is off." when there is no schedule, and "▲ Scheduled hauls stopped: …" when the schedule can't start hauls. The line links to Settings → Schedule. *(Since `v1.12.0`.)*

![The Board on a phone: a haul in a single column, the Just delivered postcard beside its title, and the bottom bar for Board, Routes, Hauls, Videos and More.](../assets/screenshot-board-phone.png)

## Yu

![Yu's seven everyday moods, each captioned with its label: ready, hauling, proud, out of fuel, needs you, stuck and ill.](../assets/yu-moods.svg)

Yu's mood is **never decoration**. It summarizes real state, and the label next to Yu ("Yu · out of fuel") always says it in words. The drawing itself is hidden from screen readers; the label and bubbles are ordinary text.

When several apply, the first one in this list wins:

| Mood | Means |
|---|---|
| **Can't reach the depot** (offline) | The page could not load its data. Yu offers **Try again**. |
| **Needs you** | The YouTube account must be connected or reconnected, or something is waiting in Errors. The bubble has one button that takes you to the fix. |
| **Stuck** | The latest haul stopped and cannot be picked up again safely. |
| **Hauling** | A production haul is running. |
| **Ill** | The haul this page is about failed. Only the failed haul's own pages, its journeys, the Board (while the latest haul failed) and the Hauls list use it. Yu says where it failed and, on the haul's page, why, when that is known. |
| **Out of fuel** | Today's YouTube quota is used up. Yu sleeps only in this mood, and says how many videos wait in the holding bay and when quota returns. |
| **Proud** | The latest finished production haul delivered at least one video that this browser has not celebrated yet. |
| **Ready** | Nothing above applies. |

Yu says only what the data shows: no guessed causes, counts or promises.

**Outfits follow the calendar** (New Year, deep winter, spring, Easter, 17 May, summer, Midsummer's Eve, autumn, Halloween (a witch hat, since `v1.9.0`), Christmas, and Lucia day on 13 December (a candle crown in place of the Santa hat, since `v1.9.0`), with a lantern and a greeting on the winter solstice), using your device's date. Small extras such as "z z", "?" and the bats are outlined so they stay readable on every sky. **The sky follows the time of day** (morning, day, dusk, night, and the light summer night) using a fixed light table for southern Norway; no location is asked for. At night Yu's screen glows (Classic: the headlights are on) but Yu is not asleep. When the YouTube quota is used up, the screen dims with a little static.

Each page gives Yu a small prop (a clipboard on Routes, Backtest and History, binoculars on Insights, and so on). The cart's shelf holds three parcels, five on the Hauls pages. On Settings Yu is in the workshop with a wrench and an open toolbox on the shelf (Classic: on the ground); while you preview an outfit or a sky, Yu holds a mirror instead.

### Yu & looks settings

In **Settings → Yu & looks**. These are saved in this browser only and apply at once, with no save button.

- **Yu's look**: **TV cart** (default), Yu as an orange old-school TV on a rolling cart, or **Classic**, the small orange van Yu started as. The Settings scene shows the choice at once; every Yu, including the small one while a page loads, uses it.

- **Seasonal outfits**: on by default. Off removes outfits and seasonal scene extras. Seasonal set pieces (the Christmas tree, the solstice lantern, the Midsummer bonfire, the Halloween pumpkin) stand in their own corner of Yu's scene, clear of Yu and the page prop, and show at every motion level.
  On December 24 and 25, Yu wears a Santa suit on the stage and is joined by one reindeer. On a phone the stage can grow to show the full scene; scroll to reach the content below it. Postcards keep their ordinary Christmas outfit.
- **Time-of-day sky**: on by default. Off always shows the day sky.
- **Motion**:
  - **Still**: Yu holds a still pose and nothing moves. Seasonal set pieces are shown at rest.
  - **Cozy** (default): Yu breathes, blinks and moves with its mood; the Santa-hat pompom swings gently, tree bulbs twinkle, and a few seasonal particles (snow, leaves) fall inside Yu's scene.
  - **Lively**: everything in Cozy, plus:
    - in the Ready, Proud and Hauling moods, a short idle flourish every 8–14 seconds (a small hop, a look around, a bump on the road). A worried, ill or sleeping Yu doesn't hop;
    - soft parts of the outfit move more (pompom, flag, scarf ends, the spring flower, the Easter chick);
    - about twice as many particles across the whole scene;
    - something in the sky every day: petals in spring, slow confetti on 17 May, dandelion seeds or fireflies in summer, leaves and flapping bats at Halloween, and with outfits off, drifting clouds by day or a rare shooting star at night;
    - on the Board, seasonal particles across the top of the departures board, and a burst of confetti once when new deliveries first appear in Just delivered.
  - If your device asks for **reduced motion**, Yu stays still whatever you choose here.
- **Pause animation**: the small ⏸ button in the corner of Yu's scene pauses all motion for the current browser session. It is not shown when nothing moves.
- **Yu's chattiness**: **Chatty** (default) adds a greeting such as "Morning!"; **Brief** gives only the facts.
- **Wardrobe**: preview any outfit or sky on the Settings page. A preview saves nothing.

## Hauls and journeys

The **Hauls** page lists every haul with its type (scheduled, manual, test drive, replay, backtest), start time, status and number delivered. A haul's page shows a count strip (Picked up, Delivered, Turned away, No entry, Holding bay, Returned), its videos with an outcome filter (since `v1.11.0`, one compact row per video: the title, which links to the journey, the outcome and one short reason from the recorded facts; the per-route details are on the journey), and the controls to stop, discard or mark a haul as ended where that is allowed. A count that is not known reads "Unknown", never 0.

A **journey** shows one video's path: one stop per route, in evaluation order, each with the conditions checked and the recorded value ("Title contains "live" → no ("Slow Tide - Ambient Mix")"), then the outcome. Opening a journey never uses YouTube quota, so it names the route that added the video rather than the playlist's name.

![The journey of the video "Slow Tide - Ambient Mix": route 01 did not match because the title does not contain "live", and route 02 matched.](../assets/screenshot-journey.png)

**When a haul fails part-way through discovery** (since `v1.8.1`), the videos it had already found are kept and put in the holding bay as **Picked up, not yet routed**; the next haul routes them. A channel that keeps failing for a temporary reason is skipped for that haul and shows as **Channel skipped (temporary problem)** on the haul's page.

## Schedule and restarts

Hauls run on the schedule set in **Settings → Schedule**. The schedule is either a 5-field cron expression (`minute hour day-of-month month day-of-week`, with exact values, `*` and `*/n`; for example `0 6 * * *`) or `@every <duration>` (for example `@every 6h`). Edit the field and press **Save schedule**; an empty field turns scheduling off.

**Time zone** *(since `v1.12.0`)*. Cron times are read in the **schedule's time zone**: the zone you chose in Settings. Until you choose one it is the server's zone, UTC in the published image, so `0 6 * * *` means 06:00 UTC. To use your own zone, tick **Use this browser's time zone ({zone})** and press **Save schedule**. The card then says, for example, "Times are in Europe/Oslo (UTC+01:00 now)" and when the next haul is. Saving never starts a haul: when you change the schedule or its zone, times that have already passed are skipped. On clock-change nights a time in the skipped hour runs once at the end of the gap, and a time in the repeated hour runs once. `@every` schedules don't depend on the zone. Before `v1.12.0`, cron times were always read in the server's time zone.

Since `v1.7.2`, restarting YuHaul does not start a haul by itself:

- If a scheduled time passed while YuHaul was down, it runs **one** catch-up haul after starting (several missed times still mean one haul). The catch-up is skipped when a production haul is already running or today's quota is used up; the next scheduled time still runs.
- Otherwise it waits for the next scheduled time. A fresh installation also waits.

## Playlists: load once, then every 30 days

YuHaul keeps a saved copy of your YouTube playlist list, so opening Settings, a delivery sheet or the Backtest editor uses no quota. YouTube is asked only when you press a button:

- After first deploying `v1.5.2` or later, press **Load playlists from YouTube** once (on any of those pages). Until then, pickers say the list isn't loaded and existing routes show their playlist as "Playlist {id}". Deliveries are not affected.
- The copy is used for 30 days and is cleared when you reconnect the YouTube account. Press **Load playlists from YouTube** again then.
- A playlist you created on YouTube appears after **Refresh from YouTube**.

Each load costs one quota unit per 50 playlists. It is refused while today's quota is used up.

## Insights

**Insights · Channels** shows, for each channel and a chosen period, YuHaul's own figures: videos **picked up**, **delivered** and **kept**, the two keep rates, **duplicates** and the duplicate share, and a **trend**. Click a column header to sort (Picked up, highest first, by default). Open a channel for its detail.

These are figures, not advice: since `v1.8.0` YuHaul no longer flags channels as "low usefulness", "declining yield" or "high duplicate rate" (see [upgrade notes, database version 34](upgrade-notes.md#database-version-34-channel-advisories-retired-v180)).

**Kept** and both keep rates read **not measured**. YuHaul cannot yet tell which delivered videos you kept. Choosing **keeper playlists** and counting a video as kept when it reaches one is **coming**; until then the Settings section is still called "Retention playlists" and does not feed these figures.

**Trends** shows discovery and routing over time.

### Quota

**Insights · Quota** answers four questions: where today's YouTube quota went, which haul or activity spent it, whether any of it went on calls that failed, and whether the next scheduled haul should fit.

- **Quota day.** YouTube's quota resets at midnight Pacific Time (or at the reset schedule stored on the server). A *quota day* runs from one reset to the next; the page shows its start and end in your own time, for example "09:00 today to 09:00 tomorrow". *Today* always means the quota day in progress.
- **Today's quota.** Daily limit, Used, Left and when it resets, with one bar split by activity: **Discovery** (finding and checking new videos), **Delivery** (adding videos to route playlists), **Playlist list** (when you press Load or Refresh from YouTube) and **Other**.
- **Will the next haul fit?** Compares what is left with what your recent hauls needed: the median and range of your last 7 scheduled or Run Now hauls that weren't cut short by quota (hauls you stopped, discarded or that cost nothing are left out too). It answers *Yes*, *may not fit*, *probably won't fit*, *after the reset*, *not enough hauls to estimate yet* or *scheduling is off*. It checks only the next scheduled haul, and says "should fit", never "will fit".
- **Quota day picker.** The last 14 quota days, oldest first; a day whose quota ran out is marked **used up**. Choosing a day adds `&day=YYYY-MM-DD` to the address, so you can bookmark or share it. Past days are compared with **today's** limit, because past limits aren't recorded.
- **Hour by hour.** A bar per hour of the quota day in your time (23 or 25 bars on a daylight-saving change day), with *now* and the next haul marked.
- **Who spent it.** Each haul (linked to its page) and each playlist load, in time order, with units, calls and calls that didn't succeed.
- **Where it went.** By activity, then by call, with the cost per call: adding a video to a playlist costs 50 units, most reads cost 1.
- **Calls that didn't succeed.** Grouped by result. Calls counted in batches have no recorded result; they count in every total but never as failed. A call refused because the quota was used up costs 1 unit.

The page reads its figures when you open it, when you press **Refresh**, about a minute after the reset, and when a haul ends while it is open. It does not keep polling. These are YuHaul's own counts; Google Cloud Console may differ slightly.

## Coming

Planned and designed, but not in `v1.12.0`:

- **Keeper playlists** and measured *Kept* figures on Insights.
- **Terms of use and privacy policy** pages with an agreement screen.

## Related

- [Upgrade notes](upgrade-notes.md): what to do before deploying a release that changes the database.
- [Deploying YuHaul](deployment.md): container, Kubernetes manifests, probes, ingress and TLS.
- [Depot Board design specification](../design/design-spec/depot-board-redesign.md): the accepted design this interface follows, including parts still to be built.
