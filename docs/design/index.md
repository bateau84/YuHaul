# Design

## Current design

- [YuHaul admin interface design specification](design-spec/yuhaul-admin-ui-design.md): the single current human-facing design for the web admin interface. It holds the experience context, lists the user stories (US-001 to US-027) and scenarios (SC-001 to SC-014) kept in their own files below, every view, the detailed behavior of each feature, accessibility requirements, visual semantics and design decisions. Since 2026-12-09 it also contains the four amendments listed below, since 2026-12-10 the playlist picker design for ADR-039 (“Playlist Pickers — Saved List and Explicit Refresh”), and since 2026-12-11 the channel figures, keeper playlists, the terms and privacy agreement (the Advisory System is retired), the schedule's time zone and YouTube attribution.
- [Depot Board redesign](design-spec/depot-board-redesign.md): the accepted visual, navigation and vocabulary redesign (departures board, the mascot Yu with state-driven moods, seasonal outfits and time-of-day sky; "run" becomes "haul" on screen; nine navigation items become five). It amends presentation only; behavior stays as defined in the admin interface design. Its stories are US-101 and US-102 and its scenarios SC-101 to SC-104, listed below. Yu has an **Ill** mood for a failed haul (§6.2, §6.3, §7), and the Board shows "Next haul" in the viewer's time zone (§6.3, §9.1).
  - Status: design accepted by the owner on 2026-12-09 and built in `web/`: tokens and shared components; Yu with moods, outfits, sky and motion on every page's Yu stage; five-item navigation; Settings → "Yu & looks"; the Board, Hauls list and haul detail, Journey, Routes order strip and delivery sheet with "Test drive this sheet"; the Ill mood and the Board's Next haul; the §4 vocabulary; and the restyled Videos, Insights (Channels, Trends, Quota), Errors, Backtest, History and Not found pages. Settled minor decisions are in the [design log](log.md).
  - Illustrative mock-ups (HTML fragments; the design specification wins where they differ): [moods, desktop Board and phone](design-spec/depot-board-redesign-mockups/depot-board-refined-v1.html), [Christmas by time of day and Yu's year](design-spec/depot-board-redesign-mockups/yu-seasons-and-time-of-day.html), [delivery sheet, haul, journey, Settings](design-spec/depot-board-redesign-mockups/depot-board-screens-v1.html).

- [YuHaul design: visual identity, principles and design authority](../../DESIGN.md) (repository root `DESIGN.md`): the visual identity and design principles, which representation owns each design concern (OKF documents, the CSS tokens in `web/src/index.css`, React, Elyx, browser validation), and how to inspect and propose interface changes.
  - [Elyx design project](elyx/): the implemented interface as renderable design files built from the real React components, with no redrawn components or token copies. `board.elyx` shows the Depot Board in representative states at desktop and phone sizes through the design-time wrapper `web/src/elyx/DesignApp.tsx`; `yu.elyx` shows every Yu variant from `web/src/yu/Yu.tsx`. The [Board qualification checks](../../DESIGN.md#board-qualification) cover the direct renderer import, saved frame dimensions, clocks, motion and scenario links, quota reset boundaries, desktop Pause and mood offsets in Elyx against Chromium, and browser checks for link targets, enlarged text, the offline alert and the phone fold.

### Topics in the admin interface design

- YouTube attribution (BR-048; owner decisions of 2026-12-11): every section showing YouTube titles, channel names or playlist names carries a muted "from YouTube ⓘ" label ("names from YouTube ⓘ" on Insights and playlist sections), whose ⓘ opens the details on hover, focus, click or tap; each video has "Watch on YouTube ↗" while titles keep opening the Journey; no YouTube logo (US-026, SC-013, DD-30).
- Insights · Quota (owner approval of 2026-12-11; Depot Board redesign §9.7): today's limit, used, left and reset; "Will the next haul fit?" (seven states; the estimate rules and the holding-bay sentence follow ADR-047 and ARS-026); a 14-day quota day picker; hour by hour; who spent it, by haul; where it went, by activity and call with plain names and units per call; calls that didn't succeed; Yu's page bubble.
- Settings → Schedule and its time zone (BR-016 AC6, AC7; owner decision of 2026-12-11, the schedule follows the browser's time zone): the zone line ("Times are in Europe/Oslo (UTC+01:00 now)", or the server's zone on an upgraded installation until the owner chooses), the next haul in the schedule zone and, when different, this browser's zone, the checkbox "Use this browser's time zone ({zone})" applied only by **Save schedule** (save-on-blur retired), refusal of an unrecognised zone with nothing changed, and focus and announcements; on the Board "Next haul {day} at {clock}" in the viewer's zone (named when it differs, "Scheduling is off." when off) and Yu's "All quiet. Next haul at {clock}." (US-025, SC-012, DD-26, DD-27).
- Time format (2027-01-02): Settings → Yu & looks chooses Default / 12-hour / 24-hour for app-generated wall-clock display only. Default preserves locale behavior; schedules and quota reset semantics remain unchanged (§9.5).
- Channel figures replace channel advisories (BR-044, BR-045; owner decisions of 2026-12-11): Insights · Channels shows, for a stated period (default all time), picked up, delivered, kept, kept of picked up and kept of delivered with their counts, duplicates and duplicate share, and a two-period delivery or keep trend as text, every column sortable with *not measured* / *no data* last; one keep line gives "kept as of …" or the reason kept is not measured; a statement that these are YuHaul's own figures, not YouTube's; no colour, badge or judgement; cards below 1024 px; the channel detail shows the same figures and the trend's two periods. The Advisory System, its badges and actions, Scenario 6 and US-017 are retired (SC-009, DD-22, DD-23). Built, except kept and the two keep rates, which show *not measured* until keeper checks exist.
- Keeper playlists (BR-046): Settings → Keeper playlists (formerly Retention playlists) with Counting / Not counting and last-checked lines, pickers that keep keeper and delivery playlists apart, the delivery sheet's refusal, the daily limit for keeper checks and the "Keeper checks" quota category; Settings → Channel trend for the trend lengths (US-023, SC-010, DD-24). Not built in the current code, except Settings → Channel trend; Settings still shows Retention playlists.
- Terms of use, privacy policy and agreement (BR-047): an in-place agreement screen with Yu until the current policy is agreed (scheduled hauls wait), the two documents reachable from every page's footer, the phone More sheet and Settings, re-agreement on change, and a draft structure for the documents' required content; the owner supplied the contact address (privacy@internettledelsen.net, 2026-12-11) and still approves the text before release (US-024, SC-011, DD-25). Not built in the current code.
- Playlist pickers read YuHaul's saved playlist list and never ask YouTube on viewing (ADR-039): one "Load playlists from YouTube" / "Refresh from YouTube" line per editing surface (delivery sheet, Backtest, Settings → Retention playlists), the list's "as of" time, "Playlist {id}" and "(not in the list)" for a saved playlist the list can't name, refresh outcome messages (quota with reset time, not connected, YouTube failure, local failure, unconfirmed), first use and the empty account (SC-008, DD-21).
- Account access renewal and safe recovery (US-001/SC-007; expiry alone is not reconnect-required), current/local run-video recognition and explicit unavailable context (not historical input; generic exclusions remain incomplete), Run Now recorded progress/closure (unknown discovery counts, saved phase/status, stale recovery, quota distinction), fixed duplicate-continuation Settings copy, recorded-history labeling, mode-aware simulation inspection labels/badge interpretation, and state-aware empty simulation copy (completed dry-run zero selection versus unknown, loading, running and failed states); US-011/US-012 earlier same-YuHaul production-outcome comparison remains accepted future-target design deferred from first-use launch.
- Playlist-capacity run evidence, exact-target waiting work and read-only eviction history under BR-040/041 and OC-007. Not built in the current code.
- Partial channel scans, all-attempted-source failure and read-only permanent source errors for the Run 52 correction.
- The Errors list Category and Reason wording by diagnostic code with a `Technical details` support code, and the shared confirmation-dialog backdrop and size.
- How live and upcoming videos skipped under BR-042 read in run inspection, the Deferred tab and its filter, the videos page and simulations. Not built in the current code.
- Run/decision playlist confirmation: authorization-pending work, unknown provider application, guard-only evidence, legacy unavailable details and safe account-status navigation without replay controls.
- Causal exclusion attribution in run lists and decision detail, including permitted configured values and explicit incomplete legacy and unresolvable-reference states.
- Run Now resume after a time limit (BR-017 AC7–12): resumed-run acknowledgement, exact refusal copy for active-run, unresumable-run and unavailable cases, and the Run Detail interrupted-run explanation.
- Discarding a run that Run Now cannot resume (BR-017 AC13–21): the “Discard run {id}” control in the refusal and on Run Detail, its confirmation dialog, acknowledgement and refusals, and a naming rule that keeps it apart from the deferred queue's “Dismiss” button (renamed from “Discard”). Unfinished videos go to the deferred queue for the next run.
- The Videos page (BR-038): finding a video by title, video ID or YouTube link, the permanent held-title notice, input messages, paged results and the video view with simulation labelling, plus the “Unavailable on YouTube” outcome copy and the “Re-queued by user” reason label.
- The re-queue stranded videos screens (BR-037): the Deferred-tab control, the preview with counts and blocked list, confirmation, acknowledgement, refusals and the paged Deferred tab.
- The copy for BR-039: “Continues run N's decision” on Run Detail, the route statistics note, the refused retry of a final video, closed queue rows, the dismiss-only unreadable-decision entry, and the video-search unreadable-text and rejected-page messages.
- Compact one-line route results on the Run Detail video list (outcome plus short reason, with a Details disclosure for the full record) and the short comparison vocabulary used by them.
- Marking a stuck legacy run as ended (BR-036): the “Mark run {id} as ended” control on Run Detail when `run.endable` is true, its confirmation, acknowledgement, refusals and final display, kept distinct from Stop and Discard.
- Stopping an active run (BR-035): the “Stop run {id}” control for any active run including simulations, its confirmation, acknowledgement, “Stopping” state, “Stopped by user” final status and refusals.
- Route identity with an always-visible short UUID beside every route name, and duplicate route names allowed (folded from the route identity amendment on 2026-12-09).
- Loading, fetch-error and retry states for every list view (folded from the list fetch error amendment on 2026-12-09).
- Direct SQLite corpus import and the “Last corpus import” recency display in Settings (folded from the corpus import and recency amendments on 2026-12-09).

## User stories

Extracted word for word from the design specification on 2026-12-09. The specification's User Stories section lists them under its original groups.

- [US-001: Connect YouTube Account](user-stories/us-001-connect-youtube-account.md)
- [US-002: Import Historical Corpus](user-stories/us-002-import-historical-corpus.md)
- [US-003: Create a New Route](user-stories/us-003-create-a-new-route.md)
- [US-004: Configure Route Exclusions](user-stories/us-004-configure-route-exclusions.md)
- [US-005: Set Route as Final](user-stories/us-005-set-route-as-final.md)
- [US-006: Reorder Routes](user-stories/us-006-reorder-routes.md)
- [US-007: Adjust Fuzzy Match Threshold](user-stories/us-007-adjust-fuzzy-match-threshold.md)
- [US-008: Inspect Duplicate Provenance](user-stories/us-008-inspect-duplicate-provenance.md)
- [US-009: Start a Processing Run](user-stories/us-009-start-a-processing-run.md)
- [US-010: Run a Dry-Run with Draft Configuration](user-stories/us-010-run-a-dry-run-with-draft-configuration.md)
- [US-011: Backtest Proposed Configuration](user-stories/us-011-backtest-proposed-configuration.md)
- [US-012: Replay History with a Specific Configuration](user-stories/us-012-replay-history-with-a-specific-configuration.md)
- [US-013: Inspect Why a Video Was Rejected](user-stories/us-013-inspect-why-a-video-was-rejected.md)
- [US-014: Understand Processing Outcome States](user-stories/us-014-understand-processing-outcome-states.md)
- [US-015: View Trend Analytics](user-stories/us-015-view-trend-analytics.md)
- [US-016: Evaluate Channel Usefulness](user-stories/us-016-evaluate-channel-usefulness.md) (revised 2026-12-11 for the channel figures)
- [US-017: Review Channel Advisory](user-stories/us-017-review-channel-advisory.md) (superseded 2026-12-11; channel advisories are retired)
- [US-018: Monitor Quota Consumption](user-stories/us-018-monitor-quota-consumption.md)
- [US-019: Triage Failed Processing](user-stories/us-019-triage-failed-processing.md)
- [US-020: Review Deferred Work](user-stories/us-020-review-deferred-work.md)
- [US-021: Review Configuration Changes](user-stories/us-021-review-configuration-changes.md)
- [US-022: Use on Mobile](user-stories/us-022-use-on-mobile.md)
- [US-023: Tell YuHaul where I keep the videos I like](user-stories/us-023-tell-yuhaul-where-i-keep-videos.md) (added 2026-12-11 with keeper playlists)
- [US-024: Know and agree to what YuHaul does with my data](user-stories/us-024-know-and-agree-to-what-yuhaul-does-with-my-data.md) (added 2026-12-11 with the terms of use and privacy policy)
- [US-025: Hauls start at the time I mean](user-stories/us-025-hauls-start-at-the-time-i-mean.md) (added 2026-12-11 with the schedule's time zone)
- [US-026: Know what comes from YouTube, and watch a video there](user-stories/us-026-know-what-comes-from-youtube.md) (added 2026-12-11 with YouTube attribution)
- [US-027: Know where my quota went and whether the next haul will fit](user-stories/us-027-know-where-my-quota-went.md) (added 2026-12-11 with Insights · Quota)
- [US-101: Glance at the depot and know if anything needs me](user-stories/us-101-glance-at-the-depot.md) (Depot Board redesign)
- [US-102: Control how lively Yu is](user-stories/us-102-control-yus-liveliness.md) (Depot Board, including [Yu After Hours postcard art](design-spec/depot-board-redesign.md#yu-after-hours--animated-cover-art))

## Scenarios

Extracted word for word from the design specification on 2026-12-09.

- [SC-001: Morning Coffee Check-in (Mobile, 90 seconds)](scenarios/sc-001-morning-coffee-check-in.md)
- [SC-002: Investigating a Specific Rejection (Desktop, 3 minutes)](scenarios/sc-002-investigating-a-specific-rejection.md)
- [SC-003: Setting Up a New Genre Route (Desktop, 5 minutes)](scenarios/sc-003-setting-up-a-new-genre-route.md)
- [SC-004: Importing Historical Corpus (Desktop, 10 minutes)](scenarios/sc-004-importing-historical-corpus.md)
- [SC-005: Backtest Before Adding a Route (Desktop, 10 minutes)](scenarios/sc-005-backtest-before-adding-a-route.md)
- [SC-006: Quota Exhaustion During a Run (Desktop, observed passively)](scenarios/sc-006-quota-exhaustion-during-a-run.md)
- [SC-007: Automatic Access Renewal and Account Recovery (Desktop or Mobile)](scenarios/sc-007-automatic-access-renewal-and-account-recovery.md)
- [SC-008: Choosing a playlist from the saved list (Desktop and phone)](scenarios/sc-008-choosing-a-playlist-from-the-saved-list.md) (added 2026-12-10 with the saved playlist list)
- [SC-009: Is this channel worth it? (Desktop and phone)](scenarios/sc-009-is-this-channel-worth-it.md) (added 2026-12-11 with the channel figures)
- [SC-010: Choosing a keeper playlist (Desktop)](scenarios/sc-010-choosing-a-keeper-playlist.md) (added 2026-12-11 with keeper playlists)
- [SC-011: Agreeing before first use and after a change (Phone and desktop)](scenarios/sc-011-agreeing-before-first-use-and-after-a-change.md) (added 2026-12-11 with the terms of use and privacy policy)
- [SC-012: The 06:00 haul that ran at 07:00 (Desktop, then a phone abroad)](scenarios/sc-012-the-six-oclock-haul-that-ran-at-seven.md) (added 2026-12-11 with the schedule's time zone)
- [SC-013: Where did this title come from? (Phone, then keyboard and screen reader)](scenarios/sc-013-where-did-this-title-come-from.md) (added 2026-12-11 with YouTube attribution)
- [SC-014: Why did the quota run out on Tuesday? (Phone, then desktop)](scenarios/sc-014-why-did-the-quota-run-out-on-tuesday.md) (added 2026-12-11 with Insights · Quota)
- [SC-101: Christmas morning, quota used up](scenarios/sc-101-christmas-morning-out-of-quota.md) (Depot Board redesign)
- [SC-102: Why was this video turned away, and test-drive a fix](scenarios/sc-102-why-was-this-video-turned-away.md) (Depot Board redesign)
- [SC-103: Reduced motion and a screen reader](scenarios/sc-103-reduced-motion-and-screen-reader.md) (Depot Board redesign)
- [SC-104: A failed haul makes Yu ill](scenarios/sc-104-a-failed-haul-makes-yu-ill.md) (Depot Board redesign, 2026-12-11)

## Superseded amendments

Each was accepted, is now part of the design specification, and is kept unchanged as a historical record. Do not use them as current design.

- [Corpus import reconciliation to direct SQLite upload](design-spec/amendment-corpus-import-sqlite-reconciliation.md)
- [Settings corpus import recency display](design-spec/amendment-settings-corpus-import-recency-display.md)
- [List view fetch error handling](design-spec/amendment-list-fetch-error-handling.md)
- [Route identity: stable UUIDs and duplicate names](design-spec/amendment-route-uuid-identity-duplicate-names.md)

## Change history

- [Design documentation log](log.md)
