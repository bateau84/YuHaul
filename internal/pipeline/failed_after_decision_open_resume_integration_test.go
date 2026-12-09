//go:build integration

package pipeline

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/state"
)

// ARS-018 §13.9 K32 (open-path regressions at pipeline level) and K33 (main-
// loop rule 2b through real resumes). Real migrated SQLite, the real pipeline,
// executor and send guard, and contEnv's counting local provider.

// failBeforeDeciding makes every route-decision write fail, so a run that
// reaches routing for V fails it before any decision is recorded.
func (e *contEnv) failBeforeDeciding(t *testing.T) func() {
	t.Helper()
	e.exec(t, `CREATE TRIGGER k32_no_decision BEFORE INSERT ON route_decision BEGIN SELECT RAISE(ABORT,'injected routing fault'); END`)
	return func() { e.exec(t, `DROP TRIGGER k32_no_decision`) }
}

// K32: a video that failed before any production decision, and a video that
// was deferred by R and then failed before deciding in R2, stay open and are
// evaluated under the receiving run on the user's retry. (K15, K1 and K2 are
// the existing tests.)
func TestK32_OpenVideosAreEvaluatedOnUserRetry(t *testing.T) {
	t.Run("failed before any decision", func(t *testing.T) {
		e := newContEnv(t)
		restore := e.failBeforeDeciding(t)
		r := e.runOnce(t)
		restore()
		video := e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
		require.Zero(t, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE video_id=?`, video), "no decision was recorded")
		require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=? AND status='active'`, video, r))
		e.requireClass(t, video, state.VideoClassOpen)

		recv := e.retryQueued(t, video)

		e.requireEvaluatedBy(t, recv, video)
		require.Equal(t, int64(2), e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=? AND decision='matched'`, recv, video))
		continued, err := e.stateStore.ListContinuedActions(e.ctx, recv, video)
		require.NoError(t, err)
		require.Empty(t, continued, "nothing is continued")
		require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	})
	t.Run("deferred by R, then failed before deciding in R2", func(t *testing.T) {
		e := newContEnv(t)
		r0, video, item := e.openDeferred(t)
		restore := e.failBeforeDeciding(t)
		require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, item, false))
		r2 := e.latestRun(t)
		restore()
		require.Zero(t, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=?`, r2, video), "R2 decided nothing")
		require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=? AND status='active'`, video, r2))
		require.Equal(t, r0, e.decisionOfRecord(t, video), "R's deferral is still the decision of record")
		e.requireClass(t, video, state.VideoClassOpen)

		recv := e.retryQueued(t, video)

		require.NotEqual(t, r2, recv)
		e.requireEvaluatedBy(t, recv, video)
		continued, err := e.stateStore.ListContinuedActions(e.ctx, recv, video)
		require.NoError(t, err)
		require.Empty(t, continued, "R's deferred decision is not continued")
		require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	})
}

// K33: an older run R′ has its own matched decision for V and is interrupted
// after deciding and before acting (so no outcome of its own drops V). V is
// handed to a newer run through a requeued_by_user item (seeded: the BR-037
// re-queue writes this row, but its preview requires the run to be ended,
// which would make R′ unresumable). R2, the user's retry of that item,
// evaluates V and fails it
// ("Lofi" refused, guard kept), so V is failed_after_decision under R2. The
// user dismisses V's Errors entry, so no queue row holds V. R′ then resumes,
// by Run Now and separately by startup recovery: rule 2b drops V, with no
// transition, decision, outcome, action, queue change or provider request.
// (R2 is completed and cannot resume; "a resumed R keeps V" is the filter-level
// TestK33_MainLoopFilterDropsFailedAfterDecisionOfAnotherRun.)
func TestK33_ResumedOlderRunDropsFailedAfterDecisionVideo(t *testing.T) {
	for _, runType := range []state.RunType{state.RunTypeManual, state.RunTypeScheduled} {
		name := "startup recovery"
		if runType == state.RunTypeManual {
			name = "run now resume"
		}
		t.Run(name, func(t *testing.T) {
			e := newContEnv(t)
			p := e.pipeline

			// 1. R′ matches V to both routes and is interrupted before acting.
			older, err := p.StartRun(e.ctx, runType)
			require.NoError(t, err)
			vs, err := p.phaseDiscovery(e.ctx, older.ID)
			require.NoError(t, err)
			vs, err = p.phaseExclusion(e.ctx, older.ID, vs)
			require.NoError(t, err)
			require.NoError(t, p.phaseDuplicateDetection(e.ctx, older.ID, vs))
			routed, err := p.phaseRouting(e.ctx, older.ID, vs)
			require.NoError(t, err)
			require.Len(t, routed, 1)
			video := routed[0].ID
			require.NoError(t, e.stateStore.SetRunPhase(e.ctx, older.ID, string(PhaseActionExecution)))
			e.interrupt(t, older.ID, runType == state.RunTypeManual)
			e.requireClass(t, video, state.VideoClassOpen)

			// 2. R2 claims V, evaluates it, and "Lofi" fails (guard kept).
			e.exec(t, `INSERT INTO deferred_item(video_id,run_id,deferral_reason,status) VALUES(?,?,'requeued_by_user','pending')`, video, older.ID)
			item := e.one(t, `SELECT id FROM deferred_item WHERE video_id=? AND status='pending'`, video)
			e.setMode(contLofi, contModePermanent)
			require.NoError(t, p.RetryQueueEntry(e.ctx, item, false))
			r2 := e.latestRun(t)
			e.setMode(contLofi, "")
			e.requireEvaluatedBy(t, r2, video)
			e.requireClass(t, video, state.VideoClassFailedAfterDecision)
			require.Equal(t, r2, e.decisionOfRecord(t, video))
			require.Positive(t, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=? AND decision='matched'`, older.ID, video), "R′ has its own matched decision")

			// 3. The user dismisses V's Errors entry: no queue row holds V.
			require.NoError(t, e.qs.DismissErrorEntry(e.ctx, e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)))
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status IN ('active','retrying')`, video)+
				e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status IN ('pending','retrying')`, video))

			// 4. R′ resumes. Rule 2b drops V.
			before := videoRowsDump(t, p.db, video)
			sends := e.allAttempts()
			e.resume(t, older.ID, runType == state.RunTypeManual)

			ended, err := e.stateStore.GetRun(e.ctx, older.ID)
			require.NoError(t, err)
			require.Equal(t, state.RunStatusCompleted, ended.Status, "reason: %v", ended.InterruptReason)
			require.Equal(t, sends, e.allAttempts(), "no provider request for V")
			require.Equal(t, before, videoRowsDump(t, p.db, video), "R′ wrote nothing for V")
			e.requireClass(t, video, state.VideoClassFailedAfterDecision)
			require.Equal(t, r2, e.decisionOfRecord(t, video))
		})
	}
}
