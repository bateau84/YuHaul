# YuHaul

**YuHaul finds new videos from the YouTube channels you subscribe to and hauls the ones you want into your playlists.**

<p align="center">
  <img src="docs/assets/yu-hero.svg" width="480" alt="Yu, YuHaul's mascot: an orange old-school TV with a friendly face on its screen, standing on a rolling cart with a shelf of parcels, smiling and ready under a daytime sky.">
</p>

On a schedule, YuHaul picks up what your subscriptions have published, checks each video against your **routes** (ordered rules such as "title contains *live*, longer than 2 minutes"), turns away what doesn't fit, spots duplicates, and adds the rest to the right playlists. It was built for music discovery, but a route can target any kind of content.

> **Find more of what you'll actually keep.**

Every decision is recorded, so YuHaul can always answer *why was this video added?* and *why wasn't it?*. You stay in charge: YuHaul never subscribes, unsubscribes or changes your routes by itself.

## The Depot Board

YuHaul is run from a web interface that works on desktop and phone. Its home page is a departures board for your routes, with **Yu** beside it telling you, in plain words, how things stand. Under the board, **Just delivered** is a stack of postcards you flip through, one per delivered video, each with its own Yu cover art: Yu posing for the video's genre, drawn in your browser (no YouTube images).

![The Board on a desktop: Yu needs a YouTube connection. Haul 117 has one delivery, four turned away and one with no entry; a No entry link opens that filter. Just delivered shows a postcard with Yu cover art.](docs/assets/screenshot-board-desktop.png)

<p align="center">
  <img src="docs/assets/screenshot-board-phone.png" width="300" alt="The Board on a phone: Yu's scene, the departures board in one column, the Just delivered postcard with its title, Watch on YouTube and the Previous and Next buttons, and a bottom bar with Board, Routes, Hauls, Videos and More.">
  &nbsp;
  <img src="docs/assets/screenshot-journey.png" width="480" alt="The journey of one video, Slow Tide - Ambient Mix: route 01 did not match because the title does not contain live; route 02 matched.">
</p>

*Screenshots use invented demo data.*

The interface uses a few depot words:

- a **haul** is one processing run; **Haul Now** starts one, and a **test drive** is a dry run that changes nothing on YouTube;
- videos are **picked up**, then **delivered**, **turned away** (no route matched) or given **no entry** (excluded);
- the **holding bay** holds videos waiting for a later haul, usually for quota;
- a **journey** shows one video's path through every route, with the evidence for each decision.

The menu has **Board**, **Routes**, **Hauls**, **Videos**, **Insights** and **⚙ Settings**.

## Meet Yu

![Yu, the TV on a cart, in seven everyday moods, each captioned: ready, hauling, proud, out of fuel, needs you, stuck and ill.](docs/assets/yu-moods.svg)

Yu's mood is never decoration: it is the system's state, and the label next to Yu always says it in words. **Hauling** means a haul is running, **out of fuel** means today's YouTube quota is used up (the only time Yu sleeps), **needs you** means the account needs reconnecting or something is waiting in Errors, **stuck** means a stopped haul can't be resumed safely, and **ill** means the haul you are looking at failed.

Yu is an orange old-school TV on a rolling cart (Yu + TV, YouTube), with parcels on the cart's shelf. If you prefer the small orange van Yu started as, choose **Classic** under **Settings → Yu & looks → Yu's look**.

Yu also dresses for the calendar (a Santa hat in December, a flag on 17 May), and the sky behind Yu follows the time of day. In **Settings → Yu & looks** you can turn outfits and the sky off, choose how much Yu moves (**Still**, **Cozy** or **Lively**; your device's reduced-motion setting always keeps Yu still), pause the animation, and make Yu **Chatty** or **Brief**.

## What YuHaul does

- **Routes, in order.** Each route has conditions (title, duration, channel and more), a no-entry list and a playlist. A video can match several routes. A route marked **last stop** ends the trip when it adds a video.
- **Duplicates.** Exact and fuzzy title matching against everything YuHaul has seen, so the same song from several channels is delivered once.
- **Quota-aware.** YouTube's daily quota is treated as a budget. Work that doesn't fit waits in the holding bay for a later haul; waiting is never the same as turned away. Opening pages never spends quota.
- **Explainable.** Every route decision, condition check and playlist action is stored and shown on the video's journey.
- **Test drives and backtests.** Try route changes as a dry run, or replay them against past videos, before they touch YouTube.
- **Insights.** Per channel: videos picked up, delivered and kept, keep rates, duplicates and a trend. These are figures, not advice. *Kept* reads "not measured" until keeper playlists arrive (coming).

The full tour is in the [user guide](docs/user-docs/user-guide.md).

## Quick start

YuHaul is one container: the web interface and API on one port, and a SQLite database on a persistent volume. Kubernetes is the supported target. **For remote use, you must provide login protection and trusted HTTPS:** YuHaul has no inbound login of its own. Traefik BasicAuth is one example, not a requirement. Follow the [deployment guide](docs/user-docs/deployment.md) before provisioning credentials or exposing the service.

1. Use a public release image, `ghcr.io/bateau84/yuhaul:<version>` (for example `ghcr.io/bateau84/yuhaul:v1.17.0`; no registry login needed), or build your own with `docker build -t yuhaul:latest .`. Published images target `linux/amd64`.
2. Follow the [installation and Google setup guide](docs/user-docs/installation.md) to create a Google OAuth client and a 32-byte encryption key.
3. Follow the [deployment guide](docs/user-docs/deployment.md) to provision the OAuth Secret, configure and verify your login gateway and HTTPS, and apply your own manifest copies.
4. Sign in through your gateway, open YuHaul, connect your YouTube account in **Settings**, press **Load playlists from YouTube** once, and create your first route. YouTube authorization is separate from login to YuHaul.

For operator-only troubleshooting, a loopback `kubectl port-forward` bypasses the gateway and TLS; do not use it as remote access. The deployment guide covers the checks to run before exposure.

**Upgrading?** Some releases change the database and cannot be rolled back without a backup. Read the [upgrade notes](docs/user-docs/upgrade-notes.md) first.

## Documentation

| Question | Where |
|---|---|
| How do I use the Board, routes, hauls and Insights? What do Yu's moods mean? | [User guide](docs/user-docs/user-guide.md) |
| How do I set up Google access and install without a source checkout? | [Installation and Google setup](docs/user-docs/installation.md) |
| How do I deploy, expose and secure YuHaul? | [Deploying YuHaul](docs/user-docs/deployment.md) |
| What must I do before upgrading to a release? | [Upgrade notes](docs/user-docs/upgrade-notes.md) |
| What is YuHaul meant to do, and why? | [Product anchor](docs/anchors/youtube-discovery-routing.md), [requirements](docs/requirements/index.md) |
| How is the interface designed? | [Depot Board design](docs/design/design-spec/depot-board-redesign.md), [design index](docs/design/index.md) |
| How is it built? | [Architecture index](docs/architecture/index.md) |

## Development

Go backend in `cmd/` and `internal/`; React and TypeScript web interface in `web/` (see [web/README.md](web/README.md)). Run these from the repository root; they are the standard gate:

```sh
go build ./...
go vet ./...
go test ./...
go test -race -timeout 60m ./...
go test -tags=integration ./cmd/server
(cd web && npm ci && npm test && npm run build && npm run lint)
```

The `-race` run needs the explicit `-timeout 60m`: `internal/pipeline` alone takes about 39 minutes under the race detector.

Releases are automatic from `main` with semantic-release: use Conventional Commits (`fix:` → patch, `feat:` → minor, `!` → major; `docs:` and `chore:` don't release). Details in [Releases and published images](docs/user-docs/deployment.md#releases-and-published-images).

**YuHaul: haul in the good stuff.**
