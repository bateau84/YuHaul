package pipeline

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/state"
)

// Discovery saves each uploads page as it is read (ADR-042). This file owns
// what the run does with that saved work when it cannot process it
// (ARS-024 §8, §9).

// handedOffClause excludes a video this run has already handed to the queue
// (ARS-024 §9.0, F1): its work has an owner, the pending queue item, so no
// terminal sweep or handoff gives it a second one.
const handedOffClause = `
	  AND NOT EXISTS (SELECT 1 FROM deferred_item h
	    WHERE h.video_id = v.id AND h.run_id = ?1
	      AND h.status = 'pending' AND h.retry_run_id IS NULL
	      AND h.deferral_reason IN ('discovery_processing_pending','quota_exhausted','authorization_pending'))`

// nativePendingClause selects this run's own discoveries still waiting for
// evaluation: not_yet_evaluated in the run and no route decision in it.
const nativePendingClause = `v.discovered_in_run_id = ?1
	  AND EXISTS (SELECT 1 FROM run_video_outcome o WHERE o.run_id = ?1 AND o.video_id = v.id AND o.final_outcome = 'not_yet_evaluated')
	  AND NOT EXISTS (SELECT 1 FROM route_decision r WHERE r.run_id = ?1 AND r.video_id = v.id)`

// discoveryHandoffReason maps the run's effective dispatch stop to the queue
// reason of a discovery handoff (ARS-024 §9.1).
func discoveryHandoffReason(stop quota.DispatchStop) queue.DeferredReason {
	switch stop {
	case quota.StopQuota:
		return queue.DeferredReasonQuotaExhausted
	case quota.StopAuthorization:
		return queue.DeferredReasonAuthorizationPending
	}
	return queue.DeferredReasonDiscoveryProcessingPending
}

// effectiveStop reads the run's effective dispatch stop before a retention
// transaction. A read failure is not a quota or authorization stop.
func (p *Pipeline) effectiveStop(ctx context.Context) quota.DispatchStop {
	if p.ledger == nil {
		return quota.StopNone
	}
	stop, err := p.ledger.RunDispatchStop(ctx)
	if err != nil {
		// The handoff still happens, with the generic reason; the failed read
		// is not lost.
		p.logger.WarnContext(ctx, "dispatch stop unreadable for failure retention; using discovery_processing_pending",
			"diagnostic", diag.Encode(err, "unknown", "retain_failure"))
		return quota.StopNone
	}
	return stop
}

// failureRetention returns the retention function for a failed run: it reads
// the effective stop now, then picks the sweep by the stored phase inside the
// retention transaction.
func (p *Pipeline) failureRetention(ctx context.Context, runID int64, reason string) func(context.Context, *queue.Store, *sql.Tx) error {
	stop := p.effectiveStop(ctx)
	return func(retainCtx context.Context, qs *queue.Store, tx *sql.Tx) error {
		return sweepForFailure(retainCtx, qs, tx, runID, reason, stop)
	}
}

// sweepForFailure picks the retention for a failed production run by its
// stored phase, read inside the retention transaction (ARS-024 §9.1): in
// discovery, or with no phase stored, the run's saved discoveries go to the
// Deferred queue; in any later phase sweepStrandedWork applies unchanged.
func sweepForFailure(ctx context.Context, qs *queue.Store, tx *sql.Tx, runID int64, reason string, stop quota.DispatchStop) error {
	var phase sql.NullString
	if err := tx.QueryRowContext(ctx, `SELECT current_phase FROM run WHERE id = ?`, runID).Scan(&phase); err != nil {
		return fmt.Errorf("read phase of run %d: %w", runID, err)
	}
	if phase.Valid && phase.String != string(PhaseDiscovery) {
		return sweepStrandedWork(ctx, qs, tx, runID, reason)
	}
	return sweepDiscoveryFailure(ctx, qs, tx, runID, reason, stop)
}

// sweepDiscoveryFailure is sweepStrandedWork for a run that failed in
// discovery: claimed retry work is requeued as before, the run's own saved
// discoveries are handed off with a queue reason taken from the effective
// stop, and anything else goes to its retained sink.
func sweepDiscoveryFailure(ctx context.Context, qs *queue.Store, tx *sql.Tx, runID int64, reason string, stop quota.DispatchStop) error {
	unfinished, err := unfinishedRunMembersTx(ctx, tx, runID)
	if err != nil {
		return err
	}
	native, err := nativePendingTx(ctx, tx, runID)
	if err != nil {
		return err
	}
	var handoff []int64
	for _, m := range unfinished {
		switch {
		case m.retryOwned:
			if err := qs.RequeueRetryGroupTx(ctx, tx, m.videoID, runID); err != nil {
				return err
			}
		case native[m.videoID]:
			handoff = append(handoff, m.videoID)
		default:
			if _, err := qs.RetainRunSinkTx(ctx, tx, m.videoID, runID, queue.ErrorCategoryRuntime, "run stopped before this video finished", reason); err != nil {
				return err
			}
		}
	}
	_, err = qs.HandOffDiscoveredTx(ctx, tx, runID, discoveryHandoffReason(stop), handoff)
	return err
}

// nativePendingTx returns this run's saved discoveries still waiting for
// evaluation, excluding those already handed off.
func nativePendingTx(ctx context.Context, tx *sql.Tx, runID int64) (map[int64]bool, error) {
	rows, err := tx.QueryContext(ctx, `SELECT v.id FROM video v WHERE `+nativePendingClause+handedOffClause, runID)
	if err != nil {
		return nil, fmt.Errorf("select saved discoveries of run %d: %w", runID, err)
	}
	defer rows.Close()
	out := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scan saved discovery: %w", err)
		}
		out[id] = true
	}
	return out, rows.Err()
}

// handOffAtTimeLimit hands the saved discoveries of a run whose time limit
// ended it during discovery to the queue before the interruption is written
// (ARS-024 §9.3). A run stopped by its time limit is resumed only by the next
// Run Now press, and its resumed execution claims no queue items, so without
// this the saved videos would wait for a user action. On failure the
// interruption is still written and the run keeps ownership.
func (p *Pipeline) handOffAtTimeLimit(ctx context.Context, runID int64) {
	finalizeCtx, cancel := runFinalizationContext(ctx)
	defer cancel()
	err := func() error {
		qs, err := queue.NewStore(p.db)
		if err != nil {
			return err
		}
		return qs.WithRetryTx(finalizeCtx, func(tx *sql.Tx) error {
			var phase sql.NullString
			if err := tx.QueryRowContext(finalizeCtx, `SELECT current_phase FROM run WHERE id = ?`, runID).Scan(&phase); err != nil {
				return err
			}
			if phase.Valid && phase.String != string(PhaseDiscovery) {
				return nil
			}
			native, err := nativePendingTx(finalizeCtx, tx, runID)
			if err != nil {
				return err
			}
			ids := make([]int64, 0, len(native))
			for id := range native {
				ids = append(ids, id)
			}
			_, err = qs.HandOffDiscoveredTx(finalizeCtx, tx, runID, queue.DeferredReasonDiscoveryProcessingPending, ids)
			return err
		})
	}()
	if err != nil {
		p.logger.ErrorContext(ctx, "discovery: time-limit handoff failed", "run_id", runID,
			"diagnostic", diag.Encode(err, "discovery", "retain_failure"))
	}
}

// readyOwnDiscoveries is the readiness check before a production pass
// evaluates (ARS-024 §8). Discovery's enrichment is best effort, so a saved
// video may lack route inputs. Each video's inputs are made current; a video
// whose inputs cannot be had is deferred to the queue instead of being
// evaluated on listing data. It returns the videos that may be evaluated.
//
// Interruption comes first: if the run's context ended, or the fetch reports
// an interruption, nothing is written and the context error is returned.
func (p *Pipeline) readyOwnDiscoveries(ctx context.Context, runID int64, videos []*state.Video) ([]*state.Video, error) {
	fetcher, ok := p.meta.(evaluationFetcher)
	if !ok {
		return videos, nil
	}
	// Only videos still waiting for their first evaluation are checked; a
	// resumed pass keeps any other member unchanged.
	var waiting, others []*state.Video
	for _, v := range videos {
		if v.ProcessingState == state.VideoStateNotYetEvaluated {
			waiting = append(waiting, v)
		} else {
			others = append(others, v)
		}
	}
	if len(waiting) == 0 {
		return videos, nil
	}
	videos = waiting
	routes, err := p.productionRoutes(ctx, runID)
	if err != nil {
		return nil, fmt.Errorf("load routes for readiness: %w", err)
	}
	reqs := make([]metadata.InputRequirement, 0, len(videos))
	for _, v := range videos {
		reqs = append(reqs, inputRequirement(routes, v.VideoID))
	}
	statuses := make(map[string]metadata.FetchStatus, len(videos))
	if p.executionBinding == nil {
		// No binding: no fetch. A video whose inputs are not already current
		// waits for authorization.
		for i, v := range videos {
			m, err := p.meta.GetDisplayMetadata(ctx, v.VideoID)
			if err != nil && !errors.Is(err, metadata.ErrNotFound) {
				return nil, err
			}
			if inputsSupplied(m, reqs[i]) {
				statuses[v.VideoID] = metadata.FetchCurrent
			} else {
				statuses[v.VideoID] = metadata.FetchAuthorizationPending
			}
		}
	} else {
		out, err := fetcher.FetchForEvaluation(ctx, *p.executionBinding, reqs)
		if ctxErr := ctx.Err(); ctxErr != nil {
			return nil, ctxErr
		}
		if err != nil {
			var fault *metadata.ReadFaultError
			if errors.As(err, &fault) {
				qs, qerr := p.retryStore()
				if qerr != nil {
					return nil, errors.Join(err, qerr)
				}
				return nil, p.failClosed(ctx, qs, runID, err)
			}
			return nil, fmt.Errorf("fetch inputs for evaluation: %w", err)
		}
		if out.Read != nil && out.Read.Interruption != nil {
			return nil, out.Read.Interruption
		}
		statuses = out.Statuses
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	kept := append(make([]*state.Video, 0, len(videos)+len(others)), others...)
	deferred := 0
	for _, v := range videos {
		status := statuses[v.VideoID]
		var outcomeReason string
		var queueReason queue.DeferredReason
		switch status {
		case metadata.FetchCurrent, metadata.FetchFetched:
			kept = append(kept, v)
			continue
		case metadata.FetchQuotaRefused:
			outcomeReason, queueReason = "quota_exhausted", queue.DeferredReasonQuotaExhausted
		case metadata.FetchRateLimited:
			outcomeReason, queueReason = "api_rate_limited", queue.DeferredReasonAPIRateLimited
		case metadata.FetchAuthorizationPending:
			outcomeReason, queueReason = "authorization_pending", queue.DeferredReasonAuthorizationPending
		default: // unusable, failed, absent, or no status
			outcomeReason, queueReason = "metadata_unavailable", queue.DeferredReasonDiscoveryProcessingPending
		}
		if err := p.retainNative(ctx, runID, v.ID, outcomeReason, queueReason); err != nil {
			return nil, err
		}
		deferred++
		p.broadcastVideo(runID, v, state.FinalOutcomeDeferred, false)
	}
	if deferred > 0 {
		p.logger.InfoContext(ctx, "saved discoveries deferred before evaluation", "run_id", runID, "deferred", deferred, "kept", len(kept))
	}
	return kept, nil
}

// retainNative defers one of this run's own discoveries before evaluation in
// one transaction: the run outcome becomes deferred with outcomeReason, the
// video gets one due pending queue item unless it already has one, and the
// run's counters are recomputed (ARS-024 §8).
func (p *Pipeline) retainNative(ctx context.Context, runID, videoID int64, outcomeReason string, queueReason queue.DeferredReason) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	qs, err := p.retryStore()
	if err != nil {
		return err
	}
	return qs.WithRetryTx(ctx, func(tx *sql.Tx) error {
		if _, err := p.machine.TransitionRunVideoStateTx(ctx, tx, runID, videoID,
			state.VideoStateNotYetEvaluated, state.VideoStateEvaluating, state.FinalOutcomeNotYetEvaluated, nil, nil); err != nil {
			return err
		}
		if _, err := p.machine.TransitionRunVideoStateTx(ctx, tx, runID, videoID,
			state.VideoStateEvaluating, state.VideoStateDeferred, state.FinalOutcomeDeferred, &outcomeReason, nil); err != nil {
			return err
		}
		var pending bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM deferred_item WHERE video_id = ? AND status = 'pending')`, videoID).Scan(&pending); err != nil {
			return err
		}
		if !pending {
			if _, err := qs.CreateDeferredItemTx(ctx, tx, &queue.DeferredItem{
				VideoID: videoID, RunID: runID, Reason: queueReason,
				Status: queue.DeferredStatusPending, CreatedAt: time.Now().UTC(),
			}); err != nil {
				return err
			}
		}
		return p.stateStore.RecomputeRunCountersTx(ctx, tx, runID)
	})
}
