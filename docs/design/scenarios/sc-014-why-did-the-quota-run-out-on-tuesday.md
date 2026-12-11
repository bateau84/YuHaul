---
type: scenario
title: "SC-014: Why did the quota run out on Tuesday? (Phone, then desktop)"
description: "Design scenario SC-014: on Friday afternoon the owner checks today's quota and the next haul's fit on a phone, then on a desktop opens Tuesday 8 Dec, the day the quota ran out, and sees which haul hit the limit, which calls cost the most and what failed; edge branches cover the quota day changing while the page is open, a tight fit and a failed read."
tags: [design, scenario, sc-014, quota, insights]
status: accepted
timestamp: 2026-12-11T00:00:00Z
relationships:
  stories: [docs/design/user-stories/us-027-know-where-my-quota-went.md]
  design: docs/design/design-spec/depot-board-redesign.md
---

# SC-014: Why did the quota run out on Tuesday? (Phone, then desktop)

**Context:** it is Friday 11 Dec, 15:40 in Oslo. The daily limit is 10,000 units, and YouTube's quota day starts at midnight Pacific Time (09:00 in Oslo). On Tuesday 8 Dec Yu was out of quota in the afternoon. Hauls run on a schedule, the next at 18:00.

**Goal:** know whether tonight's haul will fit, and understand what used up Tuesday's quota.

**Task sequence:**
1. On the phone the owner opens Insights · Quota. Yu says "Plenty of quota left: 9,208 units until 09:00. The 18:00 haul usually needs about 400." The tiles read Daily limit 10,000, Used 792, Left 9,208 and Resets 09:00 tomorrow. Under them: "✓ Yes. The 18:00 haul should fit."
2. Further down, the quota day picker shows two rows of seven days. **Tu 8** has a full red bar with "used up" under it.
3. Later, on a desktop, they choose **Tu 8**. Focus stays on the button, and the page says once "Showing Tue 8 Dec: 10,000 units used."
4. The panel reads "Tue 8 Dec: the quota was used up at 15:12. YouTube refused the first call at 15:12, during haul 105."
5. **Who spent it** lists hauls 103 to 106 with their units, and haul 105 shows "◷ 38 calls · 38 units" under "Didn't succeed". **Where it went** opens with "Adding videos to playlists costs 50 units each, so that day's 182 additions used 91 % of what was spent." They open haul 105 from its link.

**Observable success:**
- The fit answer names the next haul's time.
- The chosen day shows when the quota ran out and in which haul.
- Every call is named in plain words with its cost.
- Refused calls are counted at 1 unit each and listed apart from successful calls.
- The URL keeps the chosen day.
- Nothing claims a call was retried or later succeeded.

**Failure and edge branches:**
- **The quota day changes while the page is open:** at 09:01 the page reads again. If today was shown, it now shows the new day with Used 0, and the picker's newest day becomes "Today". The page says once "A new quota day started at 09:00." If Tue 8 Dec was chosen, it stays chosen.
- **Tight:** with 610 units left and a biggest recent haul of 905, the panel reads "◷ The 18:00 haul may not fit." and Yu says "Quota is getting low: 610 units left until 09:00. The 18:00 haul may not fit." The panel adds: "If it runs out, videos it has found but can't check or deliver wait in the holding bay. The first haul after the reset picks them up and scans the channels this one didn't reach."
- **A past day doesn't load:** "Failed to load Tue 8 Dec. Check your connection and try again." with Retry, which gets focus. The picker stays usable.
- **Nothing used yet** (just after the reset): the chart says "Nothing has used quota today yet." and the fit answer still shows.

## Derived from

- [US-027: Know where my quota went and whether the next haul will fit](../user-stories/us-027-know-where-my-quota-went.md)
