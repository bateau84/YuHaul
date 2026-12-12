---
type: decision
title: "ADR-049 — First-Run Setup: Google Client File, In-Process Activation and Derived Wizard State"
description: YuHaul reads Google's downloaded web-client JSON from a file, keeps environment credentials compatible, and activates OAuth in the running process the first time valid credentials appear. A server-written mark keeps fresh installs in the guide until the required facts hold and spares legacy upgrades from the new setup gate, using prior server evidence or an offline operator declaration for ambiguous cases. The independent agreement gate remains in force.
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
5. **One first-run gate:** `settings.setup_completed_at` opens it. On a fresh install, write the mark only when all five required steps first complete. On a legacy upgrade, write it on positive prior-use evidence or through the one-time offline declaration for an ambiguous prior-use case. Save the database's origin before migration or startup can create evidence that would misclassify a fresh install on restart. The bootstrap does not record agreement or mark a live step done.
   - **No mark (fresh install):** the guide is forced (every page leads to it, AC7), and production runs are refused (`409 setup_incomplete`, AC3).
   - **Mark present (established install):** the guide is reachable from Settings with live status (AC8). The `attention` step is a destination for deliberate re-entry, not a general notice or gate. Haul-stopping lapses surface on the Board and in Settings under ARS-027 §4.1, including the independent agreement gate for an unagreed policy. An unsuccessful Check with a still-active client is local to Setup; saved playlist list expiry is local to Settings → Setup and pickers. No lapse re-enables the first-run redirect or `setup_incomplete`; the affected feature's own restrictions still apply.
6. **Scheduled hauls stay off on a fresh install.** Today `schedule_enabled` is off when absent, so nothing changes. The guide's optional schedule step, or Settings, turns it on.
7. **Errors have codes.** Each failure in a step carries an enumerated code that the web turns into BR-049 AC9's messages. Google's own error pages cannot all be seen from YuHaul; ARS-027 §4.5 says which cases are told apart directly and which are explained when a sign-in does not come back.
8. **The setup script** (BR-050) does three things:
   - creates or uses the project and enables `youtube.googleapis.com`;
   - opens Google's Personal-mode page for the project, or prints its link;
   - prints this installation's redirect URI, and reports every part already in place.

   It handles no secret. Google removed the OAuth client commands from `gcloud` in March 2026 (BR-050, research relayed), so the client is created on the opened page. The app ships the reviewed script as a download from step 2, behind existing access and agreement checks. It runs on the operator's computer with `gcloud`, not on the server.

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
| **Derived steps plus a server-written completion mark (chosen)** | AC6: steps follow real state, including steps done in Settings or by the operator. The mark separates first-run enforcement (AC3, AC7) from re-entry after setup or a recognized legacy upgrade (AC8). Live state cannot distinguish these. |
| Derived only, no mark | An established install whose playlist list was never loaded, or whose account is disconnected, would be forced back into the guide and blocked from hauling. That violates AC8 and the "untouched" goal. Rejected. |
| A user-written "finished" mark (this ADR's first version) | Not in BR-049: the guide closes when the required steps are complete (AC8), not when the user clicks Finish. Rejected. |
| A stored step machine, or browser-only state | Drifts from the facts (AC6), and is per browser (AC7). Rejected. |

### 4. Setup script

| Option | Why it wins or loses |
|---|---|
| **Google side only (chosen):** project, API, Personal-mode page, redirect URI | No secrets, rerun-safe, and it does not duplicate the guide (BR-050 AC3–AC5). |
| Also handle the JSON, env files or containers | Handles secrets, varies by platform, and duplicates the guide. Rejected. |

### 5. Setup script delivery

The owner requires a direct download from the setup site so container and Kubernetes operators do not need a source checkout. **Use one fixed attachment under the existing API agreement gate.** Copy the reviewed source file unchanged into the runtime image outside the SPA document root. ARS-027 §5.1 specifies the build and route; S21 checks the running image.

| Alternative | Why it loses |
|---|---|
| Put the file under the SPA static root | The SPA static handler can serve real assets before agreement. Hiding a link in the UI would not gate a direct URL. |
| Link to a repository release or fetch the file dynamically | Introduces an external dependency or the possibility of serving a different revision from the running image. |
| Embed in the Go build | Could satisfy the gate, but requires staging this repository file into the Go embed scope or moving the canonical source. The runtime copy uses the existing image assembly and leaves local script and Go build inputs unchanged. |

The cost is one narrow build-context inclusion, one shipped file and one protected read route. Reconsider packaging if a supported non-container distribution cannot ship this asset. No new service, secret flow, authentication exception, CSP change or runtime `gcloud` dependency is justified.

## Owner decision (2026-12-12): file only

The owner chose option 1: "do as recommended". The guide never accepts the client secret through the web page. The owner saves Google's downloaded file into YuHaul's data folder, or points `YUHAUL_OAUTH_CLIENT_FILE` at it, and presses Check. Options 2 and 3 are rejected for the reasons in the table above. This closes the open question in BR-049 AC5 about how credentials are given; how they are stored follows: as a file, managed by the operator, never in SQLite.

## Precedence, compatibility and migration

1. **Environment.** `YUHAUL_OAUTH_CLIENT_ID` non-empty means today's behavior: all three values and today's validation. A file is reported as `ignored`.
2. **File.** `YUHAUL_OAUTH_CLIENT_FILE`, else `<data dir>/google-client.json`, else exactly one `client_secret_*.apps.googleusercontent.com.json` in the data dir. It is read at startup and on Check.
3. **None.** Auth is disabled, as today with an empty client ID.

- **Encryption key.** `YUHAUL_ENCRYPTION_KEY` stays required to activate a client. The server never generates one, because a key file beside the database protects nothing against a copy of that folder.
- **Migration.** ARS-027 §3.5 defines the one-time bootstrap and the offline command for the ambiguous cohort. Reuse `settings` for the origin and completion mark, without a new store or extra operator action for positively identified cases. Legacy upgrades are free of the **new setup gate**, not of ARS-023 or existing auth and production restrictions.

### Recognizing a legacy upgrade without production history

BR-049 AC3 and AC7 require real first-run protection. AC5 preserves environment configuration; it establishes the credential source, not when that source was installed. This decision's existing-install compatibility promise applies even if the existing owner never ran a haul. BR-047/ARS-023 deliberately hold existing deployments before agreement; that hold must remain observable.

| Approach | Disposition |
|---|---|
| Backfill only from scheduled/manual history | Keep positive history as evidence, not as a prerequisite. The no-run install would otherwise be blocked. |
| Infer from env credentials, an existing DB file or an old schema | Reject. A fresh install can supply the same credentials; the current offline importer opens and migrates the same database without starting YuHaul. Neither schema age nor a settings row inserted by migration proves prior server use. |
| Use positive pre-wizard evidence once and record the result | **Chosen for identified cases.** On supported pre-wizard sources, extend positive history to include a valid title-search preparation stamp already in the retained database. The old server prepares the index before serving, even with no runs or documents; migration 029 seeds a null stamp and the offline importer does not prepare the index. Read it only at bootstrap, before this release can create it. Keep an explicit durable fresh origin because a resumed migration or a later start would otherwise find state that looks old. |
| Offline declaration for ambiguous prior use | **Chosen for the ambiguous cohort only.** Use a one-shot mode of the server binary with an explicit database path on the stopped deployment. It records the decision on that database and exits. The operator already has authority over the database and is the only authority for ambiguous historical use. The command refuses a blank or already-known fresh database. |
| Persistent startup flag or env switch; browser override; manual SQL edits | Reject. A reusable deployment option can apply to a different database after a restore or redeploy. A browser override crosses the host's authority boundary. Manual SQL supplies no checked database eligibility, atomicity contract or safe retry behavior. |

Evidence inspected at `2ba23ca`: `internal/store/store.go` (shared `Open` and migrations), `cmd/server/main.go` (prepare after opening), `cmd/migrate/main.go` (offline open), `internal/store/migrations/029_title_search_index.up.sql` (null seed), `internal/metadata/searchindex.go` (reconcile records `built_at` even on an empty index) and `internal/store/searchindex.go` (index recreation clears the stamp until rebuilt). This last case shows why a **missing** stamp is not proof the deployment was fresh. This is a one-time read for upgrades from supported pre-wizard versions, not a new dependency of setup on current search health.

**Owner decision (2026-12-12, recorded by General in Loom `02f0aae2-43d5-4e01-ab86-430f92b0280a`, question `9fe3c88e-fb38-41bd-8cee-bcc4aa1d98fd`):** support direct upgrade for genuine prior server deployments with ambiguous evidence via a trusted, explicit one-time declaration. Without one, report the ambiguity instead of guessing. An old offline-only destination cannot be declared a legacy server just because its schema is initialized. The command can enforce database eligibility and prevent overriding recorded fresh state; it cannot prove the historical assertion when the available data is identical. This limit is bounded by the existing operator trust and does not confer consent or credentials. Reconsider the positive discriminator if a supported non-server workflow writes the same stamp or support for additional upgrade sources is accepted.

## Consequences

- **Positive.** A first run with no env vars for the client and no restart. No secret crosses HTTP. Progress is real and resumable from any browser. Legacy upgrades do not acquire a first-run restriction.
- **Negative.** Changing the client needs a restart. Personal mode has a file-manager step. Operators on the ambiguous upgrade path run a backup and one offline command before normal startup; the upgrade instructions must explain this rare case. The existing migration and rollback support is unchanged, not widened by the declaration.
- **Dependency.** Required step 1 needs BR-047's agreement gate (ARS-023, not built in this branch). The wizard cannot ship without it. `GET /api/setup` answers `403 agreement_required` before agreement; the web renders the agreement experience, then gets setup status to distinguish a fresh wizard from normal legacy navigation. No exemption is needed.
- **Security, existing, decided separately.** No state-changing endpoint checks `Origin` or `Sec-Fetch-Site`. This is fixed by the global same-origin rule of ADR-050 (branch `docs/csrf-same-origin`, which ships ahead of the guide). ARS-027's endpoints rely on it.
- **Personal mode and Brand Accounts.** If a Brand-Account channel cannot be authorized in Personal mode (`client_user_mismatch`), the guide's fix offers the External/Testing fallback, whose authorizations expire every 7 days (BR-049 AC4, AC9). S14 settles this.
- **Ordinary token loss.** Revocation, six months unused, the 100-token limit or admin policy are surfaced as the `attention` step "connection" with `reconnect_required` (from the existing authorization state). They are not part of first-run setup.
- **Exposure in Personal mode.** The guide should publish the port on `127.0.0.1` only, consistent with ADR-010's local-access bypass.

## Confirmation

ARS-027 §6 lists the tests. S17 compares an old server's retained no-run database to a new database with the same env configuration, and S20 adds the ambiguous declaration and refusal cases. S18–S19 cover the Check route and credential prominence; S14 is the manual Personal-mode run. The bounded decisions are ready for downstream work. Implemented conformance requires running the relevant checks with ARS-023 in the assembled app. **Reconsider** if:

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
