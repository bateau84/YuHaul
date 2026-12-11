package state

import (
	"context"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

// ARS-008 "Run-video list: action facts for compact rows": one batched read
// per page that counts this run's action rows by route decision and outcome,
// and lists the earlier runs whose decisions this run continued.
func TestListRunVideoActionFactsCountsByDecisionAndListsContinuations(t *testing.T) {
	ctx := context.Background()
	m := newTestMachine(t)
	s := m.store
	r40 := seedRun(t, m)
	r41 := seedRun(t, m)

	video := func(name string) int64 {
		t.Helper()
		id, err := s.CreateVideo(ctx, &Video{VideoID: name, ChannelID: "c", DiscoveredAt: time.Now().UTC(), DiscoveredInRunID: r41, ProcessingState: VideoStateCompleted, FinalOutcome: FinalOutcomeAccepted})
		if err != nil {
			t.Fatalf("CreateVideo: %v", err)
		}
		return id
	}
	decision := func(runID, videoID int64, order int) int64 {
		t.Helper()
		id, err := s.CreateRouteDecision(ctx, &RouteDecision{VideoID: videoID, RunID: runID, RouteID: newFactsRoute(t, s), EvaluationOrder: order, Decision: RouteDecisionMatched})
		if err != nil {
			t.Fatalf("CreateRouteDecision: %v", err)
		}
		return id
	}
	action := func(runID, videoID, decisionID int64, target string, outcome ActionOutcome) {
		t.Helper()
		if _, err := s.CreateExecutedAction(ctx, &ExecutedAction{RouteDecisionID: decisionID, RunID: runID, VideoID: videoID, ActionType: "playlist_insert", TargetPlaylistID: target, Outcome: outcome}); err != nil {
			t.Fatalf("CreateExecutedAction: %v", err)
		}
	}

	v1 := video("v1")
	d1a, d1b := decision(r41, v1, 1), decision(r41, v1, 2)
	action(r41, v1, d1a, "PL1", ActionOutcomeSucceeded)
	action(r41, v1, d1b, "PL2", ActionOutcomeFailed)
	action(r41, v1, d1b, "PL3", ActionOutcomeFailed)

	// v2 continues run 40's decision (one succeeded, one failed) and has no
	// decision of its own in run 41.
	v2 := video("v2")
	d40 := decision(r40, v2, 1)
	action(r40, v2, d40, "PL1", ActionOutcomeDeferred)
	action(r41, v2, d40, "PL2", ActionOutcomeSucceeded)
	action(r41, v2, d40, "PL3", ActionOutcomeFailed)

	// v3 has no actions; v4 is not requested.
	v3 := video("v3")
	v4 := video("v4")
	d4 := decision(r41, v4, 1)
	action(r41, v4, d4, "PL1", ActionOutcomeSucceeded)

	got, err := s.ListRunVideoActionFacts(ctx, r41, []int64{v1, v2, v3})
	if err != nil {
		t.Fatalf("ListRunVideoActionFacts: %v", err)
	}
	wantCounts := map[int64]ActionCounts{
		d1a: {Succeeded: 1},
		d1b: {Failed: 2},
	}
	if !reflect.DeepEqual(got.Counts, wantCounts) {
		t.Fatalf("counts = %+v, want %+v (continued actions and unrequested videos must not be counted)", got.Counts, wantCounts)
	}
	wantContinued := map[int64][]int64{v2: {r40}}
	if !reflect.DeepEqual(got.ContinuedRunIDs, wantContinued) {
		t.Fatalf("continued = %v, want %v", got.ContinuedRunIDs, wantContinued)
	}

	// Run 40 sees only its own action under its own decision.
	got40, err := s.ListRunVideoActionFacts(ctx, r40, []int64{v2})
	if err != nil {
		t.Fatalf("ListRunVideoActionFacts r40: %v", err)
	}
	if !reflect.DeepEqual(got40.Counts, map[int64]ActionCounts{d40: {Deferred: 1}}) || len(got40.ContinuedRunIDs) != 0 {
		t.Fatalf("run 40 facts = %+v", got40)
	}
}

func TestListRunVideoActionFactsContinuedIDsAreDistinctAndAscending(t *testing.T) {
	ctx := context.Background()
	m := newTestMachine(t)
	s := m.store
	ra, rb, rc := seedRun(t, m), seedRun(t, m), seedRun(t, m)
	vid, err := s.CreateVideo(ctx, &Video{VideoID: "v", ChannelID: "c", DiscoveredAt: time.Now().UTC(), DiscoveredInRunID: ra, ProcessingState: VideoStateCompleted, FinalOutcome: FinalOutcomeAccepted})
	if err != nil {
		t.Fatal(err)
	}
	for i, from := range []int64{rb, ra, rb} {
		d, err := s.CreateRouteDecision(ctx, &RouteDecision{VideoID: vid, RunID: from, RouteID: newFactsRoute(t, s), EvaluationOrder: i + 1, Decision: RouteDecisionMatched})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.CreateExecutedAction(ctx, &ExecutedAction{RouteDecisionID: d, RunID: rc, VideoID: vid, ActionType: "playlist_insert", TargetPlaylistID: fmt.Sprintf("PL%d", i), Outcome: ActionOutcomeSucceeded}); err != nil {
			t.Fatal(err)
		}
	}
	got, err := s.ListRunVideoActionFacts(ctx, rc, []int64{vid})
	if err != nil {
		t.Fatal(err)
	}
	if want := []int64{ra, rb}; !reflect.DeepEqual(got.ContinuedRunIDs[vid], want) {
		t.Fatalf("continued = %v, want %v", got.ContinuedRunIDs[vid], want)
	}
}

func TestListRunVideoActionFactsEmptyPageIssuesNoQuery(t *testing.T) {
	m := newTestMachine(t)
	_ = m.store.db.Close() // any query would now fail
	got, err := m.store.ListRunVideoActionFacts(context.Background(), 1, nil)
	if err != nil {
		t.Fatalf("empty page must not query: %v", err)
	}
	if len(got.Counts) != 0 || len(got.ContinuedRunIDs) != 0 {
		t.Fatalf("empty page facts = %+v", got)
	}
}

// The query must use the (run_id, video_id) prefix of the executed_action
// unique index rather than scanning the table.
func TestListRunVideoActionFactsQueryPlanUsesRunVideoIndex(t *testing.T) {
	m := newTestMachine(t)
	rows, err := m.store.db.Query(`EXPLAIN QUERY PLAN `+runVideoActionFactsQuery(2), int64(1), int64(1), int64(2))
	if err != nil {
		t.Fatalf("explain: %v", err)
	}
	defer rows.Close()
	var plan []string
	for rows.Next() {
		var id, parent, notused int
		var detail string
		if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
			t.Fatal(err)
		}
		plan = append(plan, detail)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(plan, "\n")
	found := false
	for _, p := range plan {
		if strings.Contains(p, "ea USING") && strings.Contains(p, "run_id=?") && strings.Contains(p, "video_id=?") {
			found = true
		}
		if strings.HasPrefix(p, "SCAN ea") {
			t.Fatalf("executed_action is scanned:\n%s", joined)
		}
	}
	if !found {
		t.Fatalf("executed_action not searched by an index on run_id and video_id:\n%s", joined)
	}
}

var factsRouteOrder int

func newFactsRoute(t *testing.T, s *Store) int64 {
	t.Helper()
	factsRouteOrder++
	res, err := s.db.Exec(`INSERT INTO route (name, evaluation_order, condition_composition, created_at, updated_at) VALUES (?, ?, 'AND', ?, ?)`,
		fmt.Sprintf("facts-%d", factsRouteOrder), 100+factsRouteOrder, timeNow(), timeNow())
	if err != nil {
		t.Fatalf("creating route: %v", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	return id
}
