package pipeline

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/bateau84/YuHaul/internal/state"
)

// RetryReleaseCounts are the read-only release counts of ARS-018 §13.8 for
// BR-043 AC6–AC7 (a retry of a failed video completes its original decision).
type RetryReleaseCounts struct {
	// FailedAfterDecisionQueued (count 1): failed_after_decision videos with
	// an active or retrying Errors entry or a pending or retrying deferred item.
	FailedAfterDecisionQueued int64
	// Unavailable (count 2): of those, the videos whose original decision is
	// unavailable under §13.2, by reason. Their retry sends nothing and keeps
	// them in Errors with original_decision_unavailable.
	Unavailable map[string]int64
	// OpenWithMatchedDecision (count 3): videos with live queue work that stay
	// open although their decision of record matched, by stored final_outcome.
	OpenWithMatchedDecision map[string]int64
	// ContinuingInFlight (count 4): continuing-class videos left at
	// not_yet_evaluated or evaluating with a retrying queue row; the dispatch
	// normalization (§13.3) repairs them.
	ContinuingInFlight int64
}

const liveQueueWork = `(EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id AND e.status IN ('active','retrying'))
  OR EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id AND d.status IN ('pending','retrying')))`

// CountRetryRelease takes the §13.8 counts. It only reads: callers should open
// db read-only. Count 2 runs the same checks the retry runs (§13.2).
func CountRetryRelease(ctx context.Context, db *sql.DB, cs ConfigStore) (RetryReleaseCounts, error) {
	out := RetryReleaseCounts{Unavailable: map[string]int64{}, OpenWithMatchedDecision: map[string]int64{}}

	rows, err := db.QueryContext(ctx, `SELECT v.id FROM video v WHERE `+state.FailedAfterDecisionVideo+` AND `+liveQueueWork+` ORDER BY v.id`)
	if err != nil {
		return out, fmt.Errorf("count 1: %w", err)
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return out, fmt.Errorf("count 1: %w", err)
		}
		ids = append(ids, id)
	}
	if err := rows.Close(); err != nil {
		return out, fmt.Errorf("count 1: %w", err)
	}
	if err := rows.Err(); err != nil {
		return out, fmt.Errorf("count 1: %w", err)
	}
	out.FailedAfterDecisionQueued = int64(len(ids))

	for _, id := range ids {
		_, _, reason, err := originalDecisionChecked(ctx, db, cs, id)
		switch {
		case err == nil:
		case errors.Is(err, state.ErrOriginalDecisionUnavailable):
			out.Unavailable[reason]++
		default:
			return out, fmt.Errorf("count 2, video %d: %w", id, err)
		}
	}

	rows, err = db.QueryContext(ctx, `SELECT COALESCE(v.final_outcome, ''), COUNT(*) FROM video v
		WHERE NOT `+state.FailedAfterDecisionVideo+` AND NOT `+state.FinalVideo+` AND NOT `+state.PartlyDoneVideo+`
		  AND EXISTS (SELECT 1 FROM route_decision m WHERE m.video_id = v.id AND m.decision = 'matched'
		              AND m.run_id = `+state.DecisionOfRecordRun+`)
		  AND `+liveQueueWork+`
		GROUP BY v.final_outcome`)
	if err != nil {
		return out, fmt.Errorf("count 3: %w", err)
	}
	for rows.Next() {
		var outcome string
		var n int64
		if err := rows.Scan(&outcome, &n); err != nil {
			_ = rows.Close()
			return out, fmt.Errorf("count 3: %w", err)
		}
		out.OpenWithMatchedDecision[outcome] = n
	}
	if err := rows.Close(); err != nil {
		return out, fmt.Errorf("count 3: %w", err)
	}
	if err := rows.Err(); err != nil {
		return out, fmt.Errorf("count 3: %w", err)
	}

	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM video v
		WHERE (`+state.FailedAfterDecisionVideo+` OR `+state.PartlyDoneVideo+`)
		  AND v.processing_state IN ('not_yet_evaluated','evaluating')
		  AND (EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id AND e.status = 'retrying')
		    OR EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id AND d.status = 'retrying'))`).Scan(&out.ContinuingInFlight); err != nil {
		return out, fmt.Errorf("count 4: %w", err)
	}
	return out, nil
}
