package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/scheduler"
	"github.com/bateau84/YuHaul/internal/server"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/store"
)

// recordingPipeline is the scheduler's pipeline seam; it only counts starts.
type recordingPipeline struct {
	mu      sync.Mutex
	started int
}

func (p *recordingPipeline) StartRun(context.Context, state.RunType) (*state.Run, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.started++
	return &state.Run{ID: int64(p.started)}, nil
}
func (p *recordingPipeline) Execute(context.Context, int64)                 {}
func (p *recordingPipeline) CanAffordMinimum(context.Context) (bool, error) { return true, nil }
func (p *recordingPipeline) ProductionRunActive() bool                      { return false }
func (p *recordingPipeline) count() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.started
}

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// ARS-025 §9 tests 18 and 19: the real scheduler wired into GET /api/settings
// and GET /api/overview; next_run_at is the slot the minute check then logs.
func TestScheduleStatusOverBothEndpointsMatchesTheStartedSlot(t *testing.T) {
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "schedule.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	queueStore, err := queue.NewStore(db)
	require.NoError(t, err)
	schedStore, err := scheduler.NewStore(db)
	require.NoError(t, err)

	var mu sync.Mutex
	now := time.Date(2027, 1, 11, 5, 30, 0, 0, time.UTC)
	clock := func() time.Time { mu.Lock(); defer mu.Unlock(); return now }

	logs := &lockedBuffer{}
	pl := &recordingPipeline{}
	sch := scheduler.NewScheduler(schedStore, pl, stateStore,
		scheduler.WithClock(clock),
		scheduler.WithServerLocation(time.UTC),
		scheduler.WithTickInterval(10*time.Millisecond),
		scheduler.WithLogger(slog.New(slog.NewJSONHandler(logs, nil))))

	configSvc := config.NewService(router.NewStore(db), config.NewStore(db))
	cfg := config.NewHandler(configSvc, testLogger(t)).
		WithScheduleProvider(schedStore).
		WithScheduleStatusProvider(sch).
		WithClock(clock)
	srv := server.NewServer(&fakePipeline{}, pipeline.NewBroadcaster(),
		server.WithServerLogger(testLogger(t)),
		server.WithConfigHandler(cfg),
		server.WithOverviewProvider(&overviewProvider{
			stateStore: stateStore, ledger: quota.New(db), queueSvc: queue.NewService(queueStore, nil),
			schedule: sch, now: clock,
		}))
	get := func(path string) map[string]any {
		t.Helper()
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		var body map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		return body
	}
	put := func(body string) {
		t.Helper()
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPut, "/api/settings", strings.NewReader(body)))
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	}

	off := get("/api/settings")["schedule_status"].(map[string]any)
	assert.Nil(t, off["next_run_at"], "disabled")
	assert.Equal(t, off, get("/api/overview")["schedule_status"])

	put(`{"schedule":"0 */6 * * *","schedule_zone":"Europe/Oslo"}`)
	settings := get("/api/settings")["schedule_status"].(map[string]any)
	assert.Equal(t, settings, get("/api/overview")["schedule_status"], "one object, two endpoints")
	next := settings["next_run_at"].(string)
	assert.Equal(t, "2027-01-11T12:00:00+01:00", next)

	nextAt, err := time.Parse(time.RFC3339, next)
	require.NoError(t, err)
	require.NoError(t, sch.Start(ctx))
	t.Cleanup(sch.Stop)
	mu.Lock()
	now = nextAt.Add(30 * time.Second)
	mu.Unlock()
	require.Eventually(t, func() bool { return pl.count() == 1 }, 5*time.Second, 10*time.Millisecond)

	var slot string
	for _, line := range strings.Split(strings.TrimSpace(logs.String()), "\n") {
		var rec map[string]any
		require.NoError(t, json.Unmarshal([]byte(line), &rec))
		if rec["msg"] == "scheduler: starting scheduled run" {
			slot, _ = rec["slot"].(string)
		}
	}
	assert.Equal(t, next, slot, "the logged slot is the next_run_at shown before")
}
