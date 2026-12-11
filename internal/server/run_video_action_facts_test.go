package server

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/state"
)

// ARS-008 "Run-video list: action facts for compact rows", required Go tests
// 1 and 3–7, through the registered handler on migrated SQLite with the real
// Store. Test 2's pipeline half is in internal/pipeline (integration tag).

type factsFixture struct {
	t      *testing.T
	ctx    context.Context
	db     *sql.DB
	store  *state.Store
	srv    *Server
	routes []int64 // internal route IDs, evaluation order 1..n
	runID  int64
}

func newFactsFixture(t *testing.T, runType state.RunType, routeCount int) *factsFixture {
	t.Helper()
	ctx := context.Background()
	db, store, routerStore, _, cleanup := setupRunVideoTest(t)
	t.Cleanup(cleanup)
	f := &factsFixture{t: t, ctx: ctx, db: db, store: store}
	for i := range routeCount {
		id, err := routerStore.CreateRoute(ctx, &router.Route{
			Name: fmt.Sprintf("R%d", i+1), EvaluationOrder: i + 1, IsEnabled: true, ConditionComposition: "AND",
			Conditions: []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldTitle, Operator: router.ConditionOperatorContains, Value: "x"}},
			Actions:    []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: fmt.Sprintf("PL%d", i+1)}},
			Exclusions: []router.RouteExclusion{},
		})
		require.NoError(t, err)
		f.routes = append(f.routes, id)
	}
	f.runID = f.newRun(runType)
	f.srv = newRunVideoServer(store, routerStore, noopConfigVersionStore{})
	return f
}

func (f *factsFixture) newRun(runType state.RunType) int64 {
	f.t.Helper()
	id, err := f.store.CreateRun(f.ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: runType, Status: state.RunStatusCompleted})
	require.NoError(f.t, err)
	return id
}

func (f *factsFixture) video(name string, outcome state.VideoFinalOutcome) int64 {
	f.t.Helper()
	id, err := f.store.CreateVideo(f.ctx, &state.Video{VideoID: name, ChannelID: "c", DiscoveredAt: time.Now().UTC(), DiscoveredInRunID: f.runID, ProcessingState: state.VideoStateCompleted, FinalOutcome: outcome})
	require.NoError(f.t, err)
	var reason, msg any
	switch outcome {
	case state.FinalOutcomeDeferred:
		reason = "quota_exhausted"
	case state.FinalOutcomeFailed:
		msg = "playlist addition failed"
	}
	_, err = f.db.ExecContext(f.ctx, `INSERT INTO run_video_outcome(run_id, video_id, final_outcome, deferred_reason, error_message, updated_at) VALUES (?, ?, ?, ?, ?, ?)`, f.runID, id, outcome, reason, msg, time.Now().UTC())
	require.NoError(f.t, err)
	return id
}

func (f *factsFixture) decision(runID, videoID int64, route int, d state.RouteDecisionType, skip *state.SkipReason) int64 {
	f.t.Helper()
	id, err := f.store.CreateRouteDecision(f.ctx, &state.RouteDecision{VideoID: videoID, RunID: runID, RouteID: f.routes[route], EvaluationOrder: route + 1, Decision: d, SkipReason: skip})
	require.NoError(f.t, err)
	return id
}

func (f *factsFixture) action(runID, videoID, decisionID int64, target string, outcome state.ActionOutcome, reason string) {
	f.t.Helper()
	a := &state.ExecutedAction{RouteDecisionID: decisionID, RunID: runID, VideoID: videoID, ActionType: "playlist_insert", TargetPlaylistID: target, Outcome: outcome}
	if reason != "" {
		a.OutcomeReason = &reason
	}
	_, err := f.store.CreateExecutedAction(f.ctx, a)
	require.NoError(f.t, err)
}

type factsCounts struct {
	Succeeded    int `json:"succeeded"`
	Failed       int `json:"failed"`
	Deferred     int `json:"deferred"`
	NotAttempted int `json:"not_attempted"`
}

type factsItem struct {
	VideoID        string `json:"video_id"`
	RouteDecisions []struct {
		RouteID      string       `json:"route_id"`
		ActionCounts *factsCounts `json:"action_counts"`
	} `json:"route_decisions"`
	ContinuedDecisionRunIDs *[]int64 `json:"continued_decision_run_ids"`
	UnresolvedMutations     []any    `json:"unresolved_mutations"`
}

func (f *factsFixture) list(runID int64, query string) map[string]factsItem {
	f.t.Helper()
	rec := httptest.NewRecorder()
	f.srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/runs/%d/videos%s", runID, query), nil))
	require.Equal(f.t, http.StatusOK, rec.Code, rec.Body.String())
	var body struct {
		Videos []factsItem `json:"videos"`
	}
	require.NoError(f.t, json.Unmarshal(rec.Body.Bytes(), &body))
	out := map[string]factsItem{}
	for _, v := range body.Videos {
		out[v.VideoID] = v
	}
	return out
}

func counts(t *testing.T, item factsItem) []factsCounts {
	t.Helper()
	out := make([]factsCounts, 0, len(item.RouteDecisions))
	for _, d := range item.RouteDecisions {
		require.NotNil(t, d.ActionCounts, "every route summary carries action_counts")
		out = append(out, *d.ActionCounts)
	}
	return out
}

func TestRunVideoListActionCountsMixedProductionHaul(t *testing.T) {
	f := newFactsFixture(t, state.RunTypeManual, 2)
	r := f.runID
	matched := state.RouteDecisionMatched
	excl := state.SkipReasonExclusion

	v1 := f.video("V1", state.FinalOutcomeAccepted)
	f.action(r, v1, f.decision(r, v1, 0, matched, nil), "PL1", state.ActionOutcomeSucceeded, "")
	f.action(r, v1, f.decision(r, v1, 1, matched, nil), "PL2", state.ActionOutcomeSucceeded, "")

	v2 := f.video("V2", state.FinalOutcomeFailed)
	f.action(r, v2, f.decision(r, v2, 0, matched, nil), "PL1", state.ActionOutcomeFailed, "")
	f.action(r, v2, f.decision(r, v2, 1, matched, nil), "PL2", state.ActionOutcomeNotAttempted, "prior_action_failed")

	v3 := f.video("V3", state.FinalOutcomeDeferred)
	f.action(r, v3, f.decision(r, v3, 0, matched, nil), "PL1", state.ActionOutcomeDeferred, "quota_exhausted")

	v4 := f.video("V4", state.FinalOutcomeAccepted)
	f.action(r, v4, f.decision(r, v4, 0, matched, nil), "PL1", state.ActionOutcomeNotAttempted, "already_completed")

	// V5: both routes target the same playlist; only the first records a row.
	v5 := f.video("V5", state.FinalOutcomeAccepted)
	f.action(r, v5, f.decision(r, v5, 0, matched, nil), "PLshared", state.ActionOutcomeSucceeded, "")
	f.decision(r, v5, 1, matched, nil)

	v6 := f.video("V6", state.FinalOutcomeRejected)
	f.decision(r, v6, 0, state.RouteDecisionNotMatched, nil)
	f.decision(r, v6, 1, state.RouteDecisionSkipped, &excl)

	// V7: an unresolved send guard with no success behind it.
	v7 := f.video("V7", state.FinalOutcomeFailed)
	f.decision(r, v7, 0, matched, nil)
	_, err := f.db.ExecContext(f.ctx, `INSERT INTO playlist_send_guard(video_id,target_playlist_id,action_type,run_id,route_decision_id,authorization_id,prepared_at) SELECT ?, 'PL1', 'playlist_insert', ?, id, 'opaque', ? FROM route_decision WHERE run_id=? AND video_id=?`, v7, r, time.Now().UTC().Format(time.RFC3339), r, v7)
	require.NoError(t, err)

	got := f.list(r, "")
	want := map[string][]factsCounts{
		"V1": {{Succeeded: 1}, {Succeeded: 1}},
		"V2": {{Failed: 1}, {NotAttempted: 1}},
		"V3": {{Deferred: 1}},
		"V4": {{NotAttempted: 1}},
		"V5": {{Succeeded: 1}, {}},
		"V6": {{}, {}},
		"V7": {{}},
	}
	for name, w := range want {
		require.Equal(t, w, counts(t, got[name]), name)
		require.NotNil(t, got[name].ContinuedDecisionRunIDs, "%s carries continued_decision_run_ids", name)
		require.Empty(t, *got[name].ContinuedDecisionRunIDs, name)
	}
	require.Len(t, got["V7"].UnresolvedMutations, 1)
}

func TestRunVideoListContinuedDecisionRunIDs(t *testing.T) {
	f := newFactsFixture(t, state.RunTypeScheduled, 2)
	r40 := f.runID
	r41 := f.newRun(state.RunTypeScheduled)
	matched := state.RouteDecisionMatched

	v := f.video("V", state.FinalOutcomeAccepted)
	d0 := f.decision(r40, v, 0, matched, nil)
	d1 := f.decision(r40, v, 1, matched, nil)
	f.action(r40, v, d0, "PL1", state.ActionOutcomeSucceeded, "")
	f.action(r40, v, d1, "PL2", state.ActionOutcomeDeferred, "quota_exhausted")
	// Run 41 continues run 40's decision; the continued addition failed.
	f.action(r41, v, d1, "PL2", state.ActionOutcomeFailed, "")
	_, err := f.db.ExecContext(f.ctx, `INSERT INTO run_video_outcome(run_id, video_id, final_outcome, error_message, updated_at) VALUES (?, ?, 'failed', 'continued addition failed', ?)`, r41, v, time.Now().UTC())
	require.NoError(t, err)

	got41 := f.list(r41, "")
	require.Contains(t, got41, "V")
	require.Empty(t, got41["V"].RouteDecisions)
	require.Equal(t, []int64{r40}, *got41["V"].ContinuedDecisionRunIDs, "listed whatever the continued action's outcome")
	got40 := f.list(r40, "")
	require.Equal(t, []factsCounts{{Succeeded: 1}, {Deferred: 1}}, counts(t, got40["V"]))
	require.Empty(t, *got40["V"].ContinuedDecisionRunIDs)
}

func TestRunVideoListActionCountsInSimulations(t *testing.T) {
	for _, rt := range []state.RunType{state.RunTypeDryRun, state.RunTypeBacktest} {
		t.Run(string(rt), func(t *testing.T) {
			f := newFactsFixture(t, rt, 3)
			r := f.runID
			matched := state.RouteDecisionMatched
			v := f.video("V", state.FinalOutcomeAccepted)
			f.action(r, v, f.decision(r, v, 0, matched, nil), "PL1", state.ActionOutcomeNotAttempted, "")
			f.action(r, v, f.decision(r, v, 1, matched, nil), "PL2", state.ActionOutcomeNotAttempted, "")
			f.decision(r, v, 2, matched, nil) // shared target with route 1: no row
			require.Equal(t, []factsCounts{{NotAttempted: 1}, {NotAttempted: 1}, {}}, counts(t, f.list(r, "")["V"]))
		})
	}
}

// Required test 4: list facts equal a tally of the same run's detail.
func TestRunVideoListActionFactsMatchDetail(t *testing.T) {
	f := newFactsFixture(t, state.RunTypeScheduled, 3)
	r40 := f.runID
	r41 := f.newRun(state.RunTypeScheduled)
	matched := state.RouteDecisionMatched
	a := f.video("A", state.FinalOutcomeAccepted)
	f.action(r41, a, f.decision(r41, a, 0, matched, nil), "PL1", state.ActionOutcomeSucceeded, "")
	f.action(r41, a, f.decision(r41, a, 1, matched, nil), "PL2", state.ActionOutcomeFailed, "")
	f.decision(r41, a, 2, state.RouteDecisionNotMatched, nil)
	b := f.video("B", state.FinalOutcomeAccepted)
	db := f.decision(r40, b, 0, matched, nil)
	f.action(r41, b, db, "PL1", state.ActionOutcomeSucceeded, "")
	f.action(r41, b, f.decision(r41, b, 1, matched, nil), "PL2", state.ActionOutcomeDeferred, "")

	list := f.list(r41, "")
	for name, item := range list {
		rec := httptest.NewRecorder()
		f.srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/runs/%d/videos/%s", r41, name), nil))
		require.Equal(t, http.StatusOK, rec.Code)
		var detail struct {
			Video struct {
				RouteDecisions []struct {
					RouteID         string `json:"route_id"`
					ExecutedActions []struct {
						Outcome string `json:"outcome"`
					} `json:"executed_actions"`
				} `json:"route_decisions"`
				ContinuedActions []struct {
					DecisionRunID int64 `json:"decision_run_id"`
				} `json:"continued_actions"`
			} `json:"video"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &detail))
		require.Len(t, item.RouteDecisions, len(detail.Video.RouteDecisions), name)
		for i, d := range detail.Video.RouteDecisions {
			var tally factsCounts
			for _, ea := range d.ExecutedActions {
				switch ea.Outcome {
				case "succeeded":
					tally.Succeeded++
				case "failed":
					tally.Failed++
				case "deferred":
					tally.Deferred++
				case "not_attempted":
					tally.NotAttempted++
				}
			}
			require.Equal(t, d.RouteID, item.RouteDecisions[i].RouteID, name)
			require.Equal(t, tally, *item.RouteDecisions[i].ActionCounts, "%s route %s", name, d.RouteID)
		}
		seen := map[int64]bool{}
		ids := []int64{}
		for _, c := range detail.Video.ContinuedActions {
			if !seen[c.DecisionRunID] {
				seen[c.DecisionRunID] = true
				ids = append(ids, c.DecisionRunID)
			}
		}
		sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
		require.Equal(t, ids, *item.ContinuedDecisionRunIDs, name)
	}
	require.Contains(t, list, "B")
	require.Equal(t, []int64{r40}, *list["B"].ContinuedDecisionRunIDs)
}

type factsCountingStore struct {
	RunVideoStore
	calls int
	err   error
}

func (c *factsCountingStore) ListRunVideoActionFacts(ctx context.Context, runID int64, ids []int64) (state.RunVideoActionFacts, error) {
	if len(ids) > 0 {
		c.calls++
	}
	if c.err != nil {
		return state.RunVideoActionFacts{}, c.err
	}
	return c.RunVideoStore.ListRunVideoActionFacts(ctx, runID, ids)
}

// Required test 5 (calls): one action-facts read per page, none for an empty
// page. The query plan half is in internal/state.
func TestRunVideoListActionFactsOneQueryPerPage(t *testing.T) {
	f := newFactsFixture(t, state.RunTypeManual, 1)
	for i := range 100 {
		v := f.video(fmt.Sprintf("v%03d", i), state.FinalOutcomeAccepted)
		f.action(f.runID, v, f.decision(f.runID, v, 0, state.RouteDecisionMatched, nil), "PL1", state.ActionOutcomeSucceeded, "")
	}
	empty := f.newRun(state.RunTypeManual)
	counter := &factsCountingStore{RunVideoStore: f.srv.runVideoStore}
	f.srv.runVideoStore = counter
	for _, tc := range []struct {
		name  string
		run   int64
		query string
		want  int
	}{
		{"page of 1", f.runID, "?page_size=1", 1},
		{"page of 20", f.runID, "?page_size=20", 1},
		{"page of 100", f.runID, "?page_size=100", 1},
		{"filtered page 2", f.runID, "?outcome=accepted&page_size=20&page=2", 1},
		{"empty page", empty, "", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			counter.calls = 0
			f.list(tc.run, tc.query)
			require.Equal(t, tc.want, counter.calls)
		})
	}
}

// Required test 6: a failed read returns 500 with no partial body. Scan and
// iteration errors surface through the same Store method as an error; this
// injects at that seam.
func TestRunVideoListActionFactsReadFailureIs500(t *testing.T) {
	f := newFactsFixture(t, state.RunTypeManual, 1)
	v := f.video("V", state.FinalOutcomeAccepted)
	f.action(f.runID, v, f.decision(f.runID, v, 0, state.RouteDecisionMatched, nil), "PL1", state.ActionOutcomeSucceeded, "")
	for _, msg := range []string{"querying", "scanning", "iterating"} {
		t.Run(msg, func(t *testing.T) {
			f.srv.runVideoStore = &factsCountingStore{RunVideoStore: f.srv.runVideoStore, err: errors.New(msg + " run video action facts: boom")}
			rec := httptest.NewRecorder()
			f.srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/runs/%d/videos", f.runID), nil))
			require.Equal(t, http.StatusInternalServerError, rec.Code)
			require.NotContains(t, rec.Body.String(), "action_counts")
			require.Contains(t, rec.Body.String(), "failed to list run videos")
		})
	}
}

// Required test 7: strict wire shape, both keys present when empty.
func TestRunVideoListActionFactsWireShape(t *testing.T) {
	f := newFactsFixture(t, state.RunTypeManual, 1)
	v := f.video("V", state.FinalOutcomeRejected)
	f.decision(f.runID, v, 0, state.RouteDecisionNotMatched, nil)
	rec := httptest.NewRecorder()
	f.srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/runs/%d/videos", f.runID), nil))
	require.Equal(t, http.StatusOK, rec.Code)
	body := rec.Body.String()
	require.Contains(t, body, `"continued_decision_run_ids":[]`)
	require.Contains(t, body, `"action_counts":{"succeeded":0,"failed":0,"deferred":0,"not_attempted":0}`)

	var strict struct {
		Videos []json.RawMessage `json:"videos"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &strict))
	dec := json.NewDecoder(bytes.NewReader(strict.Videos[0]))
	var counts struct {
		RouteDecisions []struct {
			ActionCounts json.RawMessage `json:"action_counts"`
		} `json:"route_decisions"`
	}
	require.NoError(t, dec.Decode(&counts))
	cd := json.NewDecoder(bytes.NewReader(counts.RouteDecisions[0].ActionCounts))
	cd.DisallowUnknownFields()
	var c factsCounts
	require.NoError(t, cd.Decode(&c), "action_counts has exactly the four keys")
}
