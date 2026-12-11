---
type: decision
title: ADR-044 — Run-Video Thumbnails From the Stored Thumbnail URL, Released Under the Title's Eligibility
description: "Parked: not adopted (owner decision 2026-12-11, no YouTube thumbnails; Yu cover art instead). Original proposal: the run-video metadata object gains thumbnail_url and thumbnail_url_availability, read from the thumbnail URL Store A already keeps under the 30-day lifecycle; no extra YouTube call, no new storage, no URL built from the video ID; the browser loads the image from YouTube's image host without a referrer and falls back to the parcel placeholder."
tags: [architecture, decision, metadata, thumbnails, youtube-compliance, privacy, api, web]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** not adopted (parked), 2026-12-11, by owner decision. Not implemented and not to be implemented. The rest of this record is kept unchanged as the analysis to reuse if real thumbnails are wanted later.

## Parked: owner decision, 2026-12-11

**What was decided.** YuHaul shows **no YouTube thumbnails**. The Board's "Just delivered" postcard stack and the Journey header use generated Yu cover art instead, which needs no YouTube data. That design is in the Depot Board experience design §9.1 (“Yu cover art”; PR #39 and PR #40). The [ARS-007](../spec/ars-007-current-local-run-video-metadata.md) contract therefore stays at eight keys, and no `thumbnail_url` field is added to the API.

**What does not change.** Store A keeps its existing `thumbnail_url` column, which discovery fills and the 30-day lifecycle refreshes or clears as before ([ARD-002](../design/ard-002-yuhaul-youtube-compliance.md)). This decision neither removes nor exposes it.

**Revisit if** the owner later wants real thumbnails. The design below is then the starting point, and two conditions must be met before any thumbnail is shown:

1. the privacy policy (BR-047) says the browser loads images from YouTube's image servers and what that sends to Google (§III.A.2.e, §III.A.2.g);
2. pages showing thumbnails carry YouTube attribution under §III.F.2.a and the Branding Guidelines.

The §III.F.2.a attribution gap for the YouTube titles YuHaul already shows remains open and is routed to design and requirements, independent of this parked decision.

---

*Original record (proposed 2026-12-11):* An additive amendment of [ARS-007 — Current-Local Run-Video Metadata](../spec/ars-007-current-local-run-video-metadata.md), whose producer emits no thumbnail. Two conditions sat outside the decision and are recorded below: YouTube attribution on pages that show YouTube content, and the privacy-policy sentence about image loading.

## Decision

YuHaul shows a video's thumbnail by passing on the thumbnail URL it **already stores**. It does not build a URL from the video ID, make a new YouTube call or store any image.

Discovery already saves one thumbnail URL per video in Store A (`transient_metadata.thumbnail_url`). The URL comes from the `snippet.thumbnails` of the `playlistItems.list` and `videos.list` calls YuHaul makes anyway (`internal/youtube/client.go`, `bestThumbnail`: high, then medium, then default; `internal/discovery/engine.go`). This column follows the 30-day refresh-or-expire lifecycle that the [compliance analysis ARD-002](../design/ard-002-yuhaul-youtube-compliance.md) defines for Store A: thumbnail URLs are listed there, and expiry clears the column (`internal/metadata/store.go`, `Expire`). The run-video metadata object of ARS-007 gains two keys, `thumbnail_url` and `thumbnail_url_availability`. The same eligibility rules that control the title release them. The web shows the image only when the token is `current_local`, and shows the existing parcel placeholder otherwise or when the image fails to load.

**Example.** A video delivered yesterday has a fresh Store A row with `https://i.ytimg.com/vi/abc123/hqdefault.jpg`. `GET /api/runs/112/videos` returns `"thumbnail_url": "https://i.ytimg.com/vi/abc123/hqdefault.jpg", "thumbnail_url_availability": "current_local"`, and the Board's "Just delivered" card shows the picture. Forty days later the row has expired and the same request returns `null` and `"known_expired"`, so the card shows the parcel, like the title shows "local metadata expired".

**Price.** A thumbnail is available only while its Store A row is fresh, so older hauls show the parcel. The owner's browser contacts YouTube's image host (`i.ytimg.com`), which tells Google the owner's IP address and which videos are on screen. The privacy policy must say so (below).

## Problem

The owner wants thumbnails for delivered videos on the Board's "Just delivered" list, and possibly on haul rows and the Journey. The [Depot Board experience design](../../design/design-spec/depot-board-redesign.md) §13 lists "Thumbnails for run videos" as a future capability owned by the architect: `GET /api/runs/{id}/videos` and its detail send no `thumbnail_url`, so the Board and the Journey show a parcel placeholder. The question is the cheapest source of a thumbnail that costs **no extra quota** and keeps YuHaul within the YouTube API Services Developer Policies.

Out of scope: which pages show thumbnails and how they look (design-owned; see Consequences), the wording of the privacy policy (owner and designer), and YouTube attribution in general (a gap that exists today without thumbnails).

## Decision drivers

- **Zero extra quota.** No new YouTube Data API request of any kind.
- **The 30-day rule** (Developer Policies §III.E.4.c and §III.E.4.d): Authorized and Non-Authorized Data may be stored for at most 30 calendar days, then deleted or refreshed. YuHaul enforces this in Store A (ARD-002).
- **Show current data** (§III.E.4.e and §III.E.4.f): stored API Data should match current YouTube data, and user-facing presentations must show the most up-to-date API Data, though historical data may be shown "provided that it is presented accurately in context of time". ARS-007 already labels this context as current/local with its source time.
- **One eligibility rule.** Under ARS-007, Manager decides what may be released; web consumers never inspect lifecycle rows. A thumbnail beside a "local metadata expired" title would contradict that.
- **No stored YouTube content** (§III.E.1.a forbids caching copies of audiovisual content; images are not clearly covered, but storing them is avoidable).
- **Privacy disclosure** (§III.A.2.e and §III.A.2.g): the privacy policy must explain sharing with external parties and any information that third parties collect from the user's device.

Policy text: [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) ("Last updated 2026-11-06 UTC", retrieved 2026-12-11); [Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality) and [Branding Guidelines](https://developers.google.com/youtube/terms/branding-guidelines), retrieved 2026-12-11. Clause letters follow the page's nested list order, as ARD-002 does.

## Options and comparison

| | (b) Stored Store A URL, released by Manager **(chosen)** | (a) URL built from the video ID | (c) Server image proxy or cache |
|---|---|---|---|
| How | Add `thumbnail_url` to the existing local batch read and its projection | Web or server writes `https://i.ytimg.com/vi/{id}/mqdefault.jpg` | Server fetches the image and serves it from YuHaul's own origin |
| Quota | 0: the URL arrives with calls already made; the read is local | 0 | 0 for Data API; adds image fetches by the server |
| Storage | None new (column exists) | None | Images, or a relay path; stored images fall under the 30-day rule |
| 30-day rule and current data | Same lifecycle and release as the title | Bypassed: a thumbnail appears for videos whose record expired or never existed | Needs its own lifecycle |
| Contract stability | URL values documented as API output (`snippet.thumbnails`) | The `/vi/{id}/…` path pattern is not part of the Data API contract and can change without notice | Depends on (a) or (b) for the source URL |
| Privacy | Browser contacts `i.ytimg.com` | Same | Browser contacts only YuHaul |
| Work | One column, one projection rule, two keys, one web helper | Web-only helper | New endpoint, fetcher, cache, limits and failure handling |

**Why (a) loses.** It is the smallest code change, but it is not cheaper in any way that matters: (b) also costs no quota and adds only one column to a query that already runs. Building the URL from the ID shows a thumbnail when YuHaul no longer holds fresh data for the video, including next to a title marked "local metadata expired". This breaks the single eligibility rule that ARS-007 and ARD-002's display states ("Fresh: full title, channel name, thumbnail"; "Expired: fingerprint display or 'metadata expired'") establish. It also relies on an image path that the API does not document. Whether building such URLs counts as obtaining YouTube content outside the API Services (§III.E.6 forbids scraping YouTube Applications) is unclear. It is not clearly prohibited, but (b) avoids the question at no extra cost. A server-side variant of (a) has the same faults.

**Why (c) loses.** Its one real benefit is that the browser never contacts Google, which would matter under a strict Content Security Policy or a requirement against third-party requests. Neither exists (see Consequences). It adds a fetch path, storage or relay limits, and a second retention lifecycle for a single-owner tool whose owner already uses YouTube. Revisit it if either premise appears.

**Not considered further.** Embedding the YouTube player to show the poster image brings player obligations and playback data sharing (§III.E.4.i). Adding a new `videos.list` call for thumbnails would violate the zero-quota driver and duplicate data already stored.

## Contract

### API (amends ARS-007; additive)

`current_local_metadata` gains two required keys, so the object has ten keys whenever it is emitted. `metadata_context_status`, the attribution constant, `source_fetched_at`, the `null`-object read-failure case, `Cache-Control: no-store` and the local-only lookup are unchanged.

| Field | JSON type | Meaning |
|---|---|---|
| `thumbnail_url` | string or `null` | The Store A `thumbnail_url` of the same row, unchanged, only when released (below); otherwise `null`. |
| `thumbnail_url_availability` | string | One of ARS-007's four tokens: `current_local`, `known_expired`, `withheld`, `unknown`. |

Release follows ARS-007 rules 1–6 exactly, with one added validity test:

- known-expired row: `null`, `known_expired` (even if the column still holds a value);
- present and valid on an ineligible row: `null`, `withheld`;
- present and valid on an eligible row: the stored string, `current_local`;
- no row, SQL NULL, blank after trimming, or **invalid**: `null`, `unknown`.

**Valid** means the value parses as an absolute URL with scheme `https`, no user information, no port, and a host that is `i.ytimg.com` or ends in `.ytimg.com`, and the value is at most 2,048 bytes. This keeps test fixtures, legacy rows or a changed provider value from making the browser contact an arbitrary host. The value is never rewritten: no size swap, no rebuilt path (§III.E.4.h forbids creating derived data from API Data; passing the value through unchanged avoids that question).

Where it is produced: `metadata.LocalRow` gains `ThumbnailURL`; `Store.readLocalDisplayRows` selects `thumbnail_url` in its existing single SELECT; `ProjectLocal` applies the rule; `metadata.LocalDisplay` gains the two JSON fields. Run-video list and detail handlers pass it through unchanged. Because `LocalDisplay` is shared, the deferred-queue title reader (`internal/queue`) and video search (`internal/videosearch`) also gain the two keys additively. Their consumers ignore unknown keys, and their specifications need no other change.

Older responses without the keys mean "no thumbnail", as ARS-007's reader-acceptance rule already says for missing fields.

### Web

- `types.ts` gains optional `thumbnail_url?: string | null` and `thumbnail_url_availability?: string`.
- One helper (for example in `web/src/lib/video-row.ts`) returns the URL only when the token is exactly `current_local`, the value is a non-empty string, and it starts with `https://`. Otherwise it returns nothing. An unknown token never releases a value (ARS-007 reader rule).
- Where a page shows the image, it is `<img src={url} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` with fixed width and height in the existing thumbnail slot and `object-fit: cover`. The stored image is usually `hqdefault` (480×360, 4:3 with black bars), so cover trims the bars in a 16:9 slot.
- `alt=""` because the title is the adjacent text; the image adds no information for a screen reader.
- `referrerpolicy="no-referrer"` keeps the owner's self-hosted hostname and page path from being sent to Google.
- No `crossorigin` attribute; no request goes through YuHaul.
- On the image's `error` event the slot switches to the parcel placeholder once and does not retry. This covers deleted, private and otherwise unavailable videos. [unverified] YouTube's image host may also answer such requests with a generic grey picture instead of an error. That image is harmless and is shown as is until the row expires or is refreshed.

## Consequences

- **Quota.** None added. The lookup stays local-only (ARS-007: no fetcher, YouTube or quota-ledger call). Image loads by the browser are not Data API requests.
- **Retention.** Unchanged. No new copy of API Data is created; the URL keeps Store A's lifecycle, and the response stays `no-store`. Images in the browser's own HTTP cache follow Google's cache headers. Like ARS-007's note on received data, YuHaul does not promise that they vanish at the source deadline.
- **Coverage.** A thumbnail appears only while the row is fresh. Rows written without a thumbnail (for example a listing with no `snippet.thumbnails`, or imported corpus rows) show the parcel.
- **Privacy: condition on the privacy policy.** Every page that shows a thumbnail makes the owner's browser request it from `i.ytimg.com`. Google then receives the IP address, browser details, time and the video IDs on screen (not the page, because of `no-referrer`). The privacy policy required by [BR-047](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) (AC items 4 and 6, from §III.A.2.e and §III.A.2.g) must say that the web interface loads video thumbnails directly from YouTube's image servers and what that sends to Google, linking the Google Privacy Policy as BR-047 already requires. This is part of the existing `youtube_routing` use (display of run history) in [ARS-023](../spec/ars-023-terms-and-privacy-agreement.md), so no new `covers` identifier is needed. The text change produces a new `policy_version`, and ARS-023's re-agreement applies. If ARS-023 ships first, the thumbnail change must carry the sentence in the same change. If thumbnails ship first, the BR-047 privacy text must include it. The owner and designer write the wording.
- **Branding: existing gap, routed.** §III.F.2.a requires every page or feature that displays YouTube content, naming thumbnails explicitly, to make clear that YouTube is the source, using YouTube Brand Features according to the Branding Guidelines. The web shows YouTube titles today and has no YouTube attribution (a search of `web/src` and `web/public` on 2026-12-11 found no YouTube logo or attribution). Thumbnails make this gap more visible but do not create it. Owner: designer and requirements (no BR covers §III.F.2 yet). It does not block this data contract. It does block any claim that pages showing thumbnails are fully compliant. §III.F.2.c (do not obscure YouTube-provided attribution) is respected because the image is shown unaltered apart from cropping the letterbox bars.
- **Required Minimum Functionality.** "Any YouTube thumbnail that initiates a playback must be at least 120 pixels wide and 70 pixels tall." Thumbnails here open the Journey, not playback, so the rule does not apply. If a thumbnail ever links to playback or to the YouTube watch page, it must be at least 120×70.
- **Content Security Policy.** YuHaul sets none today: no `Content-Security-Policy` header in the Go server, none in `web/index.html`, and the Traefik contract ([ARS-003](../spec/ars-003-traefik-basic-auth-kubernetes-contract.md)) defines only BasicAuth and redirect middlewares. Images therefore load. Constraint: any future CSP must allow `img-src https://i.ytimg.com` (or `*.ytimg.com`, matching the validity test above), or thumbnails fall back to the parcel.
- **Which pages.** The contract serves list and detail, so the Board's "Just delivered" (up to 6 items) and the Journey header can use the slots the design already has. The haul page's compact rows had their thumbnail placeholder **removed** by an owner-accepted design on 2026-12-11. Adding thumbnails back is a design decision for the designer and the owner, not this ADR. The data is available at no extra cost; with up to 100 rows per page, rows would rely on lazy loading. The designer updates the Depot Board design §9.1, §9.4, §12 and §13 (outside `docs/architecture`).
- **Image size.** The stored variant is high (480×360). If many rows show thumbnails and bandwidth matters, change `bestThumbnail`'s preference to medium (320×180, 16:9) at storage time; it applies on the next fetch or refresh. The web does not rewrite URLs.
- **Reversibility.** Fully reversible: two additive keys and one web helper; no migration.

## Confirmation

Implementation proof is owned by the implementer and is **not** yet produced. The following tests are required:

1. `internal/metadata` projection: eligible row with `https://i.ytimg.com/vi/x/hqdefault.jpg` → the same string, `current_local`.
2. Known-expired row with the column still set (by `expired_at` and by `expires_at <= cutoff`) → `null`, `known_expired`.
3. Inactive row, and a row with a malformed `expired_at`, each with a valid URL → `null`, `withheld`.
4. Invalid values → `null`, `unknown`: SQL NULL, `""`, whitespace, `http://i.ytimg.com/…`, `https://example.com/thumb.jpg`, `https://i.ytimg.com.evil.example/x.jpg`, `https://user@i.ytimg.com/x.jpg`, `https://i.ytimg.com:8443/x.jpg`, `javascript:alert(1)`, a 2,049-byte value.
5. No row → `null`, `unknown`; a page still uses exactly one metadata SELECT (extend the existing single-query test).
6. `internal/server` run-video list and detail: every item's object has the two keys (`null` allowed, never omitted); the read-failure case still emits `current_local_metadata: null`; `Cache-Control: no-store` unchanged; the recording reader shows no fetcher, YouTube or quota call.
7. Web helper: releases only for `current_local` + non-empty `https://` string; returns nothing for the other three tokens, an unknown token with a URL, and an older response without the keys.
8. Board "Just delivered" and Journey header: an eligible item renders an `img` with that `src`, `alt=""`, `loading="lazy"` and `referrerpolicy="no-referrer"`; other items render the parcel. Replace the current assertions that "the API sends no thumbnail" (`web/src/views/OverviewBoard.test.tsx`, `web/src/views/DecisionDetailView.test.tsx`).
9. Firing `error` on the image shows the parcel and causes no second request.
10. Before release: one real-browser check on the Board showing a thumbnail loaded from `i.ytimg.com` with no `Referer` header and no console CSP error.

**Reconsider if:** YouTube's policies change how thumbnails or their URLs may be stored or shown; a CSP or a "no third-party requests from the browser" requirement is accepted (then option (c)); or most delivered videos turn out to lack a fresh thumbnail (measure the share of "Just delivered" items with `current_local`). Missing thumbnails alone are not a reason for (a), because the gap comes from the retention rule, not from storage.

## Satisfies

- Owner request, 2026-12-11: thumbnails for delivered videos on the Board's "Just delivered", possibly on haul rows and the Journey.
- [Depot Board experience design](../../design/design-spec/depot-board-redesign.md) §13, "Thumbnails for run videos" (owner: architect): answered with the data contract; display remains design-owned.

ARD-002's Store A retention and display states (listed under Derived from) are preserved, not changed.

## Derived from

- [ARS-007 — Current-Local Run-Video Metadata](../spec/ars-007-current-local-run-video-metadata.md)
- [ARD-002 — YouTube compliance](../design/ard-002-yuhaul-youtube-compliance.md)
- [BR-047 — Terms of Use and Privacy Policy](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)
- [ARS-023 — Terms and Privacy Agreement](../spec/ars-023-terms-and-privacy-agreement.md)
