//go:build integration

package main

// ADR-051 composition: the real server, as a child process with a test web
// root, refuses to be framed on the SPA and on the API.

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestFrameProtectionComposition(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	seedBase(t, dbPath)
	web := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(web, "index.html"), []byte("<html>yuhaul</html>"), 0o644))
	yt := newFakeYouTube(t)
	srv := startServer(t, dbPath, yt.srv.URL, "YUHAUL_WEB_ROOT="+web)
	srv.waitOverview()

	client := &http.Client{Timeout: 5 * time.Second}
	for _, path := range []string{"/", "/api/version"} {
		resp, err := client.Get("http://" + srv.addr + path)
		require.NoError(t, err)
		_ = resp.Body.Close()
		require.Equal(t, http.StatusOK, resp.StatusCode, path)
		requireFrameHeaders(t, path, resp.Header)
	}
	srv.sigterm()
}
