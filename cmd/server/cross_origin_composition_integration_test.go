//go:build integration

package main

// ADR-050 composition: the real server, as a child process over a disposable
// database, refuses cross-origin state-changing requests before any handler
// runs and still serves the same requests from its own origin.

import (
	"encoding/base64"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

const crossOriginBody = `{"error":"cross_origin_request"}`

// doFrom sends a request as a browser would from the given Sec-Fetch-Site and
// Origin, with a BasicAuth header like the cached credentials a browser
// resends.
func (p *serverProcess) doFrom(method, path, site, origin string) (int, string) {
	p.t.Helper()
	req, err := http.NewRequest(method, "http://"+p.addr+path, nil)
	require.NoError(p.t, err)
	req.Header.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte("owner:secret")))
	req.Header.Set("Sec-Fetch-Site", site)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	client := &http.Client{
		Timeout:       5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	resp, err := client.Do(req)
	require.NoError(p.t, err)
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	require.NoError(p.t, err)
	return resp.StatusCode, strings.TrimSpace(string(body))
}

func TestCrossOriginRunNowIsRefusedAndSameOriginIsServed(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	seedBase(t, dbPath)
	yt := newFakeYouTube(t, "V1")
	db := openReadDB(t, dbPath)
	srv := startServer(t, dbPath, yt.srv.URL)
	srv.waitOverview()

	code, body := srv.doFrom("POST", "/api/runs", "cross-site", "https://evil.example")
	require.Equal(t, http.StatusForbidden, code, body)
	require.JSONEq(t, crossOriginBody, body)
	require.Zero(t, scalar[int](t, db, `SELECT count(*) FROM run`), "a refused Run Now creates no run")
	require.Zero(t, yt.requestCount(), "a refused Run Now reaches no provider")
	waitLog(t, srv, `"msg":"cross-origin request refused"`)

	code, body = srv.doFrom("POST", "/api/runs", "same-origin", "http://"+srv.addr)
	require.NotEqual(t, http.StatusForbidden, code, body)
	require.NotContains(t, body, "cross_origin_request")
	eventually(t, 10*time.Second, "the same-origin Run Now to create a run", func() bool {
		return scalar[int](t, db, `SELECT count(*) FROM run`) == 1
	})
	srv.sigterm()
}

func TestCrossOriginDisconnectKeepsTheTokenAndCallbackIsReached(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	seedBase(t, dbPath)
	yt := newFakeYouTube(t)
	db := openReadDB(t, dbPath)
	srv := startServer(t, dbPath, yt.srv.URL)
	srv.waitOverview()

	// Disconnect is DELETE /api/account/; /api/auth/ has no DELETE route.
	for _, path := range []string{"/api/account/", "/api/auth/"} {
		code, body := srv.doFrom("DELETE", path, "cross-site", "https://evil.example")
		require.Equal(t, http.StatusForbidden, code, "%s: %s", path, body)
		require.JSONEq(t, crossOriginBody, body)
	}
	require.Equal(t, 1, scalar[int](t, db, `SELECT count(*) FROM auth_tokens`), "a refused disconnect keeps the token")

	// The OAuth callback is a GET protected by its state parameter: a
	// cross-site navigation still reaches the handler, which refuses the
	// unknown state itself.
	code, body := srv.doFrom("GET", "/api/auth/callback?code=c&state=unknown", "cross-site", "")
	require.Equal(t, http.StatusBadRequest, code, body)
	require.Contains(t, body, "authorization callback failed")
	require.Equal(t, 1, scalar[int](t, db, `SELECT count(*) FROM auth_tokens`))
	srv.sigterm()
}

func TestInvalidTrustedOriginStopsStartup(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	srv := startServer(t, dbPath, "http://127.0.0.1:1", "YUHAUL_TRUSTED_ORIGINS=yuhaul.example")
	select {
	case <-srv.exited:
	case <-time.After(exitBudget):
		t.Fatalf("server kept running with an invalid trusted origin\n%s", srv.out.String())
	}
	require.Error(t, srv.err, "startup must fail")
	require.Contains(t, srv.out.String(), "YUHAUL_TRUSTED_ORIGINS")
}
