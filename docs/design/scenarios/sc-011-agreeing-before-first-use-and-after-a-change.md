---
type: scenario
title: "SC-011: Agreeing before first use and after a change (Phone and desktop)"
description: "Design scenario SC-011: on an upgraded installation the owner meets the agreement screen from a deep link, reads the privacy policy, agrees and lands on the page they asked for; scheduled hauls wait until then; a later policy change asks again before the new data use starts."
tags: [design, scenario, sc-011, privacy, terms, compliance]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# SC-011: Agreeing before first use and after a change (Phone and desktop)

**Context:** YuHaul has just been upgraded to the release with terms of use and a privacy policy (version 1). Routes, settings and a nightly schedule already exist. The owner taps a bookmark to a haul on their phone.

**Goal:** Understand what YuHaul does with their data, agree, and get back to what they were doing.

**Task sequence:**
1. The bookmark opens "Before you start" instead of the haul, with no navigation bar. Yu holds a clipboard: "Hi, I'm Yu. Before I haul anything for you, here's how I handle your data."
2. "In short" lists, in five or six lines, what YuHaul reads, changes, keeps and shares, what the browser stores, and that access can be removed at Google.
3. The screen says: "Until you agree, YuHaul does nothing for you, and scheduled hauls don't start. Your routes and settings stay as they are."
4. The owner opens "Read the privacy policy". It shows "Version 1 · effective {date}", with sections for every required topic, and ends with the consent sentence and "Agree and continue".
5. The owner presses "Agree and continue". It reads "Saving…", then the haul from the bookmark opens with focus on its heading.
6. Later, the footer of any page (and the More sheet on the phone) opens the privacy policy, which now says "You agreed to version 1 on {date}."
7. Weeks later version 2 adds keeper checks. On the next visit the owner sees "The privacy policy has changed" with "What changed in version 2: YuHaul now reads your keeper playlists to count the videos you keep, and stores a kept count per channel." The owner agrees; keeper checks begin only after that.

**Observable success:** before agreement no page other than the agreement screen and the two documents is shown and no scheduled haul starts; after agreement the requested page opens; the documents are reachable from every page on phone and desktop; the agreed version and time are recorded and survive a restart; a new data use starts only after agreement to the version that describes it.

**Failure and edge branches:**
- **Recording the agreement fails:** "Couldn't record your agreement. Nothing was changed. Try again." appears under the button, focus stays on it, and the agreement screen remains.
- **YuHaul can't tell whether the owner agreed** (the read fails): Yu is offline with "Try again"; neither the agreement screen nor the app is shown.
- **The owner doesn't agree:** they close the page; YuHaul keeps doing nothing for them, and the next visit shows the same screen.
- **The policy changes while a page is open:** the next action that needs agreement shows the agreement screen in place.

## Derived from

- [US-024: Know and agree to what YuHaul does with my data](../user-stories/us-024-know-and-agree-to-what-yuhaul-does-with-my-data.md)
- [BR-047 — Terms of Use and Privacy Policy](/docs/requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)
