package main

// ADR-051: every response refuses to be framed.

import (
	"context"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"net/http/httptest"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/server"
)

type emptyOverview struct{}

func (emptyOverview) Overview(context.Context) (*server.Overview, error) {
	return &server.Overview{}, nil
}

func requireFrameHeaders(t *testing.T, what string, h http.Header) {
	t.Helper()
	require.Equal(t, []string{"DENY"}, h.Values("X-Frame-Options"), what)
	require.Equal(t, []string{"frame-ancestors 'none'"}, h.Values("Content-Security-Policy"), what)
}

// TestFrameProtectionOnEveryResponse runs the real root handler (SPA, API,
// auth and the ADR-050 guard) over HTTP and checks every kind of response.
func TestFrameProtectionOnEveryResponse(t *testing.T) {
	web := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(web, "index.html"), []byte("<html></html>"), 0o644))
	require.NoError(t, os.MkdirAll(filepath.Join(web, "assets"), 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(web, "assets", "app.js"), []byte("1"), 0o644))

	api := server.NewServer(&fakePipeline{}, pipeline.NewBroadcaster(),
		server.WithServerLogger(slog.New(slog.DiscardHandler)),
		server.WithOverviewProvider(emptyOverview{}))
	guard, err := newCrossOriginGuard("", slog.New(slog.DiscardHandler), time.Now)
	require.NoError(t, err)
	srv := httptest.NewServer(newRootHandler(api, auth.NewDisabledService(), web, guard))
	t.Cleanup(srv.Close)
	client := &http.Client{
		Timeout:       5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}

	tests := []struct {
		name, method, path string
		header             map[string]string
		status             int
	}{
		{"index", "GET", "/", nil, 200},
		{"deep SPA path", "GET", "/routes", nil, 200},
		{"asset", "GET", "/assets/app.js", nil, 200},
		{"missing asset", "GET", "/assets/index-OLDHASH.js", nil, 404},
		{"API read", "GET", "/api/overview", nil, 200},
		{"HEAD index", "HEAD", "/", nil, 200},
		{"run event stream", "GET", "/api/runs/1/stream", nil, 200},
		{"ADR-050 refusal", "POST", "/api/runs", map[string]string{"Sec-Fetch-Site": "cross-site", "Origin": "https://evil.example"}, 403},
		{"OAuth callback redirect", "GET", "/api/auth/callback?code=c&state=s", map[string]string{"Accept": "text/html"}, 303},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel() // ends the event stream after its headers
			req, err := http.NewRequestWithContext(ctx, tt.method, srv.URL+tt.path, nil)
			require.NoError(t, err)
			for k, v := range tt.header {
				req.Header.Set(k, v)
			}
			resp, err := client.Do(req)
			require.NoError(t, err)
			defer resp.Body.Close()
			require.Equal(t, tt.status, resp.StatusCode)
			if tt.name == "run event stream" {
				require.Equal(t, "text/event-stream", resp.Header.Get("Content-Type"))
			}
			requireFrameHeaders(t, tt.path, resp.Header)
		})
	}
}

// TestNoOtherCodeReplacesFrameHeaders enforces ADR-051: only the wrapper may
// touch these headers. Any mention elsewhere (Set, Del, a direct map write, a
// constant holding the name, any letter case) could replace or remove the
// frame rule, so the scan fails on a case-insensitive mention of either name.
func TestNoOtherCodeReplacesFrameHeaders(t *testing.T) {
	root := filepath.Join("..", "..")
	wrapper := filepath.Join(root, "cmd", "server", "frame_protection.go")
	var offenders []string
	scanned := 0
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if name := d.Name(); name == "node_modules" || name == "web" || strings.HasPrefix(name, ".") && path != root {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") || path == wrapper {
			return nil
		}
		scanned++
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		lower := strings.ToLower(string(src))
		for _, name := range []string{"content-security-policy", "x-frame-options"} {
			if strings.Contains(lower, name) {
				offenders = append(offenders, path+": "+name)
			}
		}
		return nil
	})
	require.NoError(t, err)
	require.Greater(t, scanned, 100, "the scan must cover the module's Go files")
	require.Empty(t, offenders, "only cmd/server/frame_protection.go may name these headers; add a further CSP there with Header().Add (ADR-051)")
}
