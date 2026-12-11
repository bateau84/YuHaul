---
type: requirement
title: BR-048 — YouTube Attribution and Own-Content Disclosure
description: Every view that shows YouTube data carries a short plain-text label naming YouTube next to that data, with the full explanation on demand, offers Watch on YouTube per video, uses no YouTube logo, and discloses YuHaul's generated cover art as its own
tags: [requirement, compliance, youtube-policy, branding, attribution, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-048 — YouTube Attribution and Own-Content Disclosure

**Status:** accepted
**Priority:** MUST

Mandatory external obligation (YouTube API Services Developer Policies §III.F.2.a–b). The form of the credit and the absence of a logo are the owner's decisions.

**In plain words.** Wherever YuHaul shows something that came from YouTube, such as a video title or a channel name, the same view says so with a short label, "from YouTube ⓘ"; the ⓘ explains in full which data comes from YouTube. Each video also gets a "Watch on YouTube" link, while clicking its title still opens its Journey inside YuHaul. YuHaul shows no YouTube logo. Where YuHaul shows its own generated cover art, the label says so too: "from YouTube · art by YuHaul ⓘ". For example, a haul's video list shows the label in its heading row, "Watch on YouTube" beside each video, and the list's rows below.

## Statement

The system SHALL make clear, in every page or view that displays data from YouTube, that YouTube is the source of that data, by a plain-text label next to the data and a link to each video on YouTube, and SHALL make clear that content YuHaul creates itself, such as its generated cover art, does not come from YouTube. It SHALL NOT display a YouTube logo.

## Acceptance criteria

1. **Per view, next to the data.**
   - Every page, view, dialog or panel that displays YouTube data (video titles, channel names, playlist titles, or any other text or image obtained from YouTube) contains a label naming YouTube as the source (AC2).
   - The label is in the same view and visible without any interaction (not in a tooltip, collapsed section, footer of another page or separate page). It is placed with the YouTube data it credits, directly above, beside or below the list, table, card or field showing it, and before that data in reading order. Only the longer explanation may sit behind the ⓘ.
   - **Page heading that is itself YouTube data** (the Journey, the video page, the channel detail): the label comes directly after that heading, as the first content under it, so the heading stays first on the page and heading navigation still works. All other YouTube data in that view comes after the label.
   - **Identifiers are not YouTube data for this purpose.** A video ID or channel ID shown on its own is an identifier, not data that needs the label. A view that shows only IDs and Watch on YouTube links (for example the Re-queue stranded videos view) needs no label.
   - A single credit for the whole application, such as one in a global footer or an About page, does not satisfy this.
   - Falsified by: any view showing a YouTube title or channel name with no label in that view.
2. **Wording.** The credit has two parts.
   - **Visible label (required).** A short plain-text label that names YouTube, visible without any interaction, for example "from YouTube ⓘ", or "from YouTube · art by YuHaul ⓘ" where cover art is shown (AC5). It may be in a muted secondary text style, like other secondary text in the interface, provided it keeps readable contrast (WCAG 2.2 AA text contrast) and the interface's typeface. It has no YouTube colour, logo-like typeface or weight, border, badge, background shape or icon attached to the word "YouTube" that would make it look like a logo or brand mark. The ⓘ is an ordinary information control, not part of the name.
   - **Full explanation (on demand).** Activating the ⓘ by hover, keyboard focus, click or tap reveals plain text saying which data comes from YouTube and which content is YuHaul's own, adjusted to what the view shows, for example "Titles and channel names come from YouTube. Cover art is drawn by YuHaul." The control is reachable and operable by keyboard and touch, has an accessible name (for example "About the sources"), and the revealed text is available to screen readers and stays until dismissed (WCAG 2.2 SC 1.4.13).
   - Neither part claims YouTube as the source of something YuHaul computed or created.
3. **No YouTube logo.** YuHaul displays no YouTube logo, icon, play-button mark or other YouTube brand graphic anywhere, including in labels and links.
4. **Watch on YouTube, per item.** Each video shown with YouTube data in a list, table, card or detail view has a link labelled "Watch on YouTube" that opens that video on YouTube. Its accessible name starts with the visible words (WCAG 2.2 SC 2.5.3) and names the item: "Watch on YouTube: {title} (opens in a new tab)", or "Watch on YouTube: video {id} (opens in a new tab)" when no title is held; "(opens in a new tab)" only when it does. Activating the video's title still opens its Journey (decision detail) in YuHaul; the YouTube link is separate and distinct. Where only a channel is shown, the channel may link to its YouTube page with the same naming rule; this is optional.
   - **Stacks and carousels.** Where a component shows one video in focus at a time and previews the following ones (for example the Board's postcard stack, with cards fanned behind the top card and a list of the next titles), the video in focus has the link and the previews need none, provided every previewed video gets the link when it comes into focus, and each preview either brings its video into focus or does nothing. A preview that opens the Journey or YouTube directly is an item in its own right and has its own Watch on YouTube link. The source label (AC1) covers the whole component, previews included.
5. **YuHaul's own cover art is disclosed.**
   - *Cover art* is YuHaul's generated, per-video Yu cover art. A placeholder icon that is the same for every video (such as the parcel icon in an empty thumbnail frame) is not cover art and needs no disclosure.
   - Wherever cover art is shown, the view's always-visible label also says it is YuHaul's own, for example "from YouTube · art by YuHaul ⓘ"; the full sentence ("Cover art is drawn by YuHaul.") may sit behind the ⓘ (AC2). Cover art is never presented as a YouTube thumbnail (§III.F.2.b).
   - The own-figures statement of [BR-045](br-045-channel-keep-funnel-and-trend.md) AC11 is a further case of the same rule.
6. **YouTube data beside YuHaul's own data.** Where a view shows YouTube data alongside data YuHaul computed or created (counts, outcomes, rates, cover art), the attribution (AC1–AC2) and the disclosure (AC5, BR-045 AC11) are both present, and neither suggests that the other's content has the other's source. Where YouTube names sit next to YuHaul's own figures or outcomes (for example the Insights channel table, where channel names are the only YouTube data), the visible label names only the YouTube data, such as "names from YouTube" or "channel names from YouTube", never a bare "from YouTube" that could be read as covering the figures. Falsified by: a label in such a view whose words could apply to the figures.
7. **Interpretation of the branding requirement.** §III.F.2.a asks clients to make YouTube's role clear "by displaying YouTube Brand Features" according to the YouTube Branding Guidelines, which describe logos. YuHaul's interpretation, chosen by the owner, is a plain-text label naming YouTube next to the data, without a logo. Revisit this criterion if YouTube indicates otherwise, for example in an audit, a compliance notice or a change to the Developer Policies or Branding Guidelines.

## Verification semantics

- Inventory every view that shows YouTube data (at least: Board, haul list and haul detail, Journey/decision detail, Videos search, Insights channel table and channel detail, Errors and Deferred queues, route editor and Settings playlist pickers, keeper playlists). In each, the label is present, visible without interaction, next to and before the data (or directly after a page heading that is YouTube data), and its wording matches the data shown (AC1–AC2). A view showing only IDs and Watch on YouTube links has none (AC1).
- In each view, the label names YouTube with no interaction, in plain text with readable contrast and no mark-like styling; the ⓘ reveals the full explanation by hover, focus, click and tap, is keyboard and screen-reader accessible, and stays until dismissed (AC2).
- No YouTube logo or brand graphic appears in any view (AC3).
- Each listed video has "Watch on YouTube" whose accessible name starts with the visible words and names the item; its title still opens the Journey. In the postcard stack, only the top card has the link, it follows each flip, every card reaches the top, and no next-title entry opens the Journey or YouTube directly (AC4).
- Where Yu cover art is shown the label says "art by YuHaul"; where only the generic placeholder icon is shown it does not need to (AC5).
- In Insights the label names the YouTube data ("names from YouTube") and not the figures, and the own-figures statement is present (AC6).

## Derived from

- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) §III.F.2.a (any page or feature that displays YouTube content must make clear that YouTube is the source, next to individual content elements where needed) and §III.F.2.b (content not originating from YouTube must not be shown in a way that suggests it does), retrieved 2026-12-11; §III.E.4.h (disclosure of non-YouTube data shown alongside API data), applied in BR-045 AC11. External authority; mandatory.
- **Owner decisions:** text-only attribution with no YouTube logo — AC2, AC3, AC7; plain wording, never stylised — AC2; a "Watch on YouTube" link per video, with titles still opening the Journey — AC4; disclose YuHaul's generated cover art as its own — AC5; a short muted always-visible label with the full explanation on demand — AC1, AC2, AC5.
- AC7 records the owner's interpretation and when to revisit it; the [compliance analysis ARD-002](../../architecture/design/ard-002-yuhaul-youtube-compliance.md) covers data retention and derived data, not branding.
- *Specification choices:*
  - AC1 follows BR-045 AC11 in what counts as a view and in "before the data in reading order"; the label goes after a page heading that is YouTube data so heading navigation keeps working.
  - AC1 treats bare video and channel IDs as identifiers: they say nothing about the content, and every view that shows them beside titles is credited anyway.
  - AC2's readable contrast and WCAG 1.4.13 behaviour keep the muted label and the on-demand text usable; AC4's name order follows WCAG 2.5.3.
  - AC5 limits cover art to YuHaul's generated per-video art; a generic placeholder icon cannot be mistaken for a video's YouTube thumbnail.
  - AC6 names only the YouTube data beside YuHaul's figures, so the label cannot be read as crediting them to YouTube.
  - AC4 makes the channel link optional because the owner asked for a link per video. In a stack or carousel the link follows the video in focus, because the previews are a way to reach the next item, not a list of items; every video can still be watched from YuHaul once in focus.

## Depends on

- [BR-045](br-045-channel-keep-funnel-and-trend.md) (own-figures statement, AC11)
- [BR-047](br-047-terms-of-use-and-privacy-policy.md) (terms of use and privacy policy; the policy says YuHaul uses YouTube API Services)
- [BR-029](br-029-responsive-administration-interface.md) (every view, desktop and mobile)
