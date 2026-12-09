//go:build integration

package main

// ADR-037 composition tests. The real server composition runs as a child
// process against a disposable SQLite file; nothing here reaches a provider.
//
// V3: the probe path GET /api/version stays fast while the database is write
// locked and while /api/overview hangs or fails. V4: startup logs the
// pre-listen stages in order with only fixed, integer-valued fields.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/server"
)

// childOverviewEnv replaces the child's overview provider with a stuck one:
// "block" hangs until the request ends, "fail" returns an error.
const childOverviewEnv = "YUHAUL_TEST_OVERVIEW"

type stuckOverview struct{ mode string }

func (s stuckOverview) Overview(ctx context.Context) (*server.Overview, error) {
	if s.mode == "block" {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(30 * time.Second):
		}
	}
	return nil, errors.New("overview unavailable")
}

// probeVersion makes one probe request with the manifest's tightest budget
// (timeoutSeconds 2 for the startup probe) tightened further to 1 s.
func probeVersion(t *testing.T, addr string) time.Duration {
	t.Helper()
	client := &http.Client{Timeout: time.Second}
	began := time.Now()
	resp, err := client.Get("http://" + addr + "/api/version")
	require.NoError(t, err, "GET /api/version must answer within 1 s")
	defer resp.Body.Close()
	var body map[string]string
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&body))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Contains(t, body, "version")
	require.Equal(t, "no-store", resp.Header.Get("Cache-Control"))
	return time.Since(began)
}

// probe20 sends 20 probes spread over about window and requires each to be
// 200 in under 1 s.
func probe20(t *testing.T, addr string, window time.Duration) {
	t.Helper()
	var slowest time.Duration
	for i := 0; i < 20; i++ {
		if d := probeVersion(t, addr); d > slowest {
			slowest = d
		}
		time.Sleep(window / 20)
	}
	require.Less(t, slowest, time.Second)
	t.Logf("20 probes over %s: slowest %s", window, slowest)
}

func TestVersionProbeStaysFastWhileDatabaseIsWriteLockedAndOverviewHangs(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	srv := startServer(t, dbPath, "http://127.0.0.1:1", childOverviewEnv+"=block")
	waitVersion(t, srv)

	db := openReadDB(t, dbPath)
	conn, err := db.Conn(context.Background())
	require.NoError(t, err)
	_, err = conn.ExecContext(context.Background(), "BEGIN IMMEDIATE")
	require.NoError(t, err, "hold the SQLite write lock")
	released := false
	release := func() {
		if !released {
			released = true
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
			_ = conn.Close()
		}
	}
	defer release()

	// Five overview requests hang inside the child for the whole window.
	var wg sync.WaitGroup
	hung := make(chan error, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			client := &http.Client{Timeout: 6 * time.Second}
			resp, err := client.Get("http://" + srv.addr + "/api/overview")
			if err == nil {
				_ = resp.Body.Close()
			}
			hung <- err
		}()
	}

	probe20(t, srv.addr, 5*time.Second)
	release()
	wg.Wait()
	close(hung)
	for err := range hung {
		require.Error(t, err, "the stuck overview request must not have been answered while probes were")
	}
	srv.sigterm()
}

func TestVersionProbeStaysFastWhileOverviewFails(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	srv := startServer(t, dbPath, "http://127.0.0.1:1", childOverviewEnv+"=fail")
	waitVersion(t, srv)

	status, _ := srv.do(http.MethodGet, "/api/overview")
	require.Equal(t, http.StatusInternalServerError, status, "the overview is failing")
	probe20(t, srv.addr, 2*time.Second)
	srv.sigterm()
}

// waitVersion polls the probe path until it answers 200.
func waitVersion(t *testing.T, srv *serverProcess) {
	t.Helper()
	client := &http.Client{Timeout: time.Second}
	for time.Since(srv.start) < 30*time.Second {
		if resp, err := client.Get("http://" + srv.addr + "/api/version"); err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return
			}
		}
		select {
		case <-srv.exited:
			t.Fatalf("server exited before serving: %v\n%s", srv.err, srv.out.String())
		case <-time.After(10 * time.Millisecond):
		}
	}
	t.Fatalf("server never served /api/version\n%s", srv.out.String())
}

// V4: the startup log lists the pre-listen stages in order, then the listener
// line, each with only the documented keys and integer millisecond/count
// values, and no database path or other free text.
func TestStartupLogsStageTimingInOrderWithSafeFields(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "yuhaul.db")
	runID, _ := seedInterruptedRun(t, dbPath)
	require.NotZero(t, runID)
	yt := newFakeYouTube(t, "V1")
	yt.setSubscriptionHold(make(chan struct{})) // keep the recovered run from finishing

	srv := startServer(t, dbPath, yt.srv.URL)
	waitVersion(t, srv)
	eventually(t, 10*time.Second, "the listener line", func() bool {
		return bytes.Contains([]byte(srv.out.String()), []byte("starting http server"))
	})

	var stages []map[string]any
	var listen map[string]any
	for _, raw := range bytes.Split([]byte(srv.out.String()), []byte("\n")) {
		if len(bytes.TrimSpace(raw)) == 0 {
			continue
		}
		var m map[string]any
		require.NoError(t, json.Unmarshal(raw, &m), string(raw))
		switch m["msg"] {
		case "startup stage finished":
			stages = append(stages, m)
		case "starting http server":
			listen = m
		}
	}

	wantStages := []string{"open_database", "prepare_search_index", "startup_classification"}
	require.Len(t, stages, len(wantStages), srv.out.String())
	var previous float64
	for i, line := range stages {
		require.Equal(t, wantStages[i], line["stage"])
		require.Equal(t, "INFO", line["level"])
		allowed := []string{"time", "level", "msg", "stage", "duration_ms", "since_start_ms"}
		if wantStages[i] == "startup_classification" {
			allowed = append(allowed, "recovered_runs")
			require.Equal(t, float64(1), line["recovered_runs"], "the seeded interrupted run is recovered")
		}
		require.ElementsMatch(t, allowed, keys(line))
		for _, k := range []string{"duration_ms", "since_start_ms"} {
			v, ok := line[k].(float64)
			require.True(t, ok, "%s must be a number", k)
			require.Equal(t, float64(int64(v)), v, "%s must be whole milliseconds", k)
			require.GreaterOrEqual(t, v, float64(0))
		}
		since := line["since_start_ms"].(float64)
		require.GreaterOrEqual(t, since, previous, "since_start_ms never goes backwards")
		previous = since
	}

	require.NotNil(t, listen, "starting http server line")
	require.ElementsMatch(t, []string{"time", "level", "msg", "addr", "since_start_ms"}, keys(listen))
	require.GreaterOrEqual(t, listen["since_start_ms"], previous, "the listener opens after the last stage")
	srv.sigterm()
}
