---
type: requirement
title: BR-047 — Terms of Use and Privacy Policy
description: YuHaul shows terms of use that bind users to the YouTube Terms of Service and a privacy policy the user must agree to before using it, with the content YouTube Developer Policies III.A require, kept true to what YuHaul actually does
tags: [requirement, compliance, privacy, terms-of-service, youtube-policy, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-047 — Terms of Use and Privacy Policy

**Status:** proposed 2026-12-11. Mandatory external obligation (YouTube API Services Developer Policies §III.A), not an owner choice. Not implemented: on 2026-12-11 no requirement covered §III.A, and the web interface on `origin/main` `e8b84be` has no terms of use, privacy policy, YouTube Terms of Service link or Google security-settings link. The policy text itself, including the contact address, is for the owner and the designer to write within these criteria.
**Priority:** MUST

**In plain words.** Every app that uses the YouTube API must tell its users what it does with their data and make them agree before they use it. YuHaul is a private tool, but it is still such an app. So YuHaul shows two short documents, reachable from every page: its **terms of use**, which say that using YuHaul means agreeing to the YouTube Terms of Service, and its **privacy policy**, which says what YuHaul reads from YouTube, what it stores and for how long, what it does with it, what it keeps in the browser, how to revoke YuHaul's access at Google, and whom to contact. The first time the owner opens YuHaul, and again whenever the policy changes to cover a new use of data, they must agree before going on. For example, before keeper-playlist checks ([BR-046](br-046-keeper-playlists-as-keep-signal.md)) start, the policy says that YuHaul reads the keeper playlists and stores per-channel kept counts, and the owner agrees to that version.

## Statement

The system SHALL display terms of use that link to the YouTube Terms of Service and state that using YuHaul binds the user to them, and SHALL require the user to agree to a privacy policy, prominently displayed and always accessible, before the user can use YuHaul's features. The privacy policy SHALL contain everything YouTube API Services Developer Policies §III.A.2 require and SHALL stay true to YuHaul's actual data practice.

## Acceptance criteria

1. **Terms of use and YouTube Terms of Service** (§III.A.1). YuHaul displays a link to the YouTube Terms of Service at <https://www.youtube.com/t/terms>, and its own terms of use state that by using YuHaul users agree to be bound by the YouTube Terms of Service.
2. **Agreement before use** (§III.A.2). Before the user has agreed to the current privacy policy, no YuHaul feature can be used: no page other than the terms of use and the privacy policy is shown, no YouTube account can be connected, and no settings, routes or runs can be changed or started from the interface. Scheduled processing does not start a run while no agreement to the current version is recorded; on an existing installation it resumes, with its saved settings unchanged, once the owner has agreed, and until then the interface says why no scheduled run starts. The agreement records which version was agreed and when, and survives restarts.
3. **Prominent and always accessible** (§III.A.2.a). The privacy policy and the terms of use can be opened from every page of the administration interface, on desktop and mobile ([BR-029](br-029-responsive-administration-interface.md)), without first leaving or completing anything.
4. **Required content** (§III.A.2.b–i). The privacy policy:
   1. says that YuHaul uses YouTube API Services;
   2. refers and links to the Google Privacy Policy at <http://www.google.com/policies/privacy>;
   3. explains clearly and completely what user information, including YouTube API data about the user, YuHaul accesses, collects, stores and otherwise uses, and for how long it keeps each kind (for example authorization tokens, subscriptions and channels, video identifiers and metadata, titles and title fingerprints, playlist identifiers and titles, routing and run history, quota accounting, and the per-channel kept counts and counted marks of BR-046);
   4. explains how YuHaul uses, processes and shares that information, including with internal or external parties, and says so plainly if it shares it with no one other than Google/YouTube through the API;
   5. says whether YuHaul lets third parties serve content, including advertisements;
   6. discloses that YuHaul stores information in the user's browser (it uses the browser's local and session storage for interface preferences and progress) and any cookies or similar technology it or a third party uses;
   7. explains that the user can revoke YuHaul's access to their data at the Google security settings page <https://security.google.com/settings/security/permissions>, with that link, and describes truthfully, beside it, what YuHaul's own ways of removing stored data actually do at the time of that policy version. Today that is only *Disconnect account*: it deletes the stored authorization and asks Google to revoke it; it does not delete routing data, statistics, configuration or other stored YouTube data. The policy does not describe a deletion feature that does not exist. A way for the user to ask YuHaul to delete their stored data (YouTube Developer Policies §III.E.4.g) is a separate, not yet specified obligation listed in the [index](../index.md#open-questions); when it exists, the policy is updated under AC5;
   *Reworded 2026-12-11 after design review:* the earlier wording ("in addition to YuHaul's own way of deleting stored data") assumed a deletion feature that is not specified.
   8. explains how to contact the owner or developer with questions or complaints about YuHaul's privacy practices.
5. **True to practice; re-agreement on change** (§III.A.2.d–e, §III.E.3.c). The policy describes what YuHaul actually does. Before YuHaul starts to access, collect or use data in a way or for a purpose the agreed policy does not cover, the policy is updated and the user must agree to the new version (AC2) before that new use starts. Falsified by: YuHaul reading keeper playlists ([BR-046](br-046-keeper-playlists-as-keep-signal.md)) while the agreed policy version does not mention it.

## Verification semantics

- On a fresh installation, every page except the terms of use and the privacy policy is unavailable until the policy is agreed; account connection is refused before agreement; on an upgraded installation no scheduled run starts before agreement and the interface says why; after agreement and a restart, the agreement and its version are still recorded (AC2).
- From every page, desktop and 320 px wide, the privacy policy and terms of use open directly (AC3); the terms of use contain the binding statement and the YouTube Terms of Service link (AC1).
- Review the policy text against AC4.1–AC4.8 (for AC4.7, its description of deletion matches what Disconnect and any other existing removal feature actually do), and its data inventory against what YuHaul actually stores and the browser storage it uses (AC4.3, AC4.6).
- Publish a new policy version for a new data use: the user is asked to agree again, and the new use does not start before that (AC5).

## Derived from

- Anchor: youtube-discovery-routing.md (single-user personal tool using the YouTube API; the anchor does not exempt YuHaul from the API terms).
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) §III.A.1, §III.A.2 a–i and §III.E.3.c (retrieved 2026-12-11). External authority, binding on any API client; requested by the owner on 2026-12-11 as a check ("it is mandatory, not an owner choice").
- Gap evidence (2026-12-11): no requirement in this bundle covers §III.A; the accepted [compliance analysis ARD-002](../../architecture/design/ard-002-yuhaul-youtube-compliance.md) addresses data retention, not §III.A; a search of `web/src` found no terms, privacy, YouTube Terms of Service or Google permissions link. Browser storage observed: `localStorage` in `web/src/yu/mood.ts`, `web/src/yu/prefs.ts`, `web/src/views/Overview.tsx`; `sessionStorage` in `web/src/yu/prefs.ts`, `web/src/views/SettingsView.tsx`.
- *Specification choices:* AC2 reads "before users can access the API Client's features and functionality" as gating the whole interface except the two documents, and scheduled processing too, because it is a feature acting for the user; the cost is that an upgraded installation runs nothing on schedule until the owner agrees once; AC3 reads "prominently displayed and easily accessible at all times" as reachable from every page; AC4.3's list of data kinds is an example set, not a closed list — the actual inventory governs.

## Depends on

- [BR-001](br-001-secure-youtube-account-connection.md) (account connection happens only after agreement)
- [BR-029](br-029-responsive-administration-interface.md) (reachable on desktop and mobile)
- [BR-048](br-048-youtube-attribution-and-own-content-disclosure.md) (YouTube attribution in every view and disclosure of YuHaul's own content; added 2026-12-11)
- [BR-046](br-046-keeper-playlists-as-keep-signal.md) (a new data use that the policy must cover before it starts)
- The pending §III.E.4.g stored-data deletion follow-up listed under Open Questions in the requirements index (AC4.7 is updated when it exists)
