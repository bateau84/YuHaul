package state

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// Shared classification predicates of BR-039 (run-initiation ARS-018 §2).
// Each is SQL text that refers to the alias `v` (a video row). Callers never
// edit the text, so every consumer evaluates one definition. "Production"
// means run_type IN ('manual','scheduled').

// FinalOutcomes lists the video outcomes that are final: never changed, never
// re-routed, never re-sent. 'completed' is a processing state, not an outcome.
const FinalOutcomes = `'accepted','rejected','excluded','unavailable_on_youtube'`

// FinalVideo is true for a video whose final_outcome is final. A NULL outcome
// is not final; COALESCE keeps the predicate two-valued, so NOT FinalVideo is
// never NULL.
const FinalVideo = `(COALESCE(v.final_outcome, '') IN (` + FinalOutcomes + `))`

// prodSuccess is the condition for an executed_action alias `s` that is a
// succeeded playlist insert made by a production run. Simulation successes
// never count.
const prodSuccess = `s.action_type = 'playlist_insert' AND s.outcome = 'succeeded'
  AND EXISTS (SELECT 1 FROM run sr WHERE sr.id = s.run_id AND sr.run_type IN ('manual','scheduled'))`

// PartlyDoneVideo is true for a non-final video with at least one production
// playlist insert that succeeded.
const PartlyDoneVideo = `(NOT ` + FinalVideo + ` AND EXISTS (SELECT 1 FROM executed_action s
  WHERE s.video_id = v.id AND ` + prodSuccess + `))`

// RoutableByRun is true for a video the production run named by the bound
// parameter :run (sql.Named("run", id)) may route. It is false for a final
// video, for a video with a production success under another run's decision,
// for a video held by a queue row the run does not itself own, and (rule 2b,
// ARS-018 §13.1) for a failed_after_decision video whose decision of record
// belongs to another run.
const RoutableByRun = `(NOT ` + FinalVideo + `
  AND NOT EXISTS (SELECT 1 FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
      WHERE s.video_id = v.id AND ` + prodSuccess + ` AND srd.run_id <> :run)
  AND NOT EXISTS (SELECT 1 FROM deferred_item d WHERE d.video_id = v.id
      AND (d.status = 'pending' OR (d.status = 'retrying' AND (d.retry_run_id IS NULL OR d.retry_run_id <> :run))))
  AND NOT EXISTS (SELECT 1 FROM error_entry e WHERE e.video_id = v.id
      AND (e.status = 'active' OR (e.status = 'retrying' AND (e.retry_run_id IS NULL OR e.retry_run_id <> :run))))
  AND NOT (` + FailedAfterDecisionVideo + ` AND ` + DecisionOfRecordRun + ` <> :run))`

// DecisionOfRecordRun is a scalar subquery over alias v: the production run
// that wrote v's newest route_decision row (by id), or NULL when none exists
// (ARS-018 §13.1). Its aliases (dor_d, dor_r) are distinct from every alias of
// continuedAuthorityQuery and RoutableByRun.
const DecisionOfRecordRun = `(SELECT dor_d.run_id FROM route_decision dor_d JOIN run dor_r ON dor_r.id = dor_d.run_id
  WHERE dor_d.video_id = v.id AND dor_r.run_type IN ('manual','scheduled')
  ORDER BY dor_d.id DESC LIMIT 1)`

// decisionFailureEvidence is durable evidence that the decision of record
// failed: (a) an Errors entry from the decision run, any status; (b) a failed
// action row under one of its decisions, written by any run; (c) a send
// refused as possibly already applied under one of its decisions; (d) a send
// guard still held under one of its decisions.
const decisionFailureEvidence = `(
  EXISTS (SELECT 1 FROM error_entry fe WHERE fe.video_id = v.id
      AND fe.run_id = ` + DecisionOfRecordRun + `)
  OR EXISTS (SELECT 1 FROM executed_action fa JOIN route_decision fd ON fd.id = fa.route_decision_id
      WHERE fa.video_id = v.id AND fd.video_id = v.id AND fd.run_id = ` + DecisionOfRecordRun + `
        AND (fa.outcome = 'failed'
          OR (fa.outcome = 'not_attempted' AND fa.outcome_reason = 'mutation_application_uncertain')))
  OR EXISTS (SELECT 1 FROM playlist_send_guard fg JOIN route_decision gd ON gd.id = fg.route_decision_id
      WHERE fg.video_id = v.id AND gd.run_id = ` + DecisionOfRecordRun + `))`

// FailedAfterDecisionVideo is true for a video that is not final, has no
// production success, whose decision of record matched at least one route,
// and whose decision has failure evidence. It is the single definition of the
// class (BR-043 AC6–AC7, ADR-038).
const FailedAfterDecisionVideo = `(NOT ` + FinalVideo + ` AND NOT ` + PartlyDoneVideo + `
  AND EXISTS (SELECT 1 FROM route_decision fm WHERE fm.video_id = v.id
      AND fm.decision = 'matched' AND fm.run_id = ` + DecisionOfRecordRun + `)
  AND ` + decisionFailureEvidence + `)`

// VideoClass is the BR-039 class of a video.
type VideoClass string

const (
	VideoClassFinal      VideoClass = "final"
	VideoClassPartlyDone VideoClass = "partly_done"
	VideoClassOpen       VideoClass = "open"
	// VideoClassFailedAfterDecision: a retry continues the decision of record
	// instead of evaluating the video again (ARS-018 §13).
	VideoClassFailedAfterDecision VideoClass = "failed_after_decision"
)

// ContinuesOriginalDecision is true for the classes whose retry continues an
// earlier production decision and never evaluates: partly_done and
// failed_after_decision.
func (c VideoClass) ContinuesOriginalDecision() bool {
	return c == VideoClassPartlyDone || c == VideoClassFailedAfterDecision
}

// Querier is satisfied by *sql.DB and *sql.Tx.
type Querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// ClassifyVideoTx classifies one video. The outcome is the video's stored
// final_outcome ("" when NULL); it is the final outcome only for VideoClassFinal.
func ClassifyVideoTx(ctx context.Context, q Querier, videoID int64) (VideoClass, VideoFinalOutcome, error) {
	var outcome sql.NullString
	var final, partly, failedAfter bool
	err := q.QueryRowContext(ctx,
		`SELECT v.final_outcome, `+FinalVideo+`, `+PartlyDoneVideo+`, COALESCE(`+FailedAfterDecisionVideo+`, 0) FROM video v WHERE v.id = ?`,
		videoID).Scan(&outcome, &final, &partly, &failedAfter)
	if err != nil {
		return "", "", fmt.Errorf("classifying video %d: %w", videoID, err)
	}
	switch {
	case final:
		return VideoClassFinal, VideoFinalOutcome(outcome.String), nil
	case partly:
		return VideoClassPartlyDone, VideoFinalOutcome(outcome.String), nil
	case failedAfter:
		return VideoClassFailedAfterDecision, VideoFinalOutcome(outcome.String), nil
	}
	return VideoClassOpen, VideoFinalOutcome(outcome.String), nil
}

// RouteDecisionRef names one matched route decision of the original run.
type RouteDecisionRef struct{ RouteDecisionID, RouteID int64 }

// OriginalDecision is the production decision that a partly done video
// continues: the single run holding all its production successes and that
// run's matched decisions, ordered by evaluation_order, id.
type OriginalDecision struct {
	RunID   int64
	Matched []RouteDecisionRef
	// FromFailure is true when the video has no production success and the
	// decision is its decision of record (failed_after_decision, ARS-018
	// §13.2). The caller must then also check that the decision is complete.
	FromFailure bool
}

// ErrOriginalDecisionUnavailable means the original decision cannot be
// identified: successes under several runs, a non-production run, or no
// matched decision.
var ErrOriginalDecisionUnavailable = errors.New("original decision unavailable")

// OriginalDecisionTx returns the original decision of a partly done or
// failed_after_decision video, or
// ErrOriginalDecisionUnavailable. Snapshot readability is checked separately
// by decisionAuthority.
func OriginalDecisionTx(ctx context.Context, q Querier, videoID int64) (OriginalDecision, error) {
	rows, err := q.QueryContext(ctx,
		`SELECT DISTINCT srd.run_id FROM executed_action s JOIN route_decision srd ON srd.id = s.route_decision_id
		 WHERE s.video_id = ? AND `+prodSuccess, videoID)
	if err != nil {
		return OriginalDecision{}, fmt.Errorf("reading successful decision runs of video %d: %w", videoID, err)
	}
	var runIDs []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return OriginalDecision{}, fmt.Errorf("scanning decision run: %w", err)
		}
		runIDs = append(runIDs, id)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return OriginalDecision{}, fmt.Errorf("iterating decision runs: %w", err)
	}
	if err := rows.Close(); err != nil {
		return OriginalDecision{}, fmt.Errorf("closing decision runs: %w", err)
	}
	var od OriginalDecision
	switch len(runIDs) {
	case 1:
		od.RunID = runIDs[0]
	case 0:
		var failedAfter bool
		var decisionRun sql.NullInt64
		if err := q.QueryRowContext(ctx,
			`SELECT COALESCE(`+FailedAfterDecisionVideo+`, 0), `+DecisionOfRecordRun+` FROM video v WHERE v.id = ?`,
			videoID).Scan(&failedAfter, &decisionRun); err != nil {
			return OriginalDecision{}, fmt.Errorf("reading decision of record of video %d: %w", videoID, err)
		}
		if !failedAfter || !decisionRun.Valid {
			return OriginalDecision{}, ErrOriginalDecisionUnavailable
		}
		od = OriginalDecision{RunID: decisionRun.Int64, FromFailure: true}
	default:
		return OriginalDecision{}, ErrOriginalDecisionUnavailable
	}

	var production bool
	if err := q.QueryRowContext(ctx, `SELECT run_type IN ('manual','scheduled') FROM run WHERE id = ?`, od.RunID).Scan(&production); err != nil {
		return OriginalDecision{}, fmt.Errorf("reading run %d type: %w", od.RunID, err)
	}
	if !production {
		return OriginalDecision{}, ErrOriginalDecisionUnavailable
	}

	mrows, err := q.QueryContext(ctx,
		`SELECT id, route_id FROM route_decision WHERE run_id = ? AND video_id = ? AND decision = 'matched'
		 ORDER BY evaluation_order, id`, od.RunID, videoID)
	if err != nil {
		return OriginalDecision{}, fmt.Errorf("reading matched decisions of run %d: %w", od.RunID, err)
	}
	defer func() { _ = mrows.Close() }()
	for mrows.Next() {
		var ref RouteDecisionRef
		if err := mrows.Scan(&ref.RouteDecisionID, &ref.RouteID); err != nil {
			return OriginalDecision{}, fmt.Errorf("scanning matched decision: %w", err)
		}
		od.Matched = append(od.Matched, ref)
	}
	if err := mrows.Err(); err != nil {
		return OriginalDecision{}, fmt.Errorf("iterating matched decisions: %w", err)
	}
	if len(od.Matched) == 0 {
		return OriginalDecision{}, ErrOriginalDecisionUnavailable
	}
	return od, nil
}
