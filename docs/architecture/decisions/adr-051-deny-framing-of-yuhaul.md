---
type: decision
title: ADR-051 — Deny Framing of YuHaul
description: "Every response a YuHaul handler produces carries X-Frame-Options: DENY and Content-Security-Policy: frame-ancestors 'none', set by one wrapper around the root handler, so no page on another site can frame YuHaul and trick the owner into a same-origin click (clickjacking). Nothing frames YuHaul legitimately. No other CSP directive is added. A later full CSP must keep frame-ancestors 'none'."
tags: [architecture, decision, security, clickjacking, http, headers]
timestamp: 2026-12-12T00:00:00Z
---

**Status:** implemented, 2026-12-12 (accepted the same day). `withFrameProtection` in `cmd/server/frame_protection.go` wraps `newRootHandler`'s result in `cmd/server/main.go`, outside the ADR-050 guard. Tests 1 and 2 are in `cmd/server/frame_protection_test.go`, and test 3 is in `frame_protection_composition_integration_test.go` (tag `integration`, run in CI). It completes ADR-050, the same-origin rule (PR #48, released in `v1.16.3`), which cannot stop a click made inside a framed YuHaul. Found in the PR #48 review.

## Decision

`cmd/server` wraps its root handler in a small header wrapper. Before calling the next handler, it sets two headers on **every response a handler produces**: SPA files, `index.html`, the API, the run event stream, error responses (404, ADR-050's 403) and redirects. Errors that Go's HTTP server writes itself before any handler runs (for example `400 Bad Request` for a malformed request, `431` for oversized headers) do not carry them; they are plain-text, not pages that can carry a clickjacking target.

```
X-Frame-Options: DENY
Content-Security-Policy: frame-ancestors 'none'
```

- **Why both.** `frame-ancestors` is the standard control. `X-Frame-Options` covers older browsers that ignore it. Both say "never frame".
- **No other CSP directive.** A full CSP (`script-src`, `style-src` and so on) would need an audit of the built SPA's inline styles and scripts, and could break the app. That is a separate decision if it is ever wanted.
- **No exemptions and no setting.** Nothing frames YuHaul today:
  - the web uses no `<iframe>` of itself;
  - the Vite dev server proxies `/api` and does not frame;
  - the OAuth flow is a top-level redirect;
  - the design mock-ups are standalone files.

  Embedding YuHaul in a dashboard is not supported. If it is ever wanted, it needs its own decision, for example an exact `frame-ancestors` origin list from configuration.
- **Order.** The wrapper is the outermost one, outside ADR-050's cross-origin protection, so its 403 refusals carry the headers too.
- **Existing CSP.** The app sets none today. Only the wrapper (`cmd/server/frame_protection.go`) may name these headers. A later CSP goes there, **added** as its own header with `Header().Add`; `Set`, `Del` or a direct map write would replace or remove the frame rule. Browsers enforce every CSP header, so the frame rule still applies. Test 2 enforces this.

**Example.** A hostile page puts `https://yuhaul.example` in an invisible `<iframe>` over a "Claim your prize" button. The browser receives `frame-ancestors 'none'` and refuses to render the frame. The owner's click hits nothing, and no haul starts.

## Problem

YuHaul sends neither `X-Frame-Options` nor a CSP anywhere (search of the code, the `k8s/` manifests and the web sources on `origin/main` at `1dbb6e7`). A hostile page can frame YuHaul, where BasicAuth credentials are resent, and steer the owner's click onto Haul Now, Stop or Discard. The click comes from YuHaul's own page, so ADR-050's same-origin rule accepts it.

## Options and comparison

| Option | Why it wins or loses |
|---|---|
| **Both headers on every response, set in the app (chosen)** | Works in every deployment: Kubernetes, Docker and local. One place, a few lines, nothing to configure. |
| Only on `text/html` (the SPA) | Framing needs a document, so this would suffice today. But an API response rendered as a document (a JSON error a browser displays) would be unprotected, and "every response" is simpler to test. Rejected. |
| A Traefik `headers` Middleware | Covers only the Kubernetes route. Docker and local access would stay unprotected. Rejected. |
| A full CSP now | Out of scope, with a real risk of breaking the SPA. Rejected for this fix. |

## Consequences

- **Positive.** Closes the framing path. Together with ADR-050, a third-party page can no longer cause actions in YuHaul.
- **Negative.** YuHaul cannot be embedded anywhere. Nothing does that today.
- **Dev only.** Pages served by the Vite dev server are not frame-protected, because Vite serves `index.html` itself; the API it proxies is.

## Confirmation (tests, for the coder)

1. **Wrapper unit test.** Both headers, with exactly these values, on:
   - `GET /`;
   - a deep SPA path (`/routes`);
   - a static asset under `/assets/`;
   - a 404 asset;
   - `GET /api/overview`;
   - `HEAD /`;
   - the run event stream's headers;
   - an ADR-050 cross-site `POST` refused with 403;
   - the OAuth callback redirect.
2. **No replacement.** A Go test scans the non-test `.go` files outside the wrapper and fails on any case-insensitive mention of `Content-Security-Policy` or `X-Frame-Options`. That catches `Set`, `Del`, a direct map write and a constant holding the name.
3. **Composition.** The real `cmd/server` root handler, started with a test web root, returns both headers on `/` and on `/api/version`.
4. **Web.** The existing web tests and the dev server run unchanged.

**Owner:** a coder. Review before merge.

## Derived from

- [ADR-010 — Protect YuHaul Ingress with Traefik BasicAuth](adr-010-traefik-basic-auth-ingress-boundary.md)
