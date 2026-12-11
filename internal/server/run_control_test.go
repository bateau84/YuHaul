package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/state"
)

// Stop and Discard HTTP contracts (run-initiation ARS-015 §4.1, ARS-014 §3) and
// the run-read projection (ARS-015 §4.2).

func controlServer(t *testing.T, f *fakePipeline, opts ...Option) *Server {
	t.Helper()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	return NewServer(f, pipeline.NewBroadcaster(), append([]Option{WithServerLogger(logger)}, opts...)...)
}

func postRun(t *testing.T, srv *Server, path string) (int, map[string]any) {
	t.Helper()
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, path, nil))
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body), rec.Body.String())
	return rec.Code, body
}

// X1 for Stop: every row of the §4.1 table, with the shutdown row driven by
// WaitRuns, and runWG balanced.
func TestStopRunHTTPContract(t *testing.T) {
	f := &fakePipeline{}
	srv := controlServer(t, f)

	f.stopRes = &pipeline.StopResult{RunID: 41, Outcome: pipeline.StopAccepted}
	code, body := postRun(t, srv, "/api/runs/41/stop")
	require.Equal(t, http.StatusAccepted, code)
	require.Equal(t, map[string]any{"run_id": float64(41), "status": "running", "stop": "accepted"}, body)

	f.stopRes = &pipeline.StopResult{RunID: 41, Outcome: pipeline.StopAlreadyStopping}
	code, body = postRun(t, srv, "/api/runs/41/stop")
	require.Equal(t, http.StatusAccepted, code)
	require.Equal(t, "already_stopping", body["stop"])

	for _, bad := range []string{"abc", "0", "-3"} {
		code, body = postRun(t, srv, "/api/runs/"+bad+"/stop")
		require.Equal(t, http.StatusBadRequest, code, bad)
		require.Equal(t, "invalid_run_id", body["code"])
	}

	cases := []struct {
		err    error
		status int
		code   string
		extra  map[string]any
	}{
		{&pipeline.StopRefusedError{RunID: 41, Code: pipeline.StopRunNotFound}, 404, "run_not_found", nil},
		{&pipeline.StopRefusedError{RunID: 41, Code: pipeline.StopRunEnded, Status: "stopped"}, 409, "run_ended", map[string]any{"status": "stopped"}},
		{&pipeline.StopRefusedError{RunID: 41, Code: pipeline.StopRunEnded, Status: "completed"}, 409, "run_ended", map[string]any{"status": "completed"}},
		{&pipeline.StopRefusedError{RunID: 41, Code: pipeline.StopRunEnded, Status: "failed"}, 409, "run_ended", map[string]any{"status": "failed"}},
		{&pipeline.StopRefusedError{RunID: 41, Code: pipeline.StopRunNotActive, Reason: "not_executing"}, 409, "run_not_active", map[string]any{"reason": "not_executing"}},
		{&pipeline.StopRefusedError{RunID: 41, Code: pipeline.StopRunNotActive, Reason: "ending"}, 409, "run_not_active", map[string]any{"reason": "ending"}},
		{pipeline.ErrStopNotRecorded, 500, "stop_failed", nil},
		{errors.New("raw database detail"), 500, "stop_failed", nil},
	}
	for _, tc := range cases {
		f.stopRes, f.stopErr = nil, tc.err
		code, body = postRun(t, srv, "/api/runs/41/stop")
		require.Equal(t, tc.status, code, tc.code)
		require.Equal(t, tc.code, body["code"])
		require.EqualValues(t, 41, body["run_id"])
		for k, v := range tc.extra {
			require.Equal(t, v, body[k])
		}
		require.NotContains(t, body["error"], "raw database detail")
	}

	// runWG is balanced: shutdown completes at once, then new requests are refused.
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	require.NoError(t, srv.WaitRuns(ctx))
	code, body = postRun(t, srv, "/api/runs/41/stop")
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "shutting_down", body["code"])
	require.EqualValues(t, 41, body["run_id"])
}

// X1 for Discard: every row of the ARS-014 §3 table.
func TestDiscardRunHTTPContract(t *testing.T) {
	f := &fakePipeline{}
	srv := controlServer(t, f)

	f.discardRes = &pipeline.DiscardResult{RunID: 30, Cause: "snapshot_unavailable"}
	code, body := postRun(t, srv, "/api/runs/30/discard")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, map[string]any{"run_id": float64(30), "status": "failed", "outcome": "discarded", "cause": "snapshot_unavailable"}, body)

	code, body = postRun(t, srv, "/api/runs/zero/discard")
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "invalid_run_id", body["code"])

	cases := []struct {
		err    error
		status int
		code   string
		extra  map[string]any
	}{
		{pipeline.ErrStartupRecoveryActive, 503, "startup_recovery_active", nil},
		{pipeline.ErrProductionRunActive, 409, "production_run_active", nil},
		{pipeline.ErrProductionEndingStalled, 503, "production_ending_stalled", map[string]any{"error": "The previous haul is still finishing. Try again in a moment."}},
		{&pipeline.DiscardRefusedError{RunID: 30, Code: pipeline.DiscardRunNotFound}, 404, "run_not_found", nil},
		{&pipeline.DiscardRefusedError{RunID: 30, Code: pipeline.DiscardRunEnded, Status: "failed"}, 409, "run_ended", map[string]any{"status": "failed"}},
		{&pipeline.DiscardRefusedError{RunID: 30, Code: pipeline.DiscardRunEnded, Status: "completed"}, 409, "run_ended", map[string]any{"status": "completed"}},
		{&pipeline.DiscardRefusedError{RunID: 30, Code: pipeline.DiscardRunNotDiscardable, Reason: "resumable"}, 409, "run_not_discardable", map[string]any{"reason": "resumable"}},
		{&pipeline.DiscardRefusedError{RunID: 30, Code: pipeline.DiscardRunNotDiscardable, Reason: "not_oldest"}, 409, "run_not_discardable", map[string]any{"reason": "not_oldest"}},
		{&pipeline.DiscardRefusedError{RunID: 30, Code: pipeline.DiscardRunNotDiscardable, Reason: "not_eligible"}, 409, "run_not_discardable", map[string]any{"reason": "not_eligible"}},
		{pipeline.ErrDiscardNotApplied, 500, "discard_failed", nil},
		{pipeline.ErrDiscardOutcomeUnknown, 500, "discard_outcome_unknown", nil},
	}
	for _, tc := range cases {
		f.discardRes, f.discardErr = nil, tc.err
		code, body = postRun(t, srv, "/api/runs/30/discard")
		require.Equal(t, tc.status, code, tc.code)
		require.Equal(t, tc.code, body["code"])
		require.EqualValues(t, 30, body["run_id"])
		for k, v := range tc.extra {
			require.Equal(t, v, body[k])
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	require.NoError(t, srv.WaitRuns(ctx), "runWG is balanced in every branch")
	code, body = postRun(t, srv, "/api/runs/30/discard")
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "shutting_down", body["code"])
}

// X2: stopped, stop_requested_at, discardable and discard_cause on every run
// read (list, single, overview last_run).
func TestRunReadProjection(t *testing.T) {
	ctx := context.Background()
	db, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()
	stoppedID, err := stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC().Add(-time.Hour), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)
	_, err = stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)

	f := &fakePipeline{discardableID: stoppedID, discardCause: "snapshot_unavailable", discardableOK: true}
	last := &state.Run{ID: stoppedID, Status: state.RunStatusStopped}
	srv := controlServer(t, f, WithRunStore(stateStore), WithOverviewProvider(&fakeOverviewProvider{overview: &Overview{LastRun: last}}))

	get := func(path string) map[string]any {
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		require.Equal(t, http.StatusOK, rec.Code)
		var body map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		return body
	}

	single := get("/api/runs/" + strconv.FormatInt(stoppedID, 10))
	require.Equal(t, true, single["discardable"])
	require.Equal(t, "snapshot_unavailable", single["discard_cause"])
	require.Contains(t, single, "stop_requested_at")
	require.Nil(t, single["stop_requested_at"])

	list := get("/api/runs")["runs"].([]any)
	require.Len(t, list, 2)
	var discardable, plain int
	for _, item := range list {
		run := item.(map[string]any)
		require.Contains(t, run, "stop_requested_at")
		if run["discardable"] == true {
			discardable++
			require.EqualValues(t, stoppedID, run["id"])
			require.Equal(t, "snapshot_unavailable", run["discard_cause"])
		} else {
			plain++
			require.Equal(t, false, run["discardable"])
			require.NotContains(t, run, "discard_cause")
		}
	}
	require.Equal(t, 1, discardable, "at most one run reads discardable")
	require.Equal(t, 1, plain)

	lr := get("/api/overview")["last_run"].(map[string]any)
	require.Equal(t, "stopped", lr["status"])
	require.Equal(t, true, lr["discardable"])
	require.Contains(t, lr, "stop_requested_at")

	// A stop marker round-trips.
	_, err = db.Exec(`UPDATE run SET stop_requested_at='2026-11-10T12:00:03Z' WHERE id=?`, stoppedID)
	require.NoError(t, err)
	require.Equal(t, "2026-11-10T12:00:03Z", get("/api/runs/" + strconv.FormatInt(stoppedID, 10))["stop_requested_at"])

	// A read failure yields null on every item.
	f.discardableEr = errors.New("read failed")
	require.Nil(t, get("/api/runs/" + strconv.FormatInt(stoppedID, 10))["discardable"])
	for _, item := range get("/api/runs")["runs"].([]any) {
		run := item.(map[string]any)
		require.Contains(t, run, "discardable")
		require.Nil(t, run["discardable"])
		require.NotContains(t, run, "discard_cause")
	}
}

// H1 for End: every row of the ARS-016 §3 table, the precheck answered before
// the shutdown gate, and runWG balanced in every branch.
func TestEndRunHTTPContract(t *testing.T) {
	f := &fakePipeline{}
	srv := controlServer(t, f)

	f.endRes = &pipeline.EndResult{RunID: 14}
	code, body := postRun(t, srv, "/api/runs/14/end")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, map[string]any{"run_id": float64(14), "status": "failed", "outcome": "ended"}, body)

	for _, bad := range []string{"abc", "0", "-3"} {
		code, body = postRun(t, srv, "/api/runs/"+bad+"/end")
		require.Equal(t, http.StatusBadRequest, code, bad)
		require.Equal(t, "invalid_run_id", body["code"])
	}

	cases := []struct {
		err    error
		status int
		code   string
		extra  map[string]any
		absent []string
	}{
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunNotFound}, 404, "run_not_found", nil, nil},
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunEnded, Status: "failed"}, 409, "run_ended", map[string]any{"status": "failed"}, nil},
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunEnded, Status: "completed"}, 409, "run_ended", map[string]any{"status": "completed"}, nil},
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunEnded, Status: "stopped"}, 409, "run_ended", map[string]any{"status": "stopped"}, nil},
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunNotEndable, Reason: "not_production", RunType: "replay"}, 409, "run_not_endable", map[string]any{"reason": "not_production", "run_type": "replay"}, nil},
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunNotEndable, Reason: "not_legacy"}, 409, "run_not_endable", map[string]any{"reason": "not_legacy"}, []string{"run_type"}},
		{&pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunNotEndable, Reason: "executing"}, 409, "run_not_endable", map[string]any{"reason": "executing"}, []string{"run_type"}},
		{pipeline.ErrStartupRecoveryActive, 503, "startup_recovery_active", nil, nil},
		{pipeline.ErrProductionRunActive, 409, "production_run_active", nil, nil},
		{pipeline.ErrProductionEndingStalled, 503, "production_ending_stalled", map[string]any{"error": "The previous haul is still finishing. Try again in a moment."}, nil},
		{&pipeline.EndNotAppliedError{RunID: 14, Status: "running"}, 500, "end_failed", map[string]any{"status": "running"}, nil},
		{&pipeline.EndNotAppliedError{RunID: 14, Status: "interrupted"}, 500, "end_failed", map[string]any{"status": "interrupted"}, nil},
		{&pipeline.EndNotAppliedError{RunID: 14}, 500, "end_failed", nil, []string{"status"}},
		{pipeline.ErrEndOutcomeUnknown, 500, "end_outcome_unknown", nil, nil},
		{errors.New("raw database detail"), 500, "end_failed", nil, nil},
	}
	for _, tc := range cases {
		f.endRes, f.endErr = nil, tc.err
		code, body = postRun(t, srv, "/api/runs/14/end")
		require.Equal(t, tc.status, code, tc.code)
		require.Equal(t, tc.code, body["code"])
		require.EqualValues(t, 14, body["run_id"])
		for k, v := range tc.extra {
			require.Equal(t, v, body[k], tc.code+" "+k)
		}
		for _, k := range tc.absent {
			require.NotContains(t, body, k)
		}
		require.NotContains(t, body["error"], "raw database detail")
	}

	// A precheck refusal is answered before any gate or tracking.
	f.endErr = nil
	f.endPrecheckErr = &pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunEnded, Status: "failed"}
	code, body = postRun(t, srv, "/api/runs/14/end")
	require.Equal(t, http.StatusConflict, code)
	require.Equal(t, "run_ended", body["code"])
	f.endPrecheckErr = nil

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	require.NoError(t, srv.WaitRuns(ctx), "runWG is balanced in every branch")

	// During shutdown an endable run answers shutting_down, an ended run run_ended.
	code, body = postRun(t, srv, "/api/runs/14/end")
	require.Equal(t, http.StatusServiceUnavailable, code)
	require.Equal(t, "shutting_down", body["code"])
	f.endPrecheckErr = &pipeline.EndRefusedError{RunID: 14, Code: pipeline.EndRunEnded, Status: "failed"}
	code, body = postRun(t, srv, "/api/runs/14/end")
	require.Equal(t, http.StatusConflict, code)
	require.Equal(t, "run_ended", body["code"])
}

// R1 for the server: endable and executing are projected on every read, endable
// is null on every item when its read fails, and it is false once shutdown has
// begun. executing is the in-process control, independent of the saved status.
func TestRunReadProjectsEndableAndExecuting(t *testing.T) {
	ctx := context.Background()
	_, stateStore, _, cleanup := setupServerTest(t)
	defer cleanup()
	legacyID, err := stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC().Add(-time.Hour), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)
	liveID, err := stateStore.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)

	f := &fakePipeline{endable: map[int64]bool{legacyID: true}, executing: map[int64]bool{liveID: true}}
	last := &state.Run{ID: legacyID, Status: state.RunStatusRunning}
	srv := controlServer(t, f, WithRunStore(stateStore), WithOverviewProvider(&fakeOverviewProvider{overview: &Overview{LastRun: last}}))

	get := func(path string) map[string]any {
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		require.Equal(t, http.StatusOK, rec.Code)
		var body map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		return body
	}
	byID := func(body map[string]any) map[int64]map[string]any {
		out := map[int64]map[string]any{}
		for _, item := range body["runs"].([]any) {
			run := item.(map[string]any)
			out[int64(run["id"].(float64))] = run
		}
		return out
	}

	runs := byID(get("/api/runs"))
	require.Equal(t, true, runs[legacyID]["endable"])
	require.Equal(t, false, runs[legacyID]["executing"], "a saved status of running is not executing")
	require.Equal(t, false, runs[liveID]["endable"])
	require.Equal(t, true, runs[liveID]["executing"])
	single := get("/api/runs/" + strconv.FormatInt(legacyID, 10))
	require.Equal(t, true, single["endable"])
	require.Equal(t, false, single["executing"])
	lr := get("/api/overview")["last_run"].(map[string]any)
	require.Equal(t, true, lr["endable"])
	require.Equal(t, false, lr["executing"])

	f.endableErr = errors.New("read failed")
	for _, run := range byID(get("/api/runs")) {
		require.Contains(t, run, "endable")
		require.Nil(t, run["endable"])
		require.Contains(t, run, "executing", "executing does not depend on the endable read")
	}
	f.endableErr = nil

	wctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	require.NoError(t, srv.WaitRuns(wctx))
	for _, run := range byID(get("/api/runs")) {
		require.Equal(t, false, run["endable"], "endable is false for every run once shutdown has begun")
	}
}
