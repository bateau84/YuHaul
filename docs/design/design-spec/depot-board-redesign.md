---
type: design-spec
title: Depot Board Redesign — Experience Design
description: "Accepted visual and navigation redesign of the YuHaul admin interface: a moving-company world built around a departures board and an animated mascot, Yu, whose mood shows real system state, whose outfit follows the calendar and whose sky follows the time of day. Presentation, navigation and vocabulary only; behavior defined in the admin interface design is unchanged."
tags: [design-spec, web-ui, redesign, visual-design, mascot, accessibility, motion]
status: accepted
timestamp: 2026-12-28T00:00:00Z
authorities:
  - docs/design/design-spec/yuhaul-admin-ui-design.md
  - docs/requirements/requirements/br-029-responsive-administration-interface.md
  - docs/requirements/requirements/br-015-explainable-route-decisions.md
  - docs/requirements/requirements/br-026-dry-run-evaluation.md
  - docs/requirements/requirements/br-033-honest-manual-run-progress.md
  - docs/requirements/requirements/br-016-configurable-scheduled-runs.md
  - docs/requirements/requirements/br-048-youtube-attribution-and-own-content-disclosure.md
relationships:
  amends: docs/design/design-spec/yuhaul-admin-ui-design.md
  stories:
    - docs/design/user-stories/us-101-glance-at-the-depot.md
    - docs/design/user-stories/us-102-control-yus-liveliness.md
    - docs/design/user-stories/us-027-know-where-my-quota-went.md
  scenarios:
    - docs/design/scenarios/sc-101-christmas-morning-out-of-quota.md
    - docs/design/scenarios/sc-102-why-was-this-video-turned-away.md
    - docs/design/scenarios/sc-103-reduced-motion-and-screen-reader.md
    - docs/design/scenarios/sc-104-a-failed-haul-makes-yu-ill.md
    - docs/design/scenarios/sc-014-why-did-the-quota-run-out-on-tuesday.md
external_refs:
  - relation: implemented_by
    path: web/src/views/board.css
  - relation: implemented_by
    path: web/src/components/FetchErrorRegion.tsx
    symbol: FetchErrorRegion
  - relation: verified_by
    path: web/test/board-layout/check.mjs
---

# Depot Board Redesign — Experience Design

## 1. What this changes, in one walkthrough

It is 08:40 on 9 December. Mats opens YuHaul on his phone. The top of the screen shows a pink morning sky over fresh snow. **Yu**, a small orange TV on a rolling cart with its face on the screen and parcels on the cart's lower shelf (2026-12-11; until then a small orange moving van, still available as the Classic look, §6.0), is wearing a Santa hat and is asleep, with "z z" floating up. Next to Yu it says **"Yu · out of fuel"**, and the speech bubble says *"I used up today's YouTube quota. 12 videos are in the holding bay. I'll take them after 09:00."* Below is the dark **departures board**: route 01 New Discoveries **+2**, route 02 Ambient **0 · ▲ nothing in 14 days**, route 03 Rotation **+1**, Holding bay **12 · after 09:00**. Under the board, **Just delivered** shows the three videos. He taps "Late Night Jazz Mix", sees its **journey** (route 01 matched, added to the playlist of route 01 · New Discoveries) and closes the app. It took 30 seconds, and nothing needed him.

At 23:10 the sky is dark with stars and Yu's screen glows softly (with the Classic look, its headlights are on), but Yu is **not** asleep: sleeping only ever means the quota is used up. If something had needed him (for example the YouTube account needing reconnection), Yu would look worried, the label would say **"Yu · needs you"**, and the bubble would contain one sentence and one button.

**The key design choice.** All the playfulness lives in Yu and a small scene behind Yu. The board, lists and forms stay calm, dense and readable. Yu's mood is never decoration: it is a truthful summary of system state, always written out in words as well.

**Scope limit.** This is a presentation, navigation and vocabulary redesign. Every behavior, state, refusal, confirmation and recovery path in the [admin interface design](yuhaul-admin-ui-design.md) stays authoritative. Only the substitutions in §4 (Vocabulary) apply to its copy. No backend change is needed (§12 lists data sources).

## 2. Experience context

- **Who:** one person who owns the YuHaul instance and checks it on a phone most mornings and on a desktop when tuning routes.
- **Problem with the current interface (2026-12-09 review):** the home page shows four bare numbers, and the videos YuHaul found are three clicks away. Nine navigation items are presented as equally important. Status messages are long paragraphs. The look is a stock admin template (system font, stock blue, grey cards). Every view styles itself with inline styles, so screens are inconsistent and expensive to change.
- **Experience goals:**
  1. **Pleasure on opening.** YuHaul has a character the owner looks forward to seeing, and it stays pleasant on the hundredth visit.
  2. **Truth at a glance.** In under 30 seconds the owner knows whether anything needs them, what was delivered, and when the next haul is.
  3. **Results first.** The videos actually delivered are visible on the home page.
  4. **Calm structure.** Exactly one thing on the screen moves continuously: Yu (and optionally its scene).
  5. **Cheaper to build and change.** A small shared component and token set replaces per-view inline styles.

## 3. Design decisions and the alternatives that lost

Fifteen directions were shown on 2026-12-09, in three rounds: conventional (Control Room, The Crate, Pipeline, Triage Inbox, Mixing Desk), unconventional (Logbook, Rules as Prose, Constellation, Broadsheet, One Light) and engaging (Depot, The Haul stories, Trading Cards, Yu companion, Gig Poster). The owner rejected the first ten. From the third round they liked **the Depot** (fun, and it fits the product name) but expected to tire of its constant motion, and liked the **warmth of Yu**. Three combinations were then shown: Quiet Depot (small scene above a tidy app), Yu's Cab (character-led home page) and **Depot Board** (departures board with Yu beside it). The owner chose **Depot Board**, asked for Yu to be animated, then added **seasonal outfits and time-of-day scenery**, and later said Yu should be **more prominent on every page**.

| Decision | Chosen | Rejected and why |
|---|---|---|
| Home page form | Departures board (routes in evaluation order, plus queue rows) beside Yu, with Just delivered below | Quiet Depot (less information density), Yu's Cab (risk of feeling more cute than useful) |
| Where the motion lives | In Yu and Yu's scene only. Board numbers flip once when they change | The Depot's moving conveyor (the owner expected to tire of it) |
| Mascot role | Mood equals real state, outfit equals date, sky equals time. Three independent layers | A mood driven by time of day (it would make "night" look like "nothing happening") |
| Yu's prominence | A **Yu stage** on every page, with a page-specific prop (§7) | Yu only on the home page (the owner wanted more Yu) |
| URLs | All existing paths kept | Renaming paths to `/hauls` and so on (churn with no user benefit) |

## 4. Vocabulary (the depot world)

*Note 2026-12-11 (Yu becomes a TV on a cart, §6.0):* the depot words stay as they are. "Haul", "fuel" (the quota gauge), "on the road", "parked", "last stop" and "holding bay" name places and counts in the depot, not Yu's body, so they keep working when Yu is a TV on a cart that rolls the parcels around. Only descriptions of Yu change ("a small orange TV on a rolling cart" instead of "a small orange moving van").

There is one rule: **depot words name places and counts; precise wording stays precise.** All accepted copy in the admin interface design is kept, with only these substitutions:

| Domain term (requirements, API) | On screen | Where | Notes |
|---|---|---|---|
| run | **haul** | Everywhere, including accepted copy: "Haul 42", "Stop haul 42", "Discard haul 42", "Mark haul 42 as ended", "Haul Now did nothing." | A mechanical 1:1 substitution, also in accessible names. "Dry run" becomes **"Test drive (dry run)"** on first mention on a page, then "test drive". Replay and backtest keep their names. |
| Run Now | **Haul Now** | The button and all copy that names it | Under it, the button reads "▶ Haul now". |
| quota | **fuel** | Only as the gauge's name: "Fuel · YouTube quota 69 % left" | Sentences keep "quota". The full term appears in the gauge's visible text. |
| deferred queue / Deferred tab | **Holding bay** | Board row, the tab label "Holding bay (deferred)" | The row's accessible name includes "deferred". |
| failed playlist actions | **Returned** | Board row "Returned (failed)" and the haul count | The Errors page keeps its name: "Errors". |
| accepted | **Delivered** | Board, haul counts, chips | |
| rejected | **Turned away** | Haul counts, chips, journey end | |
| excluded | **No entry** | Haul counts, chips, journey stop | |
| discovered | **Picked up** | Haul counts | |
| final route | **Last stop** | Route switch and board tag, with the inline explanation "later routes are skipped if this one adds it" | |
| enabled route | **On the road** | Route switch label | "Parked" when off. |
| Decision Detail | **Journey** | Page title "Journey of {title}" | Same URL. |

"Parcel" is **not** used in interface text. It appears only in Yu's speech, where the metaphor is harmless ("12 parcels are in the holding bay" is allowed; buttons and labels say "video"). Language: English only. A language setting is a suggested future capability (§13).

## 5. Information architecture and navigation

The number of top-level items goes from 9 to 5 plus Settings. All paths are unchanged.

| Item | Path | Contains |
|---|---|---|
| **Board** | `/` | Board, Yu, Just delivered, Haul Now, Test drive |
| **Routes** | `/routes`, `/routes/new`, `/routes/:id` | Route order and delivery sheets |
| **Hauls** | `/runs`, `/runs/:id`, `/runs/:id/video/:videoId` | Haul list, haul detail, journey |
| **Videos** | `/videos`, `/videos/:videoId` | Video search and video view |
| **Insights** | `/analytics`, `/analytics/channels[/:id]` | Tabs: Channels (default, `/analytics/channels`, where the Insights item leads), Trends (`/analytics`), Quota (`/analytics?tab=quota`, with `&day=YYYY-MM-DD` for a past quota day; today's quota, the next haul's fit, the last 14 quota days, hour by hour, who spent it, where it went and calls that didn't succeed, §9.7, 2026-12-11) |
| **⚙ Settings** | `/settings`, `/backtest`, `/history` | Settings sections, plus "Test drives & backtest" and "Change history" as Settings sections that link to the existing pages |

- **Errors** (`/errors`, `/errors/deferred/requeue`) is no longer a navigation item. Its entry points are the board's **Holding bay** row (opens `/errors` on the Holding bay tab), its **Returned** and **Errors** rows (open the Errors tab), and Yu's "needs you" button. Its page title stays "Errors" and its tabs become "Errors" and "Holding bay (deferred)".
- **Terms of use and Privacy policy** (`/terms`, `/privacy`; 2026-12-11, [BR-047](/docs/requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)) are not navigation items. They are linked from a footer after the main content of every page, from the phone More sheet (under Insights and Settings, after a divider) and from Settings → Terms and privacy. Until the current privacy policy is agreed, every other path shows the agreement screen in place, without the top bar or bottom bar (admin interface design, “Terms of Use, Privacy Policy and Agreement”).
- **Desktop (≥ 1024 px):** a top bar holds the logo, the five items, the fuel gauge and ⚙. The current item is marked by text weight and a 3 px orange underline, and by `aria-current="page"`.
- **Phone (< 1024 px):** a bottom bar with Board, Routes, Hauls, Videos and More. More opens a sheet holding Insights and Settings. The fuel gauge moves into the page header as "⛽ 69 %" (accessible name "YouTube quota: 69 % left").

## 6. Yu

### 6.0 Yu's look: TV cart (default) or Classic (owner decision 2026-12-11)

The owner asked whether Yu is a van or a TV ("I was thinking he looks like an old-school TV, with knobs as 'wheels'"; Yu + TV = YouTube), saw four sketched directions and chose **B2**: "If it's a TV on wheels, then it needs to be on top of a table with wheels, not a TV with wheels." Yu is now **an orange CRT TV standing on a grey rolling AV cart**; the first look stays available as **Classic** "just in case I change my mind". [Sketches](depot-board-redesign-mockups/yu-tv-cart-and-cover-art.html).

- **The TV cart** (drawing units in Yu's 140 × 110 box, the same box as before):
  - *TV:* an orange casing x 26–114, y 28–76, radius 11, with a darker base band (y 68–76). The **screen is the face window**, unchanged at x 38–102, y 40–68 (radius 11) inside a dark `ink` bezel at 85 %, so every face carries over as drawn. A small glare at its upper left. **Two knobs** on the right bezel (x ≈ 108, y 49 and 60, light steel with an `ink` mark) and a **speaker grille** of five short lines on the left bezel (x 29–35). **No antennas**, so nothing on top competes with hats, crowns, "z z", "?" or the thermometer.
  - *Cart:* grey metal (`#9ca3af` top, `#6b7280` and `#4b5563` legs and shelf). A top slab x 22–118, y 76–81 under the TV; four legs; a **lower shelf** at y 93–97; **four casters** (front pair r 4.2 at x 28.5 and 111.5, back pair r 3.2 at x 35 and 105), bottoms at about y 106.
  - *Shelf slot* (new, x 40–100, y 78–93): **three parcels** by default; the page can put something else there (§7).
- **Classic:** the first drawing (rounded orange van body, face window, two wheels, headlights), unchanged, with every rule of this document that names wheels, headlights or the ground toolbox applying to it. Both looks share the face, outfit, prop, mood-extra and scene layers.
- **Implementation notes:** `web/src/yu/Yu.tsx` draws the TV, the cart and the shelf; the setting is `look` in `web/src/yu/prefs.ts`, shown in `YuLooksSettings.tsx`. The face, outfit and roof lights are one shared layer drawn on the TV's screen and top or on the van, so every mood, outfit and prop is the same drawing on both looks. The TV is the moving part (breathing, wobble, sway); the cart stays on the ground except in Lively's hop (§8), which lifts the whole of Yu. Hauling tilts the TV −3° on the cart and Stuck leans it the same way. The shelf toolbox is the Classic toolbox drawing at 62 % (`translate(55 32.36) scale(.62)`), which puts it where the accepted sketch drew it (its foot stands in front of the shelf board). The Hauls pages' five parcels end at x 95, left of the Lucia bow and its tails. The zone model (`stageLayout.ts` `propBoxes(prop, look)`, `shelfSlot`, `defaultShelfBox`) starts shelf boxes at y 81.5, under the top slab drawn in front of them. The night screen glow is left out while Offline, as the Classic headlights are.
- **Choosing:** Settings → Yu & looks → **Yu's look**, a radio group: "TV cart" (default) and "Classic", each with a one-line description ("Yu as a TV on a rolling cart." / "Yu as the small orange van it started as."). Stored per browser like the other looks settings, applied at once without saving, and shown on the Settings stage, which is the wardrobe preview (§9.5). Every Yu stage, the Loading Yu and the postcard cover art (§9.1) use the chosen look.

### 6.1 Layers

Yu is one drawing made of four independent layers:

1. **Body:** the TV casing, screen bezel, knobs and speaker, and the cart with its legs and casters (Classic: the van, wheels and windshield). Its colour dims slightly at night.
2. **Face (mood):** chosen from real state (§6.2).
3. **Outfit (calendar):** chosen from the date (§6.4). Optional.
4. **Prop (page):** chosen from the current page (§7). It is held at Yu's left or right side as before, or stands on the cart's **shelf slot** (TV cart only; on Classic a shelf prop stands on the ground at Yu's left, as the toolbox did).

The scene behind Yu (§6.5) is a fifth, separate layer. Every combination of mood, outfit and prop must look right; outfits and props must never cover the eyes or mouth.

### 6.2 Moods: one is chosen from state, highest priority first

| Priority | Mood | Label shown | Chosen when | Face and animation |
|---|---|---|---|---|
| 1 | **Offline** | "Yu · can't reach the depot" | The page's main data request failed, on any page (not only the Board). Yu then says only the Offline sentence: no bubble states a count or an all-clear the page does not have | Greyed body (TV casing; Classic: van), X eyes, slow breathing |
| 2 | **Needs you** | "Yu · needs you" | The account needs connecting or reconnecting (authorization state is not usable), or the error count is greater than 0, or *(2026-12-11)* scheduling is on and the saved schedule zone can't be loaded on this server (`schedule_status.state = zone_unavailable`), so scheduled hauls are stopped. A schedule with no time in the coming year (`no_upcoming_time`) is not a Needs you reason (admin design DD-28) | Worried brows, round eyes, wobble, a single sweat drop |
| 3 | **Stuck** | "Yu · stuck" | The latest haul is endable, or the last Haul Now was refused with `resume_unavailable` | Head tilt (the TV leans on its cart), one squint, bobbing "?" |
| 4 | **Hauling** | "Yu · hauling" | A production haul is executing (`status = running`, not endable) | Determined eyes; the TV tilts −3° on the cart as it rolls, casters spin, speed lines (Classic: bounce, spinning wheels, speed lines) |
| 5 | **Ill** *(2026-12-11)* | "Yu · ill" | The haul the page is about ended with status `failed`: on that haul's detail and its Journeys; on the Board, the latest finished production haul; on the Hauls list, the latest haul its bubble names. Never on other pages (see "Where Ill applies" below) | Paler body and a faint green face, droopy half-closed eyes, a small wavy mouth, green cheeks, a thermometer floating beside Yu; a slow sway |
| 6 | **Out of fuel** | "Yu · out of fuel" | Quota remaining is 0 | Closed eyes, slow breathing, floating "z"; on the TV cart the screen dims (`#d9d2c8`) with five faint static lines, drawn static at every motion level |
| 7 | **Proud** | "Yu · proud" | The latest finished production haul (scheduled or manual) delivered ≥ 1 video and this browser has not yet shown that haul as proud. A test drive, replay or backtest is a simulation and never counts as a delivery | Happy arc eyes, blush, a hop every ~2.6 s, two sparkles |
| 8 | **Ready** | "Yu · ready" | Otherwise | Blinking, gentle breathing |

- **Where Ill applies** (owner request 2026-12-11: "Watching a failed haul, Yu should be 'Ill', since it's not a good end-state"; the scope below is the designer's decision). Ill is not a depot-wide mood like the others: it describes a haul, so only pages about a haul use it.
  - **Counts as failed:** saved status `failed`, whatever the haul type (a failed test drive, replay or backtest too) and however it got there. That includes a haul discarded by the person or marked as ended (legacy), because both are saved and shown as "Failed"; Yu's bubble then says the person ended it (§6.3), so it never reads as a new fault.
  - **Does not count:** `interrupted` (it may still be resumed; when it can't, Stuck already applies), `stopped` (the person stopped it, and the accepted copy says it is "not failed"), `running`, and `completed`, including a completed haul whose channel scan was cut short or partial (those keep their own explanations).
  - **Pages:** a failed haul's detail page and every Journey of that haul; the Board while its "latest haul" (the latest finished production haul, §9.1) is failed; the Hauls list while the latest haul its bubble names is failed. On every other page Yu's mood is chosen as if Ill did not exist, so a failure doesn't follow the person around; it stays visible on the Board until a later production haul finishes.
  - **Priority** (the table's order): Offline, Needs you and Stuck stay system-wide and win, so an account or error problem is never hidden behind Ill. Hauling wins on the Board and the Hauls list, because a new haul on the road is more current than the last one's ending; on a failed haul's own pages it cannot apply (§7). Ill wins over Out of fuel on these pages, because the page is about the failure and the fuel gauge stays in the top bar; and over Proud, because a failed haul is not a good end even if it delivered some videos.
- **The Ill drawing** (2026-12-11; values are a starting point for the implementer, judged in the rendered stage):
  - *Body:* a paler, less saturated orange, day `#f2a66e` with bumper `#d98b52`, night `#dc935c` with bumper `#c27a45`; the face panel a faint green `#eef6e4` (night `#e4eedb`). Yu stays recognisably Yu and orange, unlike the grey Offline body.
  - *Face* (face layer, like every mood): half-closed droopy eyes (an `ink` lid line over a small lower half-circle, the outer ends lower than the inner), a small wavy `ink` mouth, two pale green cheek ovals `#a8d58a` at 0.8 opacity where Proud has its blush.
  - *Extra* (mood extras, beside Yu at the upper right, where "z z" and "?" already float): a small thermometer, white tube with an `ink` outline and a red bulb `#e5484d`, tilted about 20°. It sits outside the body, so no hat, crown, scarf, flag, sunglasses, lantern or roof lights can hide it or be hidden by it, and it never covers the eyes or mouth.
  - Every outfit keeps its normal place; at night the screen keeps glowing (Classic: the headlights stay on); Yu is ill, not asleep. The paler colours apply to the TV casing.
- "Shown as proud" is remembered per browser (the latest haul id seen in local storage). The proud mood lasts until the person leaves the Board, so it doesn't repeat on every visit.
- The mood **label** is always visible text next to Yu. Yu's drawing has `aria-hidden="true"`.
- Mood is recalculated whenever the page's data refreshes. A change of mood plays its entry animation once (at most 1 s).

### 6.3 Speech

- Yu speaks in **one or two short bubbles**, filled from fixed templates with real data only. Yu never states a cause, count or prediction that the underlying data does not contain.
- **Chattiness setting:** *Chatty* (default) adds a greeting in front of the first bubble ("Morning!", "Still up?", "Happy Midsummer!"). *Brief* shows only the facts. A holiday's greeting is named in its §6.4 row; on 13 Dec it is "Happy Lucia day!" (2026-12-11). An emoji in a greeting (for example 🕯️) is optional and decorative: it is hidden from assistive technology and the words carry the greeting.
- Each bubble may carry **at most two** reply buttons, and each button leads to a real page or opens an existing confirmation.
- The bubbles are plain text in a region labelled "Yu's summary". They are **not** a live region, because the underlying views already announce their own status changes (see the admin interface design) and announcing twice is noise.
- **Templates on the Board** (the first matching template per mood; `{}` marks data):
  - Ready (amended 2026-12-11, BR-016 AC6): "All quiet. Next haul at {clock}." when the next haul is today in the viewer's zone; otherwise "All quiet. Next haul tomorrow at {clock}." or "All quiet. Next haul on {date} at {clock}.", with the day and time format of the admin design's “Settings → Schedule and Its Time Zone”, in the viewer's zone. When the viewer's clock shows a different time from the schedule zone's at that instant (their UTC offsets then differ; an equivalent zone such as Europe/Berlin for Europe/Oslo needs no label), the zone is named before the full stop: "All quiet. Next haul tomorrow at 00:00, America/New_York time." With scheduling off: "All quiet. Scheduling is off." With `schedule_status.state = no_upcoming_time` *(2026-12-11)*: "All quiet, but scheduled hauls are stopped: your schedule has no time in the coming year." [Fix the schedule] (to `/settings#schedule`, focus to its warning block). With `expression_invalid` (a legacy saved value that doesn't parse): "All quiet, but scheduled hauls are stopped: your saved schedule isn't one I understand." [Fix the schedule]. When the next time is not known on the page (not reported, or the read failed): "All quiet." *Superseded wording:* "If no schedule: "All quiet. No haul is scheduled."" and "*Current release:* always "All quiet.", because the next haul time cannot be derived correctly in the browser". BR-016 AC6 now requires the server to report the next scheduled start; it is implemented in ARS-025 `schedule_status`.
    - **Delivery uncertainty (2026-12-12):** When the latest finished production haul needed to decide Proud is still being identified or could not be read and Ready would otherwise be selected, omit "All quiet". Keep any independently known schedule sentence or warning and its action; if there is none, show no Ready bubble, including no greeting alone. Higher-priority moods and their messages do not change. Proud uses the haul's accepted count, not the separately loaded postcard list; once the haul is known, the usual mood and speech apply.
  - Proud: "I delivered {n} video(s) in haul {id}." plus a second bubble from the next rule if it applies.
  - Hauling: "Haul {id} is on the road: {phase label}." The phase label comes from the existing phase labels. If unknown: "Haul {id} is on the road."
  - Out of fuel: "I've used up today's YouTube quota. {deferred_count} video(s) are in the holding bay. I'll take them after {reset_time}."
  - Needs you (account), when the authorization state is `reconnect_required`: "YouTube isn't accepting my access. Can you reconnect me?" [Reconnect] goes to Settings → YouTube account.
  - Needs you (account), when the account is not configured or not connected: "I'm not connected to YouTube yet. Can you connect me?" [Connect] goes to Settings → YouTube account.
  - Needs you (schedule) *(2026-12-11)*, when `schedule_status.state` is `zone_unavailable` and scheduling is on: "I can't start scheduled hauls: this server can't load their time zone, {zone}." [Fix the schedule] goes to Settings → Schedule (`/settings#schedule`) and focus moves to its warning block. Order among Needs you reasons: account first (it blocks every haul), then schedule, then errors; only the first reason's bubble leads, as today.
  - Needs you (errors): "{error_count} thing(s) went wrong and are waiting in Errors." [Open errors]
  - Stuck: "Haul {id} stopped and I can't safely pick it up again." [Open haul {id}]
  - Offline: "I can't reach the depot right now." [Try again] (the existing retry action)
  - Ill: "Haul {id} failed while {where}." (below) and [Open haul {id}].
  - Second bubble (any calm mood): "Route {nn} · {name} hasn't added anything in {days} days." Only if route statistics give a last-match date older than 14 days. Otherwise no second bubble.

- **Ill bubbles** (2026-12-11). Ill speaks only from the haul's saved record: status, the last recorded phase, the run-level reason fields and how it ended (`runEnding`). It never names a cause the record doesn't hold, never says the problem is fixed or will recur, and never promises a retry. Chatty adds no greeting in front of an Ill bubble ("Still up?" before a failure reads wrong); Brief and Chatty say the same.
  - **Where it failed** (the first bubble's ending). Preferred source: the `operation` (else the `phase`) of the haul's admitted `diag:v1` reason, which records where the failure happened: "Haul {id} failed while {where}.", for example "Haul 109 failed while discovering new videos." {where} uses the plain words of the admin design's “Run Detail — Why a Haul Failed” table. With no usable reason field, the saved `current_phase` gives "Haul {id} failed. The last recorded step was {phase}." (it says *last recorded*, as Run Detail does, because it shows where the haul last reported progress, not proof of the failing step). With neither: "Haul {id} failed. I don't know which step it was on."
  - **Haul detail**, first bubble: as above. Second bubble, from the reason fields, using the same four cases as the admin design's “Run Detail — Why a Haul Failed”:
    - a specific cause (an admitted reason whose code is not `unknown_error`): that code's reason sentence, for example "YouTube's API quota was used up." [Read why] (an in-page link to the "Haul failed" region; focus moves to its heading);
    - an unidentified cause (an admitted reason with `code=unknown_error`): "I couldn't tell what went wrong." [Read why];
    - a withheld reason (`failure_reason_unavailable` and no `interrupt_reason`): "A reason was recorded, but it can't be shown safely here." [Read why];
    - no reason recorded: "No reason was recorded for this failure."
    - When the depot's error count is above 0, Yu's mood is Needs you and its lead bubble already offers [Open errors] (§7); Ill adds no second Errors button.
  - **Ended by the person** (replaces both bubbles): discarded — "You discarded haul {id}, so it's saved as failed and won't be resumed. Its unfinished videos went to the holding bay."; marked as ended — "You marked haul {id} as ended, so it's saved as failed. It was an older haul that nothing was executing." No [Read why].
  - **Journey of a failed haul:** the video's own sentence stays the page bubble ("{title} {outcome phrase}."). On desktop a first bubble leads: "This video is from haul {id}, which failed." [Open haul {id}]. On phones only the video's sentence shows (the page's own bubble wins, §7), and the label "Yu · ill" says the rest.
  - **Board:** the haul-detail first bubble ("Haul {id} failed while {where}.") with [Open haul {id}]; no second bubble.
  - **Hauls list:** the existing sentence "{n} hauls so far. The latest one failed." gains [Open haul {id}].
  - **Simulations:** the same sentences with "test drive {id}", "replay {id}" or "backtest {id}" for "haul {id}"; nothing is said about deliveries.

### 6.4 Outfits (calendar)

Holidays override the season they fall in. All ranges include both end dates and use the device's local date.

| Outfit | Dates | Outfit layer | Scene extras (set pieces at every motion level, in the scenery slot, §7; falling particles in Cozy and Lively only, §8) |
|---|---|---|---|
| New Year | 29 Dec – 2 Jan | Party hat | Confetti (Lively only) |
| Deep winter | 3 Jan – end of Feb | Knitted beanie | Snow on the ground, northern-lights band at night |
| Spring | 1 Mar – 31 May | Flower on the roof | Melting snow in March, otherwise grass |
| Easter | Palm Sunday – Easter Monday (computed Western Easter) | Yellow scarf, chick on the roof | — |
| 17. mai | 17 May | Small Norwegian flag and ribbon | Bunting |
| Summer | 1 Jun – 31 Aug | Sunglasses (pushed up on the roof, so the eyes stay visible) | Light nights |
| Midsummer's Eve | 23 Jun | Flower crown | Bonfire at dusk and night |
| Autumn | 1 Sep – 30 Nov | Knitted scarf | Falling leaves |
| Halloween | 25 – 31 Oct | **Witch hat** (owner's choice 2026-12-11, option A; see "Holiday outfits" below). The pumpkin lantern stands in the scenery slot (§7; moved there 2026-12-11 because, held beside Yu, it collided with the magnifier and binoculars) | Bats at night, beside the moon |
| Christmas | 1 – 28 Dec | Santa hat with swinging pompom, striped scarf | Snow, Christmas tree, string lights on Yu's roof at dusk and night, lights and a snow cap around the board, "🎄 {n} days to Christmas Eve" in the board header (1–23 Dec; on phones "🎄 {n} DAYS" in the header line, §9.1 “The phone fold (US-101)”) |
| Santa Yu | 24 – 25 Dec | Replaces the ordinary Christmas outfit with the Santa suit and one reindeer described below | Keeps the Christmas scene. The reindeer accompanies Yu on the stage, not on the postcard. |
| Lucia day | 13 Dec | **Replaces the Christmas outfit for the day** (owner's choice 2026-12-11, option L2; see "Holiday outfits" below): a candle crown instead of the Santa hat, a white gown band with a red sash and bow instead of the striped scarf | The Christmas scene with a **single candle** beside the tree in the scenery slot. **No string lights on Yu's roof** that day (the crown sits where they hang; the candles are the light). Chatty greeting: "Happy Lucia day!" |
| Winter solstice | 21 Dec | Keeps the Christmas outfit | A lantern in the scene. Chatty greeting: "Longest night of the year. From tomorrow the light comes back." |

The setting **Seasonal outfits** (on by default) turns off the outfit layer and the scene extras together.

**Santa Yu and one reindeer (owner-approved visual direction, 2026-12-12).** On 24 and 25 December inclusive, in the device's local date, the Santa Yu look replaces the ordinary Christmas hat and scarf on the Yu stage; on the rest of Christmas the existing outfit and holiday overrides remain. Turning Seasonal outfits off removes the suit, sack and reindeer as well as the Christmas extras, without changing the mood, sky or status. [Approved visual study](depot-board-redesign-mockups/santa-yu-exploration.html): the owner said “Yeah, its ok. Its a little fat, but i guess that is to be expected around christmas :D”. The roundness is accepted, not a request to slim the animal.

- Yu wears the familiar Santa hat and a red coat with white trim and a dark belt with a gold buckle. Leave the entire mood face visible. The TV cart remains the default; Classic remains available. The approved round, cute reindeer has a soft oversized head, cream muzzle and inner ears, small branched antlers, warm tan spotted body, short legs and a friendly eye and smile. It stands on Yu's right, facing away from Yu; exactly one animal wears a red harness or collar with a small yellow bell, and carries the tied gift sack on its flank.
- When the **selected mood** is Hauling, the animal has a lively forward-pulling pose, with a raised foreleg and taut reins running back to Yu. For every other mood it waits beside Yu with relaxed reins. Preserve §6.2's priority: Offline, Needs you and Stuck override Hauling; Out of fuel has closed eyes and “z”, Ill its own face and thermometer. Neither the animal nor its pose is a new status cue; the existing visible mood label and bubble remain authoritative. No bell sound is added.
- Still, Pause and the device's reduced-motion setting show a stationary pose appropriate to the selected mood, with no animal, rein, bell or sack motion. Cozy and Lively may animate the animal only within the existing motion controls and stage bounds; no motion obscures status or delays an action.
- **Postcards are unchanged:** the new suit, animal and sack do not appear on Yu cover art. On these dates postcard Yu keeps its ordinary Christmas hat and scarf and the existing seasonal stamp. The front card follows the same motion rules as other dates (§9.1, amended 2026-12-14). This is an exception to “Seasons” in §9.1, not a new postcard treatment.
- **Owner decision B — full scene on phones (2026-12-12).** After reviewing [the paired options](depot-board-redesign-mockups/santa-phone-tradeoffs.html) at `efb34ee8ea8e2f3fa2e9048219b43bd2b9c4c20a`, the owner chose B: on 24–25 December while Seasonal outfits is enabled, keep the complete Santa Yu and reindeer scene on phones and let the stage grow when necessary, even if the first postcard moves below the fold. This explicitly supersedes the earlier no-added-height direction for this active scene only. Ordinary dates, other outfits and Seasonal outfits off retain §9.1's existing fold rule. Do not use the spike's 16.89 px as a height cap or promise.
- **Visual approval of the pictured Board (2026-12-12).** The owner reviewed the 360 px TV-cart reference capture of actual-component candidate `0b92b6c64b981c9949d1bf6c5185942fd791e526` and said “That is cute :) accepted”. This approves the Santa B expression and placement **in that picture**, building on decision B; it is not approval of a release or evidence of prop clearance, stationary behavior, accessibility, date boundaries or ordinary-date/outfits-off fold. The captured image is `docs/ephemeral-reports/designer/santa-stage-validation-0b92b6c/360-tv-cart-reference-candidate.png`, SHA-256 `84ea8506db87967c3a4e85100a5130669e0681c5485f8a27001cfa8fa4a11066` (local ephemeral evidence; may expire). Its Board used substituted API data, date and preferences. The separate functional review remains necessary.
- **Stage arrangement for the active scene:** Keep Yu at the usual phone scale (about 72 px for its 140-unit box) and show the whole approved round reindeer to its right, facing away, with sack, bell and connecting reins. Reserve actual visible space for the full animal, props and mood extras, including their outlines and motion extents; drawing it behind the bubble is not space. Keep the stage label, bubble and actions in their normal reading order and preserve their full text and usable targets. When the ordinary side-by-side stage cannot accommodate those elements without overlap or narrowing the bubble into an extra line, put the label and bubble above a separate ground-level illustration row within the same stage. The row holds Yu, the reindeer and the Christmas scenery, with clear space between them; the label, bubble, action and sky controls remain unobscured. When side-by-side fits without those costs it may remain side-by-side. Grow the stage only by the space the selected arrangement and actual content need; retain normal document scrolling so every Board item and postcard can be reached. No fixed added height, forced cropping, hidden item or altered text size. Apply this arrangement for both looks and all moods, including Still, Pause and reduced motion; no motion is required to perceive status.
- The stage must preserve Yu's existing right-hand magnifier/binoculars and upper-right mood extras as well as left-hand and shelf props. Position the animal and reins around those actual shapes, not a fictitious empty box: reins join the harness to Yu, taut while pulling and slack while waiting. The example [visual study](depot-board-redesign-mockups/santa-yu-exploration.html) defines appearance, not a complete placement or implemented fit. Neither the animal, props, full hat, face, controls nor scenery may be clipped or hidden. If a given actual combination cannot satisfy these conditions with the stacked arrangement, return the specific conflict for design resolution rather than silently omitting content or altering the accepted character.
- **What the spike actually measured.** A seeded Board harness used copied Overview, YuStage, Board, postcards and styles with a minimal header, plus a static parked TV-cart SVG substitute; it is not the assembled product. At 360 × 740, its named-zone, two-line reference fixture gave the baseline, 108 px pair and 97.7 px tucked pair the same **17.86 px** clearance between the first postcard title line and the bottom bar. For the actual reconnect wording (three lines), all three gave **0.97 px**; the longer substituted stress wording gave **0.97 / −15.92 / 0.97 px** respectively, with the 108 px pair adding one 16.89 px line. The stress result supports the tucked placement as avoiding that observed added wrap; it does not prove no regression for all content. The 0.97 px reconnect measurement is below the 4 px threshold and **not a pass**; its three-line bubble is outside §9.1's two-line reference fixture. It is not evidence of a Santa-specific regression: baseline is the same in this harness. The reconnect result and simplified header require a real-product follow-up, not a weakening of the reference or a claim of a verified product defect. The 17.86 px reference clears the 4 px minimum in this harness, not the historical expected 25 px margin; do not claim the historic estimate was met. Source: spike session `ses_d95eaa646ffe19NzTmzghK7rHZ`, `/tmp/opencode/yu-fit-fGFNAB/evidence/{baseline,pair,tuck,long-baseline,long-pair,long-tuck,stress-baseline,stress-pair,stress-tuck}.{json,png}` (temporary evidence, may expire).
- **Further fit assessment (2026-12-12; historical evidence, not a height cap).** The later prototype uses actual stage and Board components with substituted backend, clock and preferences, but not the assembled application. At 375 × 740 its Santa stage is 16.89 px taller than baseline for both looks because reconnect text gains a line; the tested 320, 340, 360, 390 and 400 px examples have equal baseline and Santa heights. Reducing the tree slot or tuning individual breakpoints is therefore not a general solution. At 360 px the **second** postcard-title line is obscured in both baseline and Santa; this is not a demonstrated Santa regression, and §9.1's ordinary reference concerns the **first** title line. Source: `/tmp/opencode/santa-real-Qo4npk/santa-prototype.patch` and `/tmp/opencode/santa-real-Qo4npk/evidence/RESULTS.md`, `post-{baseline,variant}-{tv-cart,classic}-{320,340,360,375,390,400}.{json,png}`; these temporary files may expire.
- **Artwork and real geometry remain open.** The earlier frozen matrix at `/tmp/opencode/santa-review-9k6j1N/evidence/` showed a sack crossing the magnifier handle, a clipped hat tip and obscured TV-cart details. Those are observations of the earlier prototype, not proven current defects or proven fixes. The current patch still has independent Santa coat/hat and reindeer layers; verify the current rendered artwork against the approved study and the actual body and prop geometry rather than assuming either result. Draw the full hat and trim without cutting its silhouette; retain the orange casing, face, TV controls and cart identity, and let required props and mood extras remain distinguishable. The current Santa artwork is not a reason to waive any of those conditions.
- **Stable verification matrix:** compare baseline and Santa at 320–400 px at observed wrap thresholds and immediately on both sides, including 340, 360, 375 and 390 px, plus desktop; use both TV cart and Classic. Record actual bubble content width, line count, action bounds, stage height and title-line-to-bar clearance for the named-zone reference fixture and actual reconnect copy; inspect a long stress sentence separately. Verify both looks with no prop, magnifier, binoculars, clipboard, wrench, cart shelf toolbox and parcels, Classic ground toolbox; cover hauling, ready, offline, needs-you, stuck, ill, out-of-fuel and proud with their real faces and extras, day/night, Still, Pause and reduced motion. Inspect actual colored shapes and outlines—not only rectangles—for the full reindeer, sack, reins, props, mood extras, hat, TV controls, text, controls and scenery; check focus, reachable scrolling and screen-reader status separately. Check the ≥ 4 px first-line threshold for ordinary dates and Seasonal outfits off; record rather than fail the active Santa scene solely for first-line fold displacement. No screenshot, static stub or bounding box alone is a pass.
- **Verification before a finished implementation claim:** use the real stage and its actual drawing geometry, both looks, at 360 px and at the accepted phone-fold widths (§9.1), with ordinary and longest representative bubbles. Compare stage height and Board fold to the same content without the two-day decoration. Exercise the right-hand magnifier and binoculars, left-hand clipboard and wrench, Classic ground toolbox, cart shelf toolbox and parcels, and the “z”, “?”, thermometer, sweat drop and Proud sparkles. Check both hauling and waiting, day and night, Still, reduced motion and Pause; inspect that no outline, reins, sack, face, label, bubble or scenery overlaps another meaningful item or clips. Independently verify keyboard/screen-reader status remains the existing text, with the decorative animal excluded from the accessibility tree (WCAG 2.2 SC 1.1.1), and that no decorative motion runs under Still or reduced motion. These are checks to perform, not observed passes.

**Holiday outfits** (2026-12-11; drawing coordinates are in Yu's 140 × 110 viewBox; the [illustrative mock-up](depot-board-redesign-mockups/yu-lucia-and-halloween.html) holds the prototype SVG, and this text wins where they differ). Both stay inside Yu's box (§7): nothing below the roof line except the bumper band, nothing in the upper-right mood-extras area (x ≥ 108, y ≤ 36), nothing over the eyes or mouth (the face window x 38–102, y 40–68 stays clear), and nothing beyond the body's sides where the props are held.

- **Lucia day crown and gown** (13 Dec):
  - *Crown:* a wreath of lingonberry leaves on the roof (a green `#2f6b3a` arc from x 33 to 105 at y about 26–31 (built 2026-12-11: its 5 px round ends then reach x 30.5–107.5, outside the mood-extras area x ≥ 108; an arc to x 108 would have entered it), short leaf strokes `#3f8a4d`, three red berries `#c1121f`) with **five candles** standing in it at x 44, 57, 70, 83 and 96: white `#fffdf5` with a `#d9cfae` edge, 5 × 15, a short wick, and a teardrop flame (`#ffb703`, inner `#fff3b0`) with a soft halo (`#ffd166` at 25 % opacity). The rightmost flame ends by x 100.
  - *Gown and sash:* on the bumper, where the Christmas scarf sits, a white `#fffdf5` band, a red `#c1121f` sash crossing it, dropping slightly from left to right, and a red bow at about x 97–111, y 73–83. Its two tails hang to the right of the right wheel (never over it) and are the outfit's one **soft part**: they swing in Lively.
  - *Motion:* the flames flicker on the existing flame cycle (`yu-flicker`, 1.4 s, a gentle height change, never a flash) in Cozy and Lively, and stand steady under Still, reduced motion and Pause. The halo doesn't pulse.
  - *Scenery slot:* the Christmas tree and, to its right, one candle on a small holder (about 10 × 26 px on desktop, 60 % on phones), its flame flickering like the crown's. Tree and candle together fit the slot, with the slot's usual gap between set pieces (30 + 4 + 10 = 44 px; phones 18 + 1.6 + 6 = 25.6 px).
- **Halloween witch hat** (25–31 Oct):
  - A wide brim (an ellipse centred at x 68, y 31, about 66 × 9) and a cone from x 52–84 rising to a tip at about (60, 6), filled `#2d1b47`, with an orange `#f28c1a` band, a gold `#ffd166` buckle and a small gold star on the cone.
  - The tip bends to the left, away from the mood extras, ending in a small gold bead at about (46, 8): the outfit's one **soft part**, swinging in Lively.
  - *Visible on every sky (revised 2026-12-11 after the PR #29 review):* the rim is a light `#d9c8ff` line (1.8 units) over a dark `ink` edge (5.8 units, drawn first), on brim, cone and the bent tip, on every sky. Rim against the hat fill is 10:1; the better of rim and edge against the sky is at least 3.33:1 anywhere on the dusk gradient and at least 5:1 on every other sky, measured as for "z z" below. About 1 CSS px of the dark edge shows on phones. The day/dusk rim colours below are withdrawn. *Earlier wording:* the dark fill carries the shape by day (about 10:1 against the morning and day skies, 4.7:1 against the light night); at dusk and night a light rim `#b69cff` (1.5 px) outlines brim and cone (about 7:1 against the night sky, 3:1 in the dusk band) and the bent tip. By day the rim is `#8b5cf6`.
  - The pumpkin stays in the scenery slot; nothing is held.
- Both work with every mood face, including Ill's paler body (the outfit covers neither the face nor the thermometer), with every page prop on its fixed side, with "z z", "?" and the thermometer, and in both themes (the stage's sky doesn't change with the theme).

**Mood extras and bats on every sky** (2026-12-11; defect found in the costume renders: Out of fuel's "z z" was drawn in `ink` and the Halloween bats in `#1b1a17`, both about 1:1 against the night sky, so they disappeared at night).
- **Revised 2026-12-11 after the PR #29 review** (the per-sky colours measured 1.15–4.67:1 where the glyphs actually sit on the dusk gradient, which runs from violet to pale orange across the stage). "z z" (Out of fuel) and "?" (Stuck) are now **one treatment on every sky**: a light fill `#fff3e0` with an `ink` `#2b1a05` outline painted **under** the fill (SVG `paint-order: stroke`, round joins), 4 drawing units wide, so about 1 CSS px of outline shows outside each glyph on phones (Yu drawn 72 px wide) and about 1.7 px on desktop. The fill is 15.3:1 against its outline, and the glyph's silhouette is at least 3.96:1 against every point of the dusk gradient (the better of fill and outline), and at least 5:1 on every other sky. The sky-dependent colour rule is withdrawn; a Settings sky preview needs nothing special.
- The Halloween bats (dark night only) are `#cbbfe6`, about 9–11:1 against the night sky.
- Ill's thermometer already has its own white tube and `ink` outline and reads on every sky; unchanged.
- **Test at the real position.** The contrast test samples the sky gradient at every CSS px row a glyph or rim actually covers on the stage: Yu bottom-aligned with the stage padding, at the minimum stage heights (140 px desktop, 96 px phones) and at a taller stage (a three-line bubble), for each sky. For each row it checks (a) fill against outline ≥ 4.5:1 and (b) the better of fill-against-sky and outline-against-sky ≥ 3:1 (SC 1.4.11 for the glyph's silhouette). Measuring against gradient stops alone is not enough: the stops are not where the glyphs are.

### 6.5 Sky (time of day)

The scene behind Yu has four skies: **morning, day, dusk, night**. The sky is chosen from the device's local time against a fixed monthly light table for southern Norway (about 60° N). No location is requested.

| Month | Morning from | Day from | Dusk from | Night from |
|---|---|---|---|---|
| Jan | 08:15 | 10:00 | 14:30 | 16:30 |
| Feb | 07:00 | 09:00 | 16:00 | 18:00 |
| Mar | 05:45 | 07:30 | 17:15 | 19:15 |
| Apr | 05:30 | 07:30 | 19:15 | 21:15 |
| May | 04:00 | 06:00 | 20:30 | 22:30 |
| Jun | 03:00 | 05:00 | 21:45 | 23:45 † |
| Jul | 03:30 | 05:30 | 21:30 | 23:30 † |
| Aug | 04:45 | 06:45 | 20:00 | 22:00 |
| Sep | 06:00 | 08:00 | 18:30 | 20:30 |
| Oct | 07:00 | 09:00 | 17:00 | 19:00 |
| Nov | 07:00 | 09:30 | 15:00 | 17:00 |
| Dec | 08:15 | 10:15 | 14:15 | 16:00 |

† In June and July "night" uses the **light-night** sky (pale blue twilight, no stars), because nights in southern Norway are not dark then.

- **At night Yu's screen glows and Yu is not asleep** (2026-12-11): a soft light-blue halo `#9fd8ff` at 35 % around the screen bezel, drawn under the casing's edge, never over the face or text. Classic: the headlights are on. Only the Out-of-fuel mood closes Yu's eyes.
- The setting **Time-of-day sky** (on by default) is the only control: when it's off, the day sky is always used.
- The sky is re-evaluated every minute and on page focus. A change crossfades over 2 s (Cozy and Lively only, §8).

## 7. The Yu stage on every page

Every main page has a **Yu stage** directly under the page heading. **The page `h1` comes first**, in both visual and DOM order, so a screen reader meets the page's name before Yu (decision by General, 2026-12-09). The `h1` is a sibling of the stage, not inside it, and is the focus target on navigation, as today. On desktop the stage is a band about 140 px high: the scene, Yu at about 120 px wide, the mood label, and one or two bubbles. On a phone (< 1024 px) Yu is drawn about 72 px wide and the stage shows one bubble; ordinarily the stage is about 96 px high (compact label and bubble text), growing only when the bubble wraps to a third line. The active Santa scene on December 24–25 is the additional, explicitly bounded stage-growth exception in §6.4.

- **The bubble matches the mood on every page.** A page with its own mood (the Board, a haul that is executing, Settings with an account problem) speaks for it. On any other page the depot state decides the mood; when that mood is not calm, Yu's first bubble is the mood's §6.3 Board sentence with its action (for example "2 things went wrong and are waiting in Errors." [Open errors]), followed by the page bubble. The Errors page states the count itself, so it adds no lead bubble.
- **Phones: the page's own bubble wins** (decision by General, 2026-12-10). A phone shows one bubble, so when a page has its own bubble the mood's lead bubble is not shown there. Instead, for needs you, stuck and offline the visible mood label becomes a link to where the mood is resolved: Errors, the haul ("Open haul {id}"), Settings → YouTube account ([Connect] / [Reconnect]), Settings → Schedule ([Fix the schedule], 2026-12-11), or, for offline, a button that runs the page's retry. Its accessible name adds the action, for example "Yu · needs you (Open errors)". Desktop is unchanged: a plain label and the lead bubble first. This includes a page that explains its own mood: on Settings with an account problem the account bubble is the lead, so on phones the page's own bubble wins (during a wardrobe preview that is "Preview only. Nothing is saved." with [Back to today]) and the account problem is reached through the mood-label link "Yu · needs you (Connect|Reconnect)" (decision by General, 2026-12-10).
- **A haul's own pages describe that haul** (decisions by General, 2026-12-10). On haul detail and on a Journey (which belongs to one haul), Yu's mood and bubbles are about that haul and, on a Journey, that video: another haul on the road elsewhere does not make Yu "hauling" there and adds no "Haul {id} is on the road." bubble (it stays visible on the Board and in the navigation). Needs you, stuck and offline still apply on every page, including these. Out of fuel also still applies: it is real state about the system, not about another haul. *(2026-12-11)* When that haul's status is `failed`, Yu is **Ill** there (§6.2), above Out of fuel; its bubbles are §6.3's Ill bubbles. Ill appears nowhere else except the Board and the Hauls list (§6.2).
- **Settings → YouTube account:** [Connect] and [Reconnect] open `/settings#youtube-account`; once Settings has loaded, focus moves to the "Account" section.
- **Offline on every page.** When the page's main data request fails, Yu is Offline and says only "I can't reach the depot right now." with the page's existing retry action as [Try again].

| Page | Prop | Bubble (templates use real data only) |
|---|---|---|
| Board | none (the board itself is the scene's foreground) | §6.3 |
| Routes list | Clipboard | "You have {n} routes. I try them top to bottom; a last-stop route ends the trip." |
| Delivery sheet | Clipboard and pencil | New route: "Tell me what to look for and where to take it." Existing route: "This route has added {match_count} video(s) so far." |
| Hauls list | A stack of parcels in the back (TV cart: five parcels piled on the shelf, the hands free) | "{n} hauls so far. The latest one {status phrase}." |
| Haul detail | Parcels (TV cart: on the shelf); while this haul is executing, the Hauling mood overrides. Another haul on the road elsewhere is not shown here | "Haul {id}: {picked up} picked up, {delivered} delivered." While running: the live phase sentence. When the haul failed: the Ill bubbles (§6.3), instead of the counts, which the count strip shows. |
| Journey | Yu shown small, rolling along the road to the final stop on page entry (TV cart: casters turning; Classic: driving), then parked | "{title} {outcome phrase}." For example "…was turned away: no route matched." (only when every recorded route decision is a condition non-match; otherwise "…was turned away: no route took it.", and a Not evaluated video with recorded decisions "…was not finished in this haul."; see the admin design, “Run Detail — Simplified Video Outcomes List”, 2026-12-11) The "came closest" sentence only when exactly one route had two or more conditions and failed exactly one of them (all its others passed); a route with a single failed condition does not count. "It came closest on {route}: {condition} was not met.", where {condition} uses plain field, operator and value labels ("duration longer than 10 min"), never raw names such as `duration_seconds gt 600`. |
| Videos | Magnifying glass | "Search by title, video ID or YouTube link." |
| Insights · Channels | Binoculars | "{Period}: I picked up {P} videos from {c} channels, delivered {D}, and you kept {K}." While kept is not measured: "{Period}: I picked up {P} videos from {c} channels and delivered {D}. I don't know yet which ones you kept." with [Choose keeper playlists] when no keeper playlist is chosen. With no channels: "Nothing picked up yet." *(2026-12-11: replaces "Your most useful channel over 90 days is …", which ranked channels, used a false 90-day period and the retired retained count; BR-044 AC1 and AC5.)* |
| Insights · Channel {name} | Binoculars | "{name}, {period}: {P} picked up, {D} delivered, {K} kept." While kept is not measured: "…{D} delivered. I don't know yet which you kept." |
| Insights · Trends | Binoculars | No page bubble. |
| Insights · Quota | Binoculars | *(2026-12-11, owner approval)* About the current quota day, from §9.7: "Plenty of quota left: {left} units until {reset}. The {time} haul usually needs about {typical}.", "Quota is getting low: …", "I'm nearly out of quota: …", or "{left} units of today's quota left until {reset}." without an estimate or schedule. When Left is 0 the Out of fuel sentence is the bubble. |
| Errors | Mood from §6.2 | "Needs you" or "all clear" sentence from the counts |
| Settings | **A wrench and an open toolbox** (Yu in its workshop; on the TV cart the toolbox stands on the shelf at 62 % and the wrench stays in the left hand; owner decision 2026-12-11). **The mirror only while a wardrobe preview is active** ("Preview outfit" or "Preview sky" not on "Today's"); [Back to today] or leaving Settings brings the toolbox back. While Settings is offline, the toolbox. Drawing below the table. **Settings has exactly one Yu: this stage** (decision by General, 2026-12-10). The "Yu & looks" **wardrobe** controls, "Preview outfit" and "Preview sky", dress this stage in any outfit and sky (§9.5). | "This is how I look today." While a preview is chosen: "Preview only. Nothing is saved." [Back to today]. |
| Not found (404) | Unfolded map, confused face (the Stuck face) | "I can't find that address." [Back to the board] |
| Agreement ("Before you start" / "The privacy policy has changed"; 2026-12-11) | Clipboard. The mood is always Ready: no depot data is read before agreement, so no lead bubble | "Hi, I'm Yu. Before I haul anything for you, here's how I handle your data." / "Something changed in how I handle your data. Please have a look." |
| Terms of use, Privacy policy | **No Yu stage** (2026-12-11; the documents stay calm reading pages; owner taste, admin design OQ-6) | — |
| Loading | Hauling animation at small size | No bubble. The text "Loading {page}…" stays as today. |

**The workshop props** (2026-12-11; Settings, see the table; [mock-up](depot-board-redesign-mockups/yu-workshop.html)). Drawing units in Yu's 140 × 110 viewBox, all inside Yu's box on the **left-hand side** (x 0–25), never over the eyes or mouth, never in the scenery slot or the talk column:
- **Wrench**, held upright beside the body at about x 3–26.5, y 40–80 (outline included): a straight handle from (9.5, 72) to (18, 52), an open-jaw head around (19, 48) opening to the upper right, and a ring at the bottom (8.7, 74). Light steel `#d7dde6` over an `ink` outline (the same outlined treatment as "z z", so it reads on every sky). Its head stays below Proud's left sparkle (which reaches down to y 40) and clear of every hat brim. *(Corrected 2026-12-11 during implementation: the mock-up's wrench, 3 units higher, overlapped the sparkle's tip by about 1.3 units; the earlier "y ≤ 31" for the sparkle was wrong.)*
- **Open toolbox**, standing on the ground left of the front wheel at about x 0.5–24, y 78–102: a red `#c1121f` box with a darker band `#8f0d18`, a light latch, `ink` edges, and an open lid `#7f1d1d` tilted back behind it, with a screwdriver's yellow handle and pliers showing.
- **Layer order:** the prop is drawn **after** the mood extras, so Hauling's speed lines (x 2–18, y 88–100) pass behind the toolbox; on Settings they are hidden by it. Hauling still shows in the bounce, the spinning wheels and the label.
- **Motion:** none in Cozy. In Lively one extra idle flourish joins **Ready's** set on Settings (§8): **a wrench turn**, the wrench rotating to −15° about its ring and back over 0.8 s (its head moves up and left, staying inside Yu's box). Static under Still, reduced motion and Pause.
- **History** (`/history`, reached from Settings → Change history) used the mirror by inheritance; it now shows the **clipboard** (records), designer's decision.
- Fits every mood (including Ill's paler body and thermometer, "z z", "?", Proud's sparkles, Needs-you's sweat drop), every outfit (Christmas hat and scarf, Lucia crown and sash, the witch hat, all seasonal ones), every sky, desktop and phones, as rendered in the mock-up's fit sheet.

**Where everything stands on the stage** (2026-12-11, owner report "There seems to be something covering the Christmas tree": the tree was drawn at the stage's left edge, behind Yu, where the Settings mirror and every left-hand prop sit; in Still it wasn't drawn at all). Four zones that never overlap, at every width. The active Santa scene adds a distinct, non-overlapping animal-and-reins area and may stack the talk and ground areas on phones (§6.4); it does not replace the scenery slot or prop zones:

| Zone | Where | What goes there |
|---|---|---|
| **Yu's box** | Yu's own 140 × 110 drawing (about 120 px wide on desktop, 72 px on phones) at the stage's bottom left | Yu, the outfit, the page prop and the mood extras. Inside it, fixed sides: the **left hand** holds clipboard, clipboard and pencil, parcels, mirror, map, and the wrench with its toolbox (drawing x 0–24; on Classic the toolbox stands on the ground; on the TV cart it stands on the shelf slot, x 40–100, y 78–93, which only parcels and the toolbox use); the **right hand** holds magnifier and binoculars (x 117–140, y 39–64); **mood extras float above the right hand** ("z z", "?", Ill's thermometer: x 110–130, y 0–34) and Proud's sparkles above both hands. One page prop per page, so the two hands never compete. No scene element is ever drawn inside Yu's box. |
| **Scenery slot** | Bottom-right corner of the stage, standing on the ground line: desktop 48 × 56 px, 16 px from the right edge; phones 28 × 34 px (the same drawings at 60 %), 8 px from the right edge | The season's ground **set pieces**: the Christmas tree, the solstice lantern (left of the tree, both fit: 30 + 4 + 14 px; on phones 18 + 2 + 8 px), the Midsummer bonfire, the Halloween pumpkin lantern, and any set piece added later. At most two per day, together no wider than the slot. While a set piece is shown, the talk column (label and bubbles) keeps a right margin of 64 px on desktop and 36 px on phones, so a bubble never covers it, however long it wraps. |
| **Sky corner** | Top right: the Pause animation toggle in the corner, the moon or sun to its left (§7 below) | Nothing else. Halloween **bats** fly just left of the moon (desktop; on phones the moon, sun and bats move above Yu's box, see "Sky corner against the label and bubbles" below) (their right edge 8 px left of the moon's left edge), never across it. Clear of the scenery slot by at least 10 px at every width (desktop: the moon ends about 45 px from the top, the slot starts about 64 px down; phones: about 39 and 49 px). |
| **Sky and ground textures** | The whole stage, behind everything | Falling snow, leaves, petals and confetti, the aurora band, May 17 bunting, stars and Lively's clouds. They are drawn behind Yu, the label, the bubbles, Pause and the scenery slot, never in front, so they never hide anything; they may pass behind the label or a bubble, which are opaque panels. |

- **Sky corner against the label and bubbles** (2026-12-11, part 2, non-urgent; from the PR #28 review: on phones the bats sat behind the mood label, the moon partly behind the first bubble, and the 36 px margin made phone stages taller). It is independent of the Lucia and Halloween outfits.
  - *Phones (< 1024 px):* the moon or sun (20 px) and the Halloween bats move **above Yu's box**, into the strip between the stage's top edge and the top of Yu's drawing: the moon at 52 px from the stage's left edge and 6 px from the top, the bats (28 × 11 px) at 12 px from the left and 10 px from the top. At the minimum 96 px stage the drawing starts about 31 px down, so they keep at least 5 px clear of Yu's box (outfits included, because hats and crowns are inside the drawing); a taller stage only adds space. The top-right corner then holds only Pause, the talk column has nothing behind it but textures, and the label and bubbles can never cover the moon or the bats.
  - *Desktop (≥ 1024 px):* the sky corner stays at the top right. The talk column (label row and bubbles) keeps a right margin of **152 px** at all times, which clears Pause, the moon, the bats beside it and the scenery slot, so a long bubble never reaches under any of them. This replaces the 64 px slot margin on desktop.
  - *The slot margin on phones* applies **only to the bubbles**, not to the label row (the slot is at the bottom; the label row is at the top), and only while a set piece is shown: 36 px. The label row keeps only Pause's 36 px. This reduces the extra wrapping that made phone stages taller.
  - *With the workshop props (checked 2026-12-11):* the wrench and toolbox are inside Yu's box, so they change no margin or stage height. On phones the wrench's head is about 20 px below the top of Yu's box and the moon (6–26 px from the stage top) and bats (10–21 px) stay above the box's top (about 31 px at the minimum 96 px stage), so the strip above Yu still holds them. Part 2 was unimplemented in v1.9.0.
  - *Check:* at 360 and 320 px on a Halloween night with the longest label ("Yu · can't reach the depot") and a three-line bubble, the moon and bats are fully visible above Yu; at 1280 px with a 300-character bubble, nothing in the sky corner or the slot is covered.
- **Set pieces appear at every motion level.** Still shows them in their resting state (tree bulbs lit but not twinkling, flames steady); only falling particles and other moving extras need Cozy or Lively. Seasonal outfits off removes them, as before.
- **Checks** (implementer, automated where possible): for every page prop (including no prop) × every mood × every outfit and set-piece day (including 21 Dec) × every sky × widths 1280, 1024, 768, 360 and 320 px, the bounding boxes of the scenery slot's set pieces don't intersect Yu's box, the talk column, the moon or sun, or Pause; no two items inside Yu's box intersect; and with Still the tree is visible on a December day. A screenshot of the Settings stage on 21 Dec at night, desktop and 360 px, shows the wrench and toolbox, the tree and the lantern fully (the mirror only during a wardrobe preview).

Props are a decoration layer. The Yu stage on every page also offers a small **Pause animation** toggle (§8) in its top-right corner, except when there is nothing to pause: the Motion setting is Still or the system asks for reduced motion. The moon and sun sit to its left, and the mood label and bubbles keep clear of it, so it never covers Yu, the label, a bubble or the moon/sun.

## 8. Motion

*Redefined 2026-12-11* (owner report "There is no change in Yu when choosing motion Cozy and Lively": Lively only added particles above the Board and one-time confetti there, so on every other page it looked exactly like Cozy). Lively now differs from Cozy on every page with a Yu stage, every day, in every mood, whether seasonal outfits are on or off. Cozy is unchanged and stays the default.

| Level | Yu | Outfit | Scene | Board | Sky crossfade, journey drive-in |
|---|---|---|---|---|---|
| **Still** | Static pose for the mood | Static | Set pieces shown at rest (§7); no particles, clouds or shooting stars | No number flip, no particles | Off |
| **Cozy** (default) | Idle and mood animations | The Santa-hat pompom swings gently (±8°) | Set pieces with twinkling bulbs and flickering flames; the season's particles inside the stage, at most about 8 (5 on phones) | Numbers flip once per changed value | On |
| **Lively** | Cozy's animations plus **idle flourishes** (below) | Soft parts move more: the pompom swings ±16°, the May 17 flag and the scarf ends flutter, the spring flower and the Easter chick bob | Two to three times Cozy's particles across the whole stage (about 16 on desktop, 8 on phones), in two sizes and two speeds; an **ambient** layer for days and settings that have no particles (below) | Cozy's flip, plus particles across the top of the board and confetti once when new deliveries are first shown (as before) | On |

**Idle flourishes (Lively only).** A short movement every 8–14 s, at a random point in that window so it doesn't feel mechanical, chosen from the mood's own set:
- Ready: a small hop (at most 6 px, 0.5 s) with one turn of the casters (Classic: wheels), or a look around (the eyes glance left, then right, 1 s). On Settings also a wrench turn (§7 workshop props).
- Proud: a double hop in place of every third hop, and its sparkles twinkle twice as often (still at least 1.2 s a cycle).
- Hauling: a small bump on the road every 3–5 s and longer speed lines.
- Out of fuel, Ill, Needs you, Stuck and Offline: **no flourish.** A worried, ill or asleep Yu doesn't hop; their mood animation stays as in Cozy, so the mood reads the same. The outfit, scene and ambient layer still make Lively visible.

**Ambient layer (Lively only), so every day has something:**

| Day or setting | Ambient extra |
|---|---|
| A season with falling particles (Christmas, New Year, deep winter, autumn) | Their particles, as in the table |
| Spring and Easter | Pink petals drifting down |
| 17 May | Confetti in the flag's red, white and blue, drifting slowly (not the New Year burst) |
| Summer and Midsummer, morning and day | Dandelion seeds floating up |
| Summer and Midsummer, dusk and light night | Fireflies fading in and out (each fade at least 1.5 s) |
| Halloween | Falling leaves; at night the bats flap |
| Seasonal outfits off, morning, day or dusk | Two small clouds drifting slowly across the sky (one crossing takes about 60 s) |
| Seasonal outfits off, dark night | A shooting star at most once every 20 s (one streak, 0.6 s) |

With Time-of-day sky off, the sky is always day, so the day rows apply.

- **Ill** (2026-12-11): a slow sway of the body, about ±1.5° over a 4 s cycle, with the slow breathing; the eyes don't blink and the thermometer doesn't move. Under Still or reduced motion: the static droopy pose, upright. The entry animation is the usual once-only mood change (at most 1 s). Nothing in it flashes.

**Limits that hold at every level:**

- Nothing that moves is ever in front of text or controls (§7 zones).
- Movement is small and in place: hops at most 6 px, no zoom, no parallax, no camera movement (vestibular safety, WCAG 2.3.3 practice). Only `transform` and `opacity` animate; at most about 24 moving elements per stage.
- A flourish never plays while the Yu stage has keyboard focus inside it or while a mood change's entry animation is running.
- `prefers-reduced-motion: reduce` forces **Still**, whatever the setting says.
- **Pause animation** on the Yu stage switches to Still for the current browser session. It is not shown while the Motion setting is Still or reduced motion is on, because nothing moves then. **It is a small icon-only toggle** (decision by General, 2026-12-10), the same on every page and at every width: ⏸ while animating, ▶ while paused. Its accessible name is always "Pause animation" and `aria-pressed` reports the paused state, so a screen reader hears "Pause animation, pressed" when paused; the icon is hidden from assistive technology. A visible tooltip with the same text appears on hover and on keyboard focus (not only a `title`), beside the toggle in the stage's top row so it never covers a bubble. While it can show, Escape pressed anywhere hides it, including when it was shown by hover with focus elsewhere, until the pointer and focus have left the toggle (WCAG 1.4.13). The target is 28 × 28 CSS px (≥ 24 × 24, WCAG 2.5.8) with a visible focus ring. It uses fixed colours, a dark fill with a white icon and a white ring, so the icon reaches ≥ 3:1 on its fill and the fill or the ring reaches ≥ 3:1 against every sky (morning, day, dusk, night, light night) in both themes (WCAG 1.4.11). (This satisfies WCAG 2.2 SC 2.2.2 Pause, Stop, Hide for animation longer than 5 s.) Pausing stops every Lively addition too: pending flourishes don't fire, particles, clouds, fireflies and shooting stars stop (or are removed), and a flourish in progress returns to the resting pose at once.
- Nothing flashes more than 3 times per second. The twinkle and bulb cycles are ≥ 1.2 s (WCAG 2.3.1).
- Motion never carries information on its own. Every animated state has a text equivalent (the mood label, the bubble, the phase text).

## 9. Views

The behavior of each view is unchanged from the admin interface design. Only layout and presentation are defined here.

### 9.1 Board (`/`)

The regions, in reading order:

1. The page heading **"Board"** (`h1`).
2. Yu stage.
3. **Departures board** (dark panel, monospace numbers). Header: "Departures · Haul {id} · {start}–{end}". **"Latest haul" on the Board always means the latest finished production haul** (scheduled or manual): the header, per-route counts, Turned away / No entry, Just delivered, the proud mood and Yu's delivery sentence all use it. `GET /api/overview` `last_run` is the newest haul of any type, so when it is not a finished production haul the Board reads `GET /api/runs` to find one. With no production haul the board reads "No production hauls yet." (or "No hauls yet." when there are no hauls at all).
   - **Next haul** (2026-12-11, BR-016 AC6 and AC7; released in `v1.12.0` (PR #35): `NextHaulLine` in `web/src/views/Overview.tsx`). One line directly under the header, inside the board panel: "Next haul {day} at {clock}", for example "Next haul today at 12:00", in the viewer's zone, with the day and time format of the admin design's “Settings → Schedule and Its Time Zone”. When the viewer's clock shows a different time from the schedule zone's at that instant (the browser's UTC offset then differs from the offset in `next_run_at`) it adds the zone: "Next haul tomorrow at 00:00 · America/New_York time". With scheduling off: "Scheduling is off." *(2026-12-11)* When the schedule zone can't be loaded (`schedule_status.state = zone_unavailable`): "▲ Scheduled hauls stopped: the time zone can't be loaded" (Yu is then Needs you, §6.2). When the schedule has no time within a year (`no_upcoming_time`): "▲ Scheduled hauls stopped: no time in the coming year". When the saved expression doesn't parse (`expression_invalid`): "▲ Scheduled hauls stopped: the saved schedule isn't valid". Any other `state` value than `on` or `off` that this page doesn't know: "▲ Scheduled hauls stopped: reason unknown" (ARS-025 §2 and §8; admin design). Both use the board's warning colour with the "▲" and the words, never colour alone, and keep the same place and link. When the next time is not known because the read failed, or because an older server reports no `state` and no `next_run_at`: no line. An unknown `state` is never "no line" (AC7.8). *(Corrected 2026-12-11; earlier this sentence included "or an unknown state".)* The line is a link to Settings → Schedule (`/settings#schedule`), like every board row links to its page; its name is its text. It shows whether or not there is a production haul yet, and while a haul is on the road (it is then the next scheduled start after that haul's). It never promises a start: the Holding bay row and Yu already say when quota is used up. When the shown time passes, the Board reads again about a minute later, so a past time is never shown as the next haul for longer than that. The time is a `time` element with the instant in `datetime`. On phones it follows “The phone fold (US-101)” below: at 480 px and narrower, the zone is named by its place, "· New York time".
     *Superseded (kept for history):* "Next haul (not shown in the current release). … It is left out because it cannot be derived correctly in the browser: the server matches cron fields against its own process time zone, which no API exposes, and an `@every` schedule counts from the scheduler's in-memory last firing … Showing it needs a server-provided next firing time (a future capability, owner: architect)." BR-016 AC6 and AC7 now require the server to report the next scheduled start in a stored zone.
   - Rows 01…n: enabled routes in evaluation order, showing number, name, a "LAST STOP" tag if final, the count delivered in the latest haul, and a status. The statuses are "● ON TIME" when the route delivered in that haul, "○ QUIET" when it delivered 0 but last matched fewer than 14 days ago, "▲ NOTHING IN {d} DAYS" when its last match is 14 or more days ago (as in §1 and SC-101; "NOTHING IN 30+ DAYS" when it has no match in the 30-day window and is more than 14 days old), and "PARKED" for disabled routes, which are listed last and dimmed. Yu's second bubble (§6.3) keeps its stricter "older than 14 days" rule, so at exactly 14 days the board warns and Yu stays quiet, as SC-101 shows.
   - **Section loading (2026-12-12):** While the route list or delivered videos are being read, their respective sections say "Loading routes…" or "Loading delivered videos…" rather than reporting a failure. Once routes are available, an enabled route's status says "Loading route status…" while its haul or delivery count is pending, and "Route status unavailable" if that read fails. QUIET requires a known zero count. Persistent status regions report loading and failure without moving focus. Each section becomes available as its own required reads finish; an unrelated slow read does not hold it back. A completed empty read remains distinct from a failed read. The overview and queue rows remain usable while these sections load. Refreshes retain available route and account data until their replacement reads finish, including across haul changes; deliveries from another haul are never shown under the current haul.
   - Separator, then the queue rows: **Holding bay (deferred)** {deferred_count} with "◷ AFTER {quota reset time}" when quota is 0, otherwise "◷ NEXT HAUL". **Errors** {error_count} with "● CLEAR" or "▲ NEEDS YOU". **Turned away / No entry** {rejected} / {excluded} from the latest haul.
   - **Turned away / No entry navigation (2026-12-12):** the row opens the haul's Turned away (`rejected`) filter when rejected is positive, or when both counts are zero; when only excluded is positive it opens No entry (`excluded`). When both are positive, desktop also shows a distinct **No entry →** link to the excluded filter. Otherwise there is no secondary link. The row link's accessible name includes both counts and its explicit destination. On the phone the secondary link is hidden; the person can choose the other filter on the haul. The selected destination stays the same even if counts change before the haul loads; an empty filter remains usable for recovery.
   - Every row is a link to its page: the route's sheet, the Holding bay tab, the Errors tab, or the latest haul filtered by outcome.
   - Implemented as a semantic table: caption "Departures for haul {id}", column headers, and status text in the cell, never colour alone.
4. **Just delivered: the postcard stack.** Directly under the board. Defined in "Just delivered — the postcard stack" below. Empty state: "Nothing delivered in haul {id}."
5. **Haul Now** (primary button) and **Test drive (dry run)** (secondary). Same confirmations, refusals and disabled rules as today's Run Now and Dry Run, with the §4 substitutions. Then the latest haul's status line (any type), then **Quota today**.
   - *A haul that ended but hasn't let go* (`503 production_ending_stalled`; 2026-12-12): the admin design's copy with the §4 substitutions: "Haul Now did nothing. The last haul has ended, but it was still finishing up after 30 seconds. Nothing was started or resumed. Try again in a minute. If this keeps happening, restart YuHaul; its log shows what got stuck." For the per-action wording, follow the `503 production_ending_stalled` rows of the admin design: [Run Now — Resume After a Time Limit](yuhaul-admin-ui-design.md#run-now--resume-after-a-time-limit), [Discarding a Run That Cannot Be Resumed](yuhaul-admin-ui-design.md#run-now--discarding-a-run-that-cannot-be-resumed), [Mark a Legacy Run as Ended](yuhaul-admin-ui-design.md#mark-a-legacy-run-as-ended) and [Re-queue Stranded Videos](yuhaul-admin-ui-design.md#re-queue-stranded-videos-and-the-paged-deferred-tab). Yu's mood doesn't change, and nothing retries automatically.
6. The **active-haul region** (phase, stop control, stale status) replaces Just delivered, in the same place directly under the board, while a haul is executing. It shows the phase list: picking up → no-entry check → duplicate check → routes → playlists. Completed phases show ✓, the current phase a pulsing dot (static under Still), and later phases ○. A phase is marked completed only when the reported current phase is later in that fixed order. It keeps today's "Status checked at {time}" line and stale-status alert. There is no progress bar and no percentage.

##### The phone fold (US-101)

**What must be above the bottom bar** at 360 × 740, without scrolling:
- the mood label;
- every board route row and queue row;
- the Next haul line;
- the "Just delivered" heading with its source label;
- "Postcard 1 of {n}";
- the **first line of the top card's title**.

The first item in Just delivered is identified by its title. The card's picture is decoration (`aria-hidden`) and may continue below the bar.

**It holds whatever else is on screen**, in both looks (TV cart and Classic), at every motion level, and with the Next haul line naming a zone, **except for the active Santa scene on December 24–25** (§6.4; owner choice B, 2026-12-12). Only while that scene is active may its stage grow as needed and the first postcard title move below the bar; scrolling still reaches it. With Seasonal outfits off, on all other dates and for other decorations, the existing fold rule is unchanged.

**Reference state for the check:**
- three route rows, one of them "▲ NOTHING IN 111 DAYS" and one a last stop with a 15-character name;
- a parked row;
- all three queue rows;
- Yu with a two-line bubble and a button (Needs you);
- 100 deliveries, with a first title that wraps to two lines.

Each extra route row costs one line, and the fold moves by that much; a board with more routes is expected to scroll.

**Row targets and reflow at every width.** Each route and queue link itself must accept a tap over at least 24 × 24 CSS px, including on desktop. Check the hit area at its top and bottom. Empty cell padding does not count. Fail the deliveries request while routes remain available. At 320, 332, 360 and 481 px, keep the route tappable and let “Unknown” and “Route status unavailable” wrap inside their cells. At enlarged text sizes the route can occupy a line above its count and status. Allow the haul timestamp and long labels to wrap. Keep each line legible and clear of neighbouring cells. An offline warning keeps its 16 × 16 px icon while the message wraps.

**Layout at 480 px and narrower.** The measurements below use normal text size. At 200% text size, keep all information and allow more height (§11 item 10).
1. **One line per board row** (§11 item 10), **28 px high** including 5 px above and below the text. The link includes that vertical padding. A focused row shows the §10.2 `focus-on-dark` ring **inside** the row, on its edge, so focus changes neither the layout nor the fold. Compact status words:
   - "● ON TIME", "○ QUIET", "▲ {d} DAYS" and "▲ 30+ DAYS", whose words "NOTHING IN" are visually hidden but read;
   - "PARKED";
   - the last-stop tag reads "LAST" (accessible text "last stop");
   - At 480 px and narrower the Board link reads **Holding bay**. Keep **Holding bay (deferred)** as its accessible name at every width and as the visible label above 480 px. Leave the count and localised reset time intact. Preserve wrapping when enlarged text needs more space.
   - the queue rows keep "◷ NEXT HAUL", "◷ AFTER {time}", "● CLEAR" and "▲ NEEDS YOU". Turned away / No entry hides its secondary "No entry →" link when present; the row link names its destination and both counts.

   **Holding bay check (2026-12-25).** With quota exhausted, check both looks at 320, 360, 375, 390 and 480 px with 12- and 24-hour clocks. Expect 28 px of content plus the 2 px separator, no overlap or horizontal scroll, and a link named "Holding bay (deferred)" opening the deferred tab. Above 480 px the suffix is visible. The table stays compact through 640 px so restoring the full wording at 481 px does not also expand every row. At 481 and 640 px check that the full name, count and reset time still share one line. At 641 px check the wider table, its visible headings and its link targets. Repeat the 360 × 740 fold check separately with the reference state above.

   A route name longer than the space left wraps (it is never cut off). The reference names fit on one line.
2. **The board header** drops its visible "Departures · " prefix; the visually hidden caption still names the board.
3. **The Next haul line names a zone by its place:** the IANA zone's last part, with underscores read as spaces. "· New York time" stands for "· America/New_York time" and "· Oslo time" for "· Europe/Oslo time". The time element's accessible text says the same. `Etc/…` zones keep their short name ("· UTC time").
   - With a 12-hour clock and a named zone, the line wraps to two lines at 360 px ("Next haul today at 09:00 AM · New York time"), about 18 px. The fold budget below includes that line; the clock keeps the viewer's locale format.
4. **The Christmas countdown** moves into the header line, right-aligned, as "🎄 {n} DAYS". Its accessible text is "{n} days to Christmas Eve", and the tree is hidden. If the header line can't hold it at that width, the countdown isn't shown on the Board. The haul's numbers always win.
5. **Seasonal board decoration adds no height:**
   - the string lights sit on the board panel's top border;
   - the snow cap overlaps its top edge;
   - neither is drawn as its own row or margin.
6. **Spacing:**
   - 8 px between the board panel and the Just delivered panel;
   - 10 px top padding in the Just delivered panel;
   - no extra gap between the heading and the source label's line.
7. **The source label** "from YouTube · art by YuHaul ⓘ" keeps its own line under the heading: it doesn't fit beside "Just delivered" at 360 px. It is never shortened or hidden to save space.
   - **"Postcard {i} of {n}" shares that line,** at its left, with the label at its right. It leaves the text column beside the card, so the title starts level with the top of the card.
   - **On that line the counter is short:** "{i} / {n}", muted, at 12.5 px with tabular figures and **no thousands separator**, 8 px before the label. Its accessible text stays "Postcard {i} of {n}": the visible short form is hidden from assistive technology, and a visually hidden full form is read.
   - The label keeps its text and size.
   - **Width at 360 px** (panel content 304 px):
     - **Worst case, "1000 / 1000"** (the Board shows at most 1,000 deliveries): about 68 + 8 + 217 = 293 px.
     - **Typical, "1 / 100":** about 40 + 8 + 217 = 265 px.
   - **If the line still can't hold both** (larger text settings), the label wraps under the counter. It is never shortened.
   - Reading order: the heading, then the counter, then the label, then the card and title. The label still comes before the YouTube data, and the counter is YuHaul's own text.
   - With one delivery there is no counter, and the line holds only the label.
8. **Below 400 px** the card's picture is 128 × 72 (“Just delivered — the postcard stack”, Board context).

**Fold budget at 360 × 740** (from the measurement of rules 1–8 before the two changes above; reference state):

| Case | First title line before the changes | Rule 1, 32–34 px rows → 28 px (7 rows) | Rule 7, counter on the label line | Expected after |
|---|---|---|---|---|
| No zone | 6 px below the bar | ≥ 28 px | 21 px (the measured gap between the counter and the first title line) | ≥ 43 px above |
| Named zone (12-hour clock, line wraps) | 24 px below the bar | ≥ 28 px | 21 px | ≥ 25 px above |

The last column estimates the available space. The acceptance threshold is 4 px. Chromium measured 37.0 px without a zone and 19.9 px with a named zone in the December 28 check, across both looks and both dates. Keep local clock formatting and the existing margins.

**Check:**
- **Pass condition:** in the reference state, at 360 × 740, the bottom of the first title line is at least 4 px above the bottom bar's top edge, except while the full Santa scene is active on December 24–25 (§6.4). For that exception, record the displacement and verify the full scene, content and controls remain visible or reachable by scrolling; do not assert a fixed displacement.
- **Runs:**
  - on 14 Apr and on 20 Dec, with the Christmas board;
  - in both looks;
  - with the Next haul line with and without a zone.
- **Record:** the measurements go in the PR.

#### Just delivered — the postcard stack

**Implementation:** `web/src/views/JustDelivered.tsx` (the stack), `web/src/yu/cover/` (themes, seed, parts library, `CoverArt`) and the Journey header in `DecisionDetailView.tsx`.

**Status and scope (accepted design, 2026-12-11).** The owner asked for a "Just delivered" that doesn't clutter the Board with 100 videos and does "interesting things with thumbnails … maybe a hero, just in miniature". From eight rendered directions the owner chose the postcard stack: "Postcard wins, because of how it saves space, and leaves it to the user to actually go through them if the user wants." **Pictures (owner decision 2026-12-11): no YouTube thumbnails; Yu cover art instead**, generated in the browser for each delivered video (“Yu cover art” below). [Mock-up of the stack](depot-board-redesign-mockups/just-delivered-postcards.html) (0, 1, 6 and 100 deliveries; desktop and 360 px; drawn with placeholder pictures) and [cover-art sheet](depot-board-redesign-mockups/yu-tv-cart-and-cover-art.html).

**Walkthrough.** Haul 112 delivered 100 videos. Under the departures board, Mats sees one postcard: Yu's cover art for "Angrybaby - WALK INTO MY MEMORIES" (for example Yu grinning beside a mixer in front of a speaker wall: the drum & bass theme, which wins because its route "Drum & Bass" scores 2 and the channel "Chill Nation" adds only 1 lo-fi point) on a cream card with a red postmark "ROUTE 03 · 11 DEC" and, in December, a little tree stamp; three more cards peek out, fanned behind it. Beside it: "Postcard 1 of 100", the title (a link to its Journey), "Chill Nation · 4:12", "→ route 03 · Drum & Bass", **‹ Previous** and **Next ›**, the next three titles, and **All 100 in haul 112 ›**. He presses Next: the top card slides aside and "Congo Inti - Jah is a DJ" is on top; a screen reader hears "Postcard 2 of 100: Congo Inti - Jah is a DJ". Nothing else on the Board moved.

##### Which haul, which cards, in which order

- **Haul:** the latest finished production haul, as everywhere on the Board (§9.1). Simulations (test drive, replay, backtest) are never shown here.
- **Cards:** the haul's videos with outcome Delivered, read with `GET /api/runs/{id}/videos?outcome=accepted`, in the order that list returns them (the haul's own order). The first row is the top card. The list carries no publication or delivery time, so the design does not call the top card "newest" or "latest"; it is "Postcard 1". If a later contract adds a delivery time, the order may change to newest first without changing anything else here.
- **Reading:** the stack pages through the delivered list the Board already reads for its per-route counts (up to 10 pages of 100). Flipping reads nothing. A haul with more than 1,000 deliveries shows the Board's existing "could not be read" message instead of the stack.

##### The top postcard

- **Picture:** the video's **Yu cover art** (below) in a 16:9 slot on a cream `#fffaf2` card with a 6 px border, tilted −2°. Desktop 288 × 162 px card (276 × 150 picture); phones 160 × 90. The duration sits on the card's paper margin under the picture, not over it, so the art never looks like a frame of the video.
- **Fallback:** if a part can't be drawn, the picture is the parcel 📦 on the `board-cell` colour in the same slot. Nothing else changes.
- **Postmark:** a red ring, top right, overlapping the card edge: "ROUTE {nn}" and the haul's finish date ("11 DEC"), in the device's locale. {nn} is the route's number on today's departures board for the first route whose addition succeeded (ARS-008 list facts, `action_counts.succeeded ≥ 1`); if that route no longer exists, its short ID. A video that continues an earlier haul's decision shows "HAUL {N}". A delivery with no succeeded addition in this haul shows "DELIVERED". The postmark is decorative (hidden from assistive technology); the text beside the card carries the same facts.
- **Seasonal stamp** (only while Seasonal outfits is on): a small perforated stamp on the card's **paper margin under the picture, at the left** (the duration is at the right), with the season's motif (Christmas tree, Lucia candle, New Year star, winter snowflake, spring flower, Easter chick, 17 May flag, Midsummer flower, summer sun, autumn leaf, Halloween pumpkin), decorative. It never covers the cover art.
- **Cards behind:** up to three, the next cards in order, fanned at +6°, −5° and +10°, showing their cover art. They are decorative: hidden from assistive technology, not focusable, and clicking or tapping one does nothing. Fewer cards, fewer behind: 2 deliveries show one behind, 1 shows none.

##### Yu cover art (owner decision 2026-12-11)

The owner: "posing in different outfits maybe related to title, tags … poses, facial expressions, clothes and a somewhat related background … if not dynamic, enough variety not to be repetitive." Each delivered video gets a small illustration of **Yu as the poster boy**: a pose, an expression, a theme prop and headwear, and a background, chosen from the video's words and seeded by its video ID. It is **YuHaul's own art**, made in the browser from a fixed parts library: no network request, no AI, no quota, no YouTube image. A card depends only on its inputs (below) and the parts library: the same inputs give the same card on every device and reload, and in the stack and the Journey header alike. Similar videos still look different. A card changes only when an input changes (the title or channel name is no longer held or has changed, a delivering route is renamed) or the library changes.

**Inputs** (all already on the list response): the title and channel name from `current_local_metadata` (an unavailable one counts as empty), the names of the routes whose addition succeeded (ARS-008 list facts), and the `video_id` (the seed). Nothing else is read.

**Theme rules.**
- *Normalising:* Unicode NFKD, combining marks removed, lower case (locale-independent, so "İ" or "ß" don't change by browser language), "&" read as "and", every other character that is not a letter or digit read as a space. Keywords match whole words or whole word sequences ("drum and bass" matches "Liquid Drum & Bass"; "rap" doesn't match "trap").
- *Matching:* keywords are matched longest first and never overlap: each word of a field counts towards at most one keyword. "Chill Nation" matches "chill nation" only, not "chill" as well; likewise "Nu Disco" matches only "nu disco", "Vital EDM" only "vital edm", and "K-Pop" only "k pop".
- *Scoring:* each theme scores 3 points per distinct keyword found in the title, 2 in a route name and 1 in the channel name. The highest score wins. **Ties** between themes are broken by the seed (deterministic). **No match** (score 0): the **neutral** theme.
- *Themes and keywords* (the starting library; adding a word or theme is a library change, not a design change):

| Theme | Keywords (word or phrase) |
|---|---|
| Jazz & soul | jazz, swing, bebop, soul, blues, sax, saxophone, trumpet, bossa nova, smooth |
| Lo-fi & chill | lofi, lo fi, chill, chillhop, study, relax, relaxing, rain, rainy, cozy, sleep, calm, chill nation |
| House & disco | house, disco, party, dance, club, funk, groove, dj, nu disco |
| Ambient & space | ambient, space, stars, cosmic, drone, meditation, dream, ethereal, atmospheric, nebula |
| Drum & bass | drum and bass, drum n bass, dnb, d and b, jungle, liquid, neurofunk, breakbeat, 174 bpm, liquicity |
| Live & stage | live, concert, tour, festival, unplugged, on stage |
| Rock & metal | rock, metal, punk, grunge, guitar, riff, emo, hardcore |
| Hip-hop & rap | rap, hip hop, hiphop, trap, boom bap, freestyle, drill |
| Classical & piano | classical, piano, orchestra, symphony, sonata, concerto, nocturne, violin, cello, chopin, mozart, bach, beethoven |
| Folk & acoustic | folk, acoustic, country, bluegrass, campfire, banjo, singer songwriter |
| Electronic & synth | electronic, synth, synthwave, techno, trance, edm, electro, retrowave, dubstep, vital edm |
| Pop | pop, hit, k pop, kpop, single |
| Games & chiptune | game, gaming, chiptune, 8 bit, 8bit, ost, soundtrack, pixel |
| Neutral | (no keywords) |

- Channel names in the table (Chill Nation, Liquicity, Vital EDM) are examples of channel words; the owner can't edit the list in the interface (no requirement asks for it).

**Parts library** (targets; the implementation may add parts but not go below):

| Part | Per theme | Notes |
|---|---|---|
| Pose (framing) | 8, shared | centred, leaning left, leaning right, mid-hop with a shadow, close-up, low angle, off-centre left, off-centre right. Yu's box is placed by the pose; nothing is cropped through the face |
| Expression | 6 existing choices plus the After Hours expression below | Keep happy, grin, wink, cool (shades on the screen), surprised, singing, bliss, starry eyes, determined and cheeky in the shared set. **Never the mood faces** (worried, ill, asleep, offline, stuck): the art must not look like system state |
| Theme item (hand or shelf) | 4 | e.g. jazz: saxophone, trumpet, microphone, vinyl; lo-fi: mug, notebook, cat, plant; house: disco ball, glow sticks, vinyl, mirror ball; drum & bass: speaker stack, subwoofer, headphones, mixer; neutral: parcel, music note, star, plant |
| Headwear and matching costume details | 3 existing choices plus the After Hours outfit | e.g. fedora, beret, headphones; cap, beanie, sunglasses; crown of stars. Replaced by the season's outfit when one applies (below) |
| Background | 3 existing choices plus the After Hours setting | e.g. jazz: smoky bar, night street, brick stage; lo-fi: rainy window, desk lamp, rooftop at dusk; house: disco floor, light beams, club ceiling; ambient: star field, moon, aurora; drum & bass: speaker wall, laser grid, warehouse; live: stage lights, crowd silhouettes, festival tent; neutral: the depot, a parcel shelf, a plain sky |
| Palette | 4 | colour variants of the background and props within the theme's mood |

- Items and headwear may be shared between themes where they fit. Each background is marked night-themed or not (for Halloween's bats).
- **No doubled objects.** Each item, headwear and expression names the objects it shows (headphones, shades, microphone, and so on). If the drawn headwear shows an object the item or the expression already shows, the headwear moves to the next one in the theme's list, wrapping, until nothing is shared. Examples:
  - Headphones in Yu's hand never come with headphones on its head.
  - The cool face (shades on the screen) never comes with sunglasses as headwear.

  A season's outfit replaces the headwear as usual.

The original library allowed up to 6,912 combinations per theme before exclusions. After Hours expands the choices independently rather than replacing a whole genre with one fixed scene. Motion never counts as a different cover.

**Seeded selection.** `seed = FNV-1a 32-bit hash of the video ID`. A small deterministic generator (for example mulberry32) seeded with it draws, in this fixed order: the tie-break among top themes, pose, expression, theme item, headwear (then the no-doubled-objects rule), background, palette.

- The same video ID gives the same card on every device and reload.
- **Nothing depends on neighbouring cards**, so the Journey header shows the same illustration at rest. Changing motion never redraws a different combination.
- Changing the library changes the cards. That is acceptable, because the art is decoration, and it is noted in the release notes.

**Seasons.** While Seasonal outfits is on and a season applies (§6.4), Yu on the card wears **the season's outfit instead of the theme headwear** (Santa hat and scarf, Lucia crown and gown, witch hat, …); the theme item and background stay, and the background gains **one** seasonal accent at most (snow for Christmas and deep winter, confetti for New Year, bats for Halloween at night-themed backgrounds, bunting for 17 May, petals for spring and Easter, leaves for autumn; snow for Lucia day, like Christmas; nothing for summer and Midsummer). The card's seasonal stamp (above) stays.

##### Yu After Hours — animated cover art

**Owner decision, 2026-12-14.** Extend the approved four-scene [After Hours art study](depot-board-redesign-mockups/yu-after-hours.html) to all 14 themes and both looks. This replaces the original static-only rule for the **front Board postcard only**. The expanded study shows one example per theme. Its made-up tracks, gallery, enlargement and separate controls are for comparison, not new Board features.

**Walkthrough.** Mats flips from a neon highway to a cabin in the rain. The speaker stops as soon as he turns the card. The mug starts steaming only once the cabin is in front. He pauses Yu to read a long title, then chooses another delivery. The new illustration is still, the watch link follows that delivery, and the title opens Journey with the same still cover. Resuming never advances the stack. See [US-102](../user-stories/us-102-control-yus-liveliness.md) and [SC-103](../scenarios/sc-103-reduced-motion-and-screen-reader.md).

**Composition.** Use the study's bold orange silhouette, white face, dark features, one large prop opposite Yu and two or three broad planes of scenery. Give each costume a distinct outline and one coordinating detail below the face. Keep the cart shelf and wheels or the van's headlights and tyres visible. Judge the face first on the 160 px card, then at 288 px: no hat, prop or animation crosses the eyes or paper margin. Preserve the existing framing, palette choices, attribution, postmark, stamp and duration. No new controls or enlarged art in the stack.

| Theme | Added outfit and expression | Added setting and Cozy detail | Lively gesture and example prop |
|---|---|---|---|
| Electronic & synth | Neon cap and lapels, smug mirrored visor | Sunset highway, visor glint | Bounce; speaker cone pulses |
| Lo-fi & chill | Knitted hood and scarf, bashful smile | Rainy forest cabin, falling rain | Slow sway; cocoa steams |
| Ambient & space | Bubble helmet and suit panel, wide-eyed wonder | Ringed planet, twinkling stars | Float; parcel turns gently |
| Jazz & soul | Feathered fedora and bow tie, heart eyes | Moonlit rooftop, distant glints | Sway; vinyl spins |
| House & disco | Swept quiff and rhinestone collar, open laugh | Mirrored ballroom, soft reflections | Side step; mirror ball turns |
| Drum & bass | Raised racing goggles and racing stripe, focused smirk | Metro tunnel, track lights breathe | Short nod; subwoofer pulses |
| Live & stage | Plumed band cap and braid, belting a high note | Striped big top, warm beam shifts | Bounce; microphone tilts |
| Rock & metal | Pink mohawk and studs, crooked grin | Sunset canyon, glint over the ridge | Headbang; electric guitar rocks |
| Hip-hop & rap | Sideways cap and chain, playful side-eye | Sunset roof deck, windows glow | Lean; boombox cones move |
| Classical & piano | Powdered curls and cravat, serene smile | Gilded opera box, highlights soften | Conduct; baton marks time |
| Folk & acoustic | Ribboned straw hat and neckerchief, raised brow | Lakeside jetty, fireflies drift | Sway; note rises by the banjo |
| Pop | Peppermint bow and beads, blown kiss | Candy rings, small sparkles | Hop; peppermint turns |
| Games & chiptune | Blocky headset and square studs, diamond eyes | Stepped night platforms, star glints | Hop; coin bobs |
| Neutral | Mail cap and collar, curious glance | Sorting yard, cloud drifts | Tilt; paper plane floats |

Treat the mirrored visor as eyewear in the expression, not a second pair on the cap. Apply the object check to the whole costume. The seasonal outfit replaces the whole theme costume, not the face, prop or scenery. Keep the existing single seasonal accent static. Add Electronic's speaker, the parcel, candy, coin and paper plane to their respective item choices where missing, so each example prop in the table can be drawn; the other items stay. Animate only objects actually drawn. An older background without a moving detail uses a blink or small glint instead; an older prop can stay still while Yu performs the theme gesture. Never invent a second prop to complete a motion.

**Motion is decorative.** Use the existing §8 preferences, including their defaults and session pause. One moving postcard gives each track character without the fanned cards competing with the title or the live stage. No playback, audio, automatic turns or claim of synchronisation to music.

- **Still, system reduced motion or Pause animation:** immediately show the resting illustration, even mid-gesture or mid-turn. No blink, drift, rotation or slide. A pending change goes directly to the selected card. Turning motion back on affects only the current front card and only if no other stop applies. No queued gestures.
- **Cozy:** an occasional blink where appropriate (roughly every 4–6 seconds) and a gentle environmental or prop detail. Keep Yu planted. Allow slow, small changes such as steam or rain, not a moving camera.
- **Lively:** add a gesture and a matching object movement. Use a short beat for energetic themes (roughly 1–2 seconds per cycle) and 3–6 seconds for a slow sway or float. Keep body tilt within about 5°, travel within 6 CSS px at desktop size and proportionally smaller on phones. Keep the cart base planted; move the van with its wheels. No flashes or full-frame pulses.
- **Previous, Next or Up next:** stop the outgoing illustration before the existing turn. Only the settled front illustration moves. A rapid change never leaves two running. Keep the existing focus, position announcement and link destinations; no announcement for motion. During quiet refreshes leave the current cover alone if its inputs are unchanged. Cards behind, Journey and the parcel fallback are always still. If motion is unavailable, the same illustration works at rest; if the illustration cannot be drawn, use the existing parcel fallback.

**Check at both sizes and in both looks.** Compare all 14 themes in Still, Cozy and Lively, including ordinary and seasonal outfits. With a keyboard, pause during a gesture, change cards, and resume: the same selected delivery remains and only its illustration restarts (WCAG 2.2 AA 2.1.1, 2.2.2). Enable reduced motion while running and verify zero running cover animations. Check no flashes (2.3.1), no new focus stops or spoken decoration (1.1.1), and no clipping or shift of titles or controls at 320 CSS px and 200% text size (1.4.10, 1.4.4).

**Accessibility and honesty.**
- The art is decorative: the SVG is `aria-hidden="true"` with no title; the adjacent title text carries the meaning (SC 1.1.1). The theme is a guess from words and is never stated as a fact.
- It never imitates a video frame or YouTube: no play button, no progress bar, no YouTube red or logo, no duration or text over the art, no photo-like images. Yu is always in the picture, so it reads as YuHaul's art.
- The titles and channel names next to the card are YouTube data. They are credited as described in “YouTube attribution in the stack” below.

**Performance.** The parts are SVG drawn from the JavaScript bundle: no request for the library or per card, and it works offline. The library's share of the bundle stays within about 60 KB gzipped. Selection runs in the browser, in well under a millisecond per card, only for the cards shown: the top card, the three behind it and each card flipped to.

**Checks.**
1. The same video ID gives the same parts across reloads and browsers.
2. Keyword cases:
   - "Liquid Drum & Bass | Azure Mirage" → drum & bass.
   - "Angrybaby - WALK INTO MY MEMORIES" on channel "Chill Nation", delivered by route "Drum & Bass" → drum & bass (route 2, channel 1).
   - "Late Night Jazz Mix" → jazz.
   - "Pop Hit 2026 (Live)" → pop (two pop words, 6 points, beat one live word, 3).
   - "Ambient Study Session" → a seeded tie between ambient and lo-fi, the same every time.
   - "Nu Disco Night" → house with 3 points, not 6.
   - "dindee - BIG BIG BIG" on channel "Dindee" → neutral.
   - Titles with "İ" or "ß" don't change theme with the browser language.
3. Over 1,000 generated IDs in one theme, no part is used more than twice its fair share.
4. No card shows a mood face.
5. When a part can't be drawn, the card shows the parcel.
6. No card shows the same object twice, for example headphones in the hand and on the head, or the cool face with sunglasses.
7. In a 100-card haul of one theme, every card's Journey header shows the same art as its postcard.

##### Beside the card (in reading order)

1. "Postcard {i} of {n}" (only when n > 1), muted. At 480 px and narrower it sits on the source label's line instead, at its left (§9.1 “The phone fold (US-101)”, rule 7).
2. The title, as the link to its Journey (the whole card is part of the same link: one tab stop). Titles wrap; nothing is truncated. Unavailable titles use the haul list's availability text plus `· Video ID {id}`.
3. Channel · duration (muted), from `current_local_metadata`, with the haul list's availability rules.
3a. **Watch on YouTube ↗** for the top card (below).
4. The route line: "→ route {nn} · {name}" for each route whose addition succeeded (after two, "+{n} more"), or "continues haul {N}'s decision", or "no playlist addition recorded in this haul", exactly as the haul list's Delivered reason ("Run Detail — Simplified Video Outcomes List" in the admin design).
5. **‹ Previous** and **Next ›** (only when n > 1).
6. Desktop only: **Up next**, the titles of the next three cards (they move as you flip).
   - **Activation:** each title is a native `button` that **brings its card to the top**, like pressing Next that many times. It never opens the Journey or YouTube; the top card's title is the way to its Journey, and Watch on YouTube is the way to YouTube.
   - **Accessible name:** "Show postcard {i}: {title}", with the item's own availability text when there is no title.
   - **After activation:** the stack shows card {i} and the list shows the three cards after it. Focus moves to the new top card's title link. The polite status says "Postcard {i} of {n}", without the title, because the focused link already reads it. In Cozy and Lively the cards slide as for Next; under Still and reduced motion the change is instant.
   - **Look:** the titles look like a short list, not like links (`ink` text, no underline, underlined on hover and focus, the §10.2 focus ring), under a muted "Up next" label. Each is at least 24 px high.
7. **All {n} in haul {id} ›** (only when n > 1), to the haul page filtered to Delivered.

##### States by count

| Deliveries | Shows |
|---|---|
| 0 | "Nothing delivered in haul {id}." No card. |
| 1 | One card, nothing behind; title, channel, route; no counter, buttons or "All" link. |
| 2–4 | The top card and n − 1 behind; counter, buttons, next titles, "All n" link. |
| 6 | The top card and three behind; "Postcard 1 of 6"; three next titles; "All 6 in haul 112 ›". |
| 100 | The same as 6, with "of 100" and "All 100 …". The section's height never depends on the count. |

##### Flipping

- **Next** shows the next card; **Previous** the one before. No wrap-around: on the first card Previous, and on the last card Next, are `aria-disabled="true"` (visible, dimmed, focusable) and do nothing.
- **Keyboard:** both are native buttons (Enter and Space). While focus is on either button, ← and → also flip (they don't scroll there). Focus stays on the pressed button. No other element takes arrow keys.
- **Announcement:** a polite live region (`role="status"`) says "Postcard {i} of {n}: {title}" after each flip, once. After an Up next title is chosen it says "Postcard {i} of {n}" (see item 6 under "Beside the card").
- **Motion:** only on a press, only in Cozy and Lively: the top card slides 24 px aside and fades (about 200 ms) while the next one settles from its fanned angle. Still, reduced motion and Pause: an instant swap. Cards never flip by themselves, never on hover, and nothing moves over the text column.
- The current card is page state; reloading or coming back to the Board starts at card 1.

##### Board context

- **Lively confetti** when new deliveries are first shown (§8): unchanged; it falls behind the cards and never over the text column.
- **Christmas** board lights and snow cap: as in §6.4. On phones they add no height, and the countdown moves into the header line (“The phone fold (US-101)”). The seasonal stamp is the only addition here.
- **Phone layout (< 1024 px):** the card on the left, with the counter, title, channel, Watch on YouTube and route beside it. Under them, **‹ Previous** and **Next ›** on one line. There is no next-titles list.
  - **400 px and wider:** a 160 × 90 picture, and **All {n} in haul {id} ›** on the buttons' line, at its right end.
  - **Below 400 px:** a 128 × 72 picture, with the fan of cards behind tightened so the stack takes at most 150 px of width. The text column takes the rest of the width: about 146 px at 360 px and about 106 px at 320 px, after the page and panel padding. That is enough at 320 px, the narrowest supported width, because titles break between words. The card and fan don't shrink further: a smaller picture would no longer read as Yu's art. **All {n} in haul {id} ›** goes on its own line under the buttons.
  - **Text and spacing:** titles wrap only between words. A single word longer than the column breaks inside the word as a last resort (`overflow-wrap: break-word`, never `anywhere` or `break-all`). The buttons' line starts below the bottom of the fanned stack, so no card overlaps a button at any width or zoom.
  - **US-101 fold:** the counter and the first line of the top card's title are above the bottom bar at 360 × 740; the picture may continue below it. The rules and the check are in “The phone fold (US-101)” above.
- **Accessibility:** the section is a region labelled "Just delivered"; the card and title are one link named by the title; the counter is text; buttons ≥ 36 px high (≥ 44 px on phones) with visible, unobscured focus (SC 2.5.8, 2.4.7, 2.4.11); cover art `aria-hidden` (the title is adjacent; SC 1.1.1); postmark and stamp hidden; everything readable at 320 px and 200 % (SC 1.4.10, 1.4.4).

##### YouTube attribution in the stack

The admin interface design's “YouTube Attribution — Source Label and Watch on YouTube” applies, with these placements:

- **Source label:** the "Just delivered" heading row carries **"from YouTube · art by YuHaul ⓘ"**, with the popover "Titles and channel names come from YouTube. Cover art is drawn by YuHaul." The cards show generated cover art, so the art part is always present here.
  - On desktop it sits at the right end of the heading row.
  - On phones it takes its own line under the heading, right-aligned, about 24 px. “The phone fold (US-101)” is measured with it.
  - The Journey header shows the same art, so its `h1` row carries the same label (§9.4).
- **Watch on YouTube ↗:** for the **top card only**, as item 3a beside the card, after the channel and duration. Accessible name: "Watch on YouTube: {title} (opens in a new tab)".
  - It changes with the top card when you flip.
  - The cards behind and the Up next titles don't get one (BR-048 AC4). Every preview either brings its video to the top, as the Up next titles do, or does nothing, as the cards behind do. None opens the Journey or YouTube directly.
  - Keyboard order: card and title link → Watch on YouTube → ‹ Previous → Next › → the Up next titles (desktop) → All {n} in haul {id} ›. The cards behind are never in the keyboard order.

##### Not part of the stack

- **Haul page rows** stay without pictures (the simplified list).

### 9.2 Routes (`/routes`) and the delivery sheet (`/routes/:id`)

- **Route order strip:** chips in evaluation order. Reordering keeps today's mechanisms: drag, and keyboard-operable move up / move down buttons. The chip of the open sheet is highlighted.
- **The sheet** has these sections:
  - Truck name and the switches **On the road** (enabled) and **Last stop** (final, with its explanation).
  - **"Add a video when {ALL|ANY} of these are true"** (composition and conditions), with field, operator and value as labelled controls.
  - **"Never add (this route's no-entry list)"** (exclusions) as removable chips plus Add.
  - **"Deliver to"** (playlist picker). Its saved-list line ("Playlists from YouTube as of {time}" with "Refresh from YouTube", or "Load playlists from YouTube") sits under the panel title, once per sheet; behavior and copy are in the admin interface design, “Playlist Pickers — Saved List and Explicit Refresh” (2026-12-10).
  - **Save sheet** (primary), **Cancel**, and **Delete this route…** (keeping today's confirmation). The Routes list uses the same words: each row's delete button is named "Delete this route: {name}…", adding the short ID only when another route has the same name ("Delete this route: Ambient (11111111)…"), as the duplicate-name rule requires. Toasts keep the admin design's copy: "Route created", "Route saved", "Route deleted". The ALL/ANY control keeps its accessible name "Condition composition"; the visible heading "Add a video when ALL of these are true" stays.
- **Test drive this sheet:** starts a dry run with the draft configuration, including the unsaved edits to this sheet. This uses the existing `POST /api/runs/dry-run` `draft_configuration`. On success it navigates to the new test-drive haul, labelled as a simulation as today. It does not save the sheet. Unsaved edits are kept when the person comes back (the existing unsaved-changes behavior applies).

### 9.3 Hauls (`/runs`) and haul detail (`/runs/:id`)

- **List:** one row per haul with id, type (scheduled, manual, test drive, replay, backtest), start time, status chip, and "delivered {n}".
- **Detail header:** "Haul {id}", type, times, duration, "used {quota_cost} quota", and the status chip.
- **Count strip** (dark board style): Picked up, Delivered, Turned away, No entry, Holding bay, Returned, plus Unavailable on YouTube and Not yet evaluated when they are non-zero. Unknown counts read "Unknown", never 0 (as today).
- **Filter chips** use the existing outcome filter. Below them is the paged video list, **one compact row per video** (2026-12-11, owner request; replaces "thumbnail, title, channel and duration, an outcome chip, and a "Journey ›" link"): the title as the row's link to its Journey, a muted line with channel and duration, and the outcome chip with one short reason ("to mixes (6b1e20da)", "no route matched", "Fireship (6f1105be): title contains "reaction" (+2 more routes)", "YouTube quota used up"). Route-by-route results, IDs and the observed time are on the Journey. Defined in the admin interface design, “Run Detail — Simplified Video Outcomes List”. *(2026-12-11)* The list heading row carries the source label **"from YouTube ⓘ"**. Each row's meta line ends with **Watch on YouTube ↗**, which sits above the row's stretched title link, so the rest of the row still opens the Journey (admin design, “YouTube Attribution — Source Label and Watch on YouTube”).
- Stop, Discard, Mark as ended, time-limit and other explanations keep their accepted behavior and copy (with the §4 substitutions). They are placed directly under the header.

### 9.4 Journey (`/runs/:id/video/:videoId`)

- **Header:** the video's Yu cover art (no YouTube thumbnails; exactly the same art as its postcard, §9.1, at 160 × 90), title, channel, duration, haul, and the final outcome chip. The header also has **Watch on YouTube ↗** after its meta line.
- **Source label:** the `h1` ("Journey of {title}") and Yu's bubble already quote the title, so the label sits in the `h1` row, before the Yu stage. It reads **"from YouTube · art by YuHaul ⓘ"**, with the popover "Titles, channel names and durations come from YouTube. Cover art is drawn by YuHaul." Admin design, “YouTube Attribution — Source Label and Watch on YouTube”.
- **The road:** a vertical dotted line with one **stop** per recorded decision, in evaluation order. Each stop has a heading ("Route 02 · Ambient: didn't match") and its evidence panel, using the existing condition-audit rows ("Duration longer than 10 min → no (6:40)"). The stop kinds are:
  - Picked up. (No published time: the run-videos API does not send one, §13.)
  - Matched, with an action outcome per playlist: added, already there, waiting for quota, returned with its safe reason, or unknown.
  - Didn't match.
  - No entry (causal exclusion, using the accepted attribution copy).
  - Skipped: an earlier last-stop route added it.
  - Skipped: route parked.
  - Waiting (deferred, with its reason).
- **The end of the road:** a final stop with the plain outcome sentence. For a delivered video in a production haul it names each route whose playlist action added it, as on the stop headings: "Added to the playlist of route 01 · New Discoveries (11111111)." (several routes are joined in road order). **Viewing a page never spends YouTube quota just to label something** (decision by General, 2026-12-10), so playlist names, which only YouTube knows, are not shown. (When this was decided, `GET /api/playlists` called `playlists.list`. Under [ADR-039](/docs/architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md) it reads a saved copy that costs nothing but can be missing or up to 30 days old, so the Journey still names the route, which the recorded decision always has.) Simulations and videos with no successful addition keep the general sentence.
- **Evidence rows** use plain words, never raw field or operator names: "{Condition} → yes|no ({recorded value})", for example "Duration longer than 10 min → no (6:40)" and 'Title contains "music" → yes ("Late Night Jazz Mix")'.
- Continued actions from an earlier haul's decision appear as a stop titled "Continues haul {n}'s decision".
- Semantics: an ordered list (`ol`). Each stop is a list item with a heading (`h2`). The decorative line and dots are hidden from assistive technology.

### 9.5 Settings (`/settings`)

There is a section list on the left (desktop) or as stacked sections (phone):

- **Yu & looks:** the wardrobe, **Yu's look** (TV cart / Classic, a radio group, 2026-12-11, §6.0), **Seasonal outfits** (switch), **Time-of-day sky** (switch), **Motion** (Still / Cozy / Lively, a radio group; each option carries a one-line description so the difference is known before choosing (2026-12-11): Still "Yu and the scene stay still." · Cozy "Yu breathes and blinks; a little snow, leaves or sparkle in season." · Lively "Yu hops and looks around now and then, more falls from the sky, and the Board celebrates new deliveries."), **Yu's chattiness** (Chatty / Brief, a radio group), and **Time format** (Default / 12-hour / 24-hour, a radio group, 2027-01-02). Default preserves each time's existing locale behavior; explicit choices show examples "3:45 PM" and "15:45". The helper says this changes display only, not when hauls run. When the system's reduced-motion setting is on, the Motion group keeps the saved choice and its description says so: "Your device's reduced-motion setting is on, so Yu stays still whatever you choose here."
- **YouTube account**, **Discovery** (initial lookback), **Quota**, **Duplicate scanner**, **Import old titles**: existing content, restyled only.
- **Schedule** (amended 2026-12-11): the cron field with **Save schedule**, the zone line ("Times are in Europe/Oslo (UTC+01:00 now)"), the next haul in the schedule zone and, when different, in this browser's zone, and the checkbox "Use this browser's time zone ({zone})". Defined in the admin interface design, “Settings → Schedule and Its Time Zone”.
- **Keeper playlists** (2026-12-11; the implemented heading "Retention playlists" becomes "Keeper playlists"): the keeper list with Counting / Not counting and last-checked lines, the "Add a keeper playlist" picker with its option groups, and the daily limit for keeper checks. Defined in the admin interface design, “Keeper Playlists — Settings, Delivery Sheet and Quota”; its picker's saved-list line in “Playlist Pickers — Saved List and Explicit Refresh”.
- **Channel trend** (2026-12-11): the recent and earlier period lengths of the Insights trend (same admin design section).
- **Terms and privacy** (2026-12-11): the agreed version and date, and links to the two documents, the YouTube Terms of Service and Google security settings (admin design, “Terms of Use, Privacy Policy and Agreement”).
- **Test drives & backtest:** links to `/backtest`.
- **Change history:** links to `/history`.

**The wardrobe drives the page's one Yu stage** (decision by General, 2026-12-10); it has no stage of its own. *(2026-12-11)* Choosing any preview other than "Today's" also swaps the stage's wrench and toolbox for the mirror; [Back to today] and leaving Settings swap them back. The swap is instant (no animation) and announced by nothing, because the bubble already says "Preview only. Nothing is saved." "Preview outfit" (Today's outfit, No outfit, each outfit) and "Preview sky" (Today's sky, each sky, Light night) change the stage's outfit and sky. While either is not "Today's", the stage's page bubble is "Preview only. Nothing is saved." with [Back to today], which resets both choices and moves focus to "Preview outfit" (the button disappears with the bubble). The mood label still reflects real state, and there is one Pause animation control. With an account problem, desktop shows the account bubble first and the preview notice second; phones show only the preview notice, and the mood label links to [Connect] / [Reconnect] (§7). The preview is page state only: leaving Settings drops it.

The "Yu & looks" settings are stored per browser (local storage). No server setting is added. They apply immediately, without a save button. Each change is confirmed by its control's state and is not announced separately.

**Time format (2027-01-02):** the native radio group follows Yu's chattiness. It applies to app-generated wall-clock times while preserving each time's date, precision (including seconds where shown), zone and relative wording. It does not alter cron, schedule inputs, zone choice, timestamps, durations, countdowns or quota-day grouping. An explicit 24-hour clock uses the 00–23 hour cycle, so midnight is `00:00` even when the browser locale requests an hour cycle ending at 24. Invalid stored values act as Default. If browser storage is unavailable, the choice remains active across in-app navigation until the page closes; Settings explains that it could not be saved. Preference edits that cannot be persisted remain pending only in this page. When a same-origin tab saves new Yu & looks preferences, this page uses the latest saved values plus its pending local edits; a later successful write saves that merged snapshot. The clock warning follows whether the displayed clock choice itself is persisted, not whether an unrelated edit failed. A saved schedule confirmation uses the current display format, but a format-only update in any same-origin tab does not announce the reformat as another schedule status.

### 9.6 Videos, Insights and Errors

Same content and behavior as today, restyled with shared components, with the Yu stage and the §4 vocabulary. Page headings match the navigation: the Board's `h1` is "Board", and the Insights sections are "Insights · Channels", "Insights · Trends" and "Insights · Quota".

**Source labels** *(2026-12-11, BR-048)*. Placement, wording, the popover, keyboard order and the 360 px layout are in the admin interface design, “YouTube Attribution — Source Label and Watch on YouTube”.
- **Videos:** "from YouTube ⓘ" on the results heading row, and on the video page's `h1` row.
- **Insights · Channels and the channel detail:** "names from YouTube ⓘ" on the `h1` row, before the own-figures statement. "names" keeps it from being read as crediting the figures to YouTube.
- **Errors and Deferred:** "from YouTube ⓘ" on each list heading that shows titles or channel names.
- **Every listed video** has **Watch on YouTube ↗**.
- **Insights · Trends and Insights · Quota** show no YouTube data and get no label.

**Sorting the Insights · Channels table** (realizes the admin design's "sortable table of channels"). Items marked *(owner)* were decided by the owner on 2026-12-10. Items marked *(review)* were proposed by the implementation and accepted by General on review on 2026-12-11. Items marked *(figures)* change the earlier items for the channel figures of [BR-045](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md) (2026-12-11; the columns and everything else on the page are in the admin interface design, “Channel Figures — Insights · Channels and Channel Detail”). Where a *(figures)* item and an earlier item disagree, the *(figures)* item wins.

- *(figures)* The sortable columns are Channel, Picked up, Delivered, Kept, Kept of picked up, Kept of delivered, Duplicates, Duplicate share and Trend (Delivery trend or Keep trend). Discovered, Routed, Retained and Usefulness are gone.
- *(figures)* Default: **Picked up, highest first**.
- *(figures)* Rates and the trend sort by their exact value (the trend by recent rate minus earlier rate); rows with equal exact values fall back to channel name A → Z. This replaces the Usefulness rule of sorting by the displayed, rounded value: every rate cell shows its counts, and `<0.1%` is shown for small non-zero rates, so a rounded value is not a good tie key.
- *(figures)* *Not measured* and *no data* are the unknown group and sort last in both directions.
- *(figures)* URL keys: `?sort={channel|picked_up|delivered|kept|kept_of_picked_up|kept_of_delivered|duplicates|duplicate_share|trend}`; the old keys are invalid and show the default. The query also carries `period`, `from`, `to` and `trend`, which are kept on the way to a channel and back.
- *(figures)* The table becomes cards below **1024 px** (not 768 px): nine columns don't fit a tablet. The phone sort row has nine chips and wraps.
- *(figures, General 2026-12-11)* On Insights · Channels and the channel detail, the own-figures statement (BR-045 AC11) sits directly under the page `h1`, **before the Yu stage**, so it precedes every figure in reading order, Yu's bubble included. Yu's page bubble keeps its place after it. Details: the admin interface design, “Channel Figures”, item 1a.

- *(owner)* The column headers (now the nine *figures* columns above; originally Channel, Discovered, Routed, Retained and Usefulness) are sort controls: a native `<button>` inside each `<th>`. Activating a header sorts by that column; activating the active column again reverses the direction.
- *(review)* A newly chosen column starts A → Z for Channel and highest first for the numbers.
- *(owner)* The active column shows ▲ (ascending) or ▼ (descending). The arrow is decorative (`aria-hidden`); the active `<th>` carries `aria-sort="ascending"` or `"descending"` and the other headers carry no `aria-sort`. The arrow sits in a fixed-width slot, so the column does not shift when it appears.
- *(review)* The action is explained to screen readers by a visually hidden table caption: "Column headers are buttons that sort the table."
- ~~*(owner)* Default: Usefulness, highest first.~~ Replaced by *(figures)*: Picked up, highest first.
- *(owner)* Channel names sort case-insensitively with the browser's locale collation; numbers sort numerically. A row whose value for the sorted column is unknown or unavailable sorts last in both directions. Each column has its own comparator, so a later "not measured" or "not assessed" state can join the unknown group. Ties fall back to channel name.
- *(review)* Ties are ordered by channel name A → Z in both directions.
- ~~*(review)*~~ Retired with the Usefulness column (2026-12-11): Usefulness sorted by the value as displayed, a percentage rounded to one decimal, so rows that look equal tie and fall back to name order.
- ~~*(review)*~~ Retired with the Usefulness column (2026-12-11): where the server sent no Usefulness value, the table and the channel page show "—" rather than "0.0%", so the display and the sort agree.
- *(owner)* The sort is kept in the URL as `?sort={key}&dir={asc|desc}` (keys: see *(figures)*), beside any other query parameters, so reload and bookmarks keep it. A missing or invalid value shows the default sort.
- *(review)* Changing the sort replaces the current history entry rather than adding one.
- *(review)* Opening a channel carries the list's query string to the channel page, and "Back to channels" returns to the list with the sort it had.
- *(owner)* It works at 320 px with targets of at least 24 px.
- *(review)* On phones (below 1024 px since the *figures* change; 768 px before), where the table becomes cards, a visible "Sort by" label introduces a wrapped row of the same sort buttons above the cards. The buttons are chips in the Insights tab styling (§10.2 tokens, both themes), at least 36 px high; the active one is filled (ink background, paper text) as well as showing its arrow. The label is hidden from screen readers because the caption already says it.

### 9.7 Insights · Quota (`/analytics?tab=quota`)

*Accepted design, 2026-12-11 (owner: "OK, yes, B").* It replaces the page's two panels ("Today's YouTube quota" and "What used it"). The owner approved the draft's content, Yu's page bubble, and building everything in one version. That covers the hour-by-hour chart, the 14-day picker and past days. Keeper checks get their own activity line only once they exist (Insights WP4).

The estimate rules and the holding-bay sentence of "Will the next haul fit?" were confirmed against the code by the architect on 2026-12-11 ([ADR-047](/docs/architecture/decisions/adr-047-quota-insights-day-history-and-fit-estimate.md) and [ARS-026](/docs/architecture/spec/ars-026-quota-insights-api.md) §4.7–4.8). The copy below follows them.

Story and scenario: [US-027](/docs/design/user-stories/us-027-know-where-my-quota-went.md) and [SC-014](/docs/design/scenarios/sc-014-why-did-the-quota-run-out-on-tuesday.md). Mock-ups: [desktop](depot-board-redesign-mockups/insights-quota-1280.html), [phone](depot-board-redesign-mockups/insights-quota-360.html) and [the fit states](depot-board-redesign-mockups/insights-quota-fit-states.html). Where they differ from this text, this text wins.

**Walkthrough.** At 15:40 Mats opens Insights · Quota on his phone.
- Yu says *"Plenty of quota left: 9,208 units until 09:00. The 18:00 haul usually needs about 400."* Below, four tiles read Daily limit 10,000, Used 792, Left 9,208 and Resets 09:00 tomorrow. Then: *"✓ Yes. The 18:00 haul should fit."*
- Scrolling down, he sees that today's quota day runs from 09:00 to 09:00 his time. Haul 112 used 471 units and haul 113 used 319.
- "Where it went" says *"Adding videos to playlists costs 50 units each, so today's 13 additions used 82 % of what was spent."* "Calls that didn't succeed" shows 54 units on 5 failed calls.
- He taps **Tu 8** (marked "used up"). The page shows that day: YouTube refused the first call at 15:12, during haul 105.

**The person and what matters.** The owner, now and then: after Yu says it's out of quota, when tuning routes, or when wondering whether a change will cost too much. They need four answers in their own words:
1. Where did today's quota go?
2. Which haul or activity spent it?
3. Was any of it spent on calls that failed?
4. Will the next haul fit?

They need no YouTube API vocabulary, and are never shown a figure YuHaul doesn't have.

#### Words and mapping

**Quota day.** YouTube's quota resets at midnight Pacific Time, unless the server stores another reset schedule. A **quota day** is one such bucket: the ledger's `date`.
- Every quota day is named by that date ("Fri 11 Dec").
- It always shows its start and end in the viewer's time: "09:00 today to 09:00 tomorrow, your time" or "8 Dec 09:00 to 9 Dec 09:00, your time".
- "Today" is the quota day in progress, never the calendar day.

**Calls.** Each call is named by its `operation_type`. "Units per call" is the documented cost. The **Units** column always shows the units recorded, which differ for refused calls (below).

| `operation_type` | Name on screen | Units per call | Activity |
|---|---|---|---|
| `subscriptions_list` | Reading your subscriptions | 1 | Discovery |
| `channels_list` | Reading channel details | 1 | Discovery |
| `playlist_items_list` | Reading channel uploads | 1 | Discovery (Keeper checks once keeper rows are marked, below) |
| `videos_list` | Reading video details | 1 | Discovery |
| `playlist_items_insert` | Adding a video to a playlist | 50 | Delivery |
| `playlists_list` | Reading your playlist list | 1 | Playlist list |
| `search_list` | Searching YouTube | 100 | Other (YuHaul doesn't use it today; shown only if recorded) |
| any other value | Other YouTube call, followed by the code in muted monospace | the recorded units ÷ calls | Other |
| a keeper-check read *(once Insights WP4 exists)* | Reading a keeper playlist | 1 | Keeper checks |

**Activities**, in this order. An activity with no units on the chosen day is left out, except as noted.

| Activity | Description shown | Notes |
|---|---|---|
| **Discovery** | finding and checking new videos | |
| **Delivery** | adding videos to route playlists | |
| **Playlist list** | loading your playlists when you press Load or Refresh from YouTube | |
| **Keeper checks** | reading your keeper playlists | **Appears only once keeper checks exist.** Insights WP4 needs a ledger purpose marker for it: a keeper read uses `playlist_items_list` with no haul, like discovery's call. Once keeper checks exist, the line is shown even on a day with 0 units, with "own limit {n} a day" and "{u} of {n} used", because keeper checks have their own daily limit (BR-046 AC9). |
| **Other** | calls YuHaul doesn't name | Only if any were recorded. |

**Results**, from `outcome_category`:

| Value | Shown as |
|---|---|
| `success` | succeeded |
| `transient` | ◷ "YouTube couldn't answer at the time" |
| `permanent` | ▲ "YouTube refused it for good" |
| `auth` | ▲ "Refused because of account access" |
| `quota` | ◷ "Refused because the quota was used up (counted as 1 unit each)" |
| none (rows counted in batches, which carry no result) | "result not recorded" |

Batched rows count in every total and never as a failure. The page never says a failed call was retried or later succeeded: the ledger doesn't link attempts.

**Who** spent it:
- A row with a `run_id` belongs to that haul, named by its type: "Haul 112 (manual)", "Haul 113 (scheduled)", "Test drive 114", "Replay 115", "Backtest 116".
- A row without one belongs to its activity: "Playlist list loaded (you pressed Load or Refresh from YouTube)", "Keeper check" (once it exists), or "Other calls outside hauls".

#### Reading order and regions

1. **`h1` "Insights · Quota".** On phones the fuel gauge chip "⛽ 92 %" sits at the right of the header row, as on every page (§5). The page shows no YouTube data, so it has no "from YouTube" label.
2. **Yu stage, binoculars:** binoculars in the right hand, per the §7 zones. The mock-up places them there. The page bubble always describes the current quota day, whichever day is selected:

   | When | Yu's page bubble |
   |---|---|
   | Fits, or the next haul is after the reset | "Plenty of quota left: {left} units until {reset}. The {time} haul usually needs about {typical}." |
   | No estimate, or scheduling off or stopped | "{left} units of today's quota left until {reset}." |
   | Tight | "Quota is getting low: {left} units left until {reset}. The {time} haul may not fit." |
   | Won't fit, with units left | "I'm nearly out of quota: {left} units left until {reset}." |
   | Left is 0 | The mood is Out of fuel, and its §6.3 sentence is the bubble |
   | No daily limit | "{used} units used today. No daily limit is set, so I can't tell how much quota is left." |

   Chatty adds its greeting as usual. "Fuel" stays only in the gauge's name (§4); sentences say "quota".
3. **Insights tabs.**
4. **"Today's quota"** (`h2`; on a past day "Quota on {Fri 11 Dec}"):
   - **Tiles:** Daily limit, Used ({n} % of the limit) and Left ({n} %). Today also shows "Resets {clock}" with "today", "tomorrow" or a date, and "in {h} h {m} min".
   - **No daily limit:** the Daily limit tile reads "No limit". The Left tile reads "—" with "no limit set" under it, and Used shows no percentage. The activity bar has no "Left" part and fills its width with what was used.
   - **Past day:** the tiles are Used and "Today's limit {limit}". The note "The limit on that day isn't recorded." follows. There is no Left or Resets tile.
   - **One bar** split by activity, with the unused part as "Left". It is `aria-hidden`; the legend after it is text: "Discovery 140 · Delivery 650 · Playlist list 2 · Left 9,208".
5. **"Will the next haul fit?"** (`h2`; today only; on a past day the past-day line takes its place). See *The fit states* below.
6. **"Quota day"** (`h2`) with "Last 14 days · bar height = share of today's daily limit":
   - **The picker:** 14 day buttons, oldest first. Each shows the weekday and day number over a bar. A day whose quota was used up shows its bar in `bad-chip` red, with the words **"used up"** under the date (never colour alone).
   - **Under the picker:** the chosen day's name, its start and end in the viewer's time, "YouTube's quota day starts at midnight Pacific Time." (or "…starts at {clock} {zone}." when a stored reset schedule differs), "As of {clock}." and a **Refresh** button.
   - **Order:** on desktop the picker comes before the tiles. On phones it comes after the fit panel (owner decision B: phones put the answer first). The reading order follows the visual order on each: each layout renders its regions in its own order, never by moving them with CSS (SC 1.3.2).
7. **"Today, hour by hour"** (`h2`; "{Fri 11 Dec}, hour by hour" for a past day):
   - **The chart:** a stacked bar per hour of the quota day, in the viewer's time from its start (23 or 25 bars on a daylight-saving change day), split by activity. Discovery is at the bottom.
   - **Scale:** the y axis runs to the day's busiest hour rounded up to a round number, with that number and its half shown.
   - **Markers:** today, hours after now are a paler band and "now" is a solid line. The next scheduled haul is a dashed line labelled "next haul {clock} · ~{typical}", shortened to "next ~{typical}" below 480 px, and only when it falls within the quota day and an estimate exists.
   - **Hidden from assistive technology**, and replaced by the text summary below.
8. **"Who spent it"** (`h3`), in time order:
   - **Each row:** the time span (first to last recorded call, "10:12–10:15", or one time); what (a haul as a link to its haul page, or an activity); the activity mix ("Discovery 71 · Delivery 400"); units, with a small bar for the haul's mix; calls; and "Didn't succeed": "◷ 5 calls · 54 units"; "none" when every call has a recorded result and none failed; "none known" when none of the calls with a recorded result failed but some have no recorded result (ARS-026 §4.4).
   - **Today's last row** is the estimate for the next haul: "Next haul (scheduled) · about {typical} · estimate", in italic muted text, only when an estimate exists and the haul is before the reset.
   - **Footer row:** "Total so far" on today, "Total" on a past day.
9. **"Where it went"** (`h2`):
   - **A lead sentence:**
     - When one call type has at least half the units: "{Call name in plain words} costs {u} units each, so {day's} {n} {call noun plural} used {p} % of what was spent. Everything else costs 1 unit a call." For example, "Adding videos to playlists costs 50 units each, so today's 13 additions used 82 % of what was spent." The second sentence is shown only when it's true.
     - Otherwise: "Most of {day's} quota went on {activity}: {u} units ({p} %)."
   - **Then a table grouped by activity** (an activity row, then its calls indented), with the columns Units per call, Calls, Units and Share of the day's used units. Shares have one decimal; shares under 0.1 % show "<0.1 %".
10. **"Calls that didn't succeed"** (`h2`):
    - **Lead sentence:**
      - "{u} units ({p} %) went on {c} calls that didn't succeed."
      - When one call type has at least half of those units, add: "Most of them ({x} units) were {n} call(s) of “{call name}”."
      - With none, and every call's result recorded: "✓ Every call {today | on Fri 11 Dec} succeeded."
      - With none, but some results not recorded: "No call with a recorded result failed {today | on Fri 11 Dec}." Without the ✓, because the calls without a result are unknown. The batched-rows sentence below follows.
    - **Table:** one row per failure result, in the order transient, permanent, quota, auth. Rows with 0 calls stay, muted, so the person sees what was checked. Each row lists the calls it covers: "Reading channel uploads: 3 calls, 3 units".
    - **When batched rows exist:** "{u} units were counted without a recorded result. They're in the totals, not in this list."
    - **Closing note:** "YuHaul counts a failed call at its normal cost, except a call refused because the quota was used up, which it counts as 1 unit."
11. **Closing note** (muted): "These are YuHaul's own counts of what it asked YouTube for. The quota page in Google Cloud Console may differ slightly."

#### The fit states (today only)

Inputs:
- the next scheduled haul's start (`schedule_status.next_run_at`);
- today's Left and reset;
- the **estimate** (ARS-026 §4.8):
  - **The hauls counted:** among the 20 most recent production hauls (scheduled or manual) that ended as completed, failed or stopped, the newest 7 that remain after these are left out:
    - queue retries;
    - hauls discarded or ended from outside (`discard_run`, `end_legacy_run`);
    - hauls **cut short**: discovery `cut_short` for any reason, any `quota` refusal, or any video deferred as `quota_exhausted`;
    - hauls that cost 0 units.

    A haul cut short reports less than it needed, and the others say nothing about what a haul needs.
  - **{typical}:** the median, rounded to the nearest 10 for display.
  - **{min} and {max}:** the smallest and largest costs.
  - **{n}:** how many hauls were counted (3 to 7). With fewer than 3 there is no estimate.
  - **On screen:** the copy names only the main rule, "hauls that weren't cut short by quota", because it is the one that matters to the owner. The other exclusions aren't spelled out. The number left out (`left_out`) isn't shown.
- **Only the next haul is checked.**

| State | When | Text (first line bold, with symbol) |
|---|---|---|
| **Fits** | next haul before the reset and Left ≥ {max} | "✓ Yes. The {time} haul should fit." "A haul has needed about {typical} units, based on your last {n} hauls that weren't cut short by quota (they used {min} to {max}). {left} are left until the reset at {reset}." |
| **Tight** | {min} ≤ Left < {max} | "◷ The {time} haul may not fit." "A haul has needed about {typical} units, but the biggest of your last {n} hauls that weren't cut short by quota needed {max}, and {left} are left until {reset}." "If it runs out, videos it has found but can't check or deliver wait in the holding bay. The first haul after the reset picks them up and scans the channels this one didn't reach." |
| **Won't fit** | Left < {min} | "▲ The {time} haul probably won't fit." "{left} units are left until {reset}, and each of your last {n} hauls that weren't cut short by quota needed at least {min}." "If it runs out, videos it has found but can't check or deliver wait in the holding bay. The first haul after the reset picks them up and scans the channels this one didn't reach." **When Left is 0:** "▲ The {time} haul won't get any quota until {reset}." "It can't scan channels or check videos before then. The first haul after the reset picks up the videos in the holding bay and scans your channels." |
| **After the reset** | next haul at or after the reset, and {limit} ≥ {max} | "✓ The next haul is after the reset." "It starts at {time}, after the reset at {reset}, with the full {limit} units." |
| **After the reset, may not fit** | next haul at or after the reset, {min} ≤ {limit} < {max} | "◷ The {time} haul may not fit." "It starts at {time}, after the reset at {reset}, with the full {limit} units. A haul has needed about {typical} units, but the biggest of your last {n} hauls that weren't cut short by quota needed {max}." "If it runs out, videos it has found but can't check or deliver wait in the holding bay. A later haul picks them up and scans the channels this one didn't reach." |
| **After the reset, won't fit** | next haul at or after the reset, {limit} < {min} | "▲ The {time} haul probably won't fit." "It starts at {time}, after the reset at {reset}, with the full {limit} units, and each of your last {n} hauls that weren't cut short by quota needed at least {min}." Then the same holding-bay sentence as above. |
| **No daily limit** | no daily limit is set (limit 0) | "No daily limit is set." "A haul has needed about {typical} units, based on your last {n} hauls that weren't cut short by quota (they used {min} to {max}). Without a limit, YuHaul can't tell how much of YouTube's quota is left." **Set a limit in Settings ›** (to Settings → Quota). Without an estimate, only the first line, the last sentence and the link. |
| **No estimate yet** | fewer than 3 hauls counted | "Not enough hauls to estimate yet." "Fewer than 3 of your recent hauls ran without being cut short by quota. {left} units are left until {reset}." |
| **Scheduling off** | scheduling is off, or `schedule_status.state` is not `on`, or the next start is unknown | "Scheduling is off." (or "Scheduled hauls are stopped." for a stopped state, or no first line when unknown) "A haul you start yourself has needed about {typical} units. {left} are left until {reset}." Without an estimate, only the second sentence's last part. |
| **Past day** (replaces the panel) | a past day is chosen | Used up: "{Tue 8 Dec}: the quota was used up at {clock}." "YouTube refused the first call at {clock}, during haul {id}." (from the day's first `quota` row; "…, outside a haul." without a `run_id`). Not used up: "{Tue 8 Dec}: {used} units used." No forecast. |

- **Wording rules:** {time} is "18:00", or "18:00 tomorrow" when the haul falls on the next calendar day, in the viewer's time and the schedule wording of the admin design's “Settings → Schedule and Its Time Zone”. **The holding-bay sentence says only what the code does** (ADR-047):
  - Videos a haul has found but can't check or deliver are deferred as `quota_exhausted`; that is the holding bay.
  - Videos it hasn't found yet are not in the holding bay; a later haul scans the channels this one didn't reach.
  - Nothing happens at the reset itself; the first haul after it does the work.

  Yu's Tight and Won't-fit bubbles don't repeat the sentence. The Board's Out of fuel bubble ("…I'll take them after {reset_time}.", §6.3) says "after", not "at", so it stays as it is.
- Every state ends with the muted line "Loading playlists and keeper checks use the same quota. Only the next haul is checked." and a **Hauls ›** link, except Past day.
- **Not colour alone:** ✓, ◷ and ▲ carry the meaning together with the words, in `ok-text` / `warn-text`.

#### Choosing a day

- **The day buttons** are native `button`s in a group labelled "Quota day", with `aria-pressed`. Accessible names:
  - "Today, Fri 11 Dec: 792 units used"
  - "Yesterday, Thu 10 Dec: 905 units used"
  - "Tue 8 Dec: 10,000 units used, quota used up"
  - "Sat 28 Nov: nothing used"
- **Choosing a day:**
  - Keeps focus on the button and stores the day in the URL as `&day=YYYY-MM-DD`, replacing the history entry, as the Insights sort does. Today has no `day`.
  - The regions below show "Loading {Tue 8 Dec}…" and are then replaced.
  - A polite status says once: "Showing {Tue 8 Dec}: {used} units used."
  - An invalid or out-of-range `day` shows today.
- **Bar height:** the day's used units as a share of **today's** limit, capped at the full height. Past limits aren't recorded, which the panel heading says.

#### States

| State | What shows |
|---|---|
| Loading the page | "Loading quota…" with Yu small (existing). |
| Page read failed | Yu Offline; the existing fetch-error region "Failed to load quota. Check your connection and try again." with **Retry** (existing). |
| A chosen day failed | The picker stays; below it, "Failed to load {Tue 8 Dec}. Check your connection and try again." with **Retry**, which gets focus. |
| Nothing used yet today | Tiles: Used 0, Left = limit. Chart: "Nothing has used quota today yet." instead of bars. Who spent it: only the next-haul estimate row, if any. Where it went: "Nothing has used quota today." Calls that didn't succeed: left out. The fit panel as usual. |
| Nothing used on a past day | "Nothing used quota on {Tue 8 Dec}." under the picker; the other regions are left out. |
| Out of quota now | Left 0. Yu Out of fuel. Fit: Won't fit (Left 0 wording). The chart's last bars show the `quota` refusals at 1 unit each, like any other units. |
| Reset time unknown | The Resets tile reads "Unknown" and the bubbles and fit text say "until the reset" without a time. |
| **Quota day boundary while the page is open** | About a minute after the reset, the page reads again. If today was shown, it shows the new quota day: Used 0 and a new picker with the old day as "Yesterday". A polite status says "A new quota day started at {clock}." If a past day was chosen, it stays chosen and only the labels change. Data is never mixed across days. |
| Freshness | Read when the page opens, on **Refresh**, at the boundary and when a haul ends while the page is open. "As of {clock}." shows the time of the last read. There is no polling. |

#### Phones and narrow windows (< 1024 px)

Reading order: `h1` with the gauge chip, Yu stage, tabs, Today's quota, Will the next haul fit?, Quota day, hour by hour, Who spent it, Where it went, Calls that didn't succeed, and the closing note. At 360 × 740 the first screen shows the tiles and the whole fit answer (mock-up checked).

- **Tiles:** 2 × 2.
- **Day picker:** **two rows of 7** (one group, wrapping). Each button is at least 40 px wide and 44 px high, with every weekday and date shown. A single row of 14 would give 21 px targets, below the 24 px minimum (SC 2.5.8).
- **Chart:** 110 px high, with x labels every 6 hours, y labels at the top and the half, and "next ~{typical}".
- **Who spent it:** cards. First line: time and what. Then "{u} units · {c} calls", the mix, "Didn't succeed: …", and the mix bar.
- **Where it went:** activity cards. A header with name, units and share, the description, then one line per call: "{name} … {calls} × {cost} = **{units}**".
- **Calls that didn't succeed:** one card per result, with its calls listed.
- **Reflow:** usable at 320 px and 200 % text with no horizontal scroll. Numbers use tabular figures.

#### Accessibility (WCAG 2.2 AA)

- **Text alternatives (1.1.1):**
  - The day bars, activity bars, mix bars and the hour chart are `aria-hidden`. Their facts are in text: tile values and the legend; button names; the tables.
  - The hour chart's summary is visually hidden text before it: "Units by hour {today so far | on Tue 8 Dec}: 10:00 471, 12:00 319, …; nothing in the other hours." It lists hours with units in time order. With more than 8 such hours: "{n} hours had spending; the busiest was {clock} with {u} units. Who spent it lists every haul and activity."
- **Structure (1.3.1):**
  - Who spent it, Where it went and Calls that didn't succeed are tables on desktop, with captions "What spent quota {today | on Tue 8 Dec}, in time order", "Quota used {today | on …} by activity and call" and "Calls that didn't succeed {today | on …}". Where it went uses row groups with `th scope="rowgroup"`.
  - On phones the cards keep explicit table roles, as Insights · Channels does.
- **Colour (1.4.1, 1.4.11):**
  - Activities always come with their names (legend, table, card header). "Used up", ✓, ◷ and ▲ come with words.
  - The activity colours are Discovery `info-text`, Delivery `orange-text`, Playlist list `ok-text`, Keeper checks `warn-text` and Other `neutral-text`. Each is at least 4.5:1 on panel. Segments are separated by a 1 px panel-coloured gap.
- **Keyboard (2.1.1, 2.4.3):** the day buttons, Refresh, the haul links and Hauls › are the page's only additions to tab order, in reading order.
- **Status messages (4.1.3):** the day change and the boundary each announce once, politely. Yu's bubble is not live (§6.3).
- **Targets and reflow (1.4.10, 2.5.8):** as in the phone layout above.

#### Data this needs (architect owns the realization)

All of it comes from `quota_ledger` (`date`, `operation_type`, `units_consumed`, `call_count`, `run_id`, `recorded_at`, `outcome_category`, `http_status`), the runs list and `schedule_status`. No schema change is needed until keeper checks.

- **For a chosen quota day:** its start and end instants; today's limit, used, left and reset (as now); totals by haul (or no haul), operation and result, with the first and last recorded time of each; totals by hour of the day by operation; and the time and `run_id` of the day's first `quota` row.
- **The last 14 quota days:** each day's date, units used and whether a `quota` refusal was recorded.
- **Hauls:** type, so names can be shown, and `quota_cost` for the estimate. Both are already in `GET /api/runs`.
- **Keeper checks:** a purpose marker on ledger rows (Insights WP4), before their activity line can appear.

## 10. Visual system

### 10.1 Character

Warm, rounded and toy-like around the edges (Yu, the logo, buttons, chips), with an industrial departures board at the centre. The paper background is warm, there is one strong orange, and dark ink is used for text. The board is the only dark surface in light mode.

### 10.2 Tokens (light theme). Contrast measured with the WCAG 2.x formula

| Token | Value | Use | Checked pairs |
|---|---|---|---|
| `paper` | `#fffaf2` | Page background | — |
| `panel` | `#ffffff` | Cards, bubbles | — |
| `ink` | `#2b1a05` | Body text, dark buttons | 16.1:1 on paper |
| `ink-muted` | `#7a5523` | Secondary text | 6.4:1 on paper, 6.7:1 on panel |
| `ink-faint` | `#8a6d45` | Pending steps, placeholders, **switch-off track** | 4.6:1 on paper |
| `orange` | `#ff6b1a` | Logo, primary buttons, current-nav underline | **Text on orange must be `ink` (5.9:1). White on orange is 2.85:1 and is not allowed.** |
| `orange-text` | `#b8430a` | Orange used as text or link on paper | 5.3:1 |
| `board` / `board-cell` | `#1b1a17` / `#2c2a25` | Departures board | — |
| `board-text` | `#ffd08a` | Board text | 12.1:1 on board |
| `board-muted` | `#a8916b` | Board labels | 5.7:1 |
| `board-ok` / `board-warn` / `board-bad` | `#6ee7a0` / `#fbbf24` / `#ff8a7a` | Status text on board | 11.3 / 10.4 / 7.6:1 |
| `ok-chip` | `#14532d` on `#e3f6ea` | Delivered | 8.1:1 |
| `warn-chip` | `#7a4b00` on `#fff4d6` | Holding bay | 6.8:1 |
| `bad-chip` / `danger-text` | `#9b1c1c` on `#fdecea` / `#b42318` on paper | No entry, destructive links | 7.1:1 / 6.3:1 |
| `neutral-chip` | `#5b4a33` on `#f3efe8` | Turned away | 7.4:1 |
| `ok-text` / `warn-text` / `bad-text` / `neutral-text` / `info-text` | Light: the chip foregrounds (`#14532d` / `#7a4b00` / `#9b1c1c` / `#5b4a33` / `#1d4e89`). Dark: `#6ee7a0` / `#fbbf24` / `#ff8a7a` / `#d8bf98` / `#8cc4ff` | Status colour used as text, an icon, a chart series or a border on paper or panel | ≥ 4.5:1 on paper and panel in both themes |
| `switch-on` | `#22a35a` | Switch track (non-text) | 3.1:1 on paper (meets SC 1.4.11) |
| `focus` | 2 px `ink` outline, 2 px offset | Focusable elements on light surfaces (paper, panel) | 16:1 on paper in light; in dark, `ink` is `#fff3e0`, 15.9:1 on `#17130e` |
| `focus-on-dark` | 2 px `#fff3e0` outline | Focusable elements on the board surfaces (`board`, `board-cell`) in both themes: board rows, the Next haul line, the haul page's count strip and any other dark panel | 13.1:1 on `board-cell`, 15.9:1 on `board` |

**Focus on the board surfaces.** The board is dark in both themes, so `ink` (`#2b1a05`) is about 1.2:1 there and can't be the ring.
- **Rows and other block-shaped controls** (board rows, count-strip items) draw `focus-on-dark` **inside** their own edge: `outline: 2px solid #fff3e0; outline-offset: -2px`, following the row's corner radius.
  - The ring touches the row's own fill (`board-cell`, 13.1:1) on the inside and the gap or panel (`board`, 15.9:1) on the outside.
  - In a 28 px phone row it leaves 3 px between the ring and the text.
  - It takes no space, so the layout and the fold don't move.
- **Inline links on the board** (the Next haul line) use the same colour, outside: 2 px with a 2 px offset.
- **A row with more than one control:** the ring always marks the control that has focus.
  - **Example:** on desktop, when both counts are positive, Turned away / No entry holds two links, the row link and `No entry →`.
  - **The row link focused:** the row draws its inside ring, as above.
  - **A secondary link focused** (`No entry →`): that link draws its own outside `focus-on-dark` ring (2 px, 2 px offset, within the 8 px desktop cell padding), and the row draws none.
  - **How to build it:** the row's ring follows focus on the row's own link only, never `:focus-within`.
  - **At 480 px and narrower:** "No entry →" isn't shown (§9.1 fold rule 1), so these rows have one control.
- The text underline on focus stays as a second cue.

**What this meets:**
- **SC 2.4.7:** focus is visible.
- **SC 1.4.11:** the ring has at least 3:1 against both colours it touches.
- **SC 2.4.13:** it is a solid 2 px line around the whole control, and the pixels it covers change by at least 3:1 (13.1:1 or more).
- **SC 2.4.11:** the ring sits on the focused row itself, so a neighbour never covers it.

These correct the mock-ups, which used white text on orange and a pale switch-off track; both fail. Chip foregrounds belong only on their own chip background (which stays light in dark mode); anywhere else, status colour uses the `*-text` tokens.

- **Dark theme** (`prefers-color-scheme: dark`): paper `#17130e`, panel `#221c15`, ink `#fff3e0`, ink-muted `#d8bf98`. The board is unchanged. Yu's colours are unchanged. Every pair must be re-measured to the same thresholds before it ships.
- **Sky backgrounds** never sit behind text directly. Scene text always sits on a panel-coloured bubble or label.
- **Type:**
  - A rounded sans for headings, the logo and Yu's bubbles (system `ui-rounded`, falling back to `system-ui`).
  - `system-ui` for body text.
  - A monospace for board numbers (`ui-monospace`).
  - No web font is required.
  - Board numbers use tabular figures.
- **Shape:** 14 px radius for panels, 10 px for buttons, pill-shaped chips. A 2 px solid bottom "shelf" shadow (`#f0dcbb`) on panels gives the toy feel. No blur shadows.

### 10.3 Representative mock-ups (illustrative, not pixel specs)

- [Depot Board refined: moods, desktop and phone](depot-board-redesign-mockups/depot-board-refined-v1.html)
- [Christmas Yu by time of day, the decorated board, Yu's year](depot-board-redesign-mockups/yu-seasons-and-time-of-day.html)
- [Delivery sheet, haul, journey, Settings, Midsummer and solstice scenes](depot-board-redesign-mockups/depot-board-screens-v1.html)
- [Just delivered: the postcard stack](depot-board-redesign-mockups/just-delivered-postcards.html) (2026-12-11)
- Insights · Quota (2026-12-11): [desktop](depot-board-redesign-mockups/insights-quota-1280.html), [phone](depot-board-redesign-mockups/insights-quota-360.html) and [the fit states](depot-board-redesign-mockups/insights-quota-fit-states.html). Illustrative data: "Keeper checks" shows what the line will look like once keeper checks exist.
- [Lucia day crown and gown, Halloween witch hat, night colours for "z z" and bats](depot-board-redesign-mockups/yu-lucia-and-halloween.html) (2026-12-11)

These are HTML fragments made for the design companion. Opened directly they render without its frame styles. Where they disagree with this document (contrast tokens, Yu's prominence, the "8 would match" claim, the "duplicate 6" breakdown), this document wins.

## 11. Accessibility requirements (WCAG 2.2 AA)

1. **Text alternatives (1.1.1):** every Yu drawing, scene and prop is `aria-hidden="true"`. The mood label and bubbles are real text. *Check:* a screen reader on the Board reads "Yu · out of fuel" and the bubble text, and nothing for the drawing.
2. **Use of colour (1.4.1):** every board status has a symbol and words ("▲ NOTHING IN 14 DAYS"). Chips carry a word. *Check:* in a greyscale screenshot every status is still distinguishable.
3. **Contrast (1.4.3, 1.4.11):** all text and component pairs meet the §10.2 ratios. *Check:* automated contrast test over the token pairs as they are used, in light and dark (`web/src/views/contrast.test.ts`, which also rejects a chip foreground used off its chip), plus a manual check of each sky with its bubbles.
4. **Pause, Stop, Hide (2.2.2) and Animation from Interactions (2.3.3):** the Pause animation toggle, the Motion setting, and reduced motion forcing Still. *Check:* with reduced motion on, no element has a running CSS animation (computed `animation-name: none` or paused), no flourish fires during 60 s, and no Lively-only element is present; with Lively and Pause pressed, the same holds.
5. **Three flashes (2.3.1):** no cycle is shorter than 1.2 s.
6. **Info and relationships (1.3.1):** the board is a table, the journey is an ordered list with stop headings, the settings use radio groups and switches with labels.
7. **Keyboard (2.1.1, 2.4.3, 2.4.7):** every action is reachable by Tab. Route reordering has buttons. Focus order follows the reading order in §9.1. The focus indicator is the §10.2 `focus` outline on light surfaces and `focus-on-dark` on the board surfaces. The Yu stage's only focusable elements are its reply buttons, Pause animation and, on phones, the mood label when it links to a fix (§7).
8. **Focus not obscured (2.4.11):** the phone bottom bar and Yu stage never cover the focused element. The Yu stage is not sticky. Below 1024 px the layout reserves the bar's height under the scroll area, so no content can scroll beneath the bar.
9. **Target size (2.5.8):** buttons, chips and nav items are ≥ 24 × 24 CSS px. Primary actions are ≥ 44 px tall on a phone.
10. **Reflow (1.4.10)** requires a usable Board at 320 px without horizontal scrolling. Through 640 px the compact grid keeps route, count and status together where they fit. At 480 px and below use the shorter wording (§9.1 “The phone fold (US-101)”). At 360 × 740 with normal text, everything US-101 names must be above the bottom bar. Double the root font from 16 to 32 px at the same width and verify the route, Holding bay, count, status and haul time can wrap without clipping or overlap. Scrolling vertically is expected. The compact grid visually hides the caption and column headings while keeping both accessible. Explicit table roles preserve the relationships.
11. **Status messages (4.1.3):** unchanged from the admin interface design. Yu's bubbles are not live regions.
12. **Ill (2026-12-11):** "Yu · ill" and the Ill bubbles are text; the face, tint and thermometer are inside the `aria-hidden` drawing and carry no meaning of their own (1.1.1, 1.4.1). The paler body and green face are decorative: no text sits on them, and the face features stay `ink` on the pale face (about 15:1). The bubbles keep the §10.2 bubble colours. [Read why] and [Open haul {id}] are links with visible text and ≥ 24 × 24 px targets (2.5.8); [Read why] moves focus to the "Haul failed" heading (2.4.3). *Check:* on a failed haul a screen reader reads "Yu · ill", "Haul 109 failed while discovering new videos.", "I couldn't tell what went wrong." and "Read why", and nothing for the drawing; with reduced motion Yu has no running animation.
13. **Next haul (2026-12-11):** the Board's "Next haul …" line and Yu's Ready bubble are text and name the zone whenever it differs from the schedule zone, so the time is never heard or seen without it (1.3.1). The line is a link with its text as name and a target ≥ 24 px tall (2.4.4, 2.5.8). It is not a live region; a re-read that changes it is not announced. *Check:* in a browser set to America/New_York with the schedule in Europe/Oslo, a screen reader reads "Next haul tomorrow at 00:00 · America/New_York time, link" (at 480 px and narrower, "· New York time", §9.1 “The phone fold (US-101)”); with scheduling off, "Scheduling is off, link"; with the zone failing, "▲ Scheduled hauls stopped: the time zone can't be loaded, link", and following it puts focus on the Settings warning block.
14. **Source label and Watch on YouTube (2026-12-11, BR-048):** these follow the admin interface design, “YouTube Attribution — Source Label and Watch on YouTube”:
    - The label's words are visible text before the data (1.3.2).
    - The ⓘ popover is dismissible with Escape, can be hovered, and persists (1.4.13).
    - ⓘ is a button named "About the sources", with `aria-expanded`, whose description is the popover text (4.1.2).
    - Each Watch link's name starts with its visible words, "Watch on YouTube: {title} (opens in a new tab)" (2.5.3).
    - Targets are at least 24 px (2.5.8).
    - No YouTube logo, and "YouTube" is never styled like one.

    *Check:* a screen reader focusing ⓘ on a haul page reads "About the sources, button, collapsed" and "Titles, channel names and durations come from YouTube."; Escape closes the open popover and focus stays on ⓘ.

14. **Yu's look (2026-12-11):** the TV cart and Classic share the same accessibility: the drawing is `aria-hidden`, the mood label and bubbles are text. "Yu's look" is a radio group with a visible legend and visible option labels (SC 1.3.1, 4.1.2); changing it moves no focus and announces nothing beyond the radio state.

## 12. Data sources (no new backend capability needed)

| Element | Source |
|---|---|
| Mood, board queue rows, Haul Now state | `GET /api/overview` (`last_run`, `quota`, `error_count`, `deferred_count`), Haul Now refusal codes |
| Account "needs you" | Settings `authorization_state` (already read by the account views) |
| Board route rows and statuses | `GET /api/routes` (order, enabled, final, `match_count`). The days since the last match come from the route match rates (`getRouteMatchRates`, daily buckets over the last 30 days): the newest bucket with `matched > 0`. No such bucket in 30 days reads "NOTHING IN 30+ DAYS". If the match rates cannot be read, the board omits the "QUIET" and "NOTHING IN {d} DAYS" statuses and Yu's second bubble, and shows only the latest haul's count |
| The latest finished production haul | `GET /api/overview` `last_run` when it is one; otherwise `GET /api/runs` (newest finished scheduled or manual haul) |
| Per-route delivered count in the latest haul | The latest haul's accepted videos with their matched routes (`GET /api/runs/{id}/videos?outcome=accepted`, `route_decisions`) |
| Just delivered (postcard stack, 2026-12-11) | `GET /api/runs/{id}/videos?outcome=accepted`, first page and the list total; later pages while flipping (local reads); title, channel and duration from each video's `current_local_metadata`; the route line and the cover art's route words from ARS-008's list action facts; the cover art computed in the browser from title, channel, route names and `video_id` (no thumbnail URL is used). No published or delivery time is sent |
| Journey | `GET /api/runs/{id}/videos/{videoId}` (decisions, condition audits, actions, causal exclusion, continued actions). No YouTube-backed request: "Added to the playlist of route {nn} · {name}" comes from the recorded decision |
| Test drive this sheet | `POST /api/runs/dry-run` with `draft_configuration` |
| Insights · Channels figures and channel detail (2026-12-11) | A channel-figures read for a period and the trend lengths, owned by the architect (fields listed in the design log, 2026-12-11). No YouTube request |
| Keeper playlists, keeper-check limit, channel trend lengths (2026-12-11) | Settings reads and writes owned by the architect (BR-046); keeper names come from the saved playlist list |
| Agreement gate (2026-12-11) | The agreement state and policy version from the server (BR-047); before agreement no other read is made |
| Playlist pickers (delivery sheet, Backtest, Settings) | The saved list from `GET /api/playlists` (free; ADR-039). YouTube is asked only by `POST /api/playlists/refresh` when the person presses "Load playlists from YouTube" or "Refresh from YouTube" (2026-12-10) |
| Next haul, schedule zone, scheduling off, schedule problems (2026-12-11) | `schedule_status` in `GET /api/overview` and `GET /api/settings` ([ARS-025](/docs/architecture/spec/ars-025-schedule-zone-settings-and-next-run-api.md) §2): `enabled`, `next_run_at`, the zone, and `state` (`on`, `off`, `zone_unavailable`, `expression_invalid`, `no_upcoming_time`; in ARS-025's 2026-12-11 revision). Pages that don't read it never show the schedule Needs you reason. The viewer's zone is the zone the browser reports |
| Proud "seen" marker, Yu & looks settings | Browser local storage |
| Source labels and Watch on YouTube (2026-12-11) | No new data: the label's wording depends only on which fields the section shows, and the link uses each video's ID, which every video response already carries |
| Insights · Quota (2026-12-11, §9.7) | `quota_ledger` per quota day: totals by haul, operation and result with first and last times; totals by hour; the day's first `quota` refusal; the last 14 days' totals. Reading these by day and hour is a new aggregation, owned by the architect. The runs list (`quota_cost`, type) gives the estimate and haul names; `schedule_status` gives the next haul. No schema change until keeper checks need a purpose marker (Insights WP4) |
| Outfit and sky | Device local date and time, the §6.4 calendar, the §6.5 table, computed Easter |

## 13. Suggested future capabilities (not part of this redesign)

- **Near-miss summary per route:** for example "all 11 failed duration longer than 10 min". It would let Yu explain *why* a route is quiet. It needs aggregation over decisions that does not exist today. Owner: product owner, then specifier and architect.
- ~~**Next scheduled haul time**~~ *(moved into the design on 2026-12-11; see §9.1 and §6.3)*: BR-016 AC6 and AC7 now require the server to report the next scheduled start in a stored schedule zone. Earlier text: "the server would report its next firing time (it alone knows its time zone and last firing), so the Board header and Yu's Ready bubble could say "Next haul {time}" (§9.1). Owner: architect." The server-side read is still the architect's.
- **Thumbnails for run videos:** not wanted (owner decision): the Board and the Journey show Yu cover art (§9.1). ADR-044, which would have provided the stored thumbnail URL, is parked.
- **Published time for run videos:** the same endpoints send no published time, so the Journey's "Picked up" stop has none. Owner: architect.
- **Kept videos on the channel detail:** a list of a channel's videos counted as kept, with their counted-at dates (BR-046 stores the marks). Not designed; owner: product owner, then architect.
- **Duplicate count per haul:** the haul summary has no separate duplicate count, so the board shows only Turned away and No entry.
- **Language setting:** English only for now (owner's decision, 2026-12-09).

## 14. Engineering economy

- Build Yu once as a single SVG component taking `mood`, `outfit`, `prop`, `size`, `motion` and *(2026-12-11)* `look` (`tv-cart` | `classic`) props; the body and wheel layers switch on `look`, everything else is shared. Outfits and props are small separate SVG groups. A new season is one new group and one calendar row.
- Move all colours, radii, shadows and type into CSS custom properties (§10.2). Replace per-view inline styles with a small set of shared components: `YuStage`, `Bubble`, `Board` and `BoardRow`, `Panel`, `Chip`, `Switch`, `SegmentedControl`, `Button`, `CountStrip`, `JourneyStop`, and *(2026-12-11)* `SourceLabel` (visible text plus the ⓘ button and popover) `WatchOnYouTube`, and *(2026-12-11, §9.7)* `DayPicker` and `StackBar` (the activity bars and the hour chart).
- Keep the existing views' logic, API calls, tests and accessible-name rules. Most of the work is layout and component replacement, plus the §4 text substitutions (updating test expectations for "run" → "haul").
- No route path, API or schema change.

## 15. Open questions

None block implementation. For the implementer to confirm: that the route match rates endpoint supports daily buckets over 30 days (§12). A fallback is defined if it can't be read.
