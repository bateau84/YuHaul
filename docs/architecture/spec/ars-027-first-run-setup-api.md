---
type: specification
title: ARS-027 — First-Run Setup API, Google Client File Rules and Setup Script Scope
description: Exact contract for ADR-049. GET /api/setup reports derived setup facts and the next step; POST /api/setup/client/check re-reads the Google client file and activates OAuth once; POST /api/setup/finish stores the finished mark. Includes file discovery and validation rules, redirect selection, precedence with environment variables, the same-origin rule, secret handling and logging, the setup script's scope, and tests.
tags: [architecture, specification, setup, onboarding, oauth, api, security]
timestamp: 2026-12-12T00:00:00Z
---

**Status:** proposed specification, 2026-12-12. Not implemented. Realizes [ADR-049](../decisions/adr-049-first-run-setup-client-file-and-derived-wizard-state.md). It does not cover a pasted or uploaded secret; that waits for the owner's decision in ADR-049.

## 1. What the two sides agree on

The server owns every setup fact; the web only shows them and asks for a re-check or a finish. Secrets never appear in a response.

**Example.** `GET /api/setup` on a fresh Personal-mode install, after the user saved the JSON but before pressing Check:

```json
{
  "complete": false,
  "next_step": "client",
  "finished_at": null,
  "steps": {
    "encryption_key": {"state": "ok"},
    "client": {"state": "not_loaded", "source": "file", "file": {"name": "client_secret_123-abc.apps.googleusercontent.com.json", "expected_dir": "/data"}, "client_id": null, "redirect_uri": null},
    "connection": {"state": "not_configured"},
    "playlists": {"state": "not_loaded", "count": 0},
    "routes": {"state": "none", "count": 0},
    "first_haul": {"state": "none"}
  }
}
```

`POST /api/setup/client/check` → `200` with the same object. Now `client.state` is `ok`, `client_id` is `"123-abc.apps.googleusercontent.com"`, `redirect_uri` is `"http://localhost:8080/api/auth/callback"`, `connection.state` is `"not_connected"`, and `next_step` is `"connection"`. The examples are illustrative; the rules below are normative.

## 2. Constraints

- All endpoints sit behind the same access as the rest of `/api/` (ADR-010). With ARS-023's agreement gate, see ADR-049 *Consequences*.
- Responses never contain `client_secret`, any part of it, any token, or file contents. Logs follow the same rule.
- The two `POST` endpoints apply the **same-origin rule**:
  - reject with `403 {"error":"cross_site_request"}` when `Sec-Fetch-Site` is present and is neither `same-origin` nor `none`;
  - otherwise, when `Origin` is present and its host differs from the request's `Host`, reject with the same `403`.

  Both accept no request body; a non-empty body gets `400 {"error":"unexpected_body"}`.

## 3. Client credential resolution (server)

### 3.1 Sources, in order

1. **Environment.** If `YUHAUL_OAUTH_CLIENT_ID` is non-empty, use the three env vars exactly as today, at startup only. `source = "env"`. If a client file is also present, `file.ignored = true`.
2. **File.** The path is the first match of:
   1. `YUHAUL_OAUTH_CLIENT_FILE`, if set (any path; a missing file is `file_missing`);
   2. `<data dir>/google-client.json`, where `<data dir>` is the directory of `YUHAUL_DB_PATH`;
   3. the single file in `<data dir>` whose name matches `client_secret_*.apps.googleusercontent.com.json`. More than one match is `ambiguous_files`.

   `source = "file"`.
3. **None.** `source = "none"`, and auth stays disabled.

### 3.2 File validation (first failure wins; `client.state` value in brackets)

1. **Readable.** It is a regular file of at most 64 KiB (`file_unreadable`, `file_too_large`).
2. **JSON.** It parses as a JSON object (`invalid_json`).
3. **Web client.** It has a `web` object. If it has only `installed`, the state is `wrong_client_type` ("choose *Web application*"). Anything else is `no_web_client`.
4. **Client ID.** `web.client_id` is non-empty and ends with `.apps.googleusercontent.com` (`bad_client_id`).
5. **Secret.** `web.client_secret` is non-empty (`missing_secret`).
6. **Redirect URI** (§3.3).
7. **Endpoints.** `auth_uri`, `token_uri` and every other field are **ignored**. The OAuth endpoints are always `google.Endpoint`.

### 3.3 Redirect URI selection

- **Candidates.** The entries of `web.redirect_uris` that are absolute URLs with path exactly `/api/auth/callback`, scheme `https`, or scheme `http` with host `localhost` or `127.0.0.1`.
- **`YUHAUL_OAUTH_REDIRECT_URL` set.** It must equal one of the candidates (`redirect_not_registered`), and it is used.
- **Otherwise.** Exactly one candidate is used. With none, the state is `redirect_missing`; with several, `redirect_ambiguous` ("set `YUHAUL_OAUTH_REDIRECT_URL`").
- **Never from the request.** The server never derives the redirect URI from the request's `Host`. The web may show `window.location.origin + "/api/auth/callback"` as a suggestion for `redirect_missing`.

### 3.4 Activation

- **At startup:** resolve per §3.1. With a valid file and a valid encryption key, construct the configured `auth.Service` as today.
- **On `POST /api/setup/client/check`:** re-run §3.1–§3.3.
  - **Auth disabled and the result valid:** call `auth.Service.Activate(cfg, tokenStore)`. That moves the service from not configured to configured once, under its mutex; the same `*Service` pointer is kept, so every holder sees it. Then `client.state = "ok"`.
  - **Auth already configured from this file, with the same client ID, secret and redirect:** `ok`.
  - **Auth already configured, but the file now resolves to different values, or is invalid:** `restart_required` for different values, or the validation state with `active: true` for an invalid file. The running configuration is never replaced or disabled.
  - **`source = "env"`:** Check re-reads nothing for credentials and reports `ok` or the env state.
- **Encryption key:** `YUHAUL_ENCRYPTION_KEY` must decode as today (`decodeKey`). Missing gives `encryption_key.state = "missing"`; undecodable gives `"invalid"`. Either way `client.state = "waiting_for_encryption_key"`, and activation does not happen.
- **Concurrency:** concurrent Checks are serialized by one mutex in the setup handler. `Activate` is idempotent for the same values and refuses different values once configured.

## 4. Endpoints

### 4.1 `GET /api/setup`

Returns the object in §1.

| Field | Rule |
|---|---|
| `steps.encryption_key.state` | `ok`, `missing`, `invalid` |
| `steps.client.state` | `ok`, `not_loaded` (a valid file exists but auth is not active yet: startup with no key, or before Check), `no_file`, `file_missing`, `ambiguous_files`, any §3.2/§3.3 state, `waiting_for_encryption_key`, `restart_required`, or `env_invalid` (only if the env path ever reports instead of exiting; today it exits) |
| `steps.client.source` | `env`, `file`, `none` |
| `steps.client.active` | `true` when auth is configured |
| `steps.client.file` | `null`, or `{name, expected_dir, ignored}`. `name` is the base name only, `expected_dir` is the data dir. Neither is ever file contents. |
| `steps.client.client_id` | The active or validated client ID (public), else `null` |
| `steps.client.redirect_uri` | The selected redirect URI, else `null` |
| `steps.connection.state` | From `auth.Service.Status`: `not_configured`, `not_connected`, or its existing `authorization_state` values |
| `steps.playlists` | `loaded` when the `saved_playlist_list` row exists (ADR-039), else `not_loaded`. `count` is the length of its `playlists` array. |
| `steps.routes` | `some` when at least one route has `deleted_at IS NULL`, else `none`. `count` is that number. |
| `steps.first_haul` | `done` when any `run` row has `run_type IN ('scheduled','manual')`, else `none` |
| `finished_at` | The `settings` row `setup_finished_at` (RFC 3339 UTC), or `null` |
| `complete` | `finished_at != null`, or (`client.state = ok` and `connection.state` is connected and `routes.state = some`) |
| `next_step` | The first of `encryption_key`, `client`, `connection`, `playlists`, `routes`, `first_haul` that is not done, or `null` |

"Done" means `encryption_key = ok`, `client = ok`, `connection` connected, `playlists = loaded`, `routes = some` and `first_haul = done`.

### 4.2 `POST /api/setup/client/check`

- **Effect:** §3.4.
- **Responses:** `200` with §4.1's object. `403 cross_site_request`. `400 unexpected_body`. `500 {"error":"setup_check_failed"}` only for an internal failure; validation failures are `200` with a state.
- **Logging:** one INFO line, `setup client check`, with `source` and `state` (and `activated: true` when this Check activated auth). It never logs a path beyond the base name, any field of the file, or the secret.

### 4.3 `POST /api/setup/finish`

Writes `settings.setup_finished_at = now` (RFC 3339 UTC) if absent, then returns `200` with §4.1's object. It is idempotent: an existing value is kept. It is used for both finishing and skipping. The same-origin rule applies.

### 4.4 Web rules (for the designer and the web coder)

- **When to show the wizard:** show it on app load when `complete` is false. Resume at `next_step`.
- **Re-entry:** Settings offers "Run setup again". It opens the wizard regardless of `complete`, and changes nothing on the server.
- **Check:** the wizard calls Check, never anything that carries the file.

## 5. Setup script (`scripts/setup-google.sh`)

- **Inputs:** `--project <id>` (required), `--url <yuhaul base URL>` (default `http://localhost:8080`), `--no-open`.
- **Steps:**
  1. Check that `gcloud` exists and an account is logged in. If not, print the login command and exit 2.
  2. If the project does not exist, run `gcloud projects create <id>`.
  3. Run `gcloud services enable youtube.googleapis.com --project <id>`. It is idempotent.
  4. Print the consent-screen page and the credentials page for the project, and the instruction to create a client of type *Web application*.
  5. Print the redirect URI `<url>/api/auth/callback` to add.
  6. Print the note on Google's "Testing" status: tokens expire after 7 days unless the app is published (ADR-049 *Consequences*).
  7. Open `<url>` unless `--no-open`.
- **Exit codes:** `0` done; `1` a `gcloud` step failed (its message shown); `2` prerequisites missing.
- **Out of scope:** creating the OAuth client or consent screen, downloading or moving the JSON, writing env files or Kubernetes Secrets, starting YuHaul, generating the encryption key, and any secret handling.
- **Re-running:** it is safe to re-run.

## 6. Conformance tests

| # | Test |
|---|---|
| S1 | **Precedence:** env client ID set plus a valid file → `source env`, `file.ignored true`, auth uses the env values (existing startup tests unchanged). |
| S2 | **Discovery:** `YUHAUL_OAUTH_CLIENT_FILE`, then `google-client.json`, then a single `client_secret_*…json`. Two matching files → `ambiguous_files`. None → `no_file`. |
| S3 | **Validation:** one fixture per state of §3.2/§3.3, including an `installed` client, 64 KiB + 1 byte, a bad client ID, no secret, a redirect with the wrong path, an `http` non-localhost redirect, two candidates, `YUHAUL_OAUTH_REDIRECT_URL` not in the list, and a file whose `token_uri` points elsewhere (still `ok`, and the token endpoint is Google's). |
| S4 | **Activation:** disabled at start, valid file, Check → `Configured()` is true on the **same** `*Service`, and `POST /api/auth/initiate` works. A second Check gives `ok` with no second activation. A changed file → `restart_required` and the running client is unchanged. A removed file → `file_missing`, `active: true`, and auth still configured. |
| S5 | **Encryption key:** missing or undecodable → `waiting_for_encryption_key` and no activation. |
| S6 | **No secret leaks:** for every fixture, no response body and no log line contains the secret or any 8-character substring of it. |
| S7 | **Same-origin:** `Sec-Fetch-Site: cross-site` → `403`. `Origin: https://evil.example` → `403`. `Sec-Fetch-Site: same-origin` → `200`. No headers → `200`. A body → `400`. |
| S8 | **Derived state:** each step's state changes with its fact (disconnect, delete the last route, remove the playlist list row). `complete` and `next_step` follow §4.1. An install with an env client, a connection and one route is `complete` with no `setup_finished_at` row (the owner's case). |
| S9 | **Finish:** writes once; a second call keeps the first time; `complete` becomes true. |
| S10 | **Concurrency:** 10 concurrent Checks on a valid file activate once (`-race`). |
| S11 | **Script:** a `shellcheck`-clean run against a stub `gcloud` on `PATH` covers a new project, an existing project, a `gcloud` failure (exit 1), missing `gcloud` (exit 2), and that it writes no file and prints no secret. |
| S12 | **Manual Personal-mode run (recorded):** from an empty data folder, through the script, file Check, connect, playlist load, a route and a first haul. |

## Derived from

- [ADR-049 — First-Run Setup: Google Client File, In-Process Activation and Derived Wizard State](../decisions/adr-049-first-run-setup-client-file-and-derived-wizard-state.md)
