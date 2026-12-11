package server

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/playlists"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/scheduler"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/stats"
	"github.com/bateau84/YuHaul/internal/store"
)

func setupServerTest(t *testing.T) (*sql.DB, *state.Store, *state.Machine, func()) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "test.db")

	ctx := context.Background()
	db, err := store.Open(ctx, path)
	require.NoError(t, err)

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	machine := state.NewMachine(stateStore)

	cleanup := func() {
		_ = db.Close()
		_ = os.Remove(path)
	}
	return db, stateStore, machine, cleanup
}

type fakePipeline struct {
	admitErr         error
	run              *state.Run
	execute          int64
	dryRun           *state.Run
	draft            *config.ProposalSnapshot
	replay           *state.Run
	replayConfigID   *int64
	backtest         *state.Run
	backtestProposed config.ProposalSnapshot
	replayRange      state.PublishedRange
	backtestRange    state.PublishedRange
	replayCalls      int
	backtestCalls    int
	done             chan struct{}
	proposalErr      error

	stopRes        *pipeline.StopResult
	stopErr        error
	discardRes     *pipeline.DiscardResult
	discardErr     error
	discardableID  int64
	discardCause   string
	discardableOK  bool
	discardableEr  error
	endPrecheckErr error
	endRes         *pipeline.EndResult
	endErr         error
	endable        map[int64]bool
	endableErr     error
	executing      map[int64]bool

	previewRes      *pipeline.StrandedPreview
	previewErr      error
	requeueRes      *pipeline.RequeueResult
	requeueErr      error
	requeueCalls    int
	requeueExpected *int
	// requeueEntered and requeueRelease, when set, hold RequeueStranded open:
	// it sends its context on requeueEntered, then waits for requeueRelease.
	requeueEntered chan context.Context
	requeueRelease chan struct{}
}

func newFakePipeline(run *state.Run) *fakePipeline {
	return &fakePipeline{run: run, done: make(chan struct{})}
}

// AdmitRunNow can only refuse: a *pipeline.RunNowAdmission is built solely by
// the real pipeline. Accepted presses are covered in e2e with the real one.
func (f *fakePipeline) AdmitRunNow(ctx context.Context) (*pipeline.RunNowAdmission, error) {
	if f.admitErr != nil {
		return nil, f.admitErr
	}
	return nil, errors.New("fake pipeline cannot admit a run")
}

func (f *fakePipeline) DryRun(ctx context.Context, draft *config.ProposalSnapshot) (*state.Run, error) {
	if f.proposalErr != nil {
		return nil, f.proposalErr
	}
	f.draft = draft
	if f.dryRun == nil {
		f.dryRun = f.run
	}
	return f.dryRun, nil
}

func (f *fakePipeline) ExecuteDryRun(ctx context.Context, runID int64) {
	f.execute = runID
	close(f.done)
}

func (f *fakePipeline) Replay(ctx context.Context, configVersionID *int64, rng state.PublishedRange) (*state.Run, error) {
	f.replayCalls++
	f.replayRange = rng
	f.replayConfigID = configVersionID
	if f.replay == nil {
		f.replay = f.run
	}
	return f.replay, nil
}

func (f *fakePipeline) ExecuteReplay(ctx context.Context, runID int64) {
	f.execute = runID
	close(f.done)
}

func (f *fakePipeline) Backtest(ctx context.Context, proposed *config.ProposalSnapshot, rng state.PublishedRange) (*state.Run, error) {
	f.backtestCalls++
	f.backtestRange = rng
	if f.proposalErr != nil {
		return nil, f.proposalErr
	}
	if proposed != nil {
		f.backtestProposed = *proposed
	}
	if f.backtest == nil {
		f.backtest = f.run
	}
	return f.backtest, nil
}

func (f *fakePipeline) ExecuteBacktest(ctx context.Context, runID int64) {
	f.execute = runID
	close(f.done)
}

func (f *fakePipeline) StopRun(ctx context.Context, runID int64) (*pipeline.StopResult, error) {
	return f.stopRes, f.stopErr
}

func (f *fakePipeline) DiscardRun(ctx context.Context, runID int64) (*pipeline.DiscardResult, error) {
	return f.discardRes, f.discardErr
}

func (f *fakePipeline) DiscardableRun(ctx context.Context) (int64, string, bool, error) {
	return f.discardableID, f.discardCause, f.discardableOK, f.discardableEr
}

func (f *fakePipeline) PrecheckEndLegacyRun(ctx context.Context, runID int64) error {
	return f.endPrecheckErr
}

func (f *fakePipeline) EndLegacyRun(ctx context.Context, runID int64) (*pipeline.EndResult, error) {
	return f.endRes, f.endErr
}

func (f *fakePipeline) EndableRuns(ctx context.Context) (map[int64]bool, error) {
	return f.endable, f.endableErr
}

func (f *fakePipeline) ExecutingRuns() map[int64]bool { return f.executing }

func (f *fakePipeline) PreviewStranded(ctx context.Context) (*pipeline.StrandedPreview, error) {
	return f.previewRes, f.previewErr
}

func (f *fakePipeline) RequeueStranded(ctx context.Context, expected *int) (*pipeline.RequeueResult, error) {
	f.requeueCalls++
	f.requeueExpected = expected
	if f.requeueEntered != nil {
		f.requeueEntered <- ctx
		<-f.requeueRelease
	}
	return f.requeueRes, f.requeueErr
}

type fakeOverviewProvider struct {
	overview *Overview
	err      error
}

func (f *fakeOverviewProvider) Overview(context.Context) (*Overview, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.overview, nil
}

func TestHandleListRuns(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusCompleted}
	_, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithRunStore(stateStore))

	req := httptest.NewRequest(http.MethodGet, "/api/runs", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"runs":`)
}

func TestHandleListRuns_Empty(t *testing.T) {
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithRunStore(stateStore))

	req := httptest.NewRequest(http.MethodGet, "/api/runs", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	assert.Contains(t, body, `"runs":[]`)
	assert.NotContains(t, body, `"runs":null`)
}

func TestHandleGetRun(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusCompleted}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithRunStore(stateStore))

	req := httptest.NewRequest(http.MethodGet, "/api/runs/"+strconv.FormatInt(runID, 10), nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"id":`)
}

func TestHandleGetRun_NotFound(t *testing.T) {
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithRunStore(stateStore))

	req := httptest.NewRequest(http.MethodGet, "/api/runs/999", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestHandleOverview(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	overview := &Overview{RunsToday: 3, ErrorCount: 1, DeferredCount: 2}
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithOverviewProvider(&fakeOverviewProvider{overview: overview}))

	req := httptest.NewRequest(http.MethodGet, "/api/overview", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	assert.Contains(t, body, `"runs_today":3`)
	assert.Contains(t, body, `"error_count":1`)
	assert.Contains(t, body, `"deferred_count":2`)
}

func TestHandleQueueEndpointsMounted(t *testing.T) {
	ctx := context.Background()
	db, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	queueStore, err := queue.NewStore(db)
	require.NoError(t, err)
	queueSvc := queue.NewService(queueStore, nil)

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusCompleted}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	video := &state.Video{VideoID: "v1", ChannelID: "c1", DiscoveredAt: time.Now().UTC(), DiscoveredInRunID: runID, ProcessingState: state.VideoStateCompleted, FinalOutcome: state.FinalOutcomeAccepted}
	videoID, err := stateStore.CreateVideo(ctx, video)
	require.NoError(t, err)

	_, err = queueStore.CreateErrorEntry(ctx, &queue.ErrorEntry{
		VideoID:   videoID,
		RunID:     runID,
		Category:  queue.ErrorCategoryRuntime,
		Message:   "test error",
		Status:    queue.ErrorStatusActive,
		CreatedAt: time.Now().UTC(),
	})
	require.NoError(t, err)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithQueueHandler(queueSvc))

	req := httptest.NewRequest(http.MethodGet, "/api/errors/?include=active", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"errors":`)
	assert.Contains(t, rec.Body.String(), `"diag:v1 phase=unknown operation=unknown code=unknown_error"`)
	assert.Contains(t, rec.Body.String(), `"error_message_unavailable":true`)
}

func TestHandleRunStream(t *testing.T) {
	_, _, _, cleanup := setupServerTest(t)
	defer cleanup()

	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, broadcast, WithServerLogger(logger))

	// Start a request that subscribes to run 42.
	req := httptest.NewRequest(http.MethodGet, "/api/runs/42/stream", nil)
	rec := httptest.NewRecorder()

	// Broadcast an event after giving the handler time to subscribe.
	go func() {
		time.Sleep(50 * time.Millisecond)
		broadcast.Broadcast(42, pipeline.Event{
			Type:      pipeline.EventRunStarted,
			RunID:     42,
			Timestamp: time.Now().UTC(),
			Payload:   []byte(`{}`),
		})
		broadcast.Broadcast(42, pipeline.Event{
			Type:      pipeline.EventRunCompleted,
			RunID:     42,
			Timestamp: time.Now().UTC(),
			Payload:   []byte(`{"run_id":42}`),
		})
	}()

	srv.Handler().ServeHTTP(rec, req)

	body := rec.Body.String()
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, body, "event: run.started")
	assert.Contains(t, body, "event: run.completed")
	assert.True(t, strings.HasPrefix(rec.Header().Get("Content-Type"), "text/event-stream"))
}

func TestHandleRunStreamInvalidID(t *testing.T) {
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, broadcast, WithServerLogger(logger))

	req := httptest.NewRequest(http.MethodGet, "/api/runs/abc/stream", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestHandleDryRun(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeDryRun, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	req := httptest.NewRequest(http.MethodPost, "/api/runs/dry-run", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	assert.Nil(t, fp.draft)
	select {
	case <-fp.done:
		assert.Equal(t, runID, fp.execute)
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for pipeline ExecuteDryRun")
	}
	assert.Contains(t, rec.Body.String(), `"run_type":"dry_run"`)
}

func TestHandleDryRun_WithDraftConfig(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeDryRun, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	body := `{"draft_configuration":{"duplicate_threshold":0.75,"duplicate_behavior":"skip","routes":[]}}`
	req := httptest.NewRequest(http.MethodPost, "/api/runs/dry-run", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	require.NotNil(t, fp.draft)
	assert.Equal(t, 0.75, fp.draft.DuplicateThreshold)
}

func TestHandleReplay(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeReplay, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	req := httptest.NewRequest(http.MethodPost, "/api/runs/replay", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	assert.Nil(t, fp.replayConfigID)
	select {
	case <-fp.done:
		assert.Equal(t, runID, fp.execute)
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for pipeline ExecuteReplay")
	}
	assert.Contains(t, rec.Body.String(), `"run_type":"replay"`)
}

func TestHandleReplay_WithConfigVersionID(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeReplay, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	body := `{"config_version_id":7}`
	req := httptest.NewRequest(http.MethodPost, "/api/runs/replay", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	require.NotNil(t, fp.replayConfigID)
	assert.Equal(t, int64(7), *fp.replayConfigID)
}

func TestHandleReplay_WithConfigVersionIDQueryParam(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeReplay, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	req := httptest.NewRequest(http.MethodPost, "/api/runs/replay?config_version_id=9", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	require.NotNil(t, fp.replayConfigID)
	assert.Equal(t, int64(9), *fp.replayConfigID)
}

func TestHandleReplay_InvalidConfigVersionIDQueryParam(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeReplay, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	req := httptest.NewRequest(http.MethodPost, "/api/runs/replay?config_version_id=abc", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestHandleBacktest(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeBacktest, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	body := `{"proposed_configuration":{"duplicate_threshold":0.8,"duplicate_behavior":"skip","routes":[]}}`
	req := httptest.NewRequest(http.MethodPost, "/api/backtest", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusAccepted, rec.Code)
	assert.Equal(t, 0.8, fp.backtestProposed.DuplicateThreshold)
	select {
	case <-fp.done:
		assert.Equal(t, runID, fp.execute)
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for pipeline ExecuteBacktest")
	}
	assert.Contains(t, rec.Body.String(), `"run_type":"backtest"`)
}

func TestHandleBacktest_InvalidThreshold(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeBacktest, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	run.ID = runID

	fp := newFakePipeline(run)
	broadcast := pipeline.NewBroadcaster()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(fp, broadcast, WithServerLogger(logger))

	body := `{"proposed_configuration":{"duplicate_threshold":1.5,"duplicate_behavior":"skip","routes":[]}}`
	req := httptest.NewRequest(http.MethodPost, "/api/backtest", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Equal(t, 0.0, fp.backtestProposed.DuplicateThreshold)
}

func setupConfigHandlerTest(t *testing.T) (*sql.DB, *config.Store, *config.Service, *config.Handler, func()) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "test.db")

	ctx := context.Background()
	db, err := store.Open(ctx, path)
	require.NoError(t, err)

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	_ = stateStore

	routerStore := router.NewStore(db)
	cfgStore := config.NewStore(db)
	versioner := config.NewService(routerStore, cfgStore)
	routerStore.WithOnChange(versioner.Snapshot)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	handler := config.NewHandler(versioner, logger)

	cleanup := func() {
		_ = db.Close()
		_ = os.Remove(path)
	}
	return db, cfgStore, versioner, handler, cleanup
}

func TestHandleListConfigVersions(t *testing.T) {
	ctx := context.Background()
	_, cfgStore, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	_, err := cfgStore.Create(ctx, config.Snapshot{DuplicateThreshold: 0.5}, "first")
	require.NoError(t, err)
	_, err = cfgStore.Create(ctx, config.Snapshot{DuplicateThreshold: 0.5}, "second")
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodGet, "/api/config/versions", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	assert.Contains(t, body, "first")
	assert.Contains(t, body, "second")
}

func TestHandleGetConfigVersion(t *testing.T) {
	ctx := context.Background()
	_, cfgStore, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	id, err := cfgStore.Create(ctx, config.Snapshot{DuplicateThreshold: 0.5}, "detail")
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodGet, "/api/config/versions/"+strconv.FormatInt(id, 10), nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), "detail")
}

func TestHandleGetConfigVersion_NotFound(t *testing.T) {
	_, _, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodGet, "/api/config/versions/999", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestHandleDiffConfigVersion(t *testing.T) {
	ctx := context.Background()
	_, cfgStore, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	_, err := cfgStore.Create(ctx, config.Snapshot{DuplicateThreshold: 0.5, DuplicateBehavior: "skip"}, "first")
	require.NoError(t, err)
	id2, err := cfgStore.Create(ctx, config.Snapshot{DuplicateThreshold: 0.9, DuplicateBehavior: "skip"}, "second")
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodGet, "/api/config/versions/"+strconv.FormatInt(id2, 10)+"/diff", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), "duplicate_threshold")
}

func TestHandleRestoreConfigVersion(t *testing.T) {
	ctx := context.Background()
	_, cfgStore, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	id, err := cfgStore.Create(ctx, config.Snapshot{DuplicateThreshold: 0.5}, "original")
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodPost, "/api/config/versions/"+strconv.FormatInt(id, 10)+"/restore", strings.NewReader(`{"description":"restored"}`))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusCreated, rec.Code)
	assert.Contains(t, rec.Body.String(), "restored")
}

func TestHandleGetDuplicateThreshold(t *testing.T) {
	_, _, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodGet, "/api/settings/duplicate-threshold", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), "0.5")
}

func setupRouteHandlerTest(t *testing.T) (*sql.DB, *router.Store, *config.Service, func()) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "test.db")

	ctx := context.Background()
	db, err := store.Open(ctx, path)
	require.NoError(t, err)

	routerStore := router.NewStore(db)
	cfgStore := config.NewStore(db)
	versioner := config.NewService(routerStore, cfgStore)
	routerStore.WithOnChange(versioner.Snapshot)

	cleanup := func() {
		_ = db.Close()
		_ = os.Remove(path)
	}
	return db, routerStore, versioner, cleanup
}

func TestHandleListRoutes(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	_, err := routerStore.CreateRoute(ctx, &router.Route{
		Name: "Music", EvaluationOrder: 1, IsEnabled: true,
		ConditionComposition: "AND",
		Conditions:           []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldTitle, Operator: router.ConditionOperatorContains, Value: "jazz"}},
		Actions:              []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: "PL1"}},
		Exclusions:           []router.RouteExclusion{},
	})
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"name":"Music"`)
}

func TestHandleListRoutes_Empty(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	assert.Contains(t, body, `"routes":[]`)
	assert.NotContains(t, body, `"routes":null`)
}

func TestHandleListRoutes_MatchCount(t *testing.T) {
	ctx := context.Background()
	db, routerStore, versioner, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	machine := state.NewMachine(stateStore)

	_, err = routerStore.CreateRoute(ctx, &router.Route{
		Name: "Music", EvaluationOrder: 1, IsEnabled: true,
		ConditionComposition: "AND",
		Conditions:           []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldTitle, Operator: router.ConditionOperatorContains, Value: "music"}},
		Actions:              []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: "PL1"}},
	})
	require.NoError(t, err)

	_, err = routerStore.CreateRoute(ctx, &router.Route{
		Name: "Ambient", EvaluationOrder: 2, IsEnabled: true,
		ConditionComposition: "AND",
		Conditions:           []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldTitle, Operator: router.ConditionOperatorContains, Value: "ambient"}},
		Actions:              []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: "PL2"}},
	})
	require.NoError(t, err)

	versionID, err := versioner.ActiveVersionID(ctx)
	require.NoError(t, err)
	require.NotNil(t, versionID)
	run := &state.Run{RunType: state.RunTypeManual, Status: state.RunStatusRunning, ConfigVersionID: versionID}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	video, err := machine.DiscoverVideo(ctx, runID, "v1", "ch1")
	require.NoError(t, err)

	engine := router.NewEngine(routerStore)
	pipeline.NewPipeline(db, machine, stateStore, nil, nil, engine, nil, nil, nil, nil, nil,
		pipeline.WithConfigStore(config.NewStore(db)), pipeline.WithVersioner(versioner))
	_, err = engine.Evaluate(ctx, runID, video.ID, router.VideoContext{VideoID: "v1", ChannelID: "ch1", Title: "music video"}, machine)
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	var listed struct {
		Routes []routeAPI `json:"routes"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &listed))
	require.Len(t, listed.Routes, 2)
	assert.Equal(t, "Music", listed.Routes[0].Name)
	assert.Regexp(t, canonicalUUIDPattern, listed.Routes[0].ID)
	require.NotNil(t, listed.Routes[0].MatchCount)
	assert.Equal(t, int64(1), *listed.Routes[0].MatchCount)
	assert.Equal(t, "Ambient", listed.Routes[1].Name)
	require.NotNil(t, listed.Routes[1].MatchCount)
	assert.Equal(t, int64(0), *listed.Routes[1].MatchCount,
		"a route with no matched production evidence carries an explicit zero")
}

// failingCountStore lets the route-list handler observe an aggregation
// failure without touching the route rows themselves.
type failingCountStore struct {
	*router.Store
}

func (failingCountStore) ListRouteMatchCounts(context.Context) (map[int64]int64, error) {
	return nil, errors.New("aggregate unavailable")
}

// ADR-006 / ARS-001: a failed count aggregation fails the whole list request
// and never surfaces as a zero count or a partial route list.
func TestHandleListRoutes_MatchCountFailureFailsList(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	_, err := routerStore.CreateRoute(ctx, &router.Route{
		Name: "Music", EvaluationOrder: 1, IsEnabled: true,
		ConditionComposition: "AND",
		Conditions:           []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldTitle, Operator: router.ConditionOperatorContains, Value: "music"}},
		Actions:              []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: "PL1"}},
	})
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(failingCountStore{routerStore}))
	req := httptest.NewRequest(http.MethodGet, "/api/routes", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusInternalServerError, rec.Code)
	body := rec.Body.String()
	assert.Contains(t, body, `"error":"failed to list routes"`)
	assert.NotContains(t, body, `"routes"`)
	assert.NotContains(t, body, "match_count")
}

func TestHandleGetRoute(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	route := createRouteFixture(t, ctx, routerStore, "Music", 1)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes/"+route.PublicID, nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"name":"Music"`)
	assert.Contains(t, rec.Body.String(), fmt.Sprintf(`"id":%q`, route.PublicID))
}

// ARS-004: a malformed path ID (including the former integer alias) is 400;
// a valid but unknown UUID preserves the route 404.
func TestHandleGetRoute_NotFound(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))

	req := httptest.NewRequest(http.MethodGet, "/api/routes/999", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code)

	req = httptest.NewRequest(http.MethodGet, "/api/routes/3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce", nil)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestHandleGetRoute_EmptyChildren(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	route := createRouteFixture(t, ctx, routerStore, "Music", 1)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes/"+route.PublicID, nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	assert.Contains(t, body, `"exclusions":[]`)
	assert.NotContains(t, body, `"exclusions":null`)
}

func TestHandleCreateRoute(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	body := `{"name":"Music","evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"title","operator":"contains","value":"jazz"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}],"exclusions":[]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPost, "/api/routes", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusCreated, rec.Code)
	assert.Contains(t, rec.Body.String(), `"name":"Music"`)
	assert.Regexp(t, canonicalUUIDPattern, decodeRouteAPI(t, rec).ID,
		"POST assigns a server-generated UUID as the route id")
}

func TestHandleCreateRoute_Validation(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	tests := []struct {
		name string
		body string
	}{
		{
			name: "missing name",
			body: `{"evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"title","operator":"contains","value":"jazz"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}]}`,
		},
		{
			name: "empty conditions",
			body: `{"name":"Music","evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}]}`,
		},
		{
			name: "empty actions",
			body: `{"name":"Music","evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"title","operator":"contains","value":"jazz"}],"actions":[]}`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
			req := httptest.NewRequest(http.MethodPost, "/api/routes", strings.NewReader(tt.body))
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			assert.Equal(t, http.StatusBadRequest, rec.Code)
		})
	}
}

func TestHandleUpdateRoute(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	route := createRouteFixture(t, ctx, routerStore, "Music", 1)

	body := `{"name":"Updated","evaluation_order":2,"is_enabled":false,"condition_composition":"OR","conditions":[{"condition_index":0,"field":"title","operator":"contains","value":"jazz"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}],"exclusions":[]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPut, "/api/routes/"+route.PublicID, strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"name":"Updated"`)
	assert.Equal(t, route.PublicID, decodeRouteAPI(t, rec).ID,
		"PUT preserves the route UUID")
}

func TestHandleUpdateRoute_NotFound(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	body := `{"name":"Updated","evaluation_order":2,"is_enabled":false,"condition_composition":"OR","conditions":[{"condition_index":0,"field":"title","operator":"contains","value":"jazz"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}],"exclusions":[]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPut, "/api/routes/3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestHandleDeleteRoute(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	route := createRouteFixture(t, ctx, routerStore, "Music", 1)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodDelete, "/api/routes/"+route.PublicID, nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNoContent, rec.Code)

	// Soft deletion keeps the identity mapping and the historical name row,
	// but the route stops being served (ADR-003 / ARS-004).
	_, err := routerStore.ResolveRouteID(ctx, route.PublicID)
	assert.NoError(t, err, "the deleted route keeps its UUID mapping")
	getReq := httptest.NewRequest(http.MethodGet, "/api/routes/"+route.PublicID, nil)
	getRec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(getRec, getReq)
	assert.Equal(t, http.StatusNotFound, getRec.Code)
}

func TestHandleDeleteRoute_NotFound(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))

	req := httptest.NewRequest(http.MethodDelete, "/api/routes/999", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	assert.Equal(t, http.StatusBadRequest, rec.Code)

	req = httptest.NewRequest(http.MethodDelete, "/api/routes/3a554e96-47ba-4f3d-a7bb-a61e3f50c1ce", nil)
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestHandleReorderRoutes(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	a := createRouteFixture(t, ctx, routerStore, "A", 1)
	b := createRouteFixture(t, ctx, routerStore, "B", 2)

	body := fmt.Sprintf(`{"route_ids":[%q,%q]}`, b.PublicID, a.PublicID)
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPut, "/api/routes/reorder", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNoContent, rec.Code)

	routes, err := routerStore.ListRoutes(ctx)
	require.NoError(t, err)
	require.Len(t, routes, 2)
	assert.Equal(t, b.PublicID, routes[0].PublicID)
	assert.Equal(t, a.PublicID, routes[1].PublicID)
}

func TestHandleCreateRoute_InvalidOperator(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	body := `{"name":"Music","evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"title","operator":"gt","value":"100"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPost, "/api/routes", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "operator \\\"gt\\\" is not valid for field \\\"title\\\"")
}

func TestHandleCreateRoute_InvalidBetween(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	body := `{"name":"Music","evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"duration_seconds","operator":"between","value":"100"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPost, "/api/routes", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "between value must be")
}

func TestHandleCreateRoute_InvalidEvaluationOrder(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	body := `{"name":"Music","evaluation_order":0,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"title","operator":"contains","value":"jazz"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPost, "/api/routes", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "evaluation_order must be at least 1")
}

func TestHandleCreateRoute_NonNumericNumericValue(t *testing.T) {
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	body := `{"name":"Music","evaluation_order":1,"is_enabled":true,"condition_composition":"AND","conditions":[{"condition_index":0,"field":"duration_seconds","operator":"greater_than","value":"abc"}],"actions":[{"action_index":0,"action_type":"add_to_playlist","target_playlist_id":"PL1"}]}`
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodPost, "/api/routes", strings.NewReader(body))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "value must be a number")
}

func TestHandleGetRouteStats_Removed(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	route := createRouteFixture(t, ctx, routerStore, "Music", 1)

	// ADR-006 / ARS-001: the per-route stats endpoint is not part of the
	// supported API surface. GET /api/routes/{id} matches a single path
	// segment, so the old stats path must now 404.
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes/"+route.PublicID+"/stats", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNotFound, rec.Code)
	assert.NotContains(t, rec.Body.String(), "match_count")
}

type fakePlaylistList struct {
	saved      playlists.List
	savedErr   error
	refreshErr error
}

func (f *fakePlaylistList) Saved(context.Context) (playlists.List, error) { return f.saved, f.savedErr }
func (f *fakePlaylistList) Refresh(context.Context) (playlists.List, error) {
	return f.saved, f.refreshErr
}

// TestPlaylistHandlers_StatusBodiesAndLogLevels pins the ARS-001 mapping of
// saved-list results and refresh failure classes to status, body and log level.
func TestPlaylistHandlers_StatusBodiesAndLogLevels(t *testing.T) {
	at := time.Date(2026, 12, 10, 8, 40, 0, 0, time.UTC)
	loaded := playlists.List{Status: playlists.StatusLoaded, FetchedAt: &at, Playlists: []playlists.Playlist{{PlaylistID: "PLx", PlaylistName: "My List"}}}
	cases := []struct {
		name      string
		method    string
		list      fakePlaylistList
		wantCode  int
		wantBody  string
		wantLevel string // "" means no log line at all
	}{
		{"get loaded", http.MethodGet, fakePlaylistList{saved: loaded}, 200,
			`{"status":"loaded","fetched_at":"2026-12-10T08:40:00Z","playlists":[{"playlist_id":"PLx","playlist_name":"My List"}]}`, ""},
		{"get not loaded", http.MethodGet, fakePlaylistList{saved: playlists.List{Status: playlists.StatusNotLoaded}}, 200,
			`{"status":"not_loaded","fetched_at":null,"playlists":[]}`, ""},
		{"get read failure", http.MethodGet, fakePlaylistList{savedErr: playlists.ErrLocal}, 500,
			`{"error":"failed to read playlists"}`, "ERROR"},
		{"refresh ok", http.MethodPost, fakePlaylistList{saved: loaded}, 200,
			`{"status":"loaded","fetched_at":"2026-12-10T08:40:00Z","playlists":[{"playlist_id":"PLx","playlist_name":"My List"}]}`, ""},
		{"refresh not connected", http.MethodPost, fakePlaylistList{refreshErr: playlists.ErrNotConnected}, 409, `{"error":"not_connected"}`, ""},
		{"refresh quota", http.MethodPost, fakePlaylistList{refreshErr: playlists.ErrQuotaExhausted}, 429, `{"error":"quota_exhausted"}`, "INFO"},
		{"refresh upstream", http.MethodPost, fakePlaylistList{refreshErr: playlists.ErrUpstream}, 502, `{"error":"failed to refresh playlists"}`, "WARN"},
		{"refresh local", http.MethodPost, fakePlaylistList{refreshErr: playlists.ErrLocal}, 500, `{"error":"failed to save playlists"}`, "ERROR"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var logs bytes.Buffer
			list := tc.list
			srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(),
				WithServerLogger(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug}))),
				WithPlaylistList(&list))
			path := "/api/playlists"
			if tc.method == http.MethodPost {
				path = "/api/playlists/refresh"
			}
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, httptest.NewRequest(tc.method, path, nil))
			assert.Equal(t, tc.wantCode, rec.Code)
			assert.JSONEq(t, tc.wantBody, rec.Body.String())
			lines := strings.Split(strings.TrimSpace(logs.String()), "\n")
			if tc.wantLevel == "" {
				assert.Empty(t, strings.TrimSpace(logs.String()))
			} else {
				assert.Len(t, lines, 1)
				assert.Contains(t, lines[0], "level="+tc.wantLevel)
			}
		})
	}
}

func TestPlaylistHandlers_UnconfiguredServerIsNotConnected(t *testing.T) {
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster())
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/playlists", nil))
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.JSONEq(t, `{"status":"not_connected","fetched_at":null,"playlists":[]}`, rec.Body.String())
}

func TestAnalyticsRoutesReachable(t *testing.T) {
	ctx := context.Background()
	db, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	statsStore := stats.NewStore(db)
	cfgStore := config.NewStore(db)
	statsSvc := stats.NewService(statsStore, cfgStore, nil)
	analyticsHandler := stats.NewHandler(statsSvc, slog.New(slog.NewTextHandler(io.Discard, nil)))

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusCompleted}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithAnalyticsHandler(analyticsHandler))

	cases := []struct {
		method string
		path   string
		body   string
		want   int
	}{
		{"GET", "/api/settings/retention-playlists", "", http.StatusOK},
		{"POST", "/api/settings/retention-playlists", `{"playlist_id":"PLx","playlist_name":"x"}`, http.StatusCreated},
		{"GET", "/api/runs/" + strconv.FormatInt(runID, 10) + "/stats", "", http.StatusOK},
		{"GET", "/api/runs/" + strconv.FormatInt(runID, 10) + "/route-stats", "", http.StatusOK},
		{"GET", "/api/analytics/channels", "", http.StatusOK},
		// Channel advisories are retired (BR-044 AC6, ARS-022 §5.5, F11).
		{"GET", "/api/analytics/advisories", "", http.StatusNotFound},
		{"POST", "/api/analytics/advisories/1/dismiss", "", http.StatusNotFound},
		{"POST", "/api/analytics/advisories/1/ignore", "", http.StatusNotFound},
		{"POST", "/api/analytics/advisories/1/act", `{"action_taken":"x"}`, http.StatusNotFound},
		{"GET", "/api/analytics/channels/UC1/advisories", "", http.StatusNotFound},
		{"GET", "/api/analytics/channels/UC1/retention-signals", "", http.StatusNotFound},
	}

	for _, tc := range cases {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			var body io.Reader
			if tc.body != "" {
				body = strings.NewReader(tc.body)
			}
			req := httptest.NewRequest(tc.method, tc.path, body)
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)
			assert.Equal(t, tc.want, rec.Code, "body: %s", rec.Body.String())
		})
	}
}

func TestHandleSetDuplicateThreshold(t *testing.T) {
	ctx := context.Background()
	_, _, versioner, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))
	req := httptest.NewRequest(http.MethodPut, "/api/settings/duplicate-threshold", strings.NewReader(`{"threshold":0.75}`))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusNoContent, rec.Code)

	v, err := versioner.DuplicateThreshold(ctx)
	require.NoError(t, err)
	assert.Equal(t, 0.75, v)
}

func TestHandleSettingsRoot(t *testing.T) {
	ctx := context.Background()
	db, _, _, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	schedulerStore, err := scheduler.NewStore(db)
	require.NoError(t, err)
	require.NoError(t, schedulerStore.SetSchedule(ctx, &scheduler.Schedule{Expression: "0 6 * * *", Enabled: true}))

	ledger := quota.New(db, quota.WithDefaultLimit(1234))

	handler.
		WithScheduleProvider(schedulerStore).
		WithQuotaProvider(ledger).
		WithAuthStatusProvider(auth.NewDisabledService())

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))

	for _, path := range []string{"/api/settings", "/api/settings/"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			assert.Equal(t, http.StatusOK, rec.Code)
			assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
			body := rec.Body.String()
			assert.Contains(t, body, `"schedule":"0 6 * * *"`)
			assert.Contains(t, body, `"quota_limit":1234`)
			assert.Contains(t, body, `"duplicate_threshold":0.5`)
			assert.Contains(t, body, `"duplicate_behavior":"continue"`)
			assert.Contains(t, body, `"account_connected":false`)
		})
	}
}

func TestHandleAnalyticsRoot(t *testing.T) {
	db, _, _, cleanup := setupServerTest(t)
	defer cleanup()

	statsStore := stats.NewStore(db)
	cfgStore := config.NewStore(db)
	ledger := quota.New(db)
	statsSvc := stats.NewService(statsStore, cfgStore, ledger)
	analyticsHandler := stats.NewHandler(statsSvc, slog.New(slog.NewTextHandler(io.Discard, nil)))

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithAnalyticsHandler(analyticsHandler))

	for _, path := range []string{"/api/analytics", "/api/analytics/"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			assert.Equal(t, http.StatusOK, rec.Code)
			body := rec.Body.String()
			assert.Contains(t, body, `"channels":`)
			assert.Contains(t, body, `"quota":`)
		})
	}
}

func TestHandleUpdateSettingsRoot(t *testing.T) {
	ctx := context.Background()
	db, _, versioner, handler, cleanup := setupConfigHandlerTest(t)
	defer cleanup()

	schedulerStore, err := scheduler.NewStore(db)
	require.NoError(t, err)
	ledger := quota.New(db, quota.WithDefaultLimit(1234))

	handler.
		WithScheduleProvider(schedulerStore).
		WithQuotaProvider(ledger).
		WithAuthStatusProvider(auth.NewDisabledService())

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithConfigHandler(handler))

	body := `{"schedule":"0 7 * * *","quota_limit":2000,"duplicate_threshold":0.75,"duplicate_behavior":"flag"}`
	for _, path := range []string{"/api/settings", "/api/settings/"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPut, path, strings.NewReader(body))
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			assert.Equal(t, http.StatusOK, rec.Code)
			resp := rec.Body.String()
			assert.Contains(t, resp, `"schedule":"0 7 * * *"`)
			assert.Contains(t, resp, `"quota_limit":2000`)
			assert.Contains(t, resp, `"duplicate_threshold":0.75`)
			assert.Contains(t, resp, `"duplicate_behavior":"continue"`)
		})
	}

	limit, err := ledger.DailyLimit(ctx)
	require.NoError(t, err)
	assert.Equal(t, 2000, limit)

	threshold, err := versioner.DuplicateThreshold(ctx)
	require.NoError(t, err)
	assert.Equal(t, 0.75, threshold)
}

func TestHandleRoutesTrailingSlash(t *testing.T) {
	ctx := context.Background()
	_, routerStore, _, cleanup := setupRouteHandlerTest(t)
	defer cleanup()

	_, err := routerStore.CreateRoute(ctx, &router.Route{
		Name: "Jazz", EvaluationOrder: 1, IsEnabled: true,
		ConditionComposition: "AND",
		Conditions:           []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldTitle, Operator: router.ConditionOperatorContains, Value: "jazz"}},
		Actions:              []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: "PL1"}},
		Exclusions:           []router.RouteExclusion{},
	})
	require.NoError(t, err)

	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithRouteStore(routerStore))
	req := httptest.NewRequest(http.MethodGet, "/api/routes/", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"name":"Jazz"`)
}

func TestHandleQueueErrorsNewPath(t *testing.T) {
	ctx := context.Background()
	db, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()

	queueStore, err := queue.NewStore(db)
	require.NoError(t, err)
	queueSvc := queue.NewService(queueStore, nil)

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusCompleted}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	video := &state.Video{VideoID: "v1", ChannelID: "c1", DiscoveredAt: time.Now().UTC(), DiscoveredInRunID: runID, ProcessingState: state.VideoStateCompleted, FinalOutcome: state.FinalOutcomeAccepted}
	videoID, err := stateStore.CreateVideo(ctx, video)
	require.NoError(t, err)

	_, err = queueStore.CreateErrorEntry(ctx, &queue.ErrorEntry{
		VideoID:   videoID,
		RunID:     runID,
		Category:  queue.ErrorCategoryRuntime,
		Message:   "test error",
		Status:    queue.ErrorStatusActive,
		CreatedAt: time.Now().UTC(),
	})
	require.NoError(t, err)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithQueueHandler(queueSvc))

	for _, path := range []string{"/api/queue/errors", "/api/queue/errors/"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path+"?include=active", nil)
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			assert.Equal(t, http.StatusOK, rec.Code)
			assert.Contains(t, rec.Body.String(), `"errors":`)
			assert.Contains(t, rec.Body.String(), `"diag:v1 phase=unknown operation=unknown code=unknown_error"`)
			assert.Contains(t, rec.Body.String(), `"error_message_unavailable":true`)
		})
	}
}

func TestProposalValidationErrorIsBadRequest(t *testing.T) {
	const secret = "SECRET-RAW-INPUT"
	for _, tc := range []struct{ name, path, body string }{
		{"dry-run", "/api/runs/dry-run", `{"draft_configuration":{"duplicate_threshold":0.5,"routes":[]}}`},
		{"backtest", "/api/backtest", `{"proposed_configuration":{"duplicate_threshold":0.5,"routes":[]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var logs bytes.Buffer
			fp := &fakePipeline{proposalErr: fmt.Errorf("%w: route 0: missing required route field %s", pipeline.ErrInvalidProposal, secret)}
			srv := NewServer(fp, pipeline.NewBroadcaster(), WithServerLogger(slog.New(slog.NewTextHandler(&logs, nil))))
			req := httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader(tc.body))
			rec := httptest.NewRecorder()
			srv.Handler().ServeHTTP(rec, req)

			assert.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
			assert.JSONEq(t, `{"error":"invalid proposal configuration"}`, rec.Body.String())
			assert.Contains(t, logs.String(), "invalid_proposal")
			assert.NotContains(t, logs.String(), secret)
			assert.NotContains(t, logs.String(), "unknown_error")
			assert.NotContains(t, rec.Body.String(), secret)
		})
	}
}
