---
type: design-spec
title: First-Run Setup Guide — Experience Design
description: "Yu guides a new owner, wizard-style, from a fresh install to a working YuHaul: agree to the terms, create the Google project, give YuHaul Google's client file, connect YouTube, load playlists, then optionally a first route, the first scan's lookback and the schedule. Progress follows the real state; leaving and resuming are safe; every Google failure has its own words and fix; after setup, the guide is reachable from Settings and a broken required step asks for attention."
tags: [design-spec, web-ui, setup, onboarding, wizard, yu, accessibility]
status: accepted
timestamp: 2026-12-12T00:00:00Z
authorities:
  - docs/requirements/requirements/br-049-guided-first-run-setup.md
  - docs/requirements/requirements/br-050-installation-guide-and-setup-script.md
  - docs/requirements/requirements/br-047-terms-of-use-and-privacy-policy.md
relationships:
  amends: docs/design/design-spec/depot-board-redesign.md
  stories:
    - docs/design/user-stories/us-028-set-up-yuhaul-with-yu.md
  scenarios:
    - docs/design/scenarios/sc-015-a-friend-installs-yuhaul.md
---

# First-Run Setup Guide — Experience Design

**Status.** Accepted design direction, 2026-12-12; not implemented. The owner approved the departures-board style, Yu’s voice and the approximate 15-minute overall and 5-minute Google estimates. Terms and privacy wording remains subject to owner approval before release, not a blocker to unrelated build preparation.
- **Realizes:** [BR-049](/docs/requirements/requirements/br-049-guided-first-run-setup.md) and [BR-050](/docs/requirements/requirements/br-050-installation-guide-and-setup-script.md).
- **Follows:** ADR-049 and ARS-027, accepted on branch `docs/first-run-setup-arch` (`df248fbc22d9383504576bb4a89b0afdac53f66a`). The setup facts, step states, error codes and endpoints named here are ARS-027's.
- **Presentation:** the Depot Board redesign's tokens, components and vocabulary (§4) apply.
- **Story and scenario:** [US-028](../user-stories/us-028-set-up-yuhaul-with-yu.md), [SC-015](../scenarios/sc-015-a-friend-installs-yuhaul.md).
- **Mock-ups:** [first-run-setup-mockups/](first-run-setup-mockups/wizard-welcome-1280.html), with every key screen at 1280 and 360 px. Where they differ from this text, this text wins.

## 1. The experience, in one walkthrough

Kari, a friend of the owner, starts YuHaul on her own server with Docker and opens it in the browser.

1. **Step 1, Before you start.** There is no error about missing settings. She sees YuHaul's **setup guide**: a short header, a dark **setup board** on the left listing eight steps like departures, and Yu, the orange TV on its cart, holding a clipboard: *"Hi, I'm Yu! I'll guide you through setting up YuHaul, one step at a time. First, here's how I handle your data."* She reads the summary and presses **Agree and continue**.
2. **Step 2, Create your Google project.** Yu has a blueprint and a hard hat. Personal mode is pre-chosen. She downloads the setup script from YuHaul, runs the copied command on her laptop with `gcloud` signed in, creates a Web client on the page it opens, pastes the redirect address YuHaul shows, downloads the file, and presses **I have the file**.
3. **Step 3, Give YuHaul the client file.** She copies the file into the server's data folder and presses **Check the file**. *"⚠ The file doesn't list this installation's address."* Yu looks worried and shows the exact address to add. She adds it on Google's page, downloads the file again, replaces it and checks again: *"✓ YuHaul is using this client."* Her Wi-Fi drops and she gives up for the night.
4. **Step 4, Connect YouTube.** The next morning, on her phone, the guide opens at step 4 with steps 1–3 marked done. Yu holds a plug. **Connect YouTube** takes her to Google and back: *"✓ Connected as Kari’s Channel."*
5. **Step 5, Load your playlists:** *"✓ Loaded 12 playlists from YouTube."*
6. **The optional steps.** She makes one route (titles with "lofi" go to "Chill"), skips the lookback, turns on hauls at 06:00 and 18:00, and sees **YuHaul is ready**. **Go to the Board** opens the Board for the first time.

**What the person keeps throughout:**
- the step they are on;
- what is already done;
- the exact values to paste;
- a fix for every failure;
- the knowledge that closing the page loses nothing.

**Scope limit.** The guide does not create Google projects or provide a web upload or paste field for credentials, and never starts a haul. YuHaul reads the client secret from the file on the server without displaying it; existing server-environment credentials continue to work.

## 2. Experience context

- **Who:** a technically willing but non-expert person installing YuHaul for themselves, often the owner's friend. They have never used Google Cloud. They switch between YuHaul, Google Cloud Console and a terminal, often across two sittings and two devices.
- **The hard part:** Google's side. The person needs exact values (redirect address, client type, scopes), meets terse Google errors, and some failures happen on Google's pages, where YuHaul can't see them.
- **Experience goals:**
  1. **Never lost:** where am I, what's done, what's next.
  2. **Exact, copyable values,** never "configure your redirect URI".
  3. **Every failure names its cause and its fix,** in plain words, with progress kept.
  4. **Safe to stop:** resuming on another day or device just works.
  5. **Friendly:** Yu makes it feel like the old installation wizards, warm but not slow.

## 3. Structure and flow

### 3.1 Where the guide lives

- **Address:** `/setup/{step}`. The steps are `terms`, `google_client`, `credentials`, `connection`, `playlists`, `route`, `lookback` and `schedule`, plus `/setup/done`. `/setup` opens the right step (below).
- **The page title** follows the step: "Step 3 of 5: Client file — YuHaul setup", "Optional: Schedule — YuHaul setup" and "Setup is done — YuHaul".
- **Before setup is complete** (`completed_at` null):
  - ordinary app paths except `/terms` and `/privacy` go to `/setup/{next_step}`, with history replaced; an allowed setup-step address stays open under the guard in §3.2;
  - the app's navigation (top bar, bottom bar) isn't shown;
  - a minimal header shows the logo, "Setup", and **Install guide ↗** (BR-050's guide, new tab);
  - a footer shows: *"You can close this page at any time. Yu picks up where you left off."* and the **Terms** and **Privacy** links.
- **After setup is complete:** the app works normally. The guide is reached from Settings → Setup (§7) and shows the normal top bar or bottom bar, with **‹ Back to Settings** in place of the header's "Setup".

### 3.2 The steps and their order

| # | Step (board name) | `id` | Required | Done when (ARS-027) |
|---|---|---|---|---|
| 1 | Terms and privacy | `terms` | yes | agreement recorded (`ok`); `not_required` shows as done, see §5.1 |
| 2 | Google project | `google_client` | yes | the client file is in use (`ok`) |
| 3 | Client file | `credentials` | yes | `ok` |
| 4 | Connect YouTube | `connection` | yes | `connected` |
| 5 | Load playlists | `playlists` | yes | `loaded` |
| 6 | First route | `route` | no | `some` |
| 7 | How far back | `lookback` | no | `set` |
| 8 | Schedule | `schedule` | no | `on` |

- Steps 2 and 3 become done together, when the client file is accepted. Step 2 is instructions; its fact is step 3's.
- **Opening `/setup`:** before completion, it opens `next_step`. After completion, it opens the first step needing attention, or else step 1.
- **Opening a later required step:** normally show `next_step` if an earlier required step is not done. Exception: once terms are satisfied, step 3 is reachable via **I have the file** and directly at `/setup/credentials`, even while step 2 is not done. Step 3’s Check makes both steps done. Later steps remain guarded. Entering step 3 or pressing **I have the file** does not assert that Google is configured or record completion.
- **Resume before the file is accepted:** bare `/setup` and ordinary app navigation return to step 2 (`google_client`). **I have the file** and a direct step 3 address remain available once terms are satisfied. Neither visit records completion; the server file and completed facts remain. Step 3’s successful Check completes both steps (ARS-027 §4.1).

### 3.3 Moving between steps (the wizard buttons)

Every step ends with a button row: **‹ Back** on the left, then optionally **Skip for now**, then the primary forward button on the right.

| Step | Forward button | Enabled when |
|---|---|---|
| 1 | **Agree and continue** (records agreement, then goes to step 2) | always |
| 2 | **I have the file ›** | always (instructions) |
| 3 | **Next ›** | the client file is in use |
| 4 | **Next ›** | connected |
| 5 | **Next ›** | playlists loaded; it then goes to the optional steps |
| 6–7 | **Next ›** with **Skip for now** | always: Next keeps what was saved, Skip leaves it unset |
| 8 | **Finish ›** with **Skip for now** | always |
| Done | **Go to the Board ›** | always; it opens `/` |

- **Back** goes to the previous step. It never undoes anything. Step 1 has no Back.
- **Forward button not yet available:** it stays focusable with `aria-disabled="true"`, described by "Available once {condition}." (for example "Available once the file check succeeds."). Pressing it puts that sentence under the button as plain text; nothing is announced as an error.
- **The setup board's links:** done steps and the current step are links. On step 3 before Check succeeds, step 2 remains a link marked "○ NOT DONE", not "DONE"; Back returns to its instructions. Other later steps are text with "○ LATER", or "○ OPTIONAL" for optional steps. Optional steps become links once step 5 is done.
- **Optional steps:** they are offered once, right after step 5, in the same session (ARS-027 §4.1). Leaving then, or later, opens the Board, never the optional steps again. They stay reachable from Settings → Setup.

### 3.4 Leaving and resuming

- **Saved progress:** completed facts follow server state, so closing the tab, restarting YuHaul or opening another browser keeps them. The guide reopens at `next_step` with only actually completed steps marked done (BR-049 AC7); for an unaccepted file, see §3.2. Work on Google and an already placed server file are not represented as completed steps until the client is in use. Unsaved optional input is the exception below.
- **Unsaved input on an optional step** (a half-written route) is lost on leaving. It is a fresh start, and the board shows that step as not done.
- **Returning from Google** (Connect): before completion, `/setup?auth={code}` opens step 4 with the result (§5.4). After completion, the callback returns to `/settings?auth={code}`; Settings shows the same connection result and preserves access to the guide (ARS-027 §4.4).
- **Haul Now before completion:** production hauls are refused (`409 setup_incomplete`). If another tab still shows an older page that asks for one, the refusal reads: *"Setup isn't finished, so no haul can start yet."* with **Finish setup ›** to `/setup`.

## 4. Yu, the guide

- **The stage** is the Depot Board's Yu stage (§7 there), on every guide page, directly under the step's `h1`. It shows Yu in the chosen look (TV cart by default, Classic when chosen), today's sky and outfit, and one bubble.
- **Mood and label:**
  - **Ready:** Yu's label reads **"Yu · your guide"**.
  - **Other moods:** their usual words ("Yu · needs you", "Yu · hauling", "Yu · out of fuel").
  - **Proud:** "Yu · your guide".
  - In the guide, the mood describes the step, not the depot, because before setup there is no depot state.

| Step / moment | Mood | Prop (left hand; both looks) | Bubble |
|---|---|---|---|
| 1 Terms (first time) | Ready | Clipboard | "Hi, I'm Yu! I'll guide you through setting up YuHaul, one step at a time. First, here's how I handle your data." |
| 2 Google project | Ready | Blueprint and a hard hat | "Now the Google part. Follow these three steps, then come back here with the file Google gives you." |
| 3 Client file, waiting | Ready | Key | "Put Google's file in my data folder, then press Check the file. I'll look it over." |
| 3 Checking | Hauling | Key | (unchanged) |
| 3 Accepted | Proud | Key | "Got it! That's the right kind of file, and it knows this installation's address." |
| 3 Problem | Needs you | Key | "That file needs one change before I can use it. Here's what to do." (per code, §6.1) |
| 4 Connect | Ready | Plug on a cable | "Now let's plug me in. Google will ask whether YuHaul may use your YouTube account." |
| 4 Connected | Proud | Plug | "We're connected! I can see your YouTube account." |
| 4 Problem | Needs you | Plug | "Hmm, Google said no. Here's why, and what to do." |
| 5 Playlists | Ready, then Proud | List | "One last required step: let me fetch the list of your playlists." / "{n} playlists, all loaded. That's everything I need to start hauling." |
| 5 YouTube quota used up | Out of fuel | List | "YouTube's quota for today is used up. I'll be able to load the list after the reset." |
| 6 First route | Ready | Map | "Optional, but it's what I'm for: tell me what to bring you." |
| 7 How far back | Ready | Binoculars | "When I first look at a channel, how far back should I go?" |
| 8 Schedule | Ready | Clock | "Last one. Shall I haul on my own, or wait for you?" |
| Done | Proud | Flag | "We're open for business! {The first haul starts at {clock} | Press Haul Now on the Board when you're ready}." |
| Re-entry, everything fine | Ready | Clipboard | "Here's how setup stands. Open any step to check it or do it again." |

- **Props:** all are drawn in Yu's left-hand zone (drawing x 0–24), like the Depot Board's other props, so they fit both looks, every mood, every outfit and every sky.
- **Chattiness:** Chatty adds the usual greeting before the first bubble; Brief doesn't.
- **Not live:** the bubbles are not live regions; the step's own results are (§9).

## 5. The steps, with their copy

Copy is shown after the Depot Board §4 substitutions. {placeholders} come from `GET /api/setup`.

### 5.1 Step 1 of 5: Before you start (`terms`)

This is the agreement screen of the admin interface design (“Terms of Use, Privacy Policy and Agreement”), shown inside the guide frame. Its contents, version handling and agree interaction apply unchanged. Only the frame and the opening lines differ:
- **`h1`:** **"Step 1 of 5: Before you start"**.
- **Lead:** *"Setting up takes about 15 minutes. Most of it is one visit to Google, which I can't do for you, but I'll tell you exactly what to click. You can close this page at any time; I'll pick up where you left off."* The estimate is approximate and owner-approved (§12).
- **Then:** "In short", the two document links with the version label, the waiting note *"Until you agree, YuHaul does nothing for you, and no haul starts."*, the consent sentence, and **Agree and continue**.
- **In a build without the agreement gate** (`terms.state = not_required`): the step shows *"✓ Not needed in this version of YuHaul."* and the guide opens at step 2. The setup board marks it done.
- **Content the owner must supply or approve** (§12): the terms of use, the privacy policy, the "In short" summary, and the version label and date. The mock-up shows placeholders.

### 5.2 Step 2 of 5: Create your Google project (`google_client`)

- **Lead:** *"YuHaul talks to YouTube through a small Google project of your own. Google doesn't let YuHaul create it, so this is the one step you do on Google's side. It takes about 5 minutes."*
- **"Which way?"** (a radio group):
  - **Personal mode (recommended)**, the default;
  - **Testing mode (if Personal mode doesn't work for you)**.

  The choice is page state, remembered in this browser only. It is pre-set to Testing mode when the person arrives from "Use Testing mode instead" (§6.2).

**Personal mode:**
1. `h2` **"1. Make the project"**.
   - **"Quickest, with the setup script"**: **Download setup script** is a plain same-origin link to `GET /api/setup/setup-google.sh`; after the existing agreement and access checks, it downloads the `setup-google.sh` attachment to the person's computer. It does not run anything in the browser, container or Kubernetes deployment. The current agreement and access protections remain unchanged (ARS-027 §5.1).
   - Before the command, visibly state: *"To run the script on your computer, you need the Google Cloud CLI (`gcloud`) installed and signed in."* Link **Install the Google Cloud CLI ↗** to `https://cloud.google.com/sdk/docs/install` (opens in a new tab). Then: *"In a terminal on your computer, go to the folder where you saved the script and run the command below. Return here to finish on Google's pages."*
   - **Command, with Copy:** `bash ./setup-google.sh --project {project-id} --url {base-url}`. Bash and signed-in `gcloud` are needed on the person's computer; `--no-open` is optional. This is the published ARS-027 §5.1 invocation.
     - {base-url} is `expected_redirect_uri` without `/api/auth/callback`.
     - {project-id} comes from a small field "Project ID", whose default is `yuhaul-` plus 4 random lowercase letters, generated once and kept in this browser. Its hint: "Any new, unused ID: lowercase letters, digits and hyphens."
   - *"The script creates the project, turns on the YouTube Data API v3, opens Google's Personal-mode page and prints the redirect address. It does not create the OAuth client; you do that on Google's page below."*
   - A download uses the browser's normal save behavior and does not mark a setup step done. If it fails or the user cannot run it locally, they can retry the download, consult the install guide or use **Or do it by hand**; do not claim download success merely because it was requested. The manual Console route remains independently usable and does not require `gcloud`. If the origin is outside the helper's input grammar, use that manual route and paste the exact expected redirect address shown here; do not alter it merely to make the helper accept it. If Google will not register the address, configure a callback supported by both the deployment and Google, then copy the newly shown expected address (ARS-027 §5 at `0e855ff`). The server accepting an address does not guarantee Google will.
   - **Or do it by hand ›** (a disclosure), with the visible hint *"The manual Google Console path does not require gcloud."*, opens three links:
     1. "Create a new project ↗" (`console.cloud.google.com/projectcreate`);
     2. "Turn on the YouTube Data API v3 ↗" (`console.cloud.google.com/apis/library/youtube.googleapis.com`);
     3. "Open the Personal-mode page ↗" (`console.cloud.google.com/auth/overview/personal`).
2. `h2` **"2. On Google's Personal-mode page"**, numbered:
   1. *"Create a client of type **Web application**."*
   2. *"Add this redirect address:"* `{expected_redirect_uri}` with **Copy**.
   3. *"Download the client's file (**Download JSON**)."*
3. **Good to know** (a note):
   - *"It must be a **new** project. An existing project can't be switched to Personal mode."*
   - *"Only the Google account that creates the project can connect YouTube later. Use the account that owns your channel."*
   - *"Not yet known: whether a channel owned by a **Brand Account** works. If yours is one and connecting fails, use Testing mode."* (This line goes once the owner's test settles it, BR-050 AC2.)
   - *"With a work or school (Workspace) account, the administrator may have to allow YouTube access."*

   Personal mode states no weekly expiry warning.
4. **"What YuHaul asks Google for"** (a disclosure): *"Read your YouTube account (`youtube.readonly`) and manage your playlists (`youtube`)."*, listing `google_client.scopes`.

**Testing mode:** the same frame, with these steps.
1. **Make the project:** download and run the same script locally with the Google Cloud CLI prerequisite and official install link, or use the manual Console path without `gcloud`. An existing project is fine here.
2. **The consent screen**, on Google's page "Google Auth Platform → Audience":
   - *"Choose **External**, and leave it in **Testing**."*
   - *"Add your Google account as a **test user**."*
3. **The client:** *"Create a client of type **Web application**, add this redirect address ({uri}, Copy), and download its file."*
4. **A warning in `warn` style:** *"◷ In Testing mode, Google ends YouTube access every 7 days. You'll reconnect once a week: Yu will look worried and say so, and **Reconnect** in Settings takes a minute."*

**Forward button:** **I have the file ›**.

### 5.3 Step 3 of 5: Give YuHaul the client file (`credentials`)

- **Lead:** *"Save the file you downloaded into YuHaul's data folder, then press **Check the file**. Keep Google's file name, or call it `google-client.json`."*
- **Data folder:** `{credentials.file.expected_dir}`, with *"(on the server; with Docker, the folder you mounted there)"*. How the friend's deployment names that folder is install-guide content (§12).
- **Muted note:** *"Keeping the file elsewhere? Point the `YUHAUL_OAUTH_CLIENT_FILE` setting at it. The file holds a secret, so it never passes through this page."*
- **Check the file** (primary; `POST /api/setup/client/check`):
  - while it runs it reads "Checking…" (`aria-disabled`, keeps focus) and Yu is Hauling;
  - the result goes in the result box under the button.
- **Result box when the file is in use:** *"✓ YuHaul is using this client."*, then:
  - Client ID `{client_id}`;
  - File `{file.name}` (base name only);
  - "Redirect addresses in the file": each listed URI, with "✓ this installation" beside the one matching `expected_redirect_uri`;
  - muted: *"The secret stays in the file on the server. YuHaul never shows it."*
- **Credentials from the server settings** (`source = env`): *"✓ This installation gets its Google client from the server's settings. Client ID {client_id}."* If a file is also present (`file.ignored`): *"A client file is also present ({name}); YuHaul ignores it while the server's settings are set."* The Check button isn't shown.
- **Every other state** is in §6.1.

### 5.4 Step 4 of 5: Connect YouTube (`connection`)

- **Lead:** *"Sign in with the Google account that owns your YouTube channel{, the same one that created the Google project (Personal mode)}. On Google's screen, keep **both** YouTube boxes ticked."*
- **Connect YouTube ↗** (primary): the existing connect action (`/api/auth/initiate`), with the muted line *"You'll go to Google and come back here."*
- **On return** (`?auth=connected`): with a known YouTube channel title, *"✓ Connected as {channel_title}."*; when the title is unknown, *"✓ Connected."*; when the account has no YouTube channel, show *"✓ Connected."* and *"This account has no YouTube channel."* Yu is Proud and Next is enabled in each case. The title identifies a YouTube channel, not a Google email address; do not invent an identity when it is unavailable (ARS-027 §4.6).
  - With Testing mode remembered in this browser, a `warn` note adds: *"In Testing mode, Google ends this access every 7 days. Yu will tell you when to reconnect."*
- **Errors:** §6.2. A `reconnect_required` state (on re-entry) reads *"YouTube stopped accepting YuHaul's access. Connect again."* with the same button.

### 5.5 Step 5 of 5: Load your playlists (`playlists`)

- **Lead:** *"Routes add videos to your playlists, so YuHaul keeps a list of them. It keeps a saved copy for 30 days, so opening pages costs no YouTube quota."*
- **Load playlists from YouTube** (primary; the existing explicit load, `POST /api/playlists/refresh`): "Loading…" while it runs (Yu Hauling).
- **Success:** *"✓ Loaded {count} playlists from YouTube."* and *"Saved {when}."*, with Yu Proud. The button becomes **Refresh from YouTube**.
  - The page shows the count only, never playlist names, so it carries no YouTube data and needs no source label.
  - **0 playlists:** *"✓ The list is loaded. Your YouTube account has no playlists yet. Create one on YouTube ↗, then refresh this list; a route needs one to deliver to."* The step is done.
- **After success:** a note says *"**The required steps are done.** Next come three optional ones: a first route, how far back the first haul looks, and when hauls run. You can skip any of them."*
- **Errors:** §6.3.

### 5.6 Optional: Your first route (`route`)

- **Lead:** *"A route tells me what to look for and which playlist to bring it to. For example: titles containing "lofi" go to your "Chill" playlist."*
- **A short form:** "Route name"; "Add a video when its title contains"; "Deliver to" (the playlist picker from the saved list); **Save route**.
  - It creates one route with one condition and one playlist action, using the route editor's validation, messages and save behaviour.
  - Muted: *"More conditions, no-entry lists and extra playlists: in the route's delivery sheet, any time later."*
- **After saving:** *"✓ Route 01 · {name} saved."* with a link **Open its delivery sheet ›** (new tab).
- **With no route** (shown until one is saved), a `warn` note: *"◷ **Without a route,** a haul turns away every video it finds, and turned-away videos stay turned away: a later haul won't look at them again."*
- **Skip for now** moves on without saving.

### 5.7 Optional: How far back (`lookback`)

- **This is the Settings "Discovery" card** (admin design, “Initial Upload Lookback — Settings”): its label, field, hint, explanations and messages.
- **Lead:** *"When I first look at a channel, I import uploads published since this far back. Later hauls only look at what's new."*
- **Save lookback** saves it; **Skip for now** keeps the default (shown: "1 year").

### 5.8 Optional: When hauls run (`schedule`)

- **This is the Settings → Schedule form** (admin design, “Settings → Schedule and Its Time Zone”): the expression, the zone line, the next haul, and "Use this browser's time zone".
- **Added here:** **Turn on scheduled hauls** (a checkbox, off by default). Hauls are off on a fresh install (BR-049 AC3).
- **Lead:** *"I can haul on a schedule, or only when you press Haul Now on the Board. Scheduled hauls stay off until you turn them on."*
- **With no route,** under the checkbox: *"◷ You have no routes yet, so a scheduled haul would turn away everything it finds. Add a route first, or leave this off for now."* The checkbox stays usable; the person decides.
- **Save schedule**, then **Finish ›**. **Skip for now** leaves hauls off.

### 5.9 Setup is done (`/setup/done`)

- **`h1`:** **"YuHaul is ready"**.
- **A summary list:**
  - ✓ Terms agreed;
  - ✓ Google client {client_id, shortened in the middle};
  - ✓ Connected as {channel_title}, or ✓ Connected with the no-channel note where applicable (§5.4);
  - ✓ {n} playlists loaded;
  - Route: ✓ "Route 01 · {name}" or "– No route yet";
  - How far back: "✓ {value}" or "– Skipped ({default})";
  - Schedule: "✓ Hauls at {times}, {zone}" or "– Off: hauls run when you press Haul Now".
- **With no route:** the route warning of §5.6 repeats.
- **Muted:** *"Later, in Settings: keeper playlists, importing old titles, and this guide again."*
- **Go to the Board ›**. The Board then opens normally (`completed_at` is set).

## 6. Errors: what went wrong and how to fix it

Every message keeps the step's progress, never shows provider text, tokens or the secret, and offers the next action.
- **Results that need action** use `role="alert"`, with focus staying on the pressed button.
- **Success** uses `role="status"`.
- **Yu** is Needs you while an error is shown. YouTube's quota used up is the exception: Yu is Out of fuel. `restart_required` is a non-error notice: Yu stays Ready, with the active client and restart instruction shown (§6.1).

### 6.1 Step 3, the client file (`credentials.state` / `credentials.error`)

| State or code | Message (first line bold) and fix |
|---|---|
| `no_file` | **"No client file found in {expected_dir}."** "Save Google's file there, then press Check the file." |
| `file_missing` | **"The file the YUHAUL_OAUTH_CLIENT_FILE setting points to isn't there: {name}."** "Check the setting's path, or remove the setting and save the file in {expected_dir}." |
| `ambiguous_files` | **"There's more than one Google client file in {expected_dir}."** "Keep only one, or rename the one to use to google-client.json, then check again." |
| `not_loaded` | **"Found {name}."** "Press Check the file to start using it." |
| `file_unreadable` | **"YuHaul can't read {name}."** "Make sure YuHaul's user may read the file, then check again." |
| `file_too_large` | **"{name} is too large to be a Google client file."** "Download the client's file again from Google and save it unchanged." |
| `invalid_json` | **"{name} isn't a valid file of this kind: it may have been changed or cut short."** "Download it again from Google and save it unchanged." |
| `not_google_client` | **"{name} isn't a Google client file."** "On Google's page, open your client and use **Download JSON**." |
| `wrong_client_type` | **"This is a Desktop app client. YuHaul needs a Web application client."** "On Google's page, create a new client of type Web application, add the redirect address from step 2, download its file, and put it in place of this one." |
| `missing_secret` | **"The file has no client secret."** "On Google's page, add a secret to the client, download the file again and replace this one." |
| `redirect_missing` | **"The file doesn't list this installation's address."** "On Google's page, open your client, add this redirect address, save, then download the file again and replace the old one:" {expected_redirect_uri} with Copy, then "The file lists: {redirect_uris}" and "Then press Check the file again." |
| `redirect_invalid` | **"The file's redirect address can't be used."** "It must end in /api/auth/callback and start with https:// (or http://localhost). Fix it on Google's page, download the file again and check again." |
| `encryption_key_missing` | **"YuHaul has no encryption key, so it can't store your YouTube access safely."** "Set YUHAUL_ENCRYPTION_KEY on the server as the install guide shows, restart YuHaul, then check again." |
| `encryption_key_invalid` | **"YUHAUL_ENCRYPTION_KEY isn't a valid key."** "Make a new one as the install guide shows, restart YuHaul, then check again." |
| `restart_required` | **"The client file changed while YuHaul was using another one."** "**Restart required:** restart YuHaul to use the new file. Until then YuHaul keeps using the client it started with." (Shown with the active client's ID; Yu stays Ready, because nothing is broken.) |
| An invalid file while a client is active | The code's message, plus *"YuHaul keeps using the client it started with until it's restarted."* |
| `500 setup_check_failed` or no answer | **"Couldn't check the file."** "Nothing was changed. Try again." |

### 6.2 Step 4, connecting (`?auth={code}`, `connection.last_attempt`)

| Code | Message and fix |
|---|---|
| `connected` | **"✓ Connected as {channel_title}."**, or the unknown/no-channel alternatives in §5.4. |
| `account_not_allowed` | **"Google didn't let this account connect."** **Personal mode:** "only the Google account that created the Google project can connect. Connect again and choose that account." "If your channel belongs to a **Brand Account**, it may not work in Personal mode (this isn't known yet). Then use Testing mode instead; there, you'll reconnect once a week." **Use Testing mode instead ›** (to step 2 with Testing mode chosen). Muted: "**Testing mode:** the account must be listed as a test user on Google's consent screen." With Testing mode remembered in this browser, the Testing paragraph comes first. |
| `scope_declined` | **"YuHaul needs both YouTube permissions."** "One lets it read your subscriptions, the other lets it add videos to playlists. Connect again and leave both boxes ticked." |
| `cancelled` | **"The sign-in was cancelled."** "Nothing changed. Connect again when you're ready." Yu stays Ready: cancelling isn't a fault. |
| `sign_in_not_returned` (shown when the guide reopens with `attempt_pending` true, or after Connect with no `auth` result) | **"Google didn't send you back to YuHaul."** "That usually means Google showed an error on its own page. The two common causes:" (1) **"redirect_uri_mismatch:** the client doesn't list this address exactly:" {expected_redirect_uri} with Copy, "Add it on Google's page. If YuHaul is already using that client, download the file again, replace it and restart YuHaul." (2) **"The account isn't allowed:** in Personal mode only the account that created the project; in Testing mode only test users." Then "Connect again." |
| `other` | **"Connecting didn't work, and Google gave no reason YuHaul can show."** "Try again. If it keeps failing, the install guide's troubleshooting section lists what to check." |

### 6.3 Step 5, loading playlists (`playlists.error`)

| Code | Message and fix |
|---|---|
| `api_not_enabled` | **"The YouTube Data API v3 isn't turned on for your Google project."** "Turn it on ↗ (the API's page in Google Cloud), wait a minute, then try again." |
| `quota_exhausted` | **"YouTube's quota for today is used up, so the list can't be loaded now."** "Try again after the reset at {reset, local time}. Nothing is lost." Yu is Out of fuel. |
| `youtube_unreachable` | **"YuHaul couldn't reach YouTube."** "Check the server's internet connection, then try again." |
| `other` | **"Loading the list didn't work."** "Nothing was changed. Try again." |

### 6.4 The guide itself

- **`GET /api/setup` fails:** Yu is Offline with *"I can't reach the depot right now."* and **Try again**; nothing else is shown.
- **`403 agreement_required`:** the guide shows step 1.

## 7. After setup: re-entry and attention

### 7.1 Settings → Setup

A new Settings section, **Setup** (`/settings#setup`), placed first, before YouTube account.
- **The line:** *"Each step's state right now. Opening the guide changes nothing by itself."*
- **A list, one row per step,** with its live state in words:
  - "✓ Agreed, version {v}";
  - "✓ Client {client_id}" or "⚠ Needs attention: {short reason}";
  - "✓ Connected as {channel_title}", or the unknown/no-channel alternatives in §5.4, or "⚠ Needs attention: reconnect";
  - "✓ {n} playlists, {when}" or "Playlist list not loaded. Load playlists from YouTube.";
  - "✓ {n} routes" / "No route";
  - "✓ {value}" / "Not set ({default})";
  - "✓ On: {times}" / "Off".
- **Each row's name** links to its step.
- **Open the setup guide** opens `/setup`.

In the guide opened from Settings:
- every step is a link;
- Back and Next move freely and change nothing;
- the done screen's button reads **Back to Settings ›**;
- redoing a step (Check the file, Connect, Refresh) uses the same actions as during setup.

### 7.2 The attention notice

Use live step status, not `attention` alone, for notices (ARS-027 §4.1). `attention` identifies a guide destination, not a redirect or run-admission decision. The agreement gate is separate and can return `403` instead of setup status.

| Situation | Where it shows | Words and meaning |
|---|---|---|
| Missing or invalid credentials with no active client, detected at startup or Check | After onboarding, Yu’s setup notice on the Board and Settings → Setup | “Setup needs you: {reason}.” **Open step 3**. For a missing file: “YuHaul can't find its Google client file.” For invalid: “YuHaul's Google client file isn't usable.” |
| Failed explicit Check with an active client | Step 3 and Settings → Setup only; no Board-wide credential notice | Show the specific validation result and repair, plus “YuHaul is still using the client it started with.” No additional haul restriction. |
| `restart_required` after Check | Step 3 and Settings → Setup; Yu stays Ready, no Board-wide Needs-you notice | “The client file changed. Restart YuHaul to use the new file. Until then YuHaul keeps using the client it started with.” |
| Connection needs recovery | Existing account Needs-you bubble and Settings → Setup | Existing reconnect action. |
| Terms | Existing agreement gate | Unchanged. |
| Playlist list `not_loaded` | Quietly in Settings → Setup and each picker | “Playlist list not loaded. Load playlists from YouTube.” Settings links to step 5; each picker retains its load/refresh action. The state does not distinguish expiry from never loaded or another unavailable list; do not claim a cause. |

A file change or deletion is not observed continuously: the contract revalidates at startup or Check. Until then the displayed state can remain the last checked state; do not promise immediate notice. An unavailable playlist list is quiet, never causes a redirect or Board-wide Needs-you mood, and does not stop hauls or existing targets. A simultaneous real blocker still follows its own rules. Among Needs-you reasons the order remains account, setup, schedule, errors.

### 7.3 Haul Now with no route (BR-049 AC3)

On the Board, while `route.state = none`, Haul Now's confirmation becomes:
- **Title:** **"Haul with no routes?"**
- **Text:** *"You have no routes yet, so this haul would turn away every video it finds. Turned-away videos stay turned away: no later haul looks at them again."*
- **Buttons:**
  - **Add a route** (primary; initial focus; to `/routes/new`);
  - **Haul anyway**;
  - **Cancel**.

  Escape and Cancel close it and change nothing.

## 8. Layout

### 8.1 Desktop (≥ 1024 px)

- **Header:** a 56 px bar with the logo, "Setup" and **Install guide ↗**.
- **Below it, two columns:**
  - **Left (300 px):** the **setup board**. It uses the departures board's materials (`board`, `board-cell`, `board-text`, monospace), with the header "SETUP · STEP {n} OF 5" ("SETUP · OPTIONAL", "SETUP · DONE"). Each row reads "{nn} {name}" with the status "● DONE" (`board-ok`), "▶ NOW" (`board-warn`), "○ LATER" or "○ OPTIONAL" (`board-muted`) or "– SKIPPED". A dashed separator labelled "OPTIONAL" comes before step 6. The current row has a 4 px `board-warn` bar at its left edge plus "▶ NOW". It is never marked by colour alone, and never by a ring, which would look like keyboard focus.
  - **Right (up to 860 px):** the step `h1`, the Yu stage, the step panel (`panel`, 22 px padding) with the button row at its end, and the footer line.

### 8.2 Phones (< 1024 px)

- **Header:** a 48 px bar.
- **The setup board collapses** into one dark line: "Step {n} of 5 · {name}" and **All steps ▾**. That is a disclosure button (`aria-expanded`); it opens the full board as a list under it, and it is collapsed by default.
- **Then:** the `h1`, the stage (Yu at 72–84 px, one bubble), the panel (14 px padding) and the footer.
- **Copy boxes** wrap: the value on its own line, **Copy** under it.
- **The button row** stays at the end of the panel, never sticky, with buttons at least 44 px high. Back stays at the left; Skip and the forward button stay at the right, wrapping under when needed.
- **Code values** break anywhere (`overflow-wrap: anywhere`), so a long redirect address never scrolls sideways.
- **At 320 px and 200 % text** everything reflows with no horizontal scroll (SC 1.4.10).

## 9. Keyboard and screen readers (WCAG 2.2 AA)

- **Landmarks:**
  - the header is `banner`;
  - the setup board is `nav` labelled "Setup steps", an ordered list in which the current step's link has `aria-current="step"` and each row's status is text;
  - the step is `main`;
  - the footer is `contentinfo`.
- **Reading and tab order:** header → setup board (on phones: the All steps button, then the list when open) → `h1` → Yu's controls (Pause) → the step's content and actions in order → the button row (Back, Skip, forward). The order in the code matches what is on screen (SC 1.3.2, 2.4.3).
- **On every step change** (forward, Back, a board link, return from Google), focus moves to the new step's `h1` (`tabindex="-1"`) and the document title changes (SC 2.4.2). There is no extra announcement.
- **Results:** success in a polite `role="status"` region under the action. Errors in `role="alert"`, with focus kept on the pressed button. The result stays until the next action (SC 4.1.3).
- **Copy buttons** are named "Copy {what}" ("Copy redirect address", "Copy setup command"). After copying, a polite "Copied." follows. If copying isn't allowed, the value is selected and *"Press Ctrl+C (⌘C) to copy."* is shown.
- **The route choice** is a native radio group with a `legend`. **Or do it by hand** and **What YuHaul asks Google for** are native `details` disclosures.
- **Links that leave YuHaul** (Google, the install guide) say so: "↗" plus the hidden text "(opens in a new tab)". **Connect YouTube** opens in the same tab and says "You'll go to Google and come back here."
- **Unavailable forward buttons:** see §3.3. They are never `disabled`, so they stay discoverable.
- **Targets:** at least 24 × 24 px, and at least 44 px high on phones (SC 2.5.8).
- **Focus rings:** the §10.2 `focus` on light surfaces and `focus-on-dark` on the setup board.
- **Contrast:** every pair is a Depot Board token pair already measured (§10.2). The error box's text is `ink` on `#fdecea`, with its heading in `bad-text`; the success box is `ok-chip`.

## 10. Motion

- **Yu** follows the person's Motion setting, reduced motion and Pause (Depot Board §8): idle in Cozy and Lively, still under Still.
- **Step change:** in Lively, Yu rolls in about 24 px from the left on the new step (about 300 ms, decorative). In Cozy and Still the change is instant.
- **Working** (checking, connecting, loading): Yu is Hauling, with casters spinning in Cozy and Lively and still under Still. The button's words carry the meaning.
- **Done:** Proud. Lively adds one burst of the Board's confetti behind the stage. Cozy shows Proud's static sparkles.
- **Nothing else moves.** The setup board, panels and results appear instantly.

## 11. Fit with the Depot Board world

- **Vocabulary:** "haul", "route", "turned away" and "the Board", as everywhere. "Setup guide" names the wizard; Yu is "your guide".
- **Look:** the setup board is a departures board for the setup itself, so the first screen already looks like the depot the person is about to open.
- **Classic wizard spirit:** a steps list beside the step, Back and Next at the bottom right, one thing per step, and a "done" page. Yu with a prop per step is the familiar wizard illustration.
- **Not shown during setup:** the fuel gauge and the app navigation, because nothing behind them works yet.

## 12. Owner content, decisions and open points

**Owner-approved direction (2026-12-12):** retain the departures-board setup style rather than a plain wizard list, Yu's proposed voice, and the approximate 15-minute overall and 5-minute Google estimates. The board connects the familiar step-by-step wizard to the Depot Board; the plain list was the quieter alternative. The estimates are guidance, not a promise.

**Remaining owner approval before release:** the terms of use and privacy policy, the "In short" summary, and version label and date (existing admin design OQ-7). Mock-up text is placeholder, not approved policy. This does not block unrelated build preparation.

**Remaining work for documentation:** identify where the install guide is published and how the Docker data folder is named. ARS-027 §5.2 (`df248fb`) identifies the install guide and deployment-specific data-folder guidance. The download contract is settled in §5.1, but the download-dependent journey remains incomplete until its real implementation and packaged image are verified.

**Unverified compatibility:** whether Personal mode works with a channel owned by a Brand Account remains untested (ARS-027 S14). Keep the honest uncertainty and the External/Testing fallback with its seven-day reconnection warning; update the words only after evidence resolves it.

**Integration note for the architect and General:** ARS-027 §4.6 supplies an optional YouTube channel title, not an email; §4.4 returns OAuth callbacks to Settings after completion. Revision `794f59a` settles step 2 resume and active/inactive credential notice placement (§§3.2, 7.2); no watcher or new haul gate is implied. ADR-049 and ARS-027 remain on `docs/first-run-setup-arch`. ARS-027 §5.1 (`df248fb`) specifies the protected download, attachment filename and exact local command; the route form and setup routes also require their accepted capabilities. No implementation has been validated here.

## 13. Checks for the implemented experience

1. **Fresh install:** every path opens `/setup/terms`; `/terms` and `/privacy` stay reachable; Haul Now is refused with the §3.4 copy.
2. **Resume:** before checking the file, reload or open another browser: step 2 is the entry (§3.2), and step 3 is reachable and can Check without falsely marking step 2 done. After a successful Check, restart YuHaul and open a phone browser: the guide opens at step 4, with steps 1–3 "● DONE".
3. **Each §6 code shows its own message and fix,** progress is kept, no secret or provider text appears, and focus stays on the pressed button.
4. **Done out of band:** a file placed and checked from another tab, or env credentials, show step 3 done.
5. **Keyboard:** each step change focuses the `h1`; the setup board links reach done steps; unavailable forward buttons are focusable and explain themselves.
6. **Screen reader:** the board reads "02 Google project, current step, now"; results are announced once.
7. **Layout:** at 360 and 320 px, no horizontal scroll and the redirect address wraps; at 1280 px, the two columns.
8. **Both looks** (TV cart, Classic) with every prop, at every motion level; under Still nothing moves.
9. **After completion:** remove the client file while active; before Check or restart no immediate detection is promised. Check reports the missing file with active credentials still in use, locally in step 3 and Settings only; a changed file produces `restart_required` with Yu Ready. An inactive credential problem after onboarding shows the Board notice. Disconnecting shows Reconnect. An unavailable playlist list shows neutral not-loaded copy only in Settings → Setup and pickers, with reload in both; no page redirects and hauls continue. Check connected, unknown-title and no-channel variants without showing an email.
10. **Script download:** after agreement and existing access checks, download the `setup-google.sh` attachment from `/api/setup/setup-google.sh` without a source checkout; run the accurately named file locally with signed-in `gcloud`, then finish the OAuth client in Google Console. The official Google Cloud CLI installation link and signed-in prerequisite appear before the command; the manual Console path says it does not need `gcloud`. A download failure leaves that manual path usable. Verify keyboard access, visible focus and 320 px reflow (WCAG 2.2 AA SC 2.1.1, 2.4.7, 1.4.10). The browser download alone never marks progress complete.
11. **Haul Now with no route** shows the §7.3 dialog with focus on **Add a route**.
