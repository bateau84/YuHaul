---
type: decision
title: "ADR-049 — First-Run Setup: Google Client File, In-Process Activation and Derived Wizard State"
description: YuHaul reads Google's downloaded web-client JSON from a file (its data folder, or YUHAUL_OAUTH_CLIENT_FILE), checks it on demand, and activates OAuth in the running process the first time valid credentials appear. The owner decided on 2026-12-12 that the wizard never accepts the secret through the web page. Environment variables keep precedence, so existing installs are untouched. Setup progress is derived from real state (BR-049's five required steps and three optional ones); one server-written completion mark separates a fresh install, where the guide is forced and production runs are refused, from an established one. The setup script does only the Google project, the API and the Personal-mode page.
tags: [architecture, decision, setup, onboarding, oauth, security, personal-mode, configuration]
timestamp: 2026-12-12T00:00:00Z
---

**Status:** accepted technical decision, 2026-12-12. Not implemented. **Owner decision 2026-12-12: file only** ("do as recommended"); see [Owner decision](#owner-decision-2026-12-12-file-only). Reconciled the same day with [BR-049](../../requirements/requirements/br-049-guided-first-run-setup.md) and [BR-050](../../requirements/requirements/br-050-installation-guide-and-setup-script.md) (`5c2a695`, `feat/first-run-setup`), which win on product meaning, and corrected for Google's Personal mode (critic, sources fetched 2026-12-12). See [Revision](#revision-2026-12-12-requirements-owner-decision-personal-mode). The exact contract is [ARS-027](../spec/ars-027-first-run-setup-api.md). It depends on BR-047's agreement gate ([ARS-023](../spec/ars-023-terms-and-privacy-agreement.md), proposed and not built), which provides required step 1.

## Decision

1. **Credentials come from a file, read on demand.**
   - YuHaul reads Google's OAuth client JSON **exactly as downloaded** (BR-049 AC5) from its data folder (`/data`). The file can be called `google-client.json`, or keep Google's own name `client_secret_<id>.apps.googleusercontent.com.json` if exactly one such file is there. `YUHAUL_OAUTH_CLIENT_FILE` names another path, for example a Kubernetes Secret mounted as a file.
   - The guide tells the owner where to save it and offers **Check**. Check makes the server read the file again. The first time valid credentials appear, the server **activates OAuth in the running process**, with no restart.
   - The secret never passes through the browser, and is never shown, logged or stored in SQLite.
2. **Environment variables keep precedence.** If `YUHAUL_OAUTH_CLIENT_ID` is set, the environment is used exactly as today. Any file is ignored and reported as ignored. The guide shows the credentials step as complete (AC5).
3. **Changing active credentials needs a restart.** The guide shows `restart_required` when the file no longer matches the active client. "Replace the client credentials" from AC8 means replacing the file, then restarting.
4. **Setup progress is derived from real state (AC6).** `GET /api/setup` reports BR-049's steps in order:
   - required: terms, Google client, credentials, YouTube connection, playlists loaded;
   - optional: first route, initial lookback, schedule.

   Each step is complete exactly when its fact holds.
5. **One completion mark: fresh install or established install.** The server writes `settings.setup_completed_at` the first time it observes all five required steps complete. At startup it also writes the mark for an existing install that has any production run, so the owner's install is never treated as fresh.
   - **No mark (fresh install):** the guide is forced (every page leads to it, AC7), and production runs are refused (`409 setup_incomplete`, AC3).
   - **Mark present (established install):** the guide is reachable from Settings with live status (AC8). The `attention` step is a destination for deliberate re-entry, not a general notice or gate. Haul-stopping lapses surface on the Board and in Settings under ARS-027 §4.1, including the existing agreement gate for a new unagreed policy. Saved playlist list expiry surfaces only in Settings → Setup and in pickers, with reload; it does not affect hauls. No lapse re-enables the first-run redirect or `setup_incomplete`; the affected feature's own restrictions still apply.
6. **Scheduled hauls stay off on a fresh install.** Today `schedule_enabled` is off when absent, so nothing changes. The guide's optional schedule step, or Settings, turns it on.
7. **Errors have codes.** Each failure in a step carries an enumerated code that the web turns into BR-049 AC9's messages. Google's own error pages cannot all be seen from YuHaul; ARS-027 §4.5 says which cases are told apart directly and which are explained when a sign-in does not come back.
8. **The setup script** (BR-050) does three things:
   - creates or uses the project and enables `youtube.googleapis.com`;
   - opens Google's Personal-mode page for the project, or prints its link;
   - prints this installation's redirect URI, and reports every part already in place.

   It handles no secret. Google removed the OAuth client commands from `gcloud` in March 2026 (BR-050, research relayed), so the client is created on the opened page.

**Example (Personal mode, Docker on the owner's laptop).**

1. The owner runs `scripts/setup-google.sh --project yuhaul-ana --url http://localhost:8080`. It creates the project, enables the API, opens `https://console.cloud.google.com/auth/overview/personal?project=yuhaul-ana`, and prints `http://localhost:8080/api/auth/callback`.
2. On that page the owner creates the client and downloads `client_secret_123-abc.apps.googleusercontent.com.json` into the YuHaul folder.
3. In YuHaul, Yu shows the terms. The owner agrees.
4. Steps 2–3 then show the client step. The owner presses **Check**: the file is a Web client that lists the redirect URI, so OAuth activates.
5. **Connect YouTube** succeeds. **Load playlists** loads 42 playlists.
6. The guide offers a first route, the lookback and the schedule. The owner skips them, and the Board opens.
7. Because no route exists, the guide warned that a haul now would reject everything it finds. Haul Now stays available.

## Problem

The server builds its OAuth configuration once at startup from three environment variables (`cmd/server/main.go:441–445`, Secret `yuhaul-oauth`). When the client ID is empty, auth runs disabled (`main.go:121–148`). The owner wants a guided first run (BR-049) with an install guide and script (BR-050), and YuHaul reading Google's downloaded client JSON directly.

**Facts checked.**

- **The JSON shape.** Google's web-client JSON nests `client_id`, `client_secret` and `redirect_uris` (a list) under `web`, as `golang.org/x/oauth2/google.ConfigFromJSON` v0.37.0 reads it. That function also accepts desktop (`installed`) clients, and silently uses `redirect_uris[0]` and the file's `auth_uri`/`token_uri` (`google/google.go:44–81`). ARS-027 therefore uses stricter rules.
- **Access protection.** YuHaul has no login. Access is protected by Traefik BasicAuth at the ingress, and local access is an explicit trusted bypass ([ADR-010](adr-010-traefik-basic-auth-ingress-boundary.md)).
- **Google's Personal mode** (critic, sources fetched 2026-12-12; Google Cloud help answers 15549945 and 15544987).
  - It is its own user type, with no Testing or In-production status.
  - Its apps are not subject to the OAuth user cap or the 7-day test-user token expiry, and show no unverified-app screen.
  - Only the creating Google account can authorize; any other account gets `client_user_mismatch`.
  - An existing External project cannot be converted; it needs a new project.
  - **Unknown:** whether a channel owned by a **Brand Account** works. Many YouTube channels are Brand Accounts. Test S14 checks it.
- **The fallback.** An External app in Testing status gets YouTube refresh tokens that expire after 7 days (Google's OAuth 2.0 overview). Any refresh token can also stop working: unused for six months, revoked, over the 100-tokens-per-client limit, or by Workspace admin policy. All of these show up as `invalid_grant` on renewal.
- **Unknown:** whether Personal mode's downloaded file is a `web` client. ARS-027 accepts only `web` (AC5). S14 checks this; if Personal mode produces another type, this decision is reopened.

## Satisfies

| Requirement | How |
|---|---|
| [BR-049](../../requirements/requirements/br-049-guided-first-run-setup.md) AC1 | Auth disabled is a normal startup; the web opens the guide while there is no completion mark. |
| BR-049 AC2 | `GET /api/setup` step list, in BR-049's order, with required and optional marked. |
| BR-049 AC3 | Run admission refuses `setup_incomplete` before the completion mark. The schedule defaults to off. The route count drives the warning before Haul Now. |
| BR-049 AC4 | Satisfied elsewhere: the guide's content (designer). The architecture supplies the redirect URI, the scopes and the `client_user_mismatch` code. |
| BR-049 AC5 | File as downloaded; strict validation; client ID and listed redirect URIs shown; secret never shown or logged; env installs complete. |
| BR-049 AC6–AC8 | Derived steps, `next_step`, the completion mark and deliberate re-entry from Settings. ARS-027 §4.1 separates Board-visible blockers from quiet playlist expiry; S16 checks both. |
| BR-049 AC9 | Error codes (ARS-027 §4.5). |
| [BR-050](../../requirements/requirements/br-050-installation-guide-and-setup-script.md) AC3–AC5 | Script contract (ARS-027 §5). AC1–AC2 (the guide's text) are satisfied elsewhere. |
| [BR-001](../../requirements/requirements/br-001-secure-youtube-account-connection.md) AC4, AC11 | The secret is never displayed or logged. |

## Decision drivers

1. No way for a stranger to install their own Google client before the owner does, in any deployment, including local ones without BasicAuth.
2. Existing installs keep working with no change: not forced into the guide, not blocked from hauling.
3. No restart in the guided path.
4. Secrets are never shown back, logged, or sent through the browser.
5. Progress follows real state (AC6). Stored state is limited to what real state cannot express: "this install has been set up once".

## Options and comparison

### 1. How client credentials get in (owner decision, 2026-12-12)

| Option | How | Security exposure | Outcome |
|---|---|---|---|
| **1. File only** | The file is saved or mounted; Check makes the server read it. | None new. Only someone who can write the data folder or the Secret can install credentials, and they already control the host. Check carries no secret, so a forged Check can at most cause a harmless re-read. | **Chosen by the owner.** |
| 2. Paste or upload, protected by a printed one-time setup code | A secret-accepting endpoint, usable only with the code from the startup log, only before setup, and only same-origin. Secret stored encrypted in SQLite. | Small, but real: a new endpoint that ingests secrets, a stored copy of the secret, and a code that can leak through shared logs. | **Rejected.** It adds a secret-handling surface and stored secret for one fewer file-manager step. The file route gives the same result with no new exposure. |
| 3. Paste or upload, no code | Same endpoint, unprotected before setup. | **First come, first served:** in Personal mode, anyone who reaches the port, or a malicious page through CSRF, could install their own client before the owner. **Replacement:** the same path lets someone swap the client later. **Redirect abuse:** a redirect taken from submitted JSON could send the owner's authorization code to an attacker. | **Rejected.** Unacceptable without BasicAuth in front, and Personal mode has none. |

### 2. Activation

| Option | Why it wins or loses |
|---|---|
| **One-time in-process activation (chosen)** | `auth.Service` moves from not configured to configured once, under its mutex. Every holder of `authSvc` sees it. Replacing active credentials stays a restart, which avoids racing live renewals. |
| Self-restart | A Personal-mode `docker run` without `--restart` would just stop. Rejected. |
| Full hot-swap | Must coordinate in-flight renewals, dispatch fences and tokens issued to the old client. Rejected; restart instead. |

### 3. Setup state

| Option | Why it wins or loses |
|---|---|
| **Derived steps plus a server-written completion mark (chosen)** | AC6: steps follow real state, including steps done in Settings or by the operator. The mark separates "never set up" (forced guide, refused runs: AC3, AC7) from "set up once, something broke" (attention, AC8), which real state alone cannot distinguish. An existing install gets the mark at startup, so it is untouched. |
| Derived only, no mark | An established install whose playlist list was never loaded, or whose account is disconnected, would be forced back into the guide and blocked from hauling. That violates AC8 and the "untouched" goal. Rejected. |
| A user-written "finished" mark (this ADR's first version) | Not in BR-049: the guide closes when the required steps are complete (AC8), not when the user clicks Finish. Rejected. |
| A stored step machine, or browser-only state | Drifts from the facts (AC6), and is per browser (AC7). Rejected. |

### 4. Setup script

| Option | Why it wins or loses |
|---|---|
| **Google side only (chosen):** project, API, Personal-mode page, redirect URI | No secrets, rerun-safe, and it does not duplicate the guide (BR-050 AC3–AC5). |
| Also handle the JSON, env files or containers | Handles secrets, varies by platform, and duplicates the guide. Rejected. |

## Owner decision (2026-12-12): file only

The owner chose option 1: "do as recommended". The guide never accepts the client secret through the web page. The owner saves Google's downloaded file into YuHaul's data folder, or points `YUHAUL_OAUTH_CLIENT_FILE` at it, and presses Check. Options 2 and 3 are rejected for the reasons in the table above. This closes the open question in BR-049 AC5 about how credentials are given; how they are stored follows: as a file, managed by the operator, never in SQLite.

## Precedence, compatibility and migration

1. **Environment.** `YUHAUL_OAUTH_CLIENT_ID` non-empty means today's behavior: all three values and today's validation. A file is reported as `ignored`.
2. **File.** `YUHAUL_OAUTH_CLIENT_FILE`, else `<data dir>/google-client.json`, else exactly one `client_secret_*.apps.googleusercontent.com.json` in the data dir. It is read at startup and on Check.
3. **None.** Auth is disabled, as today with an empty client ID.

- **Encryption key.** `YUHAUL_ENCRYPTION_KEY` stays required to activate a client. The server never generates one, because a key file beside the database protects nothing against a copy of that folder.
- **Migration.** No schema change; the mark is a row in `settings`. The startup backfill writes `setup_completed_at` for an install that has any `run` with `run_type IN ('scheduled','manual')`, using the earliest such run's `started_at`. The owner's install therefore never sees a forced guide or a `setup_incomplete` refusal.

## Consequences

- **Positive.** A first run with no env vars for the client and no restart. No secret crosses HTTP. Progress is real and resumable from any browser. Established installs are untouched.
- **Negative.** Changing the client needs a restart. Personal mode has a file-manager step.
- **Dependency.** Required step 1 needs BR-047's agreement gate (ARS-023, not built). The wizard cannot ship before it. With the gate, `GET /api/setup` answers `403 agreement_required` before agreement, and the web treats that answer as "step 1 incomplete"; no exemption is needed.
- **Security, existing, decided separately.** No state-changing endpoint checks `Origin` or `Sec-Fetch-Site`. This is fixed by the global same-origin rule of ADR-050 (branch `docs/csrf-same-origin`, which ships ahead of the guide). ARS-027's endpoints rely on it.
- **Personal mode and Brand Accounts.** If a Brand-Account channel cannot be authorized in Personal mode (`client_user_mismatch`), the guide's fix offers the External/Testing fallback, whose authorizations expire every 7 days (BR-049 AC4, AC9). S14 settles this.
- **Ordinary token loss.** Revocation, six months unused, the 100-token limit or admin policy are surfaced as the `attention` step "connection" with `reconnect_required` (from the existing authorization state). They are not part of first-run setup.
- **Exposure in Personal mode.** The guide should publish the port on `127.0.0.1` only, consistent with ADR-010's local-access bypass.

## Confirmation

ARS-027 §6 lists the tests, including S14, the manual Personal-mode run with the Brand-Account check. Ready for implementation once ARS-023 is built or built with it. **Reconsider** if:

- Personal mode's downloaded file is not a `web` client;
- Brand Accounts fail in Personal mode and the owner wants a different main route;
- Google again offers commands to create OAuth clients;
- credential rotation becomes frequent.

## Revision 2026-12-12: requirements, owner decision, Personal mode

| Source | Change |
|---|---|
| BR-049 AC2 | Steps follow BR-049: terms first, then Google client, credentials, connection, playlists (required); route, lookback, schedule (optional). The first version listed route and first haul as setup steps. |
| BR-049 AC3, AC7, AC8 | "Complete if client, connection and route" and the user-written `setup_finished_at` mark (with `POST /api/setup/finish`) are replaced by the five required steps and a server-written `setup_completed_at` mark. That mark is backfilled for installs with production runs, and gates the forced guide and run admission. Routes are optional. |
| BR-049 AC5, AC9 | The status shows every redirect URI the file lists, and the expected one. Enumerated error codes (ARS-027 §4.5). |
| BR-050 AC3–AC5 | The script opens the Personal-mode page (not YuHaul), states that the client cannot be created from the command line, reports parts already done, and names the failing step. |
| Owner, 2026-12-12 | File only; options 2 and 3 rejected. |
| Critic, Personal mode | The claim that Personal-mode users must reconnect weekly unless they publish is withdrawn: Personal mode has no publishing status and no 7-day expiry. `client_user_mismatch` maps to "account not allowed", with the Brand-Account fix and the fallback. S14 (the manual run) adds the Brand-Account check. |
| CSRF finding | Moved to ADR-050. |

## Derived from

- [BR-049 — Guided First-Run Setup](../../requirements/requirements/br-049-guided-first-run-setup.md)
- [BR-050 — Installation Guide and Setup Script](../../requirements/requirements/br-050-installation-guide-and-setup-script.md)
- [ADR-010 — Protect YuHaul Ingress with Traefik BasicAuth](adr-010-traefik-basic-auth-ingress-boundary.md)
- [ADR-039 — Saved Playlist List with Explicit Refresh](adr-039-saved-playlist-list-with-explicit-refresh.md)
- [ADR-041 — Terms and Privacy Agreement Gate](adr-041-terms-and-privacy-agreement-gate.md)
- [ADR-043 — Schedule Zone in Scheduler Settings, Wall-Clock Slot Resolution and a Durable Save Mark](adr-043-schedule-zone-storage-and-wall-clock-slots.md)
