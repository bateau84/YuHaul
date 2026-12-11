---
type: decision
title: "ADR-049 — First-Run Setup: Google Client File, In-Process Activation and Derived Wizard State"
description: YuHaul reads Google's downloaded web-client JSON from a file in its data folder (or a mounted path), checks it on demand, and activates OAuth in the running process the first time valid credentials appear. No secret is ever typed into or sent through the web app. Environment variables keep precedence, so existing installs are untouched. The wizard's state is derived from facts the server already has, plus one stored "setup finished" mark. Pasting the secret into the wizard is an owner decision with three options. The setup script only creates the Google project, enables the API and prints what to do next.
tags: [architecture, decision, setup, onboarding, oauth, security, personal-mode, configuration]
timestamp: 2026-12-12T00:00:00Z
---

**Status:** proposed technical decision, 2026-12-12. Not implemented. One part waits for an owner decision: whether the wizard may also accept a pasted or uploaded secret (see [For the owner](#for-the-owner-may-the-wizard-accept-the-secret)). Everything else is ready and does not depend on that answer. The specifier's requirement on `feat/first-run-setup` was not available when this was written; if it promises something different, it wins on product meaning and this decision is rechecked. The exact contract is [ARS-027](../spec/ars-027-first-run-setup-api.md). Independent critique is recommended before implementation.

## Decision

1. **Credentials come from a file, read on demand.**
   - YuHaul reads Google's downloaded **web-client JSON** from its data folder: the folder that holds the database (`/data` in the container). The file can be called `google-client.json`, or it can keep Google's own name `client_secret_<id>.apps.googleusercontent.com.json` if exactly one such file is there. `YUHAUL_OAUTH_CLIENT_FILE` names another path, for example a Kubernetes Secret mounted as a file.
   - The wizard tells the user where to save the file and offers **Check**. Check makes the server read the file again.
   - The first time valid credentials appear, the server **activates OAuth in the running process**, with no restart.
   - The secret never passes through the browser and is never stored in SQLite by this path.
2. **Environment variables keep precedence.** If `YUHAUL_OAUTH_CLIENT_ID` is set, the environment is used exactly as today and any file is ignored; the status reports the ignored file. The owner's install changes in nothing.
3. **Changing credentials that are already active needs a restart.** The wizard shows `restart_required` when the file no longer matches the active client.
4. **Wizard state is derived.** `GET /api/setup` reports each setup fact: encryption key, client credentials, YouTube connection, playlists loaded, first route, first haul. It also reports the next incomplete step and whether setup is complete. The only stored state is one mark, `setup_finished_at`, written when the user finishes or skips the wizard. An install that already has a working client, a connection and a route counts as complete without the mark. That is how the owner's install never sees the wizard.
5. **Pasting or uploading the secret in the wizard is not built** unless the owner chooses it (options below). The recommendation is not to.
6. **The setup script** creates or selects the Google Cloud project, enables `youtube.googleapis.com`, prints the Google Cloud console pages and the exact redirect URI, and opens YuHaul's own address. The wizard takes over from there. Google offers no command to create an ordinary OAuth web client `[unverified against current gcloud]`, so the console steps stay manual and the wizard guides them.

**Example (Personal mode).**

1. The user runs the setup script. It creates project `yuhaul-ana`, enables the YouTube Data API, and prints:
   - "Create an OAuth client of type *Web application* at https://console.cloud.google.com/apis/credentials?project=yuhaul-ana";
   - "Add this redirect URI: `http://localhost:8080/api/auth/callback`".

   Then it opens http://localhost:8080.
2. Yu's wizard shows step 2, "Give YuHaul your Google client". The user downloads the JSON from Google and saves it into the YuHaul folder.
3. They press **Check**. The server reads `client_secret_123-abc.apps.googleusercontent.com.json`, finds a `web` client whose redirect URIs include `http://localhost:8080/api/auth/callback`, and activates OAuth.
4. The wizard moves to "Connect YouTube".

## Problem

The server builds its OAuth configuration once at startup from `YUHAUL_OAUTH_CLIENT_ID`, `YUHAUL_OAUTH_CLIENT_SECRET` and `YUHAUL_OAUTH_REDIRECT_URL`. These come from the Kubernetes Secret `yuhaul-oauth` (`cmd/server/main.go:441–445`, `k8s/deployment.yaml:57–76`). When the client ID is empty, auth runs as `auth.NewDisabledService()` and the encryption key is never decoded (`main.go:121–148`). A first-time user therefore has to create a Google project and an OAuth client, copy three values into environment variables or a Secret, and restart. The owner wants a guided first run instead, with Yu leading the user through setup, and approved reading Google's downloaded JSON directly.

**Facts checked.**

- **The JSON shape.** Google's web-client JSON nests the values under `web`: `client_id`, `client_secret` and `redirect_uris` (a list), plus `auth_uri` and `token_uri`. `golang.org/x/oauth2/google.ConfigFromJSON` (v0.37.0, already a dependency) reads exactly these. It also accepts an `installed` (desktop) client, and silently uses `redirect_uris[0]` and the file's `auth_uri`/`token_uri` (`google/google.go:44–81`). ARS-027 therefore uses its own parser with stricter rules.
- **Access protection.** YuHaul has no login. Access is protected by Traefik BasicAuth at the ingress, and local access (port-forward, `docker run`) is an explicit trusted bypass ([ADR-010](adr-010-traefik-basic-auth-ingress-boundary.md)). Personal mode is local access.
- **Google's "Testing" status.** An External app left in "Testing" receives refresh tokens that **expire after 7 days** for any scope beyond basic profile, which includes the YouTube scope. Source: Google's [OAuth 2.0 overview](https://developers.google.com/identity/protocols/oauth2), "Refresh token expiration". See Findings.

## Satisfies

The owner-approved first-run wizard, Personal-mode install guide, setup script, and reading of the downloaded client JSON (relayed 2026-12-12). The formal requirement is being written on `feat/first-run-setup`. Existing: [BR-001 — Secure YouTube Account Connection](../../requirements/requirements/br-001-secure-youtube-account-connection.md), unchanged.

## Decision drivers

1. **No new way for a stranger to install their own Google client** before the owner does, in any deployment, including local ones without BasicAuth.
2. Existing installs keep working with no change.
3. No restart in the guided path, because a Personal-mode container may not restart itself.
4. Secrets are never shown back, logged, or sent through the browser unless the owner explicitly accepts that.
5. As little new state as possible: the wizard should be wrong only when the facts are.

## Options and comparison

### 1. How client credentials get in

| Option | How | Security exposure | Verdict |
|---|---|---|---|
| **(a) File only (chosen)** | Saved or mounted file. The wizard guides, and Check makes the server read it. | None new. Only someone who can write the data folder or the Secret can install credentials, and they already control the host. Check carries no secret, so a forged Check (CSRF) can at most cause a harmless re-read. Nothing to display or replace through HTTP. | Chosen. The friction is one "save the file into this folder" step. |
| (b) Paste or upload into the wizard, stored encrypted in SQLite | `POST` with the JSON. Stored with `YUHAUL_ENCRYPTION_KEY`. Activated in process. | **First come, first served:** before setup, whoever reaches the URL first can install their own client. Behind BasicAuth that is only the owner; in Personal mode, anyone who can reach the port (the LAN, if Docker publishes on `0.0.0.0`). **CSRF:** any web page the owner visits can submit a form or `multipart` upload to `http://localhost:8080` without a CORS preflight; no endpoint checks `Origin` today. **Replacement after setup:** the same exposure lets someone swap the client, disconnecting the owner or putting their own Google project behind the owner's consent. **Redirect abuse:** if the redirect URI were taken from the submitted JSON, the owner's authorization code could be sent to the attacker's server, giving them a refresh token for the owner's YouTube account. **Display:** the secret must never come back in any response. These are mitigable (setup token, same-origin checks, redirect fixed to YuHaul's own callback, before-setup only, write-only secret), at the cost of a new secret-ingesting endpoint and a stored secret. | Owner decision (below). Not recommended. |
| (c) Both | (a) and (b) | All of (b)'s exposure, plus a precedence rule between stored and file credentials. | Same owner decision. |

### 2. Activation

| Option | Why it wins or loses |
|---|---|
| **One-time in-process activation (chosen)** | `auth.Service` moves from not configured to configured exactly once, under its mutex. The many components that hold `authSvc` see it with no rewiring. Replacing active credentials stays a restart, which avoids invalidating live renewals mid-flight. |
| Self-restart (exit and rely on the supervisor) | Personal-mode `docker run` without `--restart` would just stop. Kubernetes would restart, but with a visible gap. Rejected. |
| Full hot-swap of active credentials | Must coordinate with in-flight renewals, dispatch fences and stored tokens issued to the old client. Much complexity for a rare event. Rejected; restart instead. |

### 3. Wizard state

| Option | Why it wins or loses |
|---|---|
| **Derived facts plus one "finished" mark (chosen)** | The wizard is never out of step with reality. Resuming is automatic (the next step is the first incomplete fact), and existing installs are complete by their facts. |
| A stored step machine | It can drift from the facts (a user disconnects; a file is removed) and needs a migration for existing installs. Rejected. |
| Web-only (localStorage) | Per browser, so a second device would show the wizard again. Rejected. |

### 4. Setup script

| Option | Why it wins or loses |
|---|---|
| **Google-side only (chosen):** project, API, printed console links and redirect URI, open YuHaul | No secrets. Idempotent. It does not duplicate the wizard's checks. |
| Also download or move the JSON, write env files, start the container | Handles the secret, varies by platform, and duplicates the wizard. Rejected. |

## For the owner: may the wizard accept the secret?

**What you are choosing.** Whether a new user may give YuHaul its Google client by pasting or uploading it in the web page, instead of saving a file into YuHaul's folder. The file route is built in either case.

| Option | What it means for you | What it risks |
|---|---|---|
| **1. File only (recommended)** | The wizard says: "Save the file you downloaded into your YuHaul folder, then press Check." One extra step in a file manager. | Nothing new. |
| 2. Paste or upload, protected by a setup code | When YuHaul starts for the first time, it prints a one-time setup link with a code in its log, for example `http://localhost:8080/setup#code=…`. The setup script shows it. Pasting works only with that code, only until setup is finished, and only from YuHaul's own page. Afterwards, credentials can only change through the file and a restart. | Little. Someone would need the printed code. The cost is a secret-accepting endpoint, a stored encrypted secret, and the need to find the code (easy with the script; one log command without it). |
| 3. Paste or upload, no code | Simplest for the user. | In Personal mode, anyone on your network who reaches YuHaul first, or a malicious web page you visit while YuHaul runs, could install their own Google client before you do. Not acceptable without BasicAuth in front. |

If you choose option 2, the architect adds its contract to ARS-027: setup token, same-origin rule, fixed redirect, write-only secret, `before setup` window, and precedence below the file. Nothing already built changes.

## Precedence, compatibility and migration

1. **Environment.** `YUHAUL_OAUTH_CLIENT_ID` non-empty means the environment is used exactly as today: all three values, the same validation and the same startup failure on errors. Files are not read for credentials, but are reported as `ignored`.
2. **File.** `YUHAUL_OAUTH_CLIENT_FILE` if set, else `google-client.json` in the data folder, else exactly one `client_secret_*.apps.googleusercontent.com.json` there. It is read at startup and on Check. `YUHAUL_OAUTH_REDIRECT_URL`, if set, picks the redirect URI and must be in the file's list.
3. **Nothing.** Auth stays disabled, as today with an empty client ID, and the wizard guides the user.

**Encryption key.** `YUHAUL_ENCRYPTION_KEY` stays required for a configured client, because tokens are stored encrypted. If it is missing or invalid, the client step reports it and activation waits. The server does **not** generate one: a key file stored beside the database would protect nothing against a copy of that folder. The install guide and Personal-mode command supply it.

**Migration.** None. No schema change: the finished mark is one row in the existing `settings` table. Existing Kubernetes installs keep `yuhaul-oauth` and their env vars. A Kubernetes user may instead mount the downloaded JSON as a Secret file and set `YUHAUL_OAUTH_CLIENT_FILE`.

## Consequences

- **Positive.** A first run needs no env vars for the client and no restart. No secret crosses HTTP. The wizard reflects reality and resumes anywhere. The owner's install is untouched.
- **Negative.** Changing the client needs a restart. Personal mode needs a file-manager step.
- **Security finding, outside this decision (not blocking, needs an owner).** No state-changing endpoint checks `Origin` or `Sec-Fetch-Site`. In Personal mode, without BasicAuth, any web page the user visits can make the browser send simple cross-site `POST`s to `localhost:8080`. Endpoints that accept a body-less `POST` (Run Now, Stop, Discard and similar) could be triggered. BasicAuth does not stop this either, because browsers resend cached BasicAuth credentials cross-site. A small global middleware (reject unsafe methods whose `Sec-Fetch-Site` is `cross-site`, or whose `Origin` does not match the request host) would close it. Recommended as its own decision before Personal mode is promoted. ARS-027's endpoints apply that rule already.
- **Product finding (for the specifier and owner).** Google's "Testing" status expires refresh tokens after 7 days, so a Personal-mode user who leaves the app in Testing must reconnect every week. Publishing to "In production" removes the limit, but publishing may require homepage and privacy-policy URLs and shows an "unverified app" warning. The install guide must say this, and the wizard should explain a weekly reconnect. Which route the guide recommends is a product decision.
- **Exposure in Personal mode generally.** A `docker run -p 8080:8080` publishes on every interface. The guide should use `-p 127.0.0.1:8080:8080`, consistent with ADR-010's local-access bypass.
- **Agreement gate.** If ARS-023's agreement gate is built, `GET /api/setup` and Check must be reachable before agreement, or the wizard must contain the agreement step. The specifier and designer decide which.

## Confirmation

ARS-027 §6 lists the tests. Ready for implementation: everything except owner option 2 or 3. Implementation proof: the ARS-027 tests, plus one manual Personal-mode run from an empty folder to a first haul, recorded by the coder. **Reconsider** if the owner chooses option 2, if Google gains an API to create web clients (the script could then do more), or if credential rotation becomes frequent (a hot-swap).

## Derived from

- [ADR-010 — Protect YuHaul Ingress with Traefik BasicAuth](adr-010-traefik-basic-auth-ingress-boundary.md)
- [ADR-039 — Saved Playlist List with Explicit Refresh](adr-039-saved-playlist-list-with-explicit-refresh.md)
- [ADR-043 — Schedule Zone in Scheduler Settings, Wall-Clock Slot Resolution and a Durable Save Mark](adr-043-schedule-zone-storage-and-wall-clock-slots.md)
