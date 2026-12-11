package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/scheduler"
	"github.com/bateau84/YuHaul/internal/server"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/stats"
	"github.com/bateau84/YuHaul/internal/store"
)

// ARS-026 Q13: with the real scheduler wired as in main, the quota forecast's
// next haul is the next_run_at GET /api/settings reports at the same now.
func TestQuotaForecastNextHaulIsTheSettingsNextRun(t *testing.T) {
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "q13.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	schedStore, err := scheduler.NewStore(db)
	require.NoError(t, err)
	now := time.Date(2026, 12, 11, 14, 40, 0, 0, time.UTC)
	clock := func() time.Time { return now }
	sch := scheduler.NewScheduler(schedStore, &recordingPipeline{}, stateStore,
		scheduler.WithClock(clock), scheduler.WithServerLocation(time.UTC))

	ledger := quota.New(db)
	statsSvc := stats.NewService(stats.NewStore(db), config.NewStore(db), ledger)
	statsSvc.WithScheduleStatus(sch)
	cfg := config.NewHandler(config.NewService(router.NewStore(db), config.NewStore(db)), testLogger(t)).
		WithScheduleProvider(schedStore).
		WithScheduleStatusProvider(sch).
		WithClock(clock)
	srv := server.NewServer(&fakePipeline{}, pipeline.NewBroadcaster(),
		server.WithServerLogger(testLogger(t)),
		server.WithConfigHandler(cfg),
		server.WithAnalyticsHandler(stats.NewHandler(statsSvc, testLogger(t)).WithClock(clock)))
	do := func(method, path, body string) map[string]any {
		t.Helper()
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader(body)))
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		var out map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &out))
		return out
	}

	off := do(http.MethodGet, "/api/analytics/quota", "")["forecast"].(map[string]any)
	assert.Equal(t, "scheduling_off", off["state"])
	assert.Nil(t, off["next_haul_at"])

	do(http.MethodPut, "/api/settings", `{"schedule":"0 18 * * *","schedule_zone":"Europe/Oslo"}`)
	settings := do(http.MethodGet, "/api/settings", "")["schedule_status"].(map[string]any)
	forecast := do(http.MethodGet, "/api/analytics/quota", "")["forecast"].(map[string]any)
	require.NotNil(t, settings["next_run_at"])
	assert.Equal(t, settings["next_run_at"], forecast["next_haul_at"])
	assert.Equal(t, "2026-12-11T18:00:00+01:00", forecast["next_haul_at"])
	assert.Equal(t, "on", forecast["schedule_state"])
}
