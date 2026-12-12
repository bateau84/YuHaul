package main

import "net/http"

// withFrameProtection forbids every response from being framed by any page
// (ADR-051), so a hostile site cannot overlay YuHaul and steer the owner's
// click. It sets the headers before calling next, so refusals, errors and
// redirects carry them too. It is the only code that may Set these headers:
// a later CSP must use Header().Add, because Set would replace this rule.
func withFrameProtection(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Frame-Options", "DENY")
		h.Set("Content-Security-Policy", "frame-ancestors 'none'")
		next.ServeHTTP(w, r)
	})
}
