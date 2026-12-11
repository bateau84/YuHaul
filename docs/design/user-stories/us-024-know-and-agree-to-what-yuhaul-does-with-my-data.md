---
type: user-story
title: "US-024: Know and agree to what YuHaul does with my data"
description: "User story US-024: before using YuHaul, and again whenever the privacy policy changes, the owner learns in plain words what YuHaul reads, changes, keeps and shares, can read the full terms of use and privacy policy at any time, and agrees with one deliberate action."
tags: [design, user-story, us-024, privacy, terms, compliance]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

# US-024: Know and agree to what YuHaul does with my data

- **Actor:** the YuHaul owner (the only user), at first use and after each privacy policy change; on a phone or a desktop.
- **Context:** YuHaul uses the YouTube API, so its users must be told what it does with their data and must agree before using it (YouTube API Services Developer Policies §III.A).
- **Trigger:** the owner opens any YuHaul page while no agreement to the current privacy policy is recorded.
- **Desired outcome:** the owner understands in under a minute what YuHaul reads from YouTube, what it changes, what it keeps and for how long, what it shares, what the browser stores and how to remove YuHaul's access; can read the full terms of use and privacy policy; and agrees, or knows what not agreeing means.
- **Observable success:** before agreement only the agreement screen and the two documents are shown, and the screen says that scheduled hauls don't start until the owner agrees; after "Agree and continue" the page the owner asked for opens; the two documents can be opened from every page afterwards; when the policy changes, the owner sees what changed and agrees again before the new use of data starts.
- **Source:** Anchor (personal tool using the YouTube API); YouTube API Services Developer Policies §III.A.

## Design specification

Realized by “Terms of Use, Privacy Policy and Agreement” in the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md). Scenario: [SC-011](../scenarios/sc-011-agreeing-before-first-use-and-after-a-change.md).

## Derived from

- [BR-047 — Terms of Use and Privacy Policy](/docs/requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)
