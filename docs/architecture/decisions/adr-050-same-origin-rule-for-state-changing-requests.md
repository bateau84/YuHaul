---
type: decision
title: ADR-050 — Same-Origin Rule for State-Changing Requests
description: "Every HTTP request with a state-changing method passes Go's net/http.CrossOriginProtection before any handler. A browser request that is cross-site (by Sec-Fetch-Site, or by Origin not matching Host) is refused with 403 cross_origin_request; requests without either header (curl, scripts, tests) are allowed. No endpoint is exempt. Optional exact trusted origins come from YUHAUL_TRUSTED_ORIGINS. Refusals are logged at WARN, at most once a minute with a count. This fixes an existing CSRF defect: any web page the owner visited could trigger Run Now, Stop or Discard, and ingress BasicAuth does not prevent it."
tags: [architecture, decision, security, csrf, http, middleware]
timestamp: 2026-12-12T12:00:00Z
---

**Status:** implemented, 2026-12-12 (accepted the same day). `cmd/server/cross_origin.go` builds the guard and `cmd/server/main.go` wraps the root handler in it. It fixes an existing defect independently of first-run setup. ADR-049's setup endpoints (branch `docs/first-run-setup-arch`) rely on it.

## Decision

`cmd/server` wraps its root handler in Go's `net/http.CrossOriginProtection` (standard library since Go 1.25; the module is on Go 1.26.3). For every method except `GET`, `HEAD` and `OPTIONS`, the rule applies in this order (the standard library's `Check`, read in the local Go 1.27.5 source, `src/net/http/csrf.go:134–175`):

1. `Sec-Fetch-Site` is `same-origin` or `none`: allowed.
2. `Sec-Fetch-Site` is any other value (`same-site`, `cross-site`): **refused**, unless the `Origin` exactly matches a trusted origin.
3. `Sec-Fetch-Site` is absent and `Origin` is absent: allowed. This covers non-browser clients such as `curl`, scripts and Go tests.
4. `Sec-Fetch-Site` is absent and `Origin`'s host equals the request's `Host`: allowed.
5. Otherwise: **refused**, unless `Origin` is trusted.

- **Refusal:** `403` with `{"error":"cross_origin_request"}` (JSON, like other API errors). The handler never runs.
- **Trusted origins:** `YUHAUL_TRUSTED_ORIGINS`, a comma-separated list of exact origins (`scheme://host[:port]`). It is empty by default. An invalid entry stops startup with an error, as other invalid configuration does.
- **Exempt paths:** none. The OAuth callback is a `GET` and is unaffected; its cross-site protection is the OAuth `state` parameter, as today.
- **Logging:** WARN `cross-origin request refused`, with `method`, `path`, `sec_fetch_site` and `origin_host` (the host only). It is written at most once per minute; later refusals in that minute are counted and reported as `suppressed` on the next line. No query string, body or credentials are logged.

**Example.** The owner has YuHaul open at `https://yuhaul.example` and visits a malicious page. That page submits a hidden form to `https://yuhaul.example/api/runs`. The browser attaches the cached BasicAuth credentials and `Sec-Fetch-Site: cross-site`. YuHaul answers `403 cross_origin_request`, and no run starts. YuHaul's own page sends the same request with `Sec-Fetch-Site: same-origin`, and it is served.

## Problem

No endpoint checks `Origin` or `Sec-Fetch-Site` (search of `internal/` and `cmd/server` on `origin/main` at `1dbb6e7`). A web page the owner visits can make the browser send "simple" cross-site requests: form `POST`s, including body-less ones and `multipart/form-data`, which need no CORS preflight. Such requests reached every state-changing `POST` route: starting, stopping, discarding and ending runs; re-queueing stranded videos; refreshing the saved playlist list; retrying, dismissing and discarding queue items; restoring a configuration version; starting OAuth; changing retention playlists; and corpus import. A cross-site `DELETE` (account disconnect) or `PUT`/`PATCH` was already stopped by the CORS preflight, which YuHaul never answers with permission, so disconnect was not reachable this way; the guard still refuses it, as defense in depth.

Ingress BasicAuth ([ADR-010](adr-010-traefik-basic-auth-ingress-boundary.md)) does not prevent this: browsers resend cached BasicAuth credentials on cross-site requests. Local access (port-forward, Docker, the coming Personal mode) has no authentication at all. The attacker cannot read the responses, but can cause actions.

## Satisfies

[BR-001](../../requirements/requirements/br-001-secure-youtube-account-connection.md), the account connection: a cross-site page must not be able to start the OAuth flow, and the guard keeps disconnect refused even if a future change made it preflight-free. More generally, only the owner, through YuHaul's own interface, starts or ends hauls; a third-party page must not. No requirement changes.

## Decision drivers

1. Close the defect for every state-changing endpoint, including ones added later, not route by route.
2. Keep non-browser clients (`curl`, scripts, tests) working without new credentials.
3. Work behind Traefik and without it, with no per-deployment setup in the normal case.
4. Use an existing, reviewed mechanism where one is adequate.

## Options and comparison

| Option | Why it wins or loses |
|---|---|
| **`net/http.CrossOriginProtection` around the root handler (chosen)** | Standard library, reviewed, and exactly this rule. Global, so new routes are covered by default. Allows header-less clients. About 10 lines of wiring. |
| A hand-written middleware with the same rule | The same behavior with more code to review, and its own bugs. Rejected. |
| Synchronizer or double-submit CSRF tokens | Needs a token on every request from the SPA, plus a token endpoint and storage. It protects nothing more for a same-origin SPA in browsers that send `Sec-Fetch-Site`. Rejected. |
| `SameSite` cookies | YuHaul uses no cookie for authority (BasicAuth or none), so there is nothing to set. Not applicable. |
| Require `Content-Type: application/json` on every unsafe request | Forces a preflight for JSON, but body-less `POST`s and other handlers would need care one by one. Easy to miss on a new route. Rejected as the primary control. |

## Proxies, hosts and non-browser clients

- **Behind Traefik:** Traefik passes the original `Host` by default, so `Origin` and `Host` agree. In any case, browsers have sent `Sec-Fetch-Site` since 2023, so the `Origin`/`Host` comparison only matters for older browsers.
- **`X-Forwarded-Host`:** not used. A proxy that rewrites `Host` only affects browsers without `Sec-Fetch-Site`. For such a deployment, set `YUHAUL_TRUSTED_ORIGINS` to the public origin.
- **Vite dev server:** the dev proxy on `localhost:5173` receives same-origin requests from the page, and the browser's `Sec-Fetch-Site: same-origin` is forwarded, so no configuration is needed. A developer calling the API directly from another origin sets `YUHAUL_TRUSTED_ORIGINS`.
- **Non-browser clients:** allowed when they send neither `Sec-Fetch-Site` nor `Origin`. A client that sends a mismatching `Origin` is treated as a browser and refused.

## Consequences

- **Positive.** The defect is closed for every current and future state-changing route. No SPA change is needed: it is same-origin.
- **Negative.** A non-browser tool that sends a foreign `Origin` header is refused; it must drop the header or be listed as trusted.
- **Rule for handlers.** No `GET`, `HEAD` or `OPTIONS` handler may change state. Two exceptions are accepted. The OAuth callback stores the token and consumes its single-use `state`, which protects it. `GET /api/playlists` (`playlists.Service.Saved`) deletes a saved playlist list that has expired or belongs to another account; this is cache housekeeping that removes only data YuHaul would never serve, so a cross-site trigger causes no harm. The coder checks the current `GET` routes against this rule.
- **Limit.** A very old browser without `Sec-Fetch-Site` that sends a matching `Origin` over plain HTTP while the site uses HTTPS would pass the host comparison. TLS and HSTS on the ingress cover this (ADR-010); local HTTP has no cross-scheme case.

## Confirmation

- **Unit (middleware, table-driven):**

  | Method | `Sec-Fetch-Site` | `Origin` | `Host` | Result |
  |---|---|---|---|---|
  | `POST` | `cross-site` | `https://evil.example` | | 403 |
  | `POST` | `same-site` | `https://other.yuhaul.example` | | 403 |
  | `POST` | `same-origin` | | | allowed |
  | `POST` | `none` | | | allowed |
  | `POST` | (none) | (none) | | allowed |
  | `POST` | (none) | `https://yuhaul.example` | `yuhaul.example` | allowed |
  | `POST` | (none) | `https://evil.example` | `yuhaul.example` | 403 |
  | `POST` | `cross-site` | an origin listed in `YUHAUL_TRUSTED_ORIGINS` | | allowed |

  Also: `PUT`, `PATCH` and `DELETE` with `cross-site` give 403; `GET`, `HEAD` and `OPTIONS` with `cross-site` are allowed; the 403 body is `{"error":"cross_origin_request"}`; an invalid `YUHAUL_TRUSTED_ORIGINS` entry fails startup.
- **Composition (the real `cmd/server` root handler and test database):**
  - `POST /api/runs` with `Sec-Fetch-Site: cross-site` and a BasicAuth header gives 403, and no `run` row is created.
  - The same request with `same-origin` reaches the handler.
  - `DELETE /api/account/` (disconnect) cross-site gives 403, and the token is kept. `/api/auth/` has no `DELETE` route; a cross-site `DELETE` there is refused too.
  - `GET /api/auth/callback` cross-site still reaches the callback handler.
- **Logging:** 50 refused requests within a minute produce one WARN, and the next minute's line reports `suppressed` = 49. The line has no query string.
- **No state-changing `GET`:** a review list of every `GET` route, recorded in the PR, confirming none writes except the OAuth callback.

Where these live: the unit table, the 403 body, invalid configuration and the logging test are in `cmd/server/cross_origin_test.go`; the composition tests and startup failure are in `cmd/server/cross_origin_composition_integration_test.go` (tag `integration`).
- **Web:** the existing web end-to-end and component tests pass unchanged.

**Owner:** a coder. Review before merge.

## Derived from

- [ADR-010 — Protect YuHaul Ingress with Traefik BasicAuth](adr-010-traefik-basic-auth-ingress-boundary.md)
- [BR-001 — Secure YouTube Account Connection](../../requirements/requirements/br-001-secure-youtube-account-connection.md)
