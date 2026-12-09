//go:build integration

package pipeline

import (
	"context"
	"database/sql"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/state"
)

// ARS-018 §13.9 K28 (b)–(c), K34 (i), K35, K36, K37 (b)–(e), K38 (Run Now) and
// K39: Stop, fault and resume paths around a failed-after-decision video. Real
// migrated SQLite, the real pipeline, executor and send guard, and contEnv's
// counting local provider. Stops are requested through Pipeline.StopRun from
// the executor's test seams (beforePlaylistClaim, beforeAdmissionWriter,
// afterFailedAction), so the point of the Stop is deterministic.

func (e *contEnv) exe() *Executor { return e.pipeline.executor.(*Executor) }

// runOnce starts and executes one scheduled run without asserting how it
// ended (a stopped or failed run is expected in several tests).
func (e *contEnv) runOnce(t *testing.T) int64 {
	t.Helper()
	r, err := e.pipeline.StartRun(e.ctx, state.RunTypeScheduled)
	require.NoError(t, err)
	e.pipeline.Execute(e.ctx, r.ID)
	return r.ID
}

func (e *contEnv) stopLatest(t *testing.T) {
	t.Helper()
	_, err := e.pipeline.StopRun(e.ctx, e.latestRun(t))
	require.NoError(t, err)
}

func (e *contEnv) decisionFor(t *testing.T, run, video int64, target string) int64 {
	t.Helper()
	return e.one(t, `SELECT d.id FROM route_decision d JOIN route_action a ON a.route_id=d.route_id
		WHERE d.run_id=? AND d.video_id=? AND d.decision='matched' AND a.target_playlist_id=?`, run, video, target)
}

func (e *contEnv) decisionOfRecord(t *testing.T, video int64) int64 {
	t.Helper()
	return e.one(t, `SELECT `+state.DecisionOfRecordRun+` FROM video v WHERE v.id=?`, video)
}

// openDeferred is the K15 shape: run R0 matches V and defers both targets for
// quota, so V is open with a pending item and no failure evidence.
func (e *contEnv) openDeferred(t *testing.T) (r0, video, item int64) {
	t.Helper()
	consumed, err := e.ledger.ConsumedToday(e.ctx)
	require.NoError(t, err)
	require.NoError(t, e.ledger.SetDailyLimit(e.ctx, consumed+49))
	r0 = e.scheduled(t)
	require.NoError(t, e.ledger.SetDailyLimit(e.ctx, 1_000_000))
	video = e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
	e.requireClass(t, video, state.VideoClassOpen)
	item = e.one(t, `SELECT id FROM deferred_item WHERE video_id=? AND status='pending'`, video)
	return r0, video, item
}

// claimDeferredAs creates a receiving run that claims a deferred item: a Run
// Now run (resumable by Run Now after a time limit) or a queue-retry run.
func (e *contEnv) claimDeferredAs(t *testing.T, item int64, runNow bool) (int64, queue.RetryGroupReceipt) {
	t.Helper()
	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning, ActionAuthorityVersion: 1}
	initiator := state.InitiatedByQueueRetry
	if runNow {
		initiator = state.InitiatedByRunNow
	}
	run.InitiatedBy = &initiator
	var err error
	run.ConfigVersionID, err = e.pipeline.versioner.ActiveVersionID(e.ctx)
	require.NoError(t, err)
	var receipt queue.RetryGroupReceipt
	require.NoError(t, e.qs.WithRetryTx(e.ctx, func(tx *sql.Tx) error {
		run.ID, err = e.stateStore.CreateGuardedMutationRunTx(e.ctx, tx, run, true)
		if err != nil {
			return err
		}
		var claimed bool
		receipt, _, claimed, err = e.qs.ClaimDeferredGroupReceiptTx(e.ctx, tx, item, run.ID, time.Now())
		if err != nil {
			return err
		}
		require.True(t, claimed)
		_, err = tx.ExecContext(e.ctx, `UPDATE run SET current_phase=? WHERE id=?`, string(PhaseActionExecution), run.ID)
		return err
	}))
	return run.ID, receipt
}

func (e *contEnv) interrupt(t *testing.T, run int64, runNow bool) {
	t.Helper()
	if runNow {
		require.NoError(t, e.stateStore.InterruptRunWithCause(e.ctx, run, "test: time limit", state.InterruptCauseTimeLimit))
		return
	}
	require.NoError(t, e.stateStore.InterruptRun(e.ctx, run, "test: process killed"))
}

func (e *contEnv) resume(t *testing.T, run int64, runNow bool) {
	t.Helper()
	if !runNow {
		require.NoError(t, e.pipeline.RecoverStartup(e.ctx))
		return
	}
	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	require.True(t, adm.Resumed())
	require.Equal(t, run, adm.RunID())
	adm.Execute(e.ctx)
}

// claimGuard makes the real send-guard claim a process makes just before its
// request (as K14 does), under the receipt the receiving run holds.
func (e *contEnv) claimGuard(t *testing.T, run, video, decision, decisionRun int64, target string) {
	t.Helper()
	receipt, err := e.qs.RetryGroupReceiptForRunVideo(e.ctx, run, video)
	require.NoError(t, err)
	claimed, _, err := e.stateStore.ClaimPlaylistSend(e.ctx, state.PlaylistSendClaim{RunID: run, VideoID: video, RouteDecisionID: decision,
		TargetPlaylistID: target, ActionType: "playlist_insert", AuthorizationID: "crashed-process", DecisionRunID: decisionRun,
		Origin: state.PlaylistSendRetry,
		RetryAuthority: func(ctx context.Context, tx *sql.Tx, _, _ int64) error {
			_, err := e.qs.ValidateRetryReceiptTx(ctx, tx, receipt)
			return err
		}}, time.Now().UTC())
	require.NoError(t, err)
	require.Equal(t, state.PlaylistClaimed, claimed)
}

// requireEvaluatedBy asserts that run evaluated V (its own route decisions).
func (e *contEnv) requireEvaluatedBy(t *testing.T, run, video int64) {
	t.Helper()
	require.Positive(t, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=?`, run, video), "run %d evaluates V", run)
}

// requireContinuedUnder asserts recv acted on V only under decision run r.
func (e *contEnv) requireContinuedUnder(t *testing.T, r, recv, video int64) {
	t.Helper()
	continued, err := e.stateStore.ListContinuedActions(e.ctx, recv, video)
	require.NoError(t, err)
	require.NotEmpty(t, continued, "run %d continues a decision", recv)
	for _, c := range continued {
		require.Equal(t, r, c.DecisionRunID)
	}
}

// --- K39: the receiving run's own decision (§13.4 amendment) ---

// ownDecisionSetup: retry run R2 claims open V, evaluates it (Lofi and
// Study) and is killed after the Lofi guard claim.
func (e *contEnv) ownDecisionSetup(t *testing.T, runNow bool) (r2, video int64) {
	t.Helper()
	_, video, item := e.openDeferred(t)
	r2, _ = e.claimDeferredAs(t, item, runNow)
	v, err := e.stateStore.GetVideo(e.ctx, video)
	require.NoError(t, err)
	_, err = e.pipeline.routeVideos(e.ctx, r2, []*state.Video{v})
	require.NoError(t, err)
	e.claimGuard(t, r2, video, e.decisionFor(t, r2, video, contLofi), r2, contLofi)
	e.interrupt(t, r2, runNow)
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	require.Equal(t, r2, e.decisionOfRecord(t, video))
	return r2, video
}

// K39 (a): startup recovery and Run Now resume R2. It takes the saved-decision
// path: no route decision, condition audit, duplicate match or metadata
// request, and each target is sent at most once. "Lofi" is vetoed by its guard
// and recorded not_attempted mutation_application_uncertain. Because the
// executor takes "Lofi" first and one pass returns at its first failure
// (executor.go), "Study" is not sent in this pass: it is recorded
// not_attempted prior_action_failed under R2's own decision, as the amended
// §13.9 item 45 (a) says.
func TestK39a_OwnDecisionResumeTakesSavedDecisionPath(t *testing.T) {
	for _, runNow := range []bool{false, true} {
		name := "startup"
		if runNow {
			name = "run_now"
		}
		t.Run(name, func(t *testing.T) {
			e := newContEnv(t)
			r2, video := e.ownDecisionSetup(t, runNow)
			decisions := e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=?`, r2, video)
			audits := e.one(t, `SELECT COUNT(*) FROM condition_audit a JOIN route_decision d ON d.id=a.route_decision_id WHERE d.run_id=? AND d.video_id=?`, r2, video)
			m := e.mark(t, video)

			e.resume(t, r2, runNow)

			require.Equal(t, decisions, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=?`, r2, video), "no new route decision")
			require.Equal(t, audits, e.one(t, `SELECT COUNT(*) FROM condition_audit a JOIN route_decision d ON d.id=a.route_decision_id WHERE d.run_id=? AND d.video_id=?`, r2, video), "no new condition audit")
			require.Equal(t, m.duplicates, e.one(t, `SELECT COUNT(*) FROM duplicate_match WHERE video_id=?`, video), "no duplicate match")
			for _, r := range e.server.RequestLog()[m.requests:] {
				require.NotContains(t, r.Path, "/videos", "no metadata request")
			}
			require.Zero(t, e.attemptsAt(contLofi), "Lofi is never sent")
			require.Zero(t, e.attemptsAt(contStudy), "Study is not sent in this pass")
			require.Equal(t, "not_attempted|mutation_application_uncertain", e.text(t, `SELECT outcome||'|'||outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r2, video, contLofi))
			require.Equal(t, e.decisionFor(t, r2, video, contLofi), e.one(t, `SELECT route_decision_id FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r2, video, contLofi),
				"saved-decision path: under R2's own decision")
			require.Equal(t, "not_attempted|prior_action_failed", e.text(t, `SELECT outcome||'|'||outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r2, video, contStudy))
			require.Equal(t, e.decisionFor(t, r2, video, contStudy), e.one(t, `SELECT route_decision_id FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r2, video, contStudy))
			require.Zero(t, countInsertions(e, contLofi))
			own, err := e.stateStore.ListContinuedActions(e.ctx, r2, video)
			require.NoError(t, err)
			require.Empty(t, own, "not a continuation of another run")
		})
	}
}

// K39 (c): the fail-closed backstop. R2's own decision is not saved as
// finished (action_authority_version 0, so evaluationFinished is false).
// Startup recovery and Run Now both refuse to resume such a run before
// dispatch, so the test calls processRetryVideo, the dispatch the backstop
// guards, directly on the running R2 with its exact receipt: nothing is sent,
// no route decision is written, and V is retained with
// original_decision_unavailable.
func TestK39c_OwnDecisionNotSavedFailsClosed(t *testing.T) {
	e := newContEnv(t)
	r2, video := e.ownDecisionSetup(t, false)
	e.exec(t, `UPDATE run SET status='running', interrupt_reason=NULL, action_authority_version=0 WHERE id=?`, r2)
	receipt, err := e.qs.RetryGroupReceiptForRunVideo(e.ctx, r2, video)
	require.NoError(t, err)
	decisions := e.one(t, `SELECT COUNT(*) FROM route_decision WHERE video_id=?`, video)
	m := e.mark(t, video)

	err = e.pipeline.processRetryVideo(context.WithValue(e.ctx, guardedRetryGroupKey{}, receipt), r2, video)

	require.NoError(t, err, "the retry-failure path retains V")
	require.Zero(t, e.allAttempts(), "nothing is sent")
	require.Equal(t, decisions, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE video_id=?`, video), "no route decision")
	for _, r := range e.server.RequestLog()[m.requests:] {
		require.NotContains(t, r.Path, "/videos", "no metadata request")
	}
	require.Equal(t, "failed", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	require.Contains(t, e.text(t, `SELECT error_message FROM run_video_outcome WHERE run_id=? AND video_id=?`, r2, video), "code=original_decision_unavailable")
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video))
}

// Advisory (review 2026-12-09): an own-decision video left at
// not_yet_evaluated (or evaluating) is not normalized. Normalization applies
// only to a continuation of another run's decision, so this video reaches the
// §13.4 fail-closed backstop: nothing is sent, nothing is evaluated, and V is
// retained with original_decision_unavailable. The state is seeded as the
// pre-§13 claim reset would leave it.
func TestOwnDecisionLeftUnevaluatedIsNotNormalized(t *testing.T) {
	for _, processing := range []string{"not_yet_evaluated", "evaluating"} {
		t.Run(processing, func(t *testing.T) {
			e := newContEnv(t)
			r2, video := e.ownDecisionSetup(t, false)
			e.exec(t, `UPDATE video SET processing_state=?, final_outcome='not_yet_evaluated' WHERE id=?`, processing, video)
			e.requireClass(t, video, state.VideoClassFailedAfterDecision)
			decisions := e.one(t, `SELECT COUNT(*) FROM route_decision WHERE video_id=?`, video)
			m := e.mark(t, video)

			require.NoError(t, e.pipeline.RecoverStartup(e.ctx))

			require.Zero(t, e.allAttempts(), "nothing is sent")
			require.Equal(t, decisions, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE video_id=?`, video), "no route decision")
			for _, r := range e.server.RequestLog()[m.requests:] {
				require.NotContains(t, r.Path, "/videos", "no metadata request")
			}
			require.Equal(t, "failed", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
			require.Contains(t, e.text(t, `SELECT error_message FROM run_video_outcome WHERE run_id=? AND video_id=?`, r2, video), "code=original_decision_unavailable")
		})
	}
}

// K39 (d): after (b) — the own receipt under a stored authorization stop,
// bound — the next new run claims V's queue row. V's decision of record (R2)
// is now another run's, so it continues under R2 through the cross-run path
// with no evaluation; Lofi stays vetoed by R2's guard.
func TestK39d_NextRunContinuesAfterOwnReceiptSettled(t *testing.T) {
	e := newContEnv(t)
	r2, video := e.ownDecisionSetup(t, false)
	e.exec(t, `UPDATE run SET dispatch_stop='authorization' WHERE id=?`, r2)
	require.NoError(t, e.pipeline.RecoverStartup(e.ctx))
	require.Zero(t, e.allAttempts(), "no provider request under the stop")
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=? AND target_playlist_id=?`, video, contLofi), "the guard stays")
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending'`, video), "V is queued again")
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	m := e.mark(t, video)

	next := e.runOnce(t)

	e.requireNoEvaluation(t, m, next, video)
	e.requireContinuedUnder(t, r2, next, video)
	require.Zero(t, e.attemptsAt(contLofi), "Lofi stays vetoed")
	require.Equal(t, e.decisionFor(t, r2, video, contLofi), e.one(t, `SELECT route_decision_id FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, next, video, contLofi))
}

// --- K34 (i): Stop during an in-flight send in a normal run ---

func TestK34i_StopDuringInFlightSendInNormalRun(t *testing.T) {
	for _, guardOnly := range []bool{false, true} {
		name := "failed uncertain row and guard"
		if guardOnly {
			name = "uncertain record fails: guard only"
		}
		t.Run(name, func(t *testing.T) {
			e := newContEnv(t)
			if guardOnly {
				e.exec(t, `CREATE TRIGGER k34_fault BEFORE INSERT ON executed_action WHEN NEW.outcome='failed' AND NEW.outcome_reason='mutation_application_uncertain' BEGIN SELECT RAISE(ABORT,'injected'); END`)
			}
			entered, release := make(chan struct{}), make(chan struct{})
			var once sync.Once
			e.server.setGate(func(req *http.Request) {
				if req.Method == http.MethodPost && strings.Contains(req.URL.Path, "playlistItems") {
					once.Do(func() { close(entered) })
					<-release
				}
			})
			r, err := e.pipeline.StartRun(e.ctx, state.RunTypeScheduled)
			require.NoError(t, err)
			done := make(chan struct{})
			go func() { e.pipeline.Execute(e.ctx, r.ID); close(done) }()
			select {
			case <-entered:
			case <-time.After(30 * time.Second):
				t.Fatal("the send never reached the provider")
			}
			_, err = e.pipeline.StopRun(e.ctx, r.ID)
			require.NoError(t, err)
			close(release)
			<-done
			e.server.setGate(nil)
			if guardOnly {
				e.exec(t, `DROP TRIGGER k34_fault`)
			}
			video := e.one(t, `SELECT id FROM video WHERE video_id='V1'`)

			if guardOnly {
				require.Zero(t, e.one(t, `SELECT COUNT(*) FROM executed_action WHERE video_id=? AND outcome='failed'`, video))
			} else {
				require.Equal(t, "failed|mutation_application_uncertain", e.text(t, `SELECT outcome||'|'||outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r.ID, video, contLofi))
			}
			require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=? AND target_playlist_id=?`, video, contLofi), "guard kept")
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=?`, video), "no Errors entry")
			require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending' AND deferral_reason='stopped_by_user'`, video))
			e.requireClass(t, video, state.VideoClassFailedAfterDecision)
			require.Equal(t, r.ID, e.decisionOfRecord(t, video))
			lofi := e.attemptsAt(contLofi)
			m := e.mark(t, video)

			next := e.runOnce(t)

			e.requireNoEvaluation(t, m, next, video)
			e.requireContinuedUnder(t, r.ID, next, video)
			require.Equal(t, lofi, e.attemptsAt(contLofi), "nothing is sent to Lofi")
			require.Equal(t, "not_attempted|mutation_application_uncertain", e.text(t, `SELECT outcome||'|'||outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, next, video, contLofi))
			require.NotEqual(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
		})
	}
}

// --- K35: Stop just after a failed send (normal and retry run) ---

func TestK35_StopJustAfterFailedSend(t *testing.T) {
	for _, retry := range []bool{false, true} {
		name := "normal run"
		if retry {
			name = "retry run continuing R"
		}
		t.Run(name, func(t *testing.T) {
			e := newContEnv(t)
			var r, video int64
			e.setMode(contLofi, contModePermanent)
			e.exe().afterFailedAction = func() { e.stopLatest(t) }
			if retry {
				e.exe().afterFailedAction = nil
				e.setMode(contLofi, "")
				r, video = e.failedAfterDecision(t, fadNotApplied)
				e.setMode(contLofi, contModePermanent)
				e.exe().afterFailedAction = func() { e.stopLatest(t) }
				entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
				require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
			} else {
				r = e.runOnce(t)
				video = e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
			}
			stopped := e.latestRun(t)
			e.exe().afterFailedAction = nil
			e.setMode(contLofi, "")

			require.Equal(t, "failed", e.text(t, `SELECT outcome FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, stopped, video, contLofi), "the failed row committed")
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=?`, video, stopped), "no sink from the stopped run")
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM executed_action WHERE run_id=? AND video_id=? AND outcome_reason='prior_action_failed'`, stopped, video), "no failure tail")
			require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending' AND deferral_reason='stopped_by_user'`, video))
			e.requireClass(t, video, state.VideoClassFailedAfterDecision)
			require.Equal(t, r, e.decisionOfRecord(t, video))
			m := e.mark(t, video)

			next := e.runOnce(t)

			e.requireNoEvaluation(t, m, next, video)
			e.requireContinuedUnder(t, r, next, video)
		})
	}
}

// --- K36: Stop before any send reaches admission: no evidence, evaluated ---

func TestK36_StopBeforeAdmissionLeavesVideoOpen(t *testing.T) {
	for _, tc := range []struct {
		name             string
		releasedGuardRow int64 // not_attempted rows with a NULL reason
		arm              func(e *contEnv, t *testing.T)
	}{
		{"(i) after the decision, before guard preparation", 0, func(e *contEnv, t *testing.T) {
			e.exe().beforePlaylistClaim = func() { e.stopLatest(t) }
		}},
		{"(ii) prepared guard cancelled before admission", 1, func(e *contEnv, t *testing.T) {
			e.exe().beforeAdmissionWriter = func() { e.stopLatest(t) }
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newContEnv(t)
			tc.arm(e, t)
			r := e.runOnce(t)
			e.exe().beforePlaylistClaim, e.exe().beforeAdmissionWriter = nil, nil
			video := e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
			require.Zero(t, e.allAttempts(), "nothing reached the provider")
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=?`, video), "no guard left")
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM executed_action WHERE video_id=? AND (outcome='failed' OR outcome_reason='mutation_application_uncertain')`, video))
			require.Equal(t, tc.releasedGuardRow, e.one(t, `SELECT COUNT(*) FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=? AND outcome='not_attempted' AND outcome_reason IS NULL`, r, video, contLofi),
				"the released guard's not_attempted row with a NULL reason (case ii only)")
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=?`, video))
			require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending' AND deferral_reason='stopped_by_user'`, video))
			e.requireClass(t, video, state.VideoClassOpen)

			next := e.scheduled(t)
			require.NotEqual(t, r, next)
			e.requireEvaluatedBy(t, next, video)
			require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
		})
	}
}

// --- K37 (b)–(e): run faults ---

// holdWriter takes the SQLite writer just before final admission. With
// releaseBeforeCleanup the hold ends before the executor's release
// transaction (the guard is released); otherwise it lasts past the bounded
// release (the guard is kept) and ends later in the background.
func (e *contEnv) holdWriter(t *testing.T, releaseBeforeCleanup bool) {
	t.Helper()
	x := e.exe()
	x.admissionBound = 200 * time.Millisecond
	var tx *sql.Tx
	var once sync.Once
	release := func() {
		once.Do(func() {
			if tx != nil {
				require.NoError(t, tx.Rollback())
			}
		})
	}
	t.Cleanup(release)
	x.beforeAdmissionWriter = func() {
		x.beforeAdmissionWriter = nil
		var err error
		tx, err = e.pipeline.db.BeginTx(e.ctx, nil)
		require.NoError(t, err)
		_, err = tx.Exec(`UPDATE run SET id = id WHERE id = -1`)
		require.NoError(t, err)
	}
	x.onAdmissionWriterUnavailable = func() {
		x.onAdmissionWriterUnavailable = nil
		if releaseBeforeCleanup {
			release()
			return
		}
		go func() { time.Sleep(6 * time.Second); release() }()
	}
}

func (e *contEnv) clearWriterHold() {
	x := e.exe()
	x.beforeAdmissionWriter, x.onAdmissionWriterUnavailable = nil, nil
	x.admissionBound = defaultAdmissionBound
}

// (b) An admission writer fault whose release fails (guard kept), in a retry
// run continuing R: the next claim continues under R.
func TestK37b_WriterFaultGuardKeptContinues(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	before := e.allAttempts()
	e.holdWriter(t, false)
	_ = e.pipeline.RetryQueueEntry(e.ctx, entry, true)
	e.clearWriterHold()
	require.Eventually(t, func() bool {
		return e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video)+e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending'`, video) > 0
	}, 20*time.Second, 50*time.Millisecond, "the claimed rows are queued again")
	require.Equal(t, e.decisionFor(t, r, video, contLofi), e.one(t, `SELECT route_decision_id FROM playlist_send_guard WHERE video_id=? AND target_playlist_id=?`, video, contLofi), "guard kept under R's decision")
	require.Equal(t, before, e.allAttempts(), "nothing was sent")
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	require.Equal(t, r, e.decisionOfRecord(t, video))
	m := e.mark(t, video)
	lofi := e.attemptsAt(contLofi)

	next := e.retryQueued(t, video)

	e.requireNoEvaluation(t, m, next, video)
	e.requireContinuedUnder(t, r, next, video)
	require.Equal(t, lofi, e.attemptsAt(contLofi), "Lofi is vetoed by the kept guard")
}

// retryQueued retries whichever queue row holds V and returns the run.
func (e *contEnv) retryQueued(t *testing.T, video int64) int64 {
	t.Helper()
	if e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video) > 0 {
		require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video), true))
	} else {
		require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, e.one(t, `SELECT id FROM deferred_item WHERE video_id=? AND status='pending'`, video), false))
	}
	return e.latestRun(t)
}

// (c) A released admission writer fault in a fresh run: the sweep writes an
// Errors entry from R; the next retry continues under R and completes.
func TestK37c_WriterFaultReleasedInFreshRunContinues(t *testing.T) {
	e := newContEnv(t)
	e.holdWriter(t, true)
	r := e.runOnce(t)
	e.clearWriterHold()
	video := e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
	require.Zero(t, e.allAttempts())
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=?`, video), "guard released")
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=? AND status='active'`, video, r), "the sweep's Errors entry from R")
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	m := e.mark(t, video)

	next := e.retryQueued(t, video)

	e.requireNoEvaluation(t, m, next, video)
	e.requireContinuedUnder(t, r, next, video)
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
}

// (d) The same in a retry run whose own evaluation made the decision: no
// evidence, so the next claim evaluates V again (permitted, ADR-038 §1).
func TestK37d_WriterFaultReleasedInRetryRunEvaluates(t *testing.T) {
	e := newContEnv(t)
	_, video, item := e.openDeferred(t)
	e.holdWriter(t, true)
	_ = e.pipeline.RetryQueueEntry(e.ctx, item, false)
	rr := e.latestRun(t)
	e.clearWriterHold()
	e.requireEvaluatedBy(t, rr, video)
	require.Zero(t, e.allAttempts())
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=?`, video, rr))
	e.requireClass(t, video, state.VideoClassOpen)

	next := e.retryQueued(t, video)

	require.NotEqual(t, rr, next)
	e.requireEvaluatedBy(t, next, video)
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
}

// (e) A fresh run decided V and then hit a run fault before any action (the
// guard insert fails): the run's sink writes an Errors entry from R; the next
// retry continues under R.
func TestK37e_RunFaultBeforeAnyActionContinues(t *testing.T) {
	e := newContEnv(t)
	e.exec(t, `CREATE TRIGGER k37e_fault BEFORE INSERT ON playlist_send_guard BEGIN SELECT RAISE(ABORT,'injected'); END`)
	r := e.runOnce(t)
	e.exec(t, `DROP TRIGGER k37e_fault`)
	video := e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
	require.Zero(t, e.allAttempts())
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM executed_action WHERE video_id=? AND outcome IN ('failed','succeeded')`, video), "no action was attempted")
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=? AND status='active'`, video, r))
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	m := e.mark(t, video)

	next := e.retryQueued(t, video)

	e.requireNoEvaluation(t, m, next, video)
	e.requireContinuedUnder(t, r, next, video)
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
}

// --- K28 (b), (c) ---

// (b) The user's retry is stopped after the claim and before any send. The
// claimed Errors entry is resolved and a stopped_by_user item is pending. The
// next new run continues under R.
func TestK28b_StoppedUserRetryHandsOverAndNextRunContinues(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	e.editConfiguration(t)
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	before := e.allAttempts()
	e.exe().beforePlaylistClaim = func() { e.exe().beforePlaylistClaim = nil; e.stopLatest(t) }
	require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
	stopped := e.latestRun(t)
	require.Equal(t, "stopped", e.text(t, `SELECT status FROM run WHERE id=?`, stopped))
	require.Equal(t, before, e.allAttempts(), "nothing was sent")
	require.Equal(t, "resolved", e.text(t, `SELECT status FROM error_entry WHERE id=?`, entry))
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending' AND deferral_reason='stopped_by_user'`, video))
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	m := e.mark(t, video)

	next := e.runOnce(t)

	e.requireNoEvaluation(t, m, next, video)
	e.requireContinuedUnder(t, r, next, video)
	require.Equal(t, 1, countInsertions(e, contLofi))
	require.Equal(t, 1, countInsertions(e, contStudy))
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
}

// (c) The process is killed after the claim and after a guard claim for
// "Lofi" under R's decision. Startup recovery continues V under R; Lofi is not
// sent again (uncertain), as in K14.
func TestK28c_KilledAfterGuardClaimContinuesUnderR(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	recv := e.claimAsOldCode(t, entry, video, "evaluated")
	e.exec(t, `UPDATE run SET status='running' WHERE id=?`, recv)
	e.claimGuard(t, recv, video, e.decisionFor(t, r, video, contLofi), r, contLofi)
	e.interrupt(t, recv, false)
	m := e.mark(t, video)
	lofi := e.attemptsAt(contLofi)

	require.NoError(t, e.pipeline.RecoverStartup(e.ctx))

	e.requireNoEvaluation(t, m, recv, video)
	require.Equal(t, lofi, e.attemptsAt(contLofi), "Lofi is not sent again")
	require.Equal(t, "not_attempted|mutation_application_uncertain", e.text(t, `SELECT outcome||'|'||outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, recv, video, contLofi))
	e.requireContinuedUnder(t, r, recv, video)
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	require.Equal(t, r, e.decisionOfRecord(t, video))
}

// --- K38, Run Now resume variant ---

func TestK38_RunNowResumeNormalizesAndContinues(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	e.editConfiguration(t)
	// A quota-deferred continuation leaves V failed_after_decision with a
	// pending item, which a Run Now run can claim.
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	e.setMode(contLofi, contModeQuota)
	require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
	e.setMode(contLofi, "")
	item := e.one(t, `SELECT id FROM deferred_item WHERE video_id=? AND status='pending'`, video)
	m := e.mark(t, video)
	recv, _ := e.claimDeferredAs(t, item, true)
	e.exec(t, `UPDATE video SET processing_state='not_yet_evaluated', final_outcome='not_yet_evaluated' WHERE id=?`, video) // the old claim reset
	e.interrupt(t, recv, true)

	e.resume(t, recv, true)

	e.requireNoEvaluation(t, m, recv, video)
	require.Equal(t, 1, countInsertions(e, contLofi))
	require.Equal(t, 1, countInsertions(e, contStudy))
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=?`, video, recv), "no new Errors entry")
	e.requireContinuedUnder(t, r, recv, video)
}
