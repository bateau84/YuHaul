---
type: specification
title: ARS-027 — First-Run Setup API, Google Client File Rules and Setup Script Scope
description: "Exact contract for ADR-049: setup status and upgrade classification, OAuth client file activation, production admission, and the reviewed Google setup script served as a protected attachment by the shipped image."
tags: [architecture, specification, setup, onboarding, oauth, api, security]
timestamp: 2026-12-12T00:00:00Z
---

**Status:** accepted specification, 2026-12-12; reconciled the same day with BR-049 and BR-050, the owner's decision (file only) and the Personal-mode facts. See ADR-049 *Revision*. Not implemented. Realizes [ADR-049](../decisions/adr-049-first-run-setup-client-file-and-derived-wizard-state.md) for [BR-049](../../requirements/requirements/br-049-guided-first-run-setup.md) and [BR-050](../../requirements/requirements/br-050-installation-guide-and-setup-script.md). Depends on [ARS-023](ars-023-terms-and-privacy-agreement.md) for step 1, and on ADR-050's same-origin rule (branch `docs/csrf-same-origin`) for its `POST`.

## 1. What the two sides agree on

The server owns every setup fact and error code. The web shows them, asks for a re-check, and starts the existing actions (agree, connect, load playlists, save a route, lookback or schedule). Secrets never appear in a response. The completion mark says the first-run guard no longer applies: a fresh install finished its required steps, or an existing deployment was recognized during upgrade. Live status still tells the owner what needs attention now. For example, an existing deployment with no production run history and no saved playlist list opens the Board after any required agreement, and offers reload only in Settings → Setup and the pickers.

## Satisfies

| Requirement | Realization and evidence |
|---|---|
| [BR-049 — Guided First-Run Setup](../../requirements/requirements/br-049-guided-first-run-setup.md) | §3 and §4 define the setup facts, file Check, admission, callback, re-entry and error contracts (AC1–AC3, AC5–AC9; S1–S12, S15–S16). The accepted First-Run Setup Guide owns the wizard presentation, Google routes (AC4) and repair copy. The BR-047 agreement gate stays with ARS-023. |
| [BR-050 — Installation Guide and Setup Script](../../requirements/requirements/br-050-installation-guide-and-setup-script.md) AC3–AC5 | §5 defines script behavior (S13; S14 exercises the install path). The installation guide owns AC1–AC2. |
| Owner requirement, 2026-12-12: download the Google setup script directly from the setup site without a source checkout | §5.1 defines packaging and access. S21 verifies the shipped bytes through the running image. |

## Example: checking the client file

**Example.** A fresh Personal-mode install. The owner has agreed to the terms. At startup the file had two callback URIs and no redirect override, so activation is waiting for Check from this installation. `GET /api/setup`:

```json
{
  "completed_at": null,
  "required_complete": false,
  "next_step": "google_client",
  "attention": null,
  "steps": [
    {"id": "terms", "required": true, "state": "ok"},
    {"id": "google_client", "required": true, "state": "not_done",
     "expected_redirect_uri": "http://localhost:8080/api/auth/callback",
     "scopes": ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube"]},
    {"id": "credentials", "required": true, "state": "not_loaded", "source": "file", "active": false,
     "file": {"name": "client_secret_123-abc.apps.googleusercontent.com.json", "expected_dir": "/data", "ignored": false},
     "client_id": "123-abc.apps.googleusercontent.com",
     "redirect_uris": ["http://localhost:8080/api/auth/callback", "https://yuhaul.example/api/auth/callback"], "error": null},
    {"id": "connection", "required": true, "state": "not_configured", "last_attempt": null, "attempt_pending": false},
    {"id": "playlists", "required": true, "state": "not_loaded", "count": 0, "error": null},
    {"id": "route", "required": false, "state": "none", "count": 0},
    {"id": "lookback", "required": false, "state": "not_set"},
    {"id": "schedule", "required": false, "state": "off"}
  ]
}
```

**I have the file** opens `/setup/credentials` without changing either fact. `POST /api/setup/client/check` → `200` with the same shape. `google_client` and `credentials` are now `ok`, `credentials.active` is `true`, and `next_step` is `connection`. The example is illustrative; the rules below are normative.

## 2. Constraints

- All endpoints sit behind the same access as the rest of `/api/` (ADR-010) and behind ARS-023's agreement gate. Before agreement, `GET /api/setup` answers the gate's `403 agreement_required`, and the web treats that as step 1 incomplete. No exemption is added.
- Responses and logs never contain `client_secret`, any part of it, tokens, or file contents. `client_id` and the listed redirect URIs may be shown (BR-049 AC5).
- `POST /api/setup/client/check` takes no body (`400 {"error":"unexpected_body"}` otherwise) and is covered by ADR-050's same-origin rule.

## 3. Client credential resolution

### 3.1 Sources, in order

1. **Environment.** If `YUHAUL_OAUTH_CLIENT_ID` is non-empty, use the three env vars exactly as today, at startup. `source = "env"`. A client file, if present, has `file.ignored = true`.
2. **File.** The path is the first match of:
   1. `YUHAUL_OAUTH_CLIENT_FILE`, if set (missing gives `file_missing`);
   2. `<data dir>/google-client.json`, where `<data dir>` is the directory of `YUHAUL_DB_PATH`;
   3. the single `<data dir>/client_secret_*.apps.googleusercontent.com.json`. More than one gives `ambiguous_files`.

   `source = "file"`.
3. **None.** `source = "none"`, and auth stays disabled.

### 3.2 File validation (first failure wins; the `credentials.error` code is in brackets)

1. **Readable.** It is a regular file of at most 64 KiB (`file_unreadable`, `file_too_large`).
2. **JSON.** It parses as a JSON object (`invalid_json`).
3. **Google client.** It has a `web` object. If it has only `installed`, the code is `wrong_client_type`; any other object is `not_google_client`.
4. **Client ID.** `web.client_id` is non-empty and ends with `.apps.googleusercontent.com` (`not_google_client`).
5. **Secret.** `web.client_secret` is non-empty (`missing_secret`).
6. **Redirect URI** (§3.3).
7. **Endpoints.** `auth_uri`, `token_uri` and all other fields are ignored. The OAuth endpoints are always `google.Endpoint`.

### 3.3 Expected and selected redirect URI

- **Expected redirect URI (this installation's):** `YUHAUL_OAUTH_REDIRECT_URL` if set. Otherwise it is built from the request being served: scheme and host from `X-Forwarded-Proto` and `X-Forwarded-Host` when present, else the request's own (`r.TLS` and `Host`), plus `/api/auth/callback`. It is shown in `google_client.expected_redirect_uri`.
- **Selection.** The file's `web.redirect_uris` must contain the expected URI (`redirect_missing`; the web shows the expected URI to add), and that entry is used. It must also be an absolute URL with path exactly `/api/auth/callback`, scheme `https`, or `http` with host `localhost` or `127.0.0.1` (`redirect_invalid`).
- **Trust.** A forged `Host` or forwarded header can only select among URIs the operator listed in the file. The redirect URI is never taken from anywhere else.
- **At startup** (no request): use `YUHAUL_OAUTH_REDIRECT_URL` if set and listed. Otherwise use the single listed URI with path `/api/auth/callback`. If there are several, activation waits for the first Check, and the state is `not_loaded`.
- **Scope:** These are server-side callback selection and validation rules, not the `--url` input grammar of the optional Google helper (§5). An absolute HTTPS callback passing this check is not a promise that the helper accepts its origin, that the deployment can serve it, or that Google accepts its registration. The helper's input limits do not change server validation or exact matching.

### 3.4 Activation

- **At startup:** resolve per §3.1–§3.3. With a valid file and a valid encryption key, construct the configured `auth.Service` as today.
- **On Check:** re-run §3.1–§3.3.
  - **Auth disabled and the result valid:** `auth.Service.Activate(cfg, tokenStore)` moves the same `*Service` from not configured to configured once, under its mutex.
  - **Same values as active:** `ok`, with no second activation.
  - **Different values while active:** `restart_required`; the running configuration is unchanged.
  - **Invalid file while active:** the validation code, with `active: true`; the running configuration is unchanged.
  - **`source = "env"`:** nothing is re-read for credentials.
- **Encryption key:** `YUHAUL_ENCRYPTION_KEY` must decode (`decodeKey`). Missing or invalid gives `credentials.error = encryption_key_missing` or `encryption_key_invalid`, and no activation.
- **Concurrency:** Checks are serialized by one mutex. `Activate` is idempotent for the same values.
- **Observation boundary:** `GET /api/setup` uses the latest startup or explicit Check result together with whether the running client is active. GET, navigation and notice rendering do not re-read the file. No watcher or polling is part of this contract. A passive view need not detect a file change until the next Check or startup. Check reports its validation result without disabling an already active client.

### 3.5 Classify the retained database before startup

At the first wizard-aware writable open of the application database, the shared database opener classifies the **pre-migration application state**. Read and commit a known classification before advancing schema migrations, preparing title search, creating any new production history or serving requests. Other wizard-aware openers that initialize the database (including the offline importer) must also record a fresh origin before initializing a blank database. The release's established migration compatibility rules still apply.

| Authoritative input at the open boundary | Action |
|---|---|
| `settings.setup_origin` already recorded | Reuse it. Never reclassify based on current credentials, current facts, or new run or index state. |
| No origin and no initialized application database (a missing or blank database, not merely a file with no runs) | Record `setup_origin = fresh`. Do not write a completion mark. |
| No origin; recognized, clean YuHaul database on a supported upgrade path with positive evidence of prior server use | Record `setup_origin = legacy_verified` and atomically insert `setup_completed_at`. Positive evidence is a persisted scheduled/manual production run, or a valid non-null `title_search_state.built_at` from pre-wizard server preparation. Use the earliest production `started_at` if present, otherwise the UTC classification time. |
| No origin; recognized, clean, initialized YuHaul database on a supported upgrade path without positive evidence | Do not infer either origin. Normal server startup stops before migrations, HTTP or work starters with `setup_origin_ambiguous`. Explain that prior use is not established and point to the offline declaration below **only** for a retained database of an actual previously running YuHaul server. An offline importer may continue to import into such a database without assigning origin, but must not generate prior-server evidence or open the setup gate. An old offline-only destination is not eligible for the legacy declaration. |

Store `setup_origin` in the existing `settings` shape, using the same table definition as migration 006 if a blank database needs it before migration. The first classification, any table bootstrap and any legacy completion mark are committed together in one SQLite write transaction under the normal single-owner deployment boundary. An unreadable database, invalid origin value, legacy origin without a valid completion mark, or completion mark without origin is a startup inconsistency, not permission to admit runs. A restart after bootstrap uses the recorded origin even if migration or server startup did not finish. These two keys belong to setup: no browser request, generic Settings write, environment value or config-file entry can set them. No setup or policy facts are marked done by classifying a legacy database.

#### One-time declaration for an ambiguous, real legacy upgrade

Run the server binary in offline maintenance mode: `yuhaul --declare-legacy-setup-upgrade --db-path /data/yuhaul.db`. Stop the old server and back up the database first, following the existing upgrade procedure. `--db-path` must be explicit and name the existing database by absolute filesystem path; there is no fallback to `YUHAUL_DB_PATH`, no implicit creation, and no SQLite URI or in-memory target. The presence of `--declare-legacy-setup-upgrade` is the operator's affirmative statement that this database belongs to a previously running YuHaul server. Help and the ambiguous-startup diagnostic must say not to use it for a blank database or an offline-only import. The command requires local access as a trusted operator who can write the stopped database; it does not accept HTTP credentials, a browser input, an environment switch or a persistent deployment option.

Recheck schema compatibility, origin, completion mark and automatic evidence on the same opened database in one SQLite write transaction. Only a clean, initialized, supported database that is still ambiguous can receive `setup_origin = legacy_declared` and `setup_completed_at = now` (RFC 3339 UTC), atomically. The command does not migrate the schema, start a listener, start workers, activate OAuth or record agreement. Normal startup subsequently uses the committed mark from that database; the declaration is not passed to normal serving.

| Command result | Exit and effect |
|---|---|
| Ambiguous eligible database, declaration committed | `0`; stdout confirms that the legacy upgrade was recorded and normal startup may be retried. |
| `legacy_declared` already recorded with a valid mark, or evidence already qualifies the database automatically (including `legacy_verified`) | `0`; stdout says already recorded or automatic eligibility, respectively; no rewrite. This makes retry after an uncertain commit safe. |
| Missing or invalid command arguments, including missing explicit `--db-path` | `2`; stderr names the issue and shows command usage. |
| Missing or blank database, known fresh origin, unsupported/dirty schema, inconsistent state, or read/write failure | `1`; stderr names the reason and appropriate next action; no successful declaration is reported. A write failure leaves either both rows committed or neither; retry checks persisted state. |

Do not claim that the command verifies what the operator asserts. Without positive evidence, a disconnected copy of an old import-only database and one from a prior server can look the same. The operator is the authority for that historical fact in the ambiguous cohort; supplying the declaration for an offline-only database would violate that precondition. Neither the CLI nor any caller can override an already recorded fresh origin, even with a valid database path.

## 4. Endpoints and gates

### 4.1 `GET /api/setup`

`steps` is always these eight entries, in this order:

| `id` | `required` | `state` values and rule |
|---|---|---|
| `terms` | yes | `ok` when served (the gate guarantees agreement). `not_required` when no agreement gate exists in the build. |
| `google_client` | yes | `ok` when `credentials.state = ok`, else `not_done`. Carries `expected_redirect_uri` and `scopes` (from `auth.DefaultScopes()`) for BR-049 AC2's instructions. |
| `credentials` | yes | `ok` (active and valid); `not_loaded` (a valid file, not yet active); `no_file`; `file_missing`; `ambiguous_files`; `invalid` (with `error` from §3.2/§3.3/§3.4); `restart_required`. Fields: `source` (`env`, `file`, `none`), `active`, `file` (`null` or `{name, expected_dir, ignored}`; base name only), `client_id`, `redirect_uris` (every URI the file or env lists), `error` (`null` or code). |
| `connection` | yes | From `auth.Service.Status`: `not_configured`, `not_connected`, `connected`, or `reconnect_required` (any existing authorization state that needs the owner to reconnect, such as renewal refused with `invalid_grant`). Fields: `last_attempt` (`null` or `{code, at}`, §4.5), `attempt_pending` (an issued OAuth state not yet consumed and not expired), `account` (§4.6). |
| `playlists` | yes | `loaded` only when the saved playlist list is usable under ADR-039: it belongs to the current authorization and `now < fetched_at + 30 × 24 h` (UTC). Otherwise `not_loaded`, even if an expired row has not yet been deleted. A usable list with zero entries is still `loaded`. Fields: `count` (length of the usable list, or zero), `error` (`null` or the last failed load's code, §4.5, cleared by a successful load). Setup evaluation does not fetch from YouTube. |
| `route` | no | `some` (`count` > 0 routes with `deleted_at IS NULL`) or `none`. |
| `lookback` | no | `set` when the `settings` key `initial_upload_lookback` exists, else `not_set`. |
| `schedule` | no | `on` when `schedule_enabled` is true and `schedule_status.state = on`; `off` when disabled; `problem` for any other `schedule_status.state` (ARS-025). |

Top-level fields:

- `required_complete`: all five required steps are in their done state (`ok`, `ok`, `ok`, `connected`, `loaded`).
- `completed_at`: the `settings` value `setup_completed_at`, or `null`. Legacy bootstrap writes it as specified in §3.5. On a fresh database, whenever the server evaluates setup state (including this endpoint, the post-Check response or run admission) with `required_complete` true and no mark, it inserts the mark (`now`, RFC 3339 UTC) idempotently (`INSERT … ON CONFLICT DO NOTHING`). Return or admit using the persisted mark, not an uncommitted calculation.
- `next_step`: while `completed_at` is null, the first required step not done. After terms and before the client is accepted, that is `google_client`, even if a file is ready to Check. With all five done, it is the first optional step whose state is `none`, `not_set` or `off` (or `null` if none); the guide may offer it, but does not force it. With a non-null mark and incomplete required facts, `next_step` is `null`; deliberate re-entry uses `attention`.
- `attention`: `null` before `completed_at` is set or when no required step needs attention. Otherwise identify the first required step not done, treating `google_client` (instructions) and its underlying `credentials` fact as one item pointing to `credentials` (step 3). This field identifies where to go **when deliberately opening the guide**; it is not a redirect, a Board-notice flag or a run-admission decision. Where agreement is pending, the server returns `403 agreement_required` instead of this object; the web uses ARS-023's agreement gate, not an `attention: terms` payload.

**Web rules.**

- **While `completed_at` is null,** ordinary app navigation and bare `/setup` lead to the guide at `next_step` (AC7). The terms and privacy pages stay reachable. On an explicit setup-step route, allow an earlier step or the next step; do not admit a later step whose predecessors aren't done. **Exception:** once terms are satisfied, `/setup/credentials` is reachable directly and by **I have the file**, even while `google_client` is not done. Visiting step 3 or using Back or Forward does not save progress or declare success. A resume before Check succeeds returns to step 2; the exception keeps Check reachable again. Reaching step 3 does not open step 4; the two client steps become done together when the client is accepted.
- **When a fresh setup first earns its completion mark,** the guide offers the optional steps in the same session, then closes to the Board. A legacy bootstrap never offers those steps automatically. After a reload with `completed_at` set, the Board opens, subject to ARS-023 (AC8).
- **Re-entry after completion:** Settings → Setup shows live step status and links to the relevant step. Opening the guide does not redo a step. Neither `required_complete = false` nor a non-null `attention` forces ordinary navigation into the first-run wizard or reinstates `setup_incomplete`.
- **Credential problems follow their actual effect.** After onboarding, missing or invalid credentials with no active client show Yu's setup notice on the Board with a link to step 3 and in Settings → Setup. A failed explicit Check with `credentials.active = true` reports the error and repair in step 3 and Settings → Setup only; say the existing client is still in use. The same placement applies to `restart_required`, which is an advisory, not an error. These outcomes neither raise a Board-wide credential notice nor add a haul restriction. Use `active` and the reported status together; neither the error code alone nor `attention` proves a haul is blocked.
- **Other blockers use their existing surfaces.** For a disconnected account or one needing reconnection, keep the existing account notice and reconnect action even if the credential diagnostic is local. Use live step status and the guide's notice priority. The existing agreement gate surfaces a new unagreed policy version and keeps its own restrictions; the completion mark does not bypass it.
- **Unavailable playlist list:** `steps.playlists.state = not_loaded` after completion. When it is the only incomplete required fact, `attention = playlists`. Only Settings → Setup (link to step 5) and every playlist picker's existing load/refresh line show the need to reload. Use neutral not-loaded copy: the state does not establish why the list is unavailable. Do not use it for a Board-wide notice, a Needs-you mood, a Board or haul block, or a forced wizard redirect. Existing routes and their selected playlist targets keep working. A picker needs a usable list only to choose a playlist; use the existing explicit refresh action (§4.5) in both places. A simultaneous blocker still surfaces through its own rule.
- **Before Haul Now,** while `route.state = none`, the guide and the Board warn that a haul without routes would finally reject every video it finds (AC3).

### 4.2 `POST /api/setup/client/check`

- **Effect:** §3.4.
- **Responses:** `200` with §4.1's object; `400 unexpected_body`; `403` per ADR-050. `500 {"error":"setup_check_failed"}` only for internal failures; validation outcomes are `200` with codes.
- **Logging:** one INFO line, `setup client check`, with `source`, `state`, `error` and `activated`. It never logs the path beyond the base name, any file field, or the secret.

### 4.3 Production run gate (BR-049 AC3)

The API and production admission consume the same server-owned completion mark. ARS-023's agreement checks still apply before use; neither bootstrap nor completion grants consent. While `completed_at` is null after evaluation, every production run admission refuses before creating or changing run or queue state:

- Haul Now: `POST /api/runs`, including Run Now resume;
- queue retries;
- the scheduler's start.

The HTTP answer is `409 {"error":"setup_incomplete","next_step":"<id>"}`. The scheduler skips the slot and logs WARN `scheduled haul skipped: setup incomplete`, once per slot. Simulations (dry run, replay, backtest) are not production runs and are not gated. The gate sits in the run-initiation admission that already refuses `production_run_active` ([ARS-013](ars-013-run-initiation-schema-and-api.md)), and is checked before it.

### 4.4 OAuth callback redirect

`GET /api/auth/callback` for a browser (`wantsHTML`) redirects:

- to `/setup?auth=<code>` while `completed_at` is null;
- otherwise to `/settings?auth=<code>`, as today.

`code` is `connected` or a §4.5 connection code. It also records `connection.last_attempt = {code, at}` in memory: process lifetime, cleared by the next successful connection. API (non-HTML) responses are unchanged.

### 4.5 Error codes (BR-049 AC9)

| BR-049 AC9 case | Code | Where it is detected | Notes |
|---|---|---|---|
| File not JSON, not a Google client, or wrong type | `invalid_json`, `not_google_client`, `wrong_client_type`, `missing_secret`, `file_too_large`, `file_unreadable` | Check (`credentials.error`) | |
| Client does not list this installation's redirect URI | `redirect_missing` (also `redirect_invalid`) | Check | The web shows `expected_redirect_uri`. |
| Google rejects the redirect URI at sign-in (`redirect_uri_mismatch`) | `sign_in_not_returned` | The web, when the guide reopens with `attempt_pending` true or no `auth` result after Connect | Google shows this error on its own page and does not return to YuHaul, so the server cannot see it. The help for this code lists `redirect_uri_mismatch` (with the expected URI) and an account not allowed. |
| Account not allowed (not a test user; not the creating account in Personal mode) | `account_not_allowed` when Google returns `error=client_user_mismatch` or `error=access_denied` with an `error_subtype` or `error_description` naming a policy or test-user block; otherwise `sign_in_not_returned` | Callback | Fix text names the Personal-mode creating-account rule, **including a channel owned by a Brand Account**, and offers the External/Testing fallback, whose authorizations expire every 7 days. S12 determines which form Google uses. |
| Required scope declined or unticked | `scope_declined` | Callback: token received, but the granted scopes lack one of `auth.DefaultScopes()` (the token is not stored) | |
| Sign-in cancelled | `cancelled` | Callback: `error=access_denied` without a policy subtype | |
| API not enabled | `api_not_enabled` | Playlist load: provider reason `accessNotConfigured`, or `SERVICE_DISABLED` in error details | `playlists.error`; the web links to enabling the API. |
| Google unreachable or quota used up | `youtube_unreachable`, `quota_exhausted` | Playlist load (transport failure; existing `429 quota_exhausted`) | Retry later; nothing lost. |
| Anything else | `other` | Callback or playlist load | Never a raw provider message, token or secret. |

The existing playlist refresh endpoint (`POST /api/playlists/refresh`, ADR-039) records its last failure code for `playlists.error`, in memory, cleared on success. Its HTTP responses are unchanged, except that a body `{"error": <code>}` uses these codes where its current body is generic.

### 4.6 Connected account name (added 2026-12-12 for the design's "Connected as {account}")

`GET /api/account` returns connection state, scopes and times, but no account identity. YuHaul's scopes (`youtube.readonly`, `youtube`) do not include the Google e-mail address. Adding `userinfo.email` would change what the owner consents to, so it is not added. The name shown is the **YouTube channel title** instead. It is the more useful name here, and it shows directly which channel a Brand-Account choice connected (ADR-049).

- **Fetch.** After a successful callback has stored the token, and after each successful playlist load (`POST /api/playlists/refresh`), the server makes one `channels.list?part=snippet&mine=true` request through the normal guarded, ledger-recorded path (1 unit, no run). A failure never fails the connection or the load; the name is then simply unknown.
- **Storage.** One `settings` row, `connected_channel`, holding JSON `{authorization_id, channel_title, has_channel, fetched_at}`. It is used only while `authorization_id` equals the current authorization. It is treated as absent, and deleted, once `fetched_at` is older than 30 days (the same limit as the saved playlist list, ADR-039), and it is deleted on disconnect.
- **Response.** `connection.account` in `GET /api/setup`, and a new `account` field in `GET /api/account` (`ConnectionStatus`), with the same value from the same row. It is `null` when unknown, `{"channel_title": "<title>", "has_channel": true}` normally, and `{"channel_title": null, "has_channel": false}` when Google returns no channel for the account. The web shows "Connected as {channel_title}", "Connected." when `null`, and a note that the account has no YouTube channel when `has_channel` is false.
- **Logging.** The title is never logged.

## 5. Setup script `scripts/setup-google.sh` (BR-050 AC3–AC5)

- **Inputs:** `--project <id>` (create, or use if it exists), `--url <YuHaul base URL>` (required; used for the redirect URI), `--no-open`.
- **Paste-ready origin.** The helper takes the installation's literal HTTP(S) origin, not a callback URI, path, user info, query or fragment. It removes at most one final slash before appending `/api/auth/callback`; it does not guess or rewrite the host or port. Use HTTPS, or HTTP on `localhost` or `127.0.0.1`. For DNS, use ASCII labels without a trailing dot. An explicit port must be in `1`–`65535`. Raw Unicode hostnames, trailing-dot DNS names and explicit port `0` are outside the helper's input contract; the result must not depend on the operator's locale.
- **Internationalized DNS and manual fallback.** A valid ASCII Punycode hostname (for example `xn--bcher-kva.example`) is a supported DNS spelling for the helper when that literal spelling is the installation's expected redirect host. This does not establish Google registration or deployment support for the example. For an origin the helper cannot take, use step 2's **Or do it by hand**: create the project, enable the YouTube Data API v3, and paste the exact `google_client.expected_redirect_uri` shown by YuHaul into Google's Web client. Do not strip a trailing dot, substitute an ASCII spelling, or change a port just to pass the helper if the result would differ from the expected URI. If Google will not register that URI, use a callback address supported by the deployment and Google, configure it on the deployment, and then copy the new expected URI.
- **Steps**, each reporting `done` or `already in place`:
  1. **Prerequisites:** `gcloud` present and an account logged in. If not, name the step and print the fix (exit 2).
  2. **Project:** create it if absent. On refusal, name the step and the fix (exit 1).
  3. **API:** `gcloud services enable youtube.googleapis.com --project <id>`. Billing or permission failures name the step and the fix (exit 1).
  4. **Personal-mode page:** open `https://console.cloud.google.com/auth/overview/personal?project=<id>`, or print it when no browser can be opened or `--no-open` is given.
  5. **Redirect URI:** print `<url>/api/auth/callback`, ready to paste.
  6. **Manual step:** state that the OAuth client cannot be created from the command line (removed from `gcloud` in March 2026) and must be created on the opened page, then downloaded into YuHaul's data folder.
- **Never:** prints or asks for a secret; writes files, env files or Kubernetes Secrets; starts YuHaul.
- **Exit codes:** `0` success, `1` a named step failed, `2` prerequisites missing.

### 5.1 Download the script from the setup site

Once the owner reaches **Create your Google project** (step 2), the guide offers a same-origin **Download setup script** link. The browser saves `setup-google.sh`. On the operator's computer, in the download folder, run `bash ./setup-google.sh --project <id> --url <YuHaul base URL>` with Bash and `gcloud` installed and `gcloud` signed in. `--no-open` still works. Downloading does not run the script. The manual Google Console route and direct local use of the repository script are unchanged.

- **One reviewed source.** Use `scripts/setup-google.sh` from the same source revision as the app. Narrowly allow that file in `.dockerignore` (the current allowlist excludes `scripts/`) and copy its bytes unchanged to `/app/setup-assets/setup-google.sh` in the runtime image. Do not copy the rest of `scripts/`, generate a second script, or fetch it at build or request time. The asset is image-owned, readable to runtime UID 1000, and neither writable nor executable by that user. It is outside `/app/web` and `/data`. No new mount, interpreter or Google SDK is required for the server to serve it.
- **Fixed asset, protected route.** `GET /api/setup/setup-google.sh` returns the packaged bytes. `HEAD` returns the same status and representation headers with no body. After agreement, other methods on this exact path return `405` with `Allow: GET, HEAD`. No request parameter selects a file or changes its bytes. A successful download returns `200` with `Content-Type: application/octet-stream`, `Content-Disposition: attachment; filename="setup-google.sh"`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`. Use a plain link, not a web script or a fetch into the page. A missing asset is `404`; other asset read failures are `500`, without exposing a filesystem path. Never fall back to SPA HTML, GitHub or another copy. Do not expose the file from the SPA static tree, a directory listing or a second route.
- **Access and agreement.** ARS-023's existing middleware wraps this non-exempt `/api/` route. A direct request without current agreement returns `403 agreement_required`, without an attachment. Step 2 determines where the link appears; there is no additional setup-step check on the download route. ADR-010's existing HTTPS ingress and BasicAuth cover it; the trusted local access path remains unchanged. The download is ordinary same-origin navigation and never loads browser-executable code. Do not change CSP, origins, credentials or ingress policy to enable it.
- **Download only.** The request does not start Bash or `gcloud`, contact Google, read OAuth credentials, accept an upload, or change setup status. The asset is not a server entrypoint or execution hook.

### 5.2 Where the install guide and client file live

- **Install guide:** a new user document, `docs/user-docs/installation.md`, with Personal mode as the main route (BR-050). Explain that the site download requires a running YuHaul and current agreement; the manual Google steps and the standalone script still work before deployment. It is listed in `docs/user-docs/index.md`. `docs/user-docs/deployment.md` stays the Kubernetes and operations reference and links to it.
- **The data folder** is the directory of `YUHAUL_DB_PATH`: `/data` inside the container (default `/data/yuhaul.db`). `credentials.file.expected_dir` reports that container path; the server cannot know the host-side name.
  - **Docker (supported alternative, `deployment.md` "Docker run"):** the documented command mounts a named volume (`-v yuhaul-data:/data`), which has no folder the owner can open. For the guided route, the guide should use a bind mount instead, for example `-v "$HOME/yuhaul:/data"`; the folder must be writable by UID 1000, as `deployment.md` already requires. The owner then saves Google's file into `~/yuhaul`. With a named volume, `docker cp <file> yuhaul:/data/` works instead. The guide's command also publishes the port on `127.0.0.1` only (ADR-049), and still needs `YUHAUL_ENCRYPTION_KEY`, but no longer needs the three OAuth variables.
  - **Kubernetes (supported):** `/data` is the PVC `yuhaul-data` (`k8s/deployment.yaml:79, 125`). Two routes:
    - copy the file in with `kubectl cp <file> <pod>:/data/`;
    - preferably, keep the downloaded file in a Secret mounted read-only (for example at `/etc/yuhaul/google-client.json`) and set `YUHAUL_OAUTH_CLIENT_FILE` to that path.

    Existing installs keep `yuhaul-oauth` and the env variables.

## 6. Conformance tests

| # | Test |
|---|---|
| S1 | **Precedence:** env client ID plus a valid file → `source env`, `ignored true`, `credentials ok`; existing startup tests are unchanged. |
| S2 | **Discovery:** `YUHAUL_OAUTH_CLIENT_FILE`, then `google-client.json`, then a single `client_secret_*…json`; two matches give `ambiguous_files`; none gives `no_file`. A file saved exactly as Google downloads it is accepted unmodified. |
| S3 | **Validation:** one fixture per §3.2/§3.3 code, including `installed`, 64 KiB + 1, a bad client ID, no secret, an expected URI not listed, a wrong path, `http` on a non-localhost host, and a `token_uri` pointing elsewhere (still `ok`, using Google's token endpoint). The expected URI is checked from `YUHAUL_OAUTH_REDIRECT_URL`, from `Host`, and from `X-Forwarded-Proto`/`X-Forwarded-Host`. |
| S4 | **Activation:** disabled, then Check with a valid file → the same `*Service` is configured and `/api/auth/initiate` works. A second Check does not activate again. A changed file gives `restart_required`; a removed file gives `file_missing` with `active: true`. |
| S5 | **Encryption key:** missing or invalid gives its code and no activation. |
| S6 | **No secret leaks:** for every fixture, no response or log contains the secret or any 8-character substring of it. |
| S7 | **Steps:** each step's state follows its fact, including a step done outside the guide (lookback saved in Settings; route saved in the editor; env credentials). `next_step` and `attention` follow §4.1. |
| S8 | **Completion mark:** written once when the required steps first complete on a fresh install (by status evaluation or admission); never removed. Confirm the positive run-history backfill preserves the earliest production start and is not needed for the no-run upgrade in S17. After the mark, with valid credentials, disconnecting gives `attention = connection`; no forced guide and no `setup_incomplete` refusal. The account's own rules still apply. |
| S9 | **Run gate:** on a fresh database, Haul Now, a queue retry and a due scheduled slot are refused (`409 setup_incomplete`; a scheduler WARN once per slot) before any row is written. A dry run is not refused by this gate. After the mark, no path refuses `setup_incomplete`; other admission rules are unchanged. A fresh database's `schedule_enabled` is absent, so off. |
| S10 | **Callback codes:** fake OAuth callbacks with `error=access_denied`, `error=client_user_mismatch`, a granted-scope set missing `youtube`, and success → `cancelled`, `account_not_allowed`, `scope_declined` (no token stored), `connected`. Each redirects to `/setup?auth=…` before the mark and to `/settings?auth=…` after it. `last_attempt` is set. |
| S11 | **Playlist codes:** a fake YouTube returning `accessNotConfigured`, `SERVICE_DISABLED`, a quota refusal and a transport failure → `api_not_enabled`, `api_not_enabled`, `quota_exhausted`, `youtube_unreachable`. Success clears the code. |
| S12 | **Concurrency:** 10 concurrent Checks on a valid file activate once (`-race`). |
| S13 | **Script:** `shellcheck`-clean, against a stub `gcloud` on `PATH`: a new project; a rerun reporting everything already in place; project creation refused (exit 1, step named); API enable refused (exit 1); no `gcloud` or no login (exit 2); `--no-open` prints the Personal-mode link. No file is written and no secret is printed. Check that `https://xn--bcher-kva.example:8443/` prints exactly `https://xn--bcher-kva.example:8443/api/auth/callback`. Trailing-dot DNS, raw Unicode and port `0` must fail validation (exit 1) before invoking even the `gcloud` stub. Cover a UTF-8 locale as well as the C locale. |
| S14 | **Manual Personal-mode run (recorded):** from an empty data folder: script, terms, file Check, connect, playlist load, then skip the optional steps. Record whether Personal mode's downloaded file is a `web` client. **Brand-Account check:** consent while choosing a channel owned by a Brand Account; record whether Google answers `client_user_mismatch` (and whether it redirects back with it), and whether `channels.list?mine=true` returns that channel. |
| S15 | **Account name:** after a fake successful callback, the fake YouTube serves one `channels.list?mine=true` (one ledger row, no run). Then `connection.account.channel_title` and `GET /api/account` `account` hold the title. A failing `channels.list` still yields `connected`, with `account: null`. Zero items give `has_channel: false`. A different authorization does not show the old title; a row older than 30 days is deleted and not shown; disconnect deletes the row. The title appears in no log line. |
| S16 | **Post-setup lapses (BR-049 AC8, First-Run Setup Guide §7):** in the assembled app with a current agreement, valid active credentials, a connected account and a route with a saved target, cross ADR-039's 30-day boundary before opening any picker. Verify `completed_at` is unchanged, `required_complete = false`, `steps.playlists.state = not_loaded` and `attention = playlists`; normal pages open without a wizard redirect or Board-wide notice or block, and otherwise eligible manual and scheduled hauls still deliver to the saved target. Verify Settings → Setup links to step 5 and every picker offers reload. Passive views spend no playlist quota; a successful explicit reload restores the loaded status. Contrast with missing/invalid credentials and account disconnect/reconnect-required: verify the corresponding Board and Settings affordances even when the list is also unavailable. With a new unagreed policy, verify `403 agreement_required` and the existing agreement UI and admission rules rather than a forced first-run flow. |
| S17 | **Upgrade versus fresh:** start the supported pre-wizard server with valid env credentials; leave no scheduled/manual production rows and no usable saved list. Upgrade its retained database. Before consent, protected APIs (including setup) return `403 agreement_required`, no due scheduled run starts and startup resume remains held. After consent, the Board opens without a wizard redirect, `credentials.state = ok`, `required_complete = false`, and otherwise eligible production starts are not refused by setup. Compare a blank database with identical env configuration: after consent, while required facts are incomplete it has `completed_at = null`, ordinary paths resume setup, and all §4.3 entrants refuse without run or queue changes. Restart it after migrations and title-index preparation (including a stop after bootstrap); it still cannot classify as legacy. Open another blank database through the wizard-aware offline importer before starting the server and confirm the same fresh guard. |
| S18 | **First-incomplete entry and Check reachability:** with terms satisfied and both client steps incomplete, verify `next_step = google_client` on ordinary entry and cross-browser resume. **I have the file** and `/setup/credentials` reach Check without marking either step done; Connect remains guarded. Submit a failing Check, then a valid one: failure leaves both incomplete, success makes both done and the next entry `connection`. |
| S19 | **Credential impact:** with an established database, agreement current, active client and otherwise eligible account, remove or invalidate its file. No immediate detection is expected. Explicit Check reports the validation failure with `active: true`; step 3 and Settings explain the repair and retained client. No credential notice appears on the Board and no setup gate refuses an otherwise eligible run. Check a changed valid file and verify the same placement with `restart_required`. Restart with the missing or invalid file: status is inactive, the Board and Settings show the credential problem, no first-run redirect returns and no `setup_incomplete` is added; the existing OAuth/connection rules still govern. |
| S20 | **Ambiguous upgrade declaration:** use a retained no-run database from the old server with the search stamp cleared. Without the declaration, startup reports `setup_origin_ambiguous`, does not migrate, does not write either key and starts no listener or work. The separate command records both rows on that database only; retry preserves them, and after a normal restart the same pre-/post-agreement expectations as S17 apply. Inject a failure between writes and check that neither row survives rollback. Compare an old offline-only import destination kept without declaration: schema, import data and env do not auto-grandfather it. Verify the command refuses missing/blank and already-known fresh databases, rejects implicit paths, and never prepares the database or starts serving. HTTP Settings cannot write the keys. |
| S21 | **Built-image download:** extend the existing release image smoke (`.github/workflows/release.yml`, `scripts/smoke-image.sh`). Build the release Dockerfile from the reviewed source revision. Run it with the default entrypoint, a fresh volume and no source or asset bind mount. Before agreement, a direct GET returns `403 agreement_required` with no script bytes; record agreement through the real legal API. Verify the real step-2 link targets the protected URL; check `200`, the attachment and other §5.1 headers, and byte equality (or SHA-256 equality) between the HTTP body and `scripts/setup-google.sh` at that exact source revision. Record the source revision, image ID and comparison. Check bodyless HEAD, non-read method refusal, a missing-asset fixture, and no alternate SPA asset URL serving these bytes. Download must not advance setup. The image smoke proves the local image/gate path; separately, on the named HTTPS ingress, check `401` without ingress credentials and the same attachment with ingress credentials and current agreement. Keep the S13 local tests; S21 needs no real Google calls. |

**Readiness and evidence.** Check navigation, credential notice placement, startup classification and script download are specified for downstream work. Upgrade instructions must document the offline invocation and its limitations before release. Implemented conformance requires the assembled S16–S21 checks and the First-Run Setup Guide §13 checks; the design owner aligns the guide and scenario. Download acceptance needs the actual image and the final reviewed script, not a mock server or a SPA-only check. Existing script review, local tests and private file/activation work stay independent. The recorded Personal-mode run (S14) is still pending, including the Brand-Account check; retain the External/Testing fallback. Approval of the terms and privacy wording is required before release, not for unrelated build preparation.

## Derived from

- [ADR-049 — First-Run Setup: Google Client File, In-Process Activation and Derived Wizard State](../decisions/adr-049-first-run-setup-client-file-and-derived-wizard-state.md)
- [BR-049 — Guided First-Run Setup](../../requirements/requirements/br-049-guided-first-run-setup.md)
- [BR-050 — Installation Guide and Setup Script](../../requirements/requirements/br-050-installation-guide-and-setup-script.md)
- [First-Run Setup Guide — Experience Design](../../design/design-spec/first-run-setup-guide.md) (§7, post-setup notice placement)

## Depends on

- [ADR-039 — Saved Playlist List With Explicit Refresh](../decisions/adr-039-saved-playlist-list-with-explicit-refresh.md) (authorization, freshness and explicit reload)
