---
type: requirement
title: BR-048 — YouTube Attribution and Own-Content Disclosure
description: Every view that shows YouTube titles or channel names credits YouTube in plain text next to that data, offers a Watch on YouTube link per item, uses no YouTube logo, and discloses that YuHaul's generated cover art is its own
tags: [requirement, compliance, youtube-policy, branding, attribution, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-048 — YouTube Attribution and Own-Content Disclosure

**Status:** proposed 2026-12-11. Mandatory external obligation (YouTube API Services Developer Policies §III.F.2.a–b); the form of the credit and the absence of a logo are the owner's decisions of 2026-12-11. Not implemented.
**Priority:** MUST

**In plain words.** Wherever YuHaul shows something that came from YouTube, such as a video title or a channel name, the same view says so in plain words: "Titles and channel names from YouTube". Each video also gets a "Watch on YouTube" link, while clicking its title still opens its Journey inside YuHaul. YuHaul shows no YouTube logo. The parcel pictures YuHaul draws in place of thumbnails are YuHaul's own, and the views that show them say so, so nobody takes them for YouTube images. For example, a haul's video list shows the credit line above the rows, "Watch on YouTube" beside each video, and a note that the cover pictures are YuHaul's own.

## Statement

The system SHALL make clear, in every page or view that displays data from YouTube, that YouTube is the source of that data, by a plain-text credit next to the data and a link to each video on YouTube, and SHALL make clear that content YuHaul creates itself, such as its generated cover art, does not come from YouTube. It SHALL NOT display a YouTube logo.

## Acceptance criteria

1. **Per view, next to the data.** Every page, view, dialog or panel that displays YouTube data (video titles, channel names, playlist titles, or any other text or image obtained from YouTube) contains a credit naming YouTube as the source. The credit is in the same view, visible without any interaction (not in a tooltip, collapsed section, footer of another page or separate page), and placed with the YouTube data it credits: directly above, beside or below the list, table, card or field showing it, before that data in reading order. A single credit for the whole application, such as one in a global footer or an About page, does not satisfy this. Falsified by: any view showing a YouTube title or channel name with no such credit in that view.
   *Amended 2026-12-11 (owner refinement):* the always-visible credit may be a short label, such as "from YouTube ⓘ", with the full explanation available on demand (AC2). The label itself must be in the view, visible without interaction, next to and before the YouTube data it credits; only the longer explanation may sit behind the ⓘ.
2. **Wording.** The credit has two parts.
   - **Visible label (required).** A short plain-text label that names YouTube, visible without any interaction, for example "from YouTube ⓘ", or "from YouTube · art by YuHaul ⓘ" where cover art is shown (AC5). It may be shorter and in a muted secondary text style, like other secondary text in the interface, provided it keeps readable contrast (WCAG 2.2 AA text contrast) and the same typeface as the interface. It has no YouTube colour, logo-like typeface or weight, border, badge, background shape or icon attached to the word "YouTube" that would make it look like a logo or brand mark. The ⓘ is an ordinary information control, not part of the name.
   - **Full explanation (on demand).** Activating the ⓘ by hover, keyboard focus, click or tap reveals plain text saying which data comes from YouTube and which content is YuHaul's own, adjusted to what the view shows, for example "Titles and channel names come from YouTube. Cover art is drawn by YuHaul." The control is reachable and operable by keyboard and touch, has an accessible name (for example "About the sources on this page"), and the revealed text is available to screen readers and stays until dismissed (WCAG 2.2 SC 1.4.13).
   - Neither part claims YouTube as the source of something YuHaul computed or created.
   *Amended 2026-12-11 (owner refinement).* Superseded wording: "The credit is plain text that names YouTube and says which data comes from it, for example "Titles and channel names from YouTube". It is adjusted to the data actually shown in that view (for example "Channel names from YouTube" where only channel names appear) and never claims YouTube as the source of something YuHaul computed or created. It has the same text styling as the surrounding body text: no special colour, typeface, weight, border, background, icon or shape that would make "YouTube" look like a logo or brand mark."
3. **No YouTube logo.** YuHaul displays no YouTube logo, icon, play-button mark or other YouTube brand graphic anywhere, including in credits and links.
4. **Watch on YouTube, per item.** Each video shown with YouTube data in a list, table, card or detail view has a link labelled "Watch on YouTube" that opens that video on YouTube. Its accessible name includes the item, for example "Watch {title} on YouTube" (or the video ID when no title is held). Clicking or activating the video's title still opens its Journey (decision detail) in YuHaul; the YouTube link is separate and distinct. Where only a channel is shown, the channel may link to its YouTube page with the same labelling rule; this is optional.
5. **YuHaul's own content is disclosed.** A view that shows YuHaul's generated cover art (the parcel pictures shown in place of YouTube thumbnails) states in that view, visible without interaction, that these pictures are YuHaul's own and do not come from YouTube (§III.F.2.b). Generated cover art is never presented as a YouTube thumbnail. The own-figures statement of [BR-045](br-045-channel-keep-funnel-and-trend.md) AC11 is a further case of the same rule; one statement per view may cover both cover art and figures if it names both.
   *Amended 2026-12-11 (owner refinement):* a short visible label such as "art by YuHaul", in the same always-visible label as the YouTube credit ("from YouTube · art by YuHaul ⓘ"), satisfies the "visible without interaction" part; the full sentence ("Cover art is drawn by YuHaul.") may sit behind the ⓘ (AC2). The label "art by YuHaul" must be visible without interaction wherever cover art is shown.
6. **Combined with own data.** Where a view shows YouTube data alongside data YuHaul computed or created (counts, outcomes, rates, cover art), the attribution (AC1–AC2) and the disclosure (AC5, BR-045 AC11) are both present, and neither suggests that the other's content has the other's source.
7. **Interpretation of the branding requirement.** §III.F.2.a asks clients to make YouTube's role clear "by displaying YouTube Brand Features" according to the YouTube Branding Guidelines, which describe logos. YuHaul's interpretation, chosen by the owner on 2026-12-11, is a plain-text credit naming YouTube next to the data, without a logo. Revisit this criterion if YouTube indicates otherwise, for example in an audit, a compliance notice or a change to the Developer Policies or Branding Guidelines.

## Verification semantics

- Inventory every view that shows YouTube data (at least: Board, haul list and haul detail, Journey/decision detail, Videos search, Insights channel table and channel detail, Errors and Deferred queues, route editor and Settings playlist pickers, keeper playlists). In each, the credit is present, visible without interaction, next to and before the data, and its wording matches the data shown (AC1–AC2).
- In each view, the short label names YouTube with no interaction, in plain text with readable contrast and no mark-like styling; where cover art is shown it also says "art by YuHaul"; the ⓘ reveals the full explanation by hover, focus, click and tap, is keyboard and screen-reader accessible, and stays until dismissed (AC1, AC2, AC5).
- No YouTube logo or brand graphic appears in any view; the credit's styling matches body text (AC2–AC3).
- Each listed video has "Watch on YouTube" with an item-specific accessible name that opens the video on YouTube; its title still opens the Journey (AC4).
- Each view showing generated cover art states that it is YuHaul's own (AC5); in views with YuHaul figures, the own-figures statement is also present (AC6).

## Derived from

- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) §III.F.2.a (any page or feature that displays YouTube content must make clear that YouTube is the source, next to individual content elements where needed) and §III.F.2.b (content not originating from YouTube must not be shown in a way that suggests it does), retrieved 2026-12-11; §III.E.4.h (disclosure of non-YouTube data shown alongside API data), already applied in BR-045 AC11. External authority; mandatory.
- **Owner refinement 2026-12-11:** a short muted always-visible label ("from YouTube ⓘ", "from YouTube · art by YuHaul ⓘ") with the full explanation on demand — AC1, AC2, AC5 amendments. *Specification choices:* readable contrast and the WCAG 1.4.13 behaviour of the revealed text, so the on-demand part stays usable.
- **Owner decisions 2026-12-11** (relayed after research): text-only attribution, no YouTube logo — AC2, AC3, AC7; wording "Titles and channel names from YouTube", plain, never stylised — AC2; a "Watch on YouTube" link per item, with titles still opening the Journey — AC4; disclose that the generated cover art is YuHaul's own — AC5.
- AC7 records the owner's interpretation and when to revisit it; the [compliance analysis ARD-002](../../architecture/design/ard-002-yuhaul-youtube-compliance.md) covers data retention and derived data, not branding.
- *Specification choices:* AC1's list of what counts as a view, and "before the data in reading order", follow BR-045 AC11 so the two statements behave alike; AC2 lets the credit name only the data actually shown; AC4 makes the channel link optional because the owner asked for a link per item (video).

## Depends on

- [BR-045](br-045-channel-keep-funnel-and-trend.md) (own-figures statement, AC11)
- [BR-047](br-047-terms-of-use-and-privacy-policy.md) (terms of use and privacy policy; the policy says YuHaul uses YouTube API Services)
- [BR-029](br-029-responsive-administration-interface.md) (every view, desktop and mobile)
