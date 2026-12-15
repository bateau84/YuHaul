---
type: Log
title: User and Operator Documentation Change Log
description: Changes to the user and operator documentation bundle.
tags: [changelog, user-docs, operations]
timestamp: 2026-12-15T00:00:00Z
---

# User and Operator Documentation Change Log

## 2026-12-15

- **Yu After Hours released as `v1.18.0` (PR #60, tag on `c3c20ee`, [GitHub release](https://github.com/bateau84/YuHaul/releases/tag/v1.18.0)):** [Using YuHaul](/docs/user-docs/user-guide.md) now describes the postcard picture's costume, larger prop and top-card movement as released since `v1.18.0` instead of **Coming**, and says the same video gets the same resting picture on any device when the title, channel, route names, Yu look and outfit match and the version is the same. [Upgrade notes](/docs/user-docs/upgrade-notes.md) labels its Yu After Hours row and section `v1.18.0` instead of unreleased, with the same qualification; its no-migration and rollback statements are unchanged. No other behavior, deployment or capability is described.
- **Yu After Hours postcards (branch `feat/yu-after-hours-postcards`):** [Using YuHaul](/docs/user-docs/user-guide.md) then had a **Coming (not released yet)** paragraph describing the postcard picture's costume, larger prop and movement (top card only, at rest under Still, Pause animation or reduced motion); the current-behaviour text was unchanged. [Upgrade notes](/docs/user-docs/upgrade-notes.md) then had a no-migration section and table row saying a video's picture can differ after the update. This was a branch description, not a release claim; the entry above records its release in `v1.18.0`.

## 2026-12-12

- **Docker and OAuth safety:** [Deploying YuHaul](/docs/user-docs/deployment.md) requires Docker Engine 28.0.0 or later for its loopback example, explains its callback and login limits, and clarifies that the client secret is also used for token refresh.
- **Installation and deployment integration:** Preserved private no-overwrite Secret creation, callback recovery and the Docker example while updating installation links for the optional gateway deployment guide.

- **Installation and Google setup:** Clarified private Secret creation, callback correction and the local-only release-image Docker example. Added the [installation guide](/docs/user-docs/installation.md) for the released v1.17.0 deployment, and linked it from the deployment guide and README.

- **Santa stage:** [Using YuHaul](/docs/user-docs/user-guide.md) describes the December 24–25 stage, its phone layout and the unchanged Christmas postcard outfit.
- **Gateway verification:** [Deploying YuHaul](/docs/user-docs/deployment.md) accepts a gateway's documented unauthenticated response, including a plain API `401`, while requiring evidence that the request did not reach YuHaul.
- **Deployment verification:** [Deploying YuHaul](/docs/user-docs/deployment.md) adds gateway-neutral pre-exposure checks, clarifies the cross-origin guard and published image platform, and the README points to the protected deployment path before credentials are provisioned.
- **Deployment guide:** [Deploying YuHaul](/docs/user-docs/deployment.md) now leads with operator-provided login and HTTPS, a Kubernetes walkthrough, and Traefik as an optional example. It distinguishes YouTube authorization and links to the ingress contract and upgrade instructions.
- **Board outcome navigation and touch target:** [Using YuHaul](/docs/user-docs/user-guide.md) explains which Haul filter the row opens and the desktop No entry link, and its introduction no longer claims the guide is limited to `v1.12.0`. The desktop Board image shows the current link; the phone outcome link has at least a 24 px touch target without adding row height.
- **WP1 release evidence:** Removed the expired timing gate procedure from the upgrade notes while retaining the measurement and migration recovery limits.

- **Upgrade evidence:** Removed expired pre-merge process notes from the playlist, advisory export, schedule and discovery sections of [Upgrade notes](/docs/user-docs/upgrade-notes.md), preserving the rehearsal results and their limits.
- **Haul Now right after a haul ends (PR #49, ADR-045):** [Upgrade notes](/docs/user-docs/upgrade-notes.md) has a section: no migration; no `409` because of a haul that has already ended; the new `503 production_ending_stalled`; `executing` turns false when the run's ending is saved.
- **Frame protection (branch `fix/frame-protection`, ADR-051):** [Upgrade notes](/docs/user-docs/upgrade-notes.md) has a no-migration section and table row; the cross-origin section and row now name `v1.16.3`, where they shipped.
- **Cross-origin requests refused (branch `fix/csrf-same-origin`, ADR-050):** [Deploying YuHaul](/docs/user-docs/deployment.md) lists `YUHAUL_TRUSTED_ORIGINS` and explains the refusal; [Upgrade notes](/docs/user-docs/upgrade-notes.md) has a no-migration section and table row saying to set it behind a proxy that rewrites `Host`.
- **PR #48 review:** [Deploying YuHaul](/docs/user-docs/deployment.md) says trusted origins must be lowercase without default ports, and no longer says disconnect was exposed.

## 2026-12-11

- **Board screenshots redrawn (PR #40):** `screenshot-board-desktop.png` and `screenshot-board-phone.png` show the TV-cart Yu and the postcard stack; alt texts in the [README](/README.md) and [Using YuHaul](/docs/user-docs/user-guide.md) describe them.

- **Postcard stack with YouTube attribution (PR #40):** [Using YuHaul](/docs/user-docs/user-guide.md) says Just delivered and the journey credit "from YouTube · art by YuHaul" and that Watch on YouTube is on the top postcard.

- **YouTube attribution (branch `feat/youtube-attribution-impl`, unreleased).** [Using YuHaul](/docs/user-docs/user-guide.md), Finding your way: the "from YouTube ⓘ" / "names from YouTube ⓘ" label, its popover, and **Watch on YouTube ↗** (BR-048).
- **Postcard stack review follow-ups (PR #40):** [Using YuHaul](/docs/user-docs/user-guide.md) names the **Up next** titles, which bring a postcard to the top, and says when a video's picture can change (title no longer held, a route renamed, a new version).

- **Just delivered is a postcard stack with Yu cover art (branch `feat/just-delivered-postcards`):** [Using YuHaul](/docs/user-docs/user-guide.md) describes the stack, flipping, the postmark and stamp, and how the cover art is chosen; the [README](/README.md) mentions it. The Board screenshots still show the earlier list.

- **Yu is a TV on a cart (branch `feat/yu-tv-cart`):** the [README](/README.md) hero and moods picture are redrawn from the new look and the text names it and the **Classic** option; [Using YuHaul](/docs/user-docs/user-guide.md) describes Yu as a TV on a rolling cart, the screen glow at night, the dimmed screen when out of fuel, the shelf, and **Settings → Yu & looks → Yu's look**. The Board screenshots still show the Classic van.

- **Insights · Quota (branch `feat/quota-insights-impl`, unreleased).** [Using YuHaul](/docs/user-docs/user-guide.md) gains a **Quota** section under Insights: quota day, today's tiles, "Will the next haul fit?" and how the estimate is made, the 14-day picker and `&day=`, hour by hour, who spent it, where it went, calls that didn't succeed, and when the page refreshes. No database change.
- **Updated for `v1.12.0`:** [Using YuHaul](/docs/user-docs/user-guide.md) now describes `v1.12.0`. It covers the schedule's time zone and **Next haul** on the Board as released (PR #35), the compact haul video list (PR #36, `v1.11.0`), and the Lucia crown, witch hat and outlined extras as shipped (PR #31, `v1.9.0`). Both items left the Coming list. [Upgrade notes](/docs/user-docs/upgrade-notes.md) has table rows for `v1.9.0` to `v1.12.0` (no migration since 35, read from each tag), and the schedule time zone section heading now ends `(v1.12.0)` instead of "(unreleased)".
- **Schedule time zone (branch `feat/schedule-browser-timezone-impl`, unreleased).** [Upgrade notes](/docs/user-docs/upgrade-notes.md): new section **Schedule time zone: no database change (unreleased)** and its row: no migration; behaviour is unchanged until the owner saves a zone; how to switch; what happens when a saved zone can't be loaded; rollback; what was checked. [Using YuHaul](/docs/user-docs/user-guide.md): the Board's **Next haul** line, Settings → Schedule's **Save schedule** and time zone, and the "Coming" item marked implemented but unreleased.

- **Updated for `v1.8.2`:** [Using YuHaul](/docs/user-docs/user-guide.md) describes Motion as released in `v1.8.2` (PR #28): Lively's idle flourishes, livelier outfit parts, more particles, the daily ambient layer and the Board extras; seasonal set pieces in their own corner of the scene at every motion level. "Props clear of the scenery" left the Coming list. The Lucia crown and witch hat stay under Coming (PR #29 was closed unmerged). [Upgrade notes](/docs/user-docs/upgrade-notes.md): `v1.8.2` (`e094b89`) added to the version 35 row (no migration).
- **Corrected:** release images are **public**. The owner made `ghcr.io/bateau84/yuhaul` public on 2026-12-11, and an anonymous token and manifest request for `v1.8.2` returned 200. [Deploying YuHaul](/docs/user-docs/deployment.md) and the README now offer the release image directly, with building as an alternative, and no longer say pulling needs credentials. The deployment guide records that the image carries no secret (an allow-list `.dockerignore`; build arguments only `VERSION`, `COMMIT` and `BUILT_AT`).
- **Created:** [Using YuHaul](/docs/user-docs/user-guide.md), the user guide for the Depot Board as released in `v1.8.1`: depot vocabulary, navigation, the Board, Yu's moods (state, not decoration), outfits, sky, Motion (Still, Cozy, Lively, reduced motion, Pause) and chattiness, hauls and journeys, scheduler restart and catch-up (`v1.7.2`), the saved playlist list, and Insights channel figures with *Kept* "not measured". Keeper playlists, a livelier Lively, props clear of the scenery and the terms and privacy pages are marked as coming. Facts were read from `web/src` and the merged PR descriptions at `7e49e1e`.
- **Created:** [Deploying YuHaul](/docs/user-docs/deployment.md), moved from the README's "Deployment" and "Releases and published images" sections (heading levels lowered by one, relative links adjusted). Added: published release images as an alternative to building, the note that re-applying `k8s/deployment.yaml` resets the image to `yuhaul:latest` and the namespace to `default` unless your copy changes them, and a **Health probes** section from `k8s/deployment.yaml`. Corrected: the example image tag (`v1.8.1`, not "`v1.0.0` for the expected first release") and "first real publication remains unverified" (the `image` job of release run 48737534890 succeeded).
- **Corrected:** [Upgrade notes](/docs/user-docs/upgrade-notes.md), **Which section applies**: version 33 shipped in `v1.5.2` (`e8b84be`) and stays through `v1.7.2`; version 35 shipped in `v1.8.1` (`7e49e1e`); `v1.5.0` and `v1.5.1` add no migration. The version 33 and 35 headings now end with their release instead of "(unreleased)", so their anchors changed (`#database-version-33-saved-playlist-list-v152`, `#database-version-35-discovery-keeps-what-it-found-v181`); no other page linked to the old anchors. Read from `git tag --contains` and the migration files in each tag.
- **Updated:** [index](/docs/user-docs/index.md) lists the two new guides.
- **Corrected after review of PR #30:** [Using YuHaul](/docs/user-docs/user-guide.md) states the schedule forms (5-field cron or `@every <duration>`) and that cron times are read in the server's time zone (UTC in the published image), lists scheduling in the browser's time zone as coming, describes Lively's board particles and Just delivered confetti, and lists Data and Channel trend in Settings. [Deploying YuHaul](/docs/user-docs/deployment.md) says release images are private (pulling needs registry credentials), replaces the maintainer's host with `<your-host>` / `$YUHAUL_HOST` and lists the values to change (Ingress host, TLS host, OAuth redirect, image, namespace), and says re-applying with namespace `default` creates stray resources there. [Upgrade notes](/docs/user-docs/upgrade-notes.md): `v1.4.2` (`1837f84`, version 32, no migration) added to the v1.4.x row.
- Outside the OKF corpus: the README was rewritten around the Depot Board and Yu, with images in `docs/assets/` (Yu SVGs rendered from `web/src/yu/Yu.tsx`; screenshots from mock data), and `web/README.md` replaced the Vite template text.

### Earlier on 2026-12-11

- [Upgrade notes](upgrade-notes.md): new section **Database version 35: discovery keeps what it found (unreleased)** and its release-table row (PR #26). It covers what changes, the version 34 starting point, the backup, deploying after `v1.8.0`, why the upgrade cannot be undone in place, rollback by restore, and what was and was not checked.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md), database version 34: release `v1.8.0`; the release gate passed on the production database (table slowest 861 ms).

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md), database version 34: `figurestiming` exits 0 on PASS, 3 on FAIL and 1 when it could not run.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md), database version 34: the timing command now ends with a PASS/FAIL verdict line; the section says it must not be merged, tagged or deployed until that gate has passed on a production copy, and that the gate has not been run yet.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Added **Database version 34: channel advisories retired (unreleased)** and its row in **Which section applies**, for branch `feat/insights-figures-wp1` (ARS-022 WP1): migration `034` deletes advisories with their "action taken" notes, retention signals, the advisory settings and `channel.total_retained`; step 3 is the exact advisory-notes export command of ARS-022 §2.1, between the backup and the deploy; rollback needs the version 33 backup. It also gives the owner's release-gate timing command (`go run ./cmd/figurestiming`). The export was checked on a disposable database, not on a production copy.

## 2026-12-10

**Version 32 rehearsal scope restored** in the [Upgrade notes](/docs/user-docs/upgrade-notes.md): the rollback refusal and the kept `unavailable on YouTube` rows are again stated as results of one rehearsal on real binaries with synthetic data, not as general guarantees.

**Passing-state notes removed** from the [Upgrade notes](/docs/user-docs/upgrade-notes.md) (user rule: permanent docs state only the current truth; logs and PRs keep process history). Removed **Where these notes come from** (PR, commit and release-check provenance), the "written for the release candidate" openings, **What has been checked** and **Not established** for versions 32 and the initial upload lookback, and Loom record IDs. Kept every step, command, check, warning and rollback instruction; the version-32 direct-upgrade rule and the future-dated-retry precondition (ADR-027 decision 5) are now standalone operator instructions.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md), version 33 rollback: the independent reviewer rehearsed it on 2026-12-10 and it behaved as described; the "Not established" list no longer includes the rehearsal.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Added **Database version 33: saved playlist list (unreleased)** and its row in **Which section applies**, for branch `fix/playlist-list-quota` ([ADR-039](/docs/architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)): migration `033` adds the empty `saved_playlist_list` table; after the upgrade every picker is "not loaded" and existing routes show "Playlist {id}" until **Load playlists from YouTube** is pressed once; rollback needs the version 32 backup (expected `no migration found for version 33`, not rehearsed). The [index](/docs/user-docs/index.md) entry mentions it.

## 2026-12-09

**Corrected:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). The **Which section applies** row "Before `v1.1.0` (for example `debad57`) → 29" was wrong for `v1.0.0`, which ships migrations up to `015` (database version 15). It is now two rows: `v1.0.0` (`019db14`) → 15, and `debad57` → 29, described as an untagged build from a non-`main` branch (`wip/receipt-fence`, `yutube-connect-problems-debug`; not an ancestor of `v1.1.0`) that the version 30 rehearsal upgraded from and rolled back to. `main` has no commit between `v1.0.0` and `v1.1.0`: `v1.1.0` (`eed90f1`) is a squash merge at migration `030`. Read from `internal/store/migrations` in each tag and in `debad57`, and from `git rev-list` and `git branch --contains`, on 2026-12-09.

**Updated (documentation review, restructure stage 2):** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Reviewed against the current documentation method and the repository's tags. Release facts were corrected and the page now leads with what an operator needs; no step, command, check, warning or rollback instruction changed.

- The page now starts with **Which section applies**, a table that maps each release to the database version it leaves (`v1.1.0` → 30, `v1.2.0`–`v1.2.3` → 31, `v1.3.0` → 32, `v1.4.0` and `v1.4.1` → 32 with no migration). The mapping was read from the migration files in each tag on 2026-12-09.
- The old **Status** paragraph is now **Where these notes come from**, with the same facts (PR #4 and #5, release checks `6d65f7ef` and `df803f9f`, the `v1.3.0` release, the rehearsal, the operator report, and no recorded production backup, deployment or approval). Its sentence saying the version 32 candidate wording "is superseded" was replaced by rewriting that wording.
- The version 32 heading now ends `(v1.3.0)` instead of `(release candidate)`. Its opening paragraph says the release shipped and that **What has been checked** and **Not established** describe 2026-11-24. **Not established** is dated, and its last bullet adds that the release was later merged and tagged.
- **Corrected:** the initial upload lookback section said the release "is not shipped". It shipped as `v1.4.0` (tag on `7fee2be`, PR #11, 2026-12-01). The heading now ends `(v1.4.0)`. The opening and **Not established** paragraphs say what was known on 2026-12-01 and that this page records no later rehearsal or deployment. Rollback notes that `v1.4.1` (`d69dfc5`) also adds no migration.

## 2026-12-01

**Corrected (second review `3cab69f6-6ecc-4ca7-803b-29ad2e8f1c8d`):** [Upgrade notes](/docs/user-docs/upgrade-notes.md). The moving-window example now uses non-leap 2025 attempts and leap-year 2024 bounds (24 hours and 1 second apart), the lost stretch is stated as the earlier bound included to the new bound excluded and only when the bound moves later, and the rollback names `v1.3.0` (database version 32) as the no-restore target, with older images still needing a restore.

**Corrected:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). After independent review `bee8ed6a-fcce-494b-9c0c-15cf8067093e`: the moving-window bullet no longer says the lost stretch is at most the time between attempts (calendar-year arithmetic and a changed lookback can make it larger); the no-migration statement is scoped to `v1.3.0` (database version 32); and the version 32 section and status line now say the re-queue release shipped as `v1.3.0` (tag on `41a1423`, GitHub release published 2026-11-24).

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Added the initial upload lookback section for the lookback-only release candidate: no migration, what a channel with and without a saved scan point does, the accepted moving window, undated uploads, the unreadable setting, and rollback by starting the previous image.

## 2026-11-24

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Database version 32 section: replaced the "not rehearsed" and "no recorded result" statements with the recorded evidence and its limits. The operator reported production `31|0` and zero future-dated pending retries at query time (Loom `99e5468f`, not a backup or approval). A synthetic-data rehearsal of 031 to 032 and restore to 031 on real binaries passed (Loom `f1c41ded`). Still not established: a production-copy rehearsal, a published image, hosted CI, the full release check and user approval. Backup and preflight instructions are unchanged.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). New database version 32 section for the re-queue release candidate: migration `032` (no down file), the backup and rollback expectation, ending run 14 before first use of Re-queue, and what is not yet established. Its steps are not rehearsed on real binaries.

## 2026-11-20

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). The version 31 legacy-cohort check is now the exact command that was run on the production database (researcher session `ses_e074e4341ffexQQG6yzEbj7Gbn`), with how to read its output, replacing a reconstruction.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). Added the database version 31 section (migration `031`, PR #5), from release check `df803f9f`: stop with no run in progress, the legacy-cohort check with the query, backup of the database and its `-wal` and `-shm` files, the deploy checks (`title search index ready`, no `startup recovery blocked`, `31|0`), rollback by restoring all three files (`967df28` refuses version 31), and the one-way clearing and no-hand-edit warnings.

**Updated:** [Upgrade notes](/docs/user-docs/upgrade-notes.md). `030` now ships in PR #4 (`2930a2d`). Added the release check's (`6d65f7ef`) operator steps, the version-30 check, rollback to `debad57`, and the warning not to deploy onto a database already at version 30 from an interim build.

**Created:** [Upgrade notes](/docs/user-docs/upgrade-notes.md) with the backup step and the database version 30 rollback rule: after `030` is applied, a pre-`030` image fails at startup until a pre-`030` backup is restored. Follows [Discovery ARS-010](/docs/architecture/spec/ars-010-durable-source-failure-record.md) Release notes.
