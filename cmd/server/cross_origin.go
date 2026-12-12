package main

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// refusalLogInterval bounds the cross-origin refusal WARN to one line a minute,
// so a hostile page cannot flood the log (ADR-050).
const refusalLogInterval = time.Minute

// newCrossOriginGuard returns the middleware that refuses cross-origin
// state-changing requests before any handler runs (ADR-050). It is the
// standard library's CrossOriginProtection: GET, HEAD and OPTIONS pass, and a
// request without Sec-Fetch-Site or Origin (curl, scripts) passes. trusted is
// the YUHAUL_TRUSTED_ORIGINS value, a comma-separated list of exact origins;
// an invalid entry is an error so startup can stop.
func newCrossOriginGuard(trusted string, logger *slog.Logger, now func() time.Time) (func(http.Handler) http.Handler, error) {
	protection := http.NewCrossOriginProtection()
	for _, origin := range strings.Split(trusted, ",") {
		origin = strings.TrimSpace(origin)
		if origin == "" {
			continue
		}
		if err := protection.AddTrustedOrigin(origin); err != nil {
			return nil, fmt.Errorf("YUHAUL_TRUSTED_ORIGINS: %w", err)
		}
	}
	refusals := &refusalLog{logger: logger, now: now}
	protection.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		refusals.record(r)
		writeCrossOriginRefusal(w)
	}))
	return protection.Handler, nil
}

func writeCrossOriginRefusal(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusForbidden)
	_, _ = w.Write([]byte(`{"error":"cross_origin_request"}` + "\n"))
}

// refusalLog writes at most one WARN per refusalLogInterval and counts the
// refusals it did not write, reporting them as suppressed on the next line.
// It logs only the method, the path without query, Sec-Fetch-Site and the
// Origin's host: never the query, body or credentials.
type refusalLog struct {
	logger *slog.Logger
	now    func() time.Time

	mu         sync.Mutex
	next       time.Time
	suppressed int
}

func (l *refusalLog) record(r *http.Request) {
	l.mu.Lock()
	now := l.now()
	if now.Before(l.next) {
		l.suppressed++
		l.mu.Unlock()
		return
	}
	suppressed := l.suppressed
	l.suppressed, l.next = 0, now.Add(refusalLogInterval)
	l.mu.Unlock()

	originHost := ""
	if u, err := url.Parse(r.Header.Get("Origin")); err == nil {
		originHost = u.Host
	}
	l.logger.WarnContext(r.Context(), "cross-origin request refused",
		"method", r.Method,
		"path", r.URL.Path,
		"sec_fetch_site", r.Header.Get("Sec-Fetch-Site"),
		"origin_host", originHost,
		"suppressed", suppressed)
}
