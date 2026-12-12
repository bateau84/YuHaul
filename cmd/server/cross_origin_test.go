package main

// ADR-050: the same-origin rule for state-changing requests.

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

const trustedOrigin = "https://dev.yuhaul.example:5173"

func newTestGuard(t *testing.T, logger *slog.Logger, now func() time.Time) http.Handler {
	t.Helper()
	wrap, err := newCrossOriginGuard(trustedOrigin, logger, now)
	require.NoError(t, err)
	return wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTeapot) // reached the handler
	}))
}

func TestCrossOriginGuard(t *testing.T) {
	tests := []struct {
		name    string
		method  string
		site    string
		origin  string
		host    string
		refused bool
	}{
		{"cross-site POST", "POST", "cross-site", "https://evil.example", "", true},
		{"same-site POST", "POST", "same-site", "https://other.yuhaul.example", "", true},
		{"same-origin POST", "POST", "same-origin", "", "", false},
		{"user-initiated POST", "POST", "none", "", "", false},
		{"header-less POST (curl, scripts)", "POST", "", "", "", false},
		{"Origin equal to Host", "POST", "", "https://yuhaul.example", "yuhaul.example", false},
		{"Origin different from Host", "POST", "", "https://evil.example", "yuhaul.example", true},
		{"trusted origin cross-site", "POST", "cross-site", trustedOrigin, "", false},
		{"cross-site PUT", "PUT", "cross-site", "https://evil.example", "", true},
		{"cross-site PATCH", "PATCH", "cross-site", "https://evil.example", "", true},
		{"cross-site DELETE", "DELETE", "cross-site", "https://evil.example", "", true},
		{"cross-site GET", "GET", "cross-site", "https://evil.example", "", false},
		{"cross-site HEAD", "HEAD", "cross-site", "https://evil.example", "", false},
		{"cross-site OPTIONS", "OPTIONS", "cross-site", "https://evil.example", "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h := newTestGuard(t, slog.New(slog.DiscardHandler), time.Now)
			req := httptest.NewRequest(tt.method, "http://yuhaul.example/api/runs", nil)
			if tt.site != "" {
				req.Header.Set("Sec-Fetch-Site", tt.site)
			}
			if tt.origin != "" {
				req.Header.Set("Origin", tt.origin)
			}
			if tt.host != "" {
				req.Host = tt.host
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if !tt.refused {
				require.Equal(t, http.StatusTeapot, rec.Code, "the handler must run")
				return
			}
			require.Equal(t, http.StatusForbidden, rec.Code)
			require.Equal(t, "application/json", rec.Header().Get("Content-Type"))
			var body map[string]string
			require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
			require.Equal(t, map[string]string{"error": "cross_origin_request"}, body)
		})
	}
}

func TestCrossOriginGuardRejectsInvalidTrustedOrigins(t *testing.T) {
	for _, bad := range []string{"yuhaul.example", "https://yuhaul.example/path", "https://a.example, ftp://", "https://a.example?x=1"} {
		_, err := newCrossOriginGuard(bad, slog.New(slog.DiscardHandler), time.Now)
		require.Error(t, err, bad)
		require.Contains(t, err.Error(), "YUHAUL_TRUSTED_ORIGINS")
	}
	for _, good := range []string{"", "https://a.example", " https://a.example , http://localhost:5173 "} {
		_, err := newCrossOriginGuard(good, slog.New(slog.DiscardHandler), time.Now)
		require.NoError(t, err, good)
	}
}

func jsonLines(t *testing.T, raw string) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(raw), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		require.NoError(t, json.Unmarshal([]byte(line), &m), line)
		out = append(out, m)
	}
	return out
}

func TestCrossOriginRefusalLogIsRateLimited(t *testing.T) {
	buf := &lockedBuffer{}
	logger := slog.New(slog.NewJSONHandler(buf, nil))
	clock := time.Date(2026, 12, 12, 10, 0, 0, 0, time.UTC)
	h := newTestGuard(t, logger, func() time.Time { return clock })

	refuse := func() {
		req := httptest.NewRequest("POST", "http://yuhaul.example/api/runs?secret=q1", nil)
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.Header.Set("Origin", "https://evil.example:8443")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		require.Equal(t, http.StatusForbidden, rec.Code)
	}
	for range 50 {
		clock = clock.Add(time.Second / 2) // all 50 within 25 seconds
		refuse()
	}
	lines := jsonLines(t, buf.String())
	require.Len(t, lines, 1, "one WARN for 50 refusals within a minute")
	first := lines[0]
	require.Equal(t, "WARN", first["level"])
	require.Equal(t, "cross-origin request refused", first["msg"])
	require.Equal(t, "POST", first["method"])
	require.Equal(t, "/api/runs", first["path"])
	require.Equal(t, "cross-site", first["sec_fetch_site"])
	require.Equal(t, "evil.example:8443", first["origin_host"])
	require.EqualValues(t, 0, first["suppressed"])

	clock = clock.Add(time.Minute)
	refuse()
	lines = jsonLines(t, buf.String())
	require.Len(t, lines, 2)
	require.EqualValues(t, 49, lines[1]["suppressed"])

	raw := buf.String()
	require.NotContains(t, raw, "secret")
	require.NotContains(t, raw, "q1")
	wantKeys := map[string]bool{"time": true, "level": true, "msg": true, "method": true, "path": true, "sec_fetch_site": true, "origin_host": true, "suppressed": true}
	for k := range lines[1] {
		require.True(t, wantKeys[k], "unexpected log field %q", k)
	}
}
