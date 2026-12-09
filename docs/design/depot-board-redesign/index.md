# Depot Board redesign

The admin interface is redesigned as a moving-company "depot". The home page is a departures board: routes in evaluation order, plus the holding bay and error rows, with the videos just delivered underneath. An animated mascot, **Yu**, appears on every page. Yu's mood shows real system state, its outfit follows the calendar (Christmas, Midsummer's Eve, 17. mai and others), and its sky follows the time of day. Navigation goes from nine items to five. This is presentation, navigation and vocabulary only: behavior stays as defined in the [admin interface design](../yuhaul-admin-ui-design.md).

**Status:** design accepted by the owner on 2026-12-09. Partly implemented: wave 1 (tokens, shared components, Yu with moods, outfits, sky and motion, the Yu stage on existing pages, five-item navigation, Settings → "Yu & looks") and wave 2 (the Board, Hauls list and haul detail, Journey, Routes order strip and delivery sheet with "Test drive this sheet", Lively board particles and confetti, the loading Yu) are built in `web/`. The run → haul wording (§4), the remaining restyles (Videos, Insights, Errors, Backtest, History) and the Board's number flip (§8) are not yet implemented. No browser or assistive-technology proof yet.

- [Experience Design](experience-design.md): the authoritative handoff (vocabulary, navigation, Yu's moods, outfits, sky and motion, views, visual tokens, accessibility, data sources).
- Stories
  - [US-101: Glance at the depot and know if anything needs me](stories/us-101-glance-at-the-depot.md)
  - [US-102: Control how lively Yu is](stories/us-102-control-yus-liveliness.md)
- Scenarios
  - [SC-101: Christmas morning, quota used up](scenarios/sc-101-christmas-morning-out-of-quota.md)
  - [SC-102: Why was this video turned away, and test-drive a fix](scenarios/sc-102-why-was-this-video-turned-away.md)
  - [SC-103: Reduced motion and a screen reader](scenarios/sc-103-reduced-motion-and-screen-reader.md)
- Illustrative mock-ups (HTML fragments; the Experience Design wins where they differ)
  - [Moods, desktop Board and phone](mockups/depot-board-refined-v1.html)
  - [Christmas by time of day and Yu's year](mockups/yu-seasons-and-time-of-day.html)
  - [Delivery sheet, haul, journey, Settings](mockups/depot-board-screens-v1.html)
