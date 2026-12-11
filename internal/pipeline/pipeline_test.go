package pipeline

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/oauth2"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/discovery"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/bateau84/YuHaul/internal/youtube"
)

func setupPipelineTest(t *testing.T) (*sql.DB, *state.Store, *state.Machine, *Broadcaster, func()) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "test.db")

	ctx := context.Background()
	db, err := store.Open(ctx, path)
	require.NoError(t, err)

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	machine := state.NewMachine(stateStore)
	broadcast := NewBroadcaster()

	cleanup := func() {
		_ = db.Close()
		_ = os.Remove(path)
	}
	return db, stateStore, machine, broadcast, cleanup
}

// Capture before creating a native recovery fixture, never promote a resumed run.
func captureNativeTestRun(t *testing.T, ctx context.Context, db *sql.DB, run *state.Run) {
	t.Helper()
	id, err := config.NewService(router.NewStore(db), config.NewStore(db)).ActiveVersionID(ctx)
	require.NoError(t, err)
	run.ConfigVersionID = id
	run.ActionAuthorityVersion = 1
}

func TestPipeline_StartRun(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	p := &Pipeline{
		db:          db,
		configStore: config.NewStore(db),
		versioner:   config.NewService(router.NewStore(db), config.NewStore(db)),
		stateStore:  stateStore,
		machine:     machine,
		broadcast:   broadcast,
		logger:      slog.New(slog.NewTextHandler(io.Discard, nil)),
	}

	// In a fresh database the first run is ID 1, so subscribe before creating it.
	sub := broadcast.Subscribe(1)
	defer broadcast.Unsubscribe(1, sub)

	run, err := p.StartRun(ctx, state.RunTypeManual)
	require.NoError(t, err)
	assert.Equal(t, int64(1), run.ID)
	assert.Equal(t, state.RunStatusRunning, run.Status)
	var safetyVersion int
	require.NoError(t, db.QueryRowContext(ctx, `SELECT mutation_safety_version FROM run WHERE id=?`, run.ID).Scan(&safetyVersion))
	require.Equal(t, 1, safetyVersion)
	scheduled, err := p.StartRun(ctx, state.RunTypeScheduled)
	require.NoError(t, err)
	require.NoError(t, db.QueryRowContext(ctx, `SELECT mutation_safety_version FROM run WHERE id=?`, scheduled.ID).Scan(&safetyVersion))
	require.Equal(t, 1, safetyVersion)

	select {
	case ev := <-sub:
		assert.Equal(t, EventRunStarted, ev.Type)
		assert.Equal(t, run.ID, ev.RunID)
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for start event")
	}
}

func TestPipeline_StartRun_UnsupportedType(t *testing.T) {
	ctx := context.Background()
	_, stateStore, machine, _, cleanup := setupPipelineTest(t)
	defer cleanup()

	p := &Pipeline{
		stateStore: stateStore,
		machine:    machine,
		logger:     slog.New(slog.NewTextHandler(io.Discard, nil)),
	}

	_, err := p.StartRun(ctx, state.RunTypeDryRun)
	require.Error(t, err)
}

func TestPipeline_StartRun_LinksConfigVersion(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	routerStore := router.NewStore(db)
	cfgStore := config.NewStore(db)
	versioner := config.NewService(routerStore, cfgStore)

	_, err := routerStore.CreateRoute(ctx, &router.Route{
		Name:                 "Linked",
		EvaluationOrder:      1,
		IsEnabled:            true,
		ConditionComposition: "AND",
	})
	require.NoError(t, err)

	p := &Pipeline{
		stateStore:  stateStore,
		machine:     machine,
		broadcast:   broadcast,
		versioner:   versioner,
		configStore: cfgStore,
		db:          db,
		logger:      slog.New(slog.NewTextHandler(io.Discard, nil)),
	}

	run, err := p.StartRun(ctx, state.RunTypeManual)
	require.NoError(t, err)
	require.NotNil(t, run.ConfigVersionID)

	loaded, err := stateStore.GetRun(ctx, run.ID)
	require.NoError(t, err)
	require.NotNil(t, loaded.ConfigVersionID)
	assert.Equal(t, *run.ConfigVersionID, *loaded.ConfigVersionID)

	cv, err := cfgStore.Get(ctx, *loaded.ConfigVersionID)
	require.NoError(t, err)
	require.Len(t, cv.Snapshot.Routes, 1)
	assert.Equal(t, "Linked", cv.Snapshot.Routes[0].Name)
}

func TestPipeline_ResumeFromActionExecutionSkipsEarlierPhases(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	// Set up a route with an action.
	routerStore := router.NewStore(db)
	routeID, err := routerStore.CreateRoute(ctx, &router.Route{
		Name:                 "ResumeRoute",
		EvaluationOrder:      1,
		IsEnabled:            true,
		ConditionComposition: "AND",
	})
	require.NoError(t, err)
	_, err = db.ExecContext(ctx,
		`INSERT INTO route_action (route_id, action_type, target_playlist_id, action_index)
		 VALUES (?, 'playlist_insert', 'PLresume', 0);`, routeID)
	require.NoError(t, err)

	// Create an interrupted run with a video and a matched route decision.
	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeScheduled, Status: state.RunStatusInterrupted}
	captureNativeTestRun(t, ctx, db, run)
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	_, err = db.ExecContext(ctx,
		`UPDATE run SET current_phase = ? WHERE id = ?;`, string(PhaseActionExecution), runID)
	require.NoError(t, err)

	video, err := machine.DiscoverVideo(ctx, runID, "resume_vid", "resume_ch")
	require.NoError(t, err)
	_, err = machine.RecordRouteDecision(ctx, &state.RouteDecision{
		VideoID:         video.ID,
		RunID:           runID,
		RouteID:         routeID,
		EvaluationOrder: 1,
		Decision:        state.RouteDecisionMatched,
	})
	require.NoError(t, err)
	// Simulate that routing completed in the interrupted run.
	_, err = machine.TransitionVideoState(ctx, video.ID,
		state.VideoStateNotYetEvaluated, state.VideoStateEvaluating)
	require.NoError(t, err)
	_, err = machine.TransitionVideoState(ctx, video.ID,
		state.VideoStateEvaluating, state.VideoStateEvaluated)
	require.NoError(t, err)

	inserter := &recordingInserter{}
	ledger := quota.New(db)
	exec := newTestExecutor(t, db, ledger, inserter)

	queueStore, err := queue.NewStore(db)
	require.NoError(t, err)

	p := NewPipeline(db, machine, stateStore, nil, nil, nil, exec, ledger, nil, nil, broadcast,
		WithConfigStore(config.NewStore(db)),
		WithQueueStore(queueStore),
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)

	p.Execute(ctx, runID)

	loaded, err := stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, state.RunStatusCompleted, loaded.Status)
	require.NotNil(t, loaded.VideosSelected,
		"the run-owned input set captured before interruption must survive the resume")
	assert.Equal(t, 1, *loaded.VideosSelected)

	actions, err := stateStore.GetExecutedActionsForVideo(ctx, video.ID)
	require.NoError(t, err)
	require.Len(t, actions, 1)
	assert.Equal(t, state.ActionOutcomeSucceeded, actions[0].Outcome)

	assert.Len(t, inserter.calls, 1)
	assert.Equal(t, "PLresume", inserter.calls[0].PlaylistID)
}

func TestPipeline_DeferredItemsCannotReplayEarlierRunDecisions(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	// Set up a route with an action.
	routerStore := router.NewStore(db)
	routeID, err := routerStore.CreateRoute(ctx, &router.Route{
		Name:                 "DeferRoute",
		EvaluationOrder:      1,
		IsEnabled:            true,
		ConditionComposition: "AND",
	})
	require.NoError(t, err)
	_, err = db.ExecContext(ctx,
		`INSERT INTO route_action (route_id, action_type, target_playlist_id, action_index)
		 VALUES (?, 'playlist_insert', 'PLdefer', 0);`, routeID)
	require.NoError(t, err)

	// Create run1 with a matched video and a deferred item.
	run1 := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeScheduled, Status: state.RunStatusRunning}
	run1ID, err := stateStore.CreateRun(ctx, run1)
	require.NoError(t, err)

	video, err := machine.DiscoverVideo(ctx, run1ID, "defer_vid", "defer_ch")
	require.NoError(t, err)
	_, err = machine.RecordRouteDecision(ctx, &state.RouteDecision{
		VideoID:         video.ID,
		RunID:           run1ID,
		RouteID:         routeID,
		EvaluationOrder: 1,
		Decision:        state.RouteDecisionMatched,
	})
	require.NoError(t, err)
	// Simulate that routing completed and the video is awaiting action execution.
	_, err = machine.TransitionVideoState(ctx, video.ID,
		state.VideoStateNotYetEvaluated, state.VideoStateEvaluating)
	require.NoError(t, err)
	_, err = machine.TransitionVideoState(ctx, video.ID,
		state.VideoStateEvaluating, state.VideoStateEvaluated)
	require.NoError(t, err)

	queueStore, err := queue.NewStore(db)
	require.NoError(t, err)
	_, err = queueStore.CreateDeferredItem(ctx, &queue.DeferredItem{
		VideoID:   video.ID,
		RunID:     run1ID,
		Reason:    queue.DeferredReasonQuotaExhausted,
		Status:    queue.DeferredStatusPending,
		CreatedAt: time.Now().UTC(),
	})
	require.NoError(t, err)
	_, err = db.ExecContext(ctx, `UPDATE run SET status=? WHERE id=?`, string(state.RunStatusCompleted), run1ID)
	require.NoError(t, err)

	// Create run2 (scheduled) that will process the deferred item.
	run2 := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeScheduled, Status: state.RunStatusRunning}
	captureNativeTestRun(t, ctx, db, run2)
	run2ID, err := stateStore.CreateRun(ctx, run2)
	require.NoError(t, err)

	inserter := &recordingInserter{}
	ledger := quota.New(db)
	exec := newTestExecutor(t, db, ledger, inserter)

	// Provide a discovery engine that returns empty results so the run can
	// reach completion after deferred items are processed.
	disc := newNoOpDiscoveryEngine(t, machine, ledger, db)

	p := NewPipeline(db, machine, stateStore, disc, nil, nil, exec, ledger, nil, nil, broadcast,
		WithQueueStore(queueStore),
		WithConfigStore(config.NewStore(db)),
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)

	p.Execute(ctx, run2ID)

	loaded, err := stateStore.GetRun(ctx, run2ID)
	require.NoError(t, err)
	assert.Equal(t, state.RunStatusCompleted, loaded.Status)
	require.NotNil(t, loaded.VideosSelected,
		"a run whose selector completed with no run-owned inputs stores zero, not unknown")
	assert.Equal(t, 0, *loaded.VideosSelected)

	// No receiving-run evaluation exists. Retain pending work rather than
	// replaying the earlier run's match or acknowledging an empty match set.
	items, err := queueStore.ListDeferredItems(ctx, "")
	require.NoError(t, err)
	require.Len(t, items, 1)
	assert.Equal(t, queue.DeferredStatusPending, items[0].Status)

	actions, err := stateStore.GetExecutedActionsForVideo(ctx, video.ID)
	require.NoError(t, err)
	require.Empty(t, actions)
	assert.Empty(t, inserter.calls)
}

func TestPipeline_FailRunSetsFailedStatus(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning}
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	p := NewPipeline(db, machine, stateStore, nil, nil, nil, nil, nil, nil, nil, broadcast,
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)

	p.failRun(ctx, runID, "discovery phase failed", fmt.Errorf("no active token"))

	loaded, err := stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, state.RunStatusFailed, loaded.Status)
	require.NotNil(t, loaded.InterruptReason)
	assert.Equal(t, "diag:v1 phase=discovery operation=discover code=unknown_error", *loaded.InterruptReason)
}

// Discovery ADR-020 D5/AC8: the typed error from discovery ends the run failed
// with the registered no_source_scanned diagnostic, and the public run
// projection still admits it.
func TestPipeline_NoSourceScannedFailsRunWithRegisteredCode(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	runID, err := stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)
	p := NewPipeline(db, machine, stateStore, nil, nil, nil, nil, nil, nil, nil, broadcast,
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)

	p.failRun(ctx, runID, "discovery phase failed", fmt.Errorf("discovery: %w", discovery.ErrNoSourceScanned))

	loaded, err := stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, state.RunStatusFailed, loaded.Status)
	require.NotNil(t, loaded.InterruptReason)
	const want = "diag:v1 phase=discovery operation=discover code=no_source_scanned"
	assert.Equal(t, want, *loaded.InterruptReason)
	body, err := json.Marshal(loaded)
	require.NoError(t, err)
	assert.Contains(t, string(body), `"interrupt_reason":"`+want+`"`)
	assert.NotContains(t, string(body), "failure_reason_unavailable")
	// The scan outcome is set in the same terminal write, chosen by the typed error.
	assert.Contains(t, string(body), `"discovery_scan":"no_source_scanned"`)
}

func TestPipeline_OtherDiscoveryFailureDoesNotSetTheScanOutcome(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	runID, err := stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)
	require.NoError(t, stateStore.SetDiscoveryScanOutcome(ctx, runID, state.ScanOutcomeCutShort))
	p := NewPipeline(db, machine, stateStore, nil, nil, nil, nil, nil, nil, nil, broadcast,
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)
	p.failRun(ctx, runID, "discovery phase failed", fmt.Errorf("discovery: provider failure"))

	loaded, err := stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, state.RunStatusFailed, loaded.Status)
	require.NotNil(t, loaded.DiscoveryScanOutcome)
	assert.Equal(t, state.ScanOutcomeCutShort, *loaded.DiscoveryScanOutcome, "a non-AC8 failure leaves the saved outcome")
}

func TestPipeline_StopThatWinsKeepsTheCompletedScanOutcome(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	runID, err := stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)
	require.NoError(t, stateStore.SetDiscoveryScanOutcome(ctx, runID, state.ScanOutcomeCompleted))
	_, err = db.ExecContext(ctx, `UPDATE run SET stop_requested_at = ? WHERE id = ?`, time.Now().UTC().Format(state.RunTimestampLayout), runID)
	require.NoError(t, err)
	p := NewPipeline(db, machine, stateStore, nil, nil, nil, nil, nil, nil, nil, broadcast,
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)
	p.failRun(ctx, runID, "discovery phase failed", fmt.Errorf("discovery: %w", discovery.ErrNoSourceScanned))

	loaded, err := stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.NotEqual(t, state.RunStatusFailed, loaded.Status, "the stop won")
	require.NotNil(t, loaded.DiscoveryScanOutcome)
	assert.Equal(t, state.ScanOutcomeCompleted, *loaded.DiscoveryScanOutcome)
}

func TestPipeline_PanicRecoverySetsFailedStatus(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning}
	captureNativeTestRun(t, ctx, db, run)
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	// Leave discovery nil so phaseDiscovery panics with a nil pointer dereference.
	p := NewPipeline(db, machine, stateStore, nil, nil, nil, nil, nil, nil, nil, broadcast,
		WithConfigStore(config.NewStore(db)),
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)

	sub := broadcast.Subscribe(runID)
	defer broadcast.Unsubscribe(runID, sub)

	p.Execute(ctx, runID)

	loaded, err := stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, state.RunStatusFailed, loaded.Status)
	require.NotNil(t, loaded.InterruptReason)
	assert.Equal(t, "diag:v1 phase=unknown operation=unknown code=panic", *loaded.InterruptReason)
	assert.Nil(t, loaded.VideosSelected,
		"a panic before the selector ran must keep the count unknown, not zero")

	var errorEvent *Event
	for {
		select {
		case ev := <-sub:
			if ev.Type == EventRunError {
				errorEvent = &ev
			}
		case <-time.After(time.Second):
			t.Fatal("timed out waiting for error event")
		}
		if errorEvent != nil {
			break
		}
	}
	require.NotNil(t, errorEvent)
}

func newNoOpDiscoveryEngine(t *testing.T, machine *state.Machine, ledger *quota.Ledger, db *sql.DB) *discovery.Engine {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"items": []any{}})
	}))
	t.Cleanup(server.Close)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	factory := func(ctx context.Context, token *oauth2.Token, recorder youtube.CostRecorder) *youtube.Client {
		return youtube.NewClient(ctx, token,
			youtube.WithBaseURL(server.URL),
			youtube.WithRecorder(recorder),
			youtube.WithLogger(logger),
		)
	}
	return discovery.NewEngine(&fakeTokenSource{}, machine, ledger, db,
		discovery.WithClientFactory(factory),
		discovery.WithLogger(logger),
	)
}

func TestPipeline_ActionExecutionUpdatesChannelCounters(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()

	// Set up a route with an action.
	routerStore := router.NewStore(db)
	routeID, err := routerStore.CreateRoute(ctx, &router.Route{
		Name:                 "CounterRoute",
		EvaluationOrder:      1,
		IsEnabled:            true,
		ConditionComposition: "AND",
	})
	require.NoError(t, err)
	_, err = db.ExecContext(ctx,
		`INSERT INTO route_action (route_id, action_type, target_playlist_id, action_index)
		 VALUES (?, 'playlist_insert', 'PLcounters', 0);`, routeID)
	require.NoError(t, err)

	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning}
	captureNativeTestRun(t, ctx, db, run)
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)

	video, err := machine.DiscoverVideo(ctx, runID, "counter_vid", "counter_ch")
	require.NoError(t, err)

	_, err = db.ExecContext(ctx,
		`INSERT INTO channel (channel_id, channel_name, first_discovered_at, last_discovered_at, total_discovered, total_routed)
		 VALUES (?, 'Counter Channel', ?, ?, 1, 0);`,
		"counter_ch", time.Now().UTC(), time.Now().UTC())
	require.NoError(t, err)

	_, err = machine.RecordRouteDecision(ctx, &state.RouteDecision{
		VideoID:         video.ID,
		RunID:           runID,
		RouteID:         routeID,
		EvaluationOrder: 1,
		Decision:        state.RouteDecisionMatched,
	})
	require.NoError(t, err)

	_, err = machine.TransitionVideoState(ctx, video.ID,
		state.VideoStateNotYetEvaluated, state.VideoStateEvaluating)
	require.NoError(t, err)
	_, err = machine.TransitionVideoState(ctx, video.ID,
		state.VideoStateEvaluating, state.VideoStateEvaluated)
	require.NoError(t, err)

	inserter := &recordingInserter{}
	ledger := quota.New(db)
	exec := newTestExecutor(t, db, ledger, inserter)

	p := NewPipeline(db, machine, stateStore, nil, nil, nil, exec, ledger, nil, nil, broadcast,
		WithConfigStore(config.NewStore(db)),
		WithLogger(slog.New(slog.NewTextHandler(io.Discard, nil))),
	)

	outcome, err := p.executeVideoActions(ctx, runID, video)
	require.NoError(t, err)
	assert.Equal(t, state.FinalOutcomeAccepted, outcome)
	require.Len(t, inserter.calls, 1)

	var totalRouted int
	err = db.QueryRowContext(ctx,
		`SELECT total_routed FROM channel WHERE channel_id = ?;`, "counter_ch").Scan(&totalRouted)
	require.NoError(t, err)
	assert.Equal(t, 1, totalRouted, "total_routed should increment for an accepted video")
	// ARS-022 F10: an accepted video writes no retained count. The column is
	// gone, so a delivery can never again be presented as a keep.
	var retainedColumns int
	require.NoError(t, db.QueryRowContext(ctx,
		`SELECT count(*) FROM pragma_table_info('channel') WHERE name = 'total_retained';`).Scan(&retainedColumns))
	assert.Zero(t, retainedColumns, "channel.total_retained must not exist")
}

func TestDeferredDispositionRollsBackQueueOnOutcomeFailure(t *testing.T) {
	ctx := context.Background()
	db, stateStore, machine, broadcast, cleanup := setupPipelineTest(t)
	defer cleanup()
	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning}
	captureNativeTestRun(t, ctx, db, run)
	runID, err := stateStore.CreateRun(ctx, run)
	require.NoError(t, err)
	video, err := machine.DiscoverVideo(ctx, runID, "deferred_atomic", "channel")
	require.NoError(t, err)
	for _, edge := range [][2]state.VideoProcessingState{{state.VideoStateNotYetEvaluated, state.VideoStateEvaluating}, {state.VideoStateEvaluating, state.VideoStateEvaluated}, {state.VideoStateEvaluated, state.VideoStateActed}} {
		_, err = machine.TransitionVideoState(ctx, video.ID, edge[0], edge[1])
		require.NoError(t, err)
	}
	_, err = db.ExecContext(ctx, `CREATE TRIGGER reject_deferred_outcome BEFORE INSERT ON run_video_outcome BEGIN SELECT RAISE(ABORT, 'injected outcome failure'); END;`)
	require.NoError(t, err)
	p := NewPipeline(db, machine, stateStore, nil, nil, nil, nil, nil, nil, nil, broadcast)
	require.Error(t, p.deferRunVideo(ctx, runID, video.ID, "quota_exhausted"))
	var queueCount int
	require.NoError(t, db.QueryRowContext(ctx, `SELECT count(*) FROM deferred_item WHERE video_id=? AND status='pending'`, video.ID).Scan(&queueCount))
	assert.Zero(t, queueCount, "queue insert must roll back with failed disposition")
	got, err := stateStore.GetVideo(ctx, video.ID)
	require.NoError(t, err)
	assert.Equal(t, state.VideoStateActed, got.ProcessingState, "lifecycle transition must roll back")
}

var _ = io.Discard
