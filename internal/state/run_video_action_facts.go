package state

import (
	"context"
	"fmt"
	"slices"
	"strings"
)

// ActionCounts is the number of one run's executed_action rows under one route
// decision, by recorded outcome.
type ActionCounts struct {
	Succeeded, Failed, Deferred, NotAttempted int
}

// RunVideoActionFacts are the recorded action facts the run-video list needs
// for compact rows (ARS-008, "Run-video list: action facts for compact rows").
type RunVideoActionFacts struct {
	// Counts is keyed by route decision ID. Only decisions made by the
	// requested run that have action rows in it appear.
	Counts map[int64]ActionCounts
	// ContinuedRunIDs is keyed by internal video ID: the distinct runs, in
	// ascending order, whose decisions this run's actions for the video
	// continued (ARS-018 §8.1 predicate). Videos with none are absent.
	ContinuedRunIDs map[int64][]int64
}

func runVideoActionFactsQuery(videoCount int) string {
	marks := strings.TrimSuffix(strings.Repeat("?,", videoCount), ",")
	return `SELECT ea.video_id, ea.route_decision_id, rd.run_id, ea.outcome, COUNT(*)
		 FROM executed_action ea
		 JOIN route_decision rd ON rd.id = ea.route_decision_id
		 WHERE ea.run_id = ? AND ea.video_id IN (` + marks + `)
		 GROUP BY ea.video_id, ea.route_decision_id, rd.run_id, ea.outcome`
}

// ListRunVideoActionFacts reads the action facts of one page of a run's videos
// in a single query. An empty page issues no query. Continued actions (whose
// decision belongs to another run) are never counted in Counts. An unknown
// recorded outcome fails the read rather than being dropped from the counts.
func (s *Store) ListRunVideoActionFacts(ctx context.Context, runID int64, videoIDs []int64) (RunVideoActionFacts, error) {
	facts := RunVideoActionFacts{Counts: map[int64]ActionCounts{}, ContinuedRunIDs: map[int64][]int64{}}
	if len(videoIDs) == 0 {
		return facts, nil
	}
	args := make([]any, 0, len(videoIDs)+1)
	args = append(args, runID)
	for _, id := range videoIDs {
		args = append(args, id)
	}
	rows, err := s.db.QueryContext(ctx, runVideoActionFactsQuery(len(videoIDs)), args...)
	if err != nil {
		return RunVideoActionFacts{}, fmt.Errorf("querying run video action facts: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var videoID, decisionID, decisionRunID int64
		var outcome ActionOutcome
		var n int
		if err := rows.Scan(&videoID, &decisionID, &decisionRunID, &outcome, &n); err != nil {
			return RunVideoActionFacts{}, fmt.Errorf("scanning run video action facts: %w", err)
		}
		if decisionRunID != runID {
			if !slices.Contains(facts.ContinuedRunIDs[videoID], decisionRunID) {
				facts.ContinuedRunIDs[videoID] = append(facts.ContinuedRunIDs[videoID], decisionRunID)
			}
			continue
		}
		c := facts.Counts[decisionID]
		switch outcome {
		case ActionOutcomeSucceeded:
			c.Succeeded += n
		case ActionOutcomeFailed:
			c.Failed += n
		case ActionOutcomeDeferred:
			c.Deferred += n
		case ActionOutcomeNotAttempted:
			c.NotAttempted += n
		default:
			return RunVideoActionFacts{}, fmt.Errorf("run video action facts: unknown action outcome %q", outcome)
		}
		facts.Counts[decisionID] = c
	}
	if err := rows.Err(); err != nil {
		return RunVideoActionFacts{}, fmt.Errorf("iterating run video action facts: %w", err)
	}
	for _, ids := range facts.ContinuedRunIDs {
		slices.Sort(ids)
	}
	return facts, nil
}
