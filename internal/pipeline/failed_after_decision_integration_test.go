//go:build integration

package pipeline

import (
	"bytes"
	"database/sql"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/state"
)

// BR-043 AC6–AC7: a retry of a failed video completes its original decision
// (ADR-038, ARS-018 §13.9). Real migrated SQLite, the real pipeline, executor
// and send guard, and the counting local provider of contEnv. The example:
// run R matched V to "Lofi" (PLjazz) and "Study" (PLsecond); the additions
// failed; then the routes are edited so V matches nothing and an exclusion
// would exclude V's channel.

const (
	fadNotApplied = "not_applied" // Lofi failed, Study not_attempted prior_action_failed (K26 case a)
	fadBothFailed = "both_failed" // both failed as not applied (K26 case b)
	fadGuardKept  = "guard_kept"  // the product shape: Lofi's uncertain attempt keeps its guard
)

// failedAfterDecision runs R with a provider failure on "Lofi" and returns R
// and V. The product keeps the send guard for every non-quota provider
// failure (ARS-021), so the "not applied" cases release it and clear the
// uncertain reason in the seed; that is the state a failure known not to have
// applied leaves, and the K26 precondition (no guard) is asserted.
func (e *contEnv) failedAfterDecision(t *testing.T, shape string) (r, video int64) {
	t.Helper()
	e.setMode(contLofi, contModePermanent)
	r = e.scheduled(t)
	e.setMode(contLofi, "")
	video = e.one(t, `SELECT id FROM video WHERE video_id='V1'`)
	require.Equal(t, "failed", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	require.Equal(t, "prior_action_failed", e.text(t, `SELECT outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r, video, contStudy))
	switch shape {
	case fadNotApplied, fadBothFailed:
		e.exec(t, `DELETE FROM playlist_send_guard WHERE video_id=?`, video)
		e.exec(t, `UPDATE executed_action SET outcome_reason=NULL WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r, video, contLofi)
		if shape == fadBothFailed {
			e.exec(t, `UPDATE executed_action SET outcome='failed', outcome_reason=NULL WHERE run_id=? AND video_id=? AND target_playlist_id=?`, r, video, contStudy)
		}
		require.Zero(t, e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=?`, video))
	case fadGuardKept:
		require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=? AND target_playlist_id=?`, video, contLofi))
	}
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=? AND status='active'`, video, r))
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	return r, video
}

func (e *contEnv) requireClass(t *testing.T, video int64, want state.VideoClass) {
	t.Helper()
	class, _, err := state.ClassifyVideoTx(e.ctx, e.pipeline.db, video)
	require.NoError(t, err)
	require.Equal(t, want, class)
}

// editConfiguration disables every route and adds a channel exclusion, so a
// fresh evaluation of V would match nothing.
func (e *contEnv) editConfiguration(t *testing.T) {
	t.Helper()
	e.disableRoutes(t)
	channel := e.text(t, `SELECT channel_id FROM video WHERE video_id='V1'`)
	e.exec(t, `INSERT INTO route_exclusion(route_id,exclusion_type,exclusion_value) SELECT id,'channel',? FROM route`, channel)
}

// evaluationMark captures what "no evaluation" is measured against.
type evaluationMark struct {
	requests   int
	duplicates int64
}

func (e *contEnv) mark(t *testing.T, video int64) evaluationMark {
	t.Helper()
	return evaluationMark{requests: len(e.server.RequestLog()), duplicates: e.one(t, `SELECT COUNT(*) FROM duplicate_match WHERE video_id=?`, video)}
}

// requireNoEvaluation: the receiving run wrote no route_decision,
// condition_audit or duplicate_match row for V and fetched no metadata.
func (e *contEnv) requireNoEvaluation(t *testing.T, m evaluationMark, recv, video int64) {
	t.Helper()
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=?`, recv, video), "no route decision")
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM condition_audit a JOIN route_decision d ON d.id=a.route_decision_id WHERE d.run_id=? AND d.video_id=?`, recv, video), "no condition audit")
	require.Equal(t, m.duplicates, e.one(t, `SELECT COUNT(*) FROM duplicate_match WHERE video_id=?`, video), "no duplicate match")
	for _, r := range e.server.RequestLog()[m.requests:] {
		require.NotContains(t, r.Path, "/videos", "V's metadata is not fetched")
	}
}

func (e *contEnv) latestRun(t *testing.T) int64 {
	t.Helper()
	return e.one(t, `SELECT MAX(id) FROM run`)
}

// requireCompletedUnderR is the K26 assertion set.
func (e *contEnv) requireCompletedUnderR(t *testing.T, m evaluationMark, r, recv, video int64, rAttempts int) {
	t.Helper()
	e.requireNoEvaluation(t, m, recv, video)
	require.Equal(t, 1, countInsertions(e, contLofi), "exactly one Lofi insert")
	require.Equal(t, 1, countInsertions(e, contStudy), "exactly one Study insert")
	for _, target := range []string{contLofi, contStudy} {
		want := e.one(t, `SELECT d.id FROM route_decision d JOIN route_action a ON a.route_id=d.route_id WHERE d.run_id=? AND d.video_id=? AND d.decision='matched' AND a.target_playlist_id=?`, r, video, target)
		require.Equal(t, want, e.one(t, `SELECT route_decision_id FROM executed_action WHERE video_id=? AND target_playlist_id=? AND outcome='succeeded'`, video, target), "%s under R's decision", target)
		require.Equal(t, recv, e.one(t, `SELECT run_id FROM executed_action WHERE video_id=? AND target_playlist_id=? AND outcome='succeeded'`, video, target))
	}
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM run_video_outcome WHERE run_id=? AND video_id=?`, recv, video))
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status IN ('active','retrying')`, video), "no active Errors row")
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status IN ('pending','retrying')`, video), "no active deferred row")
	continued, err := e.stateStore.ListContinuedActions(e.ctx, recv, video)
	require.NoError(t, err)
	succeeded := 0
	for _, c := range continued {
		require.Equal(t, r, c.DecisionRunID)
		if c.Outcome == state.ActionOutcomeSucceeded {
			succeeded++
		}
	}
	require.Equal(t, 2, succeeded, "both sends are listed as continued actions of R")
	own, err := e.stateStore.ListContinuedActions(e.ctx, r, video)
	require.NoError(t, err)
	require.Empty(t, own, "R lists no continued actions")
	require.Equal(t, rAttempts, e.routeActionAttempts(t, r), "R's statistics do not change")
	require.GreaterOrEqual(t, e.routeActionAttempts(t, recv), 2, "the receiving run counts both attempts")
}

func countInsertions(e *contEnv, playlist string) int {
	n := 0
	for _, i := range e.server.Insertions() {
		if i.PlaylistID == playlist {
			n++
		}
	}
	return n
}

// K26 (AC6–AC7), path (i): the user's Errors-queue retry. Path (ii): an
// automatic retry, reached through a deferred item. Here the item is the
// quota deferral of the user's continuation (the first send refused for
// quota, so V has no success and stays failed_after_decision); the next
// scheduled run claims it.
func TestK26_RetryCompletesOriginalDecision(t *testing.T) {
	for _, shape := range []string{fadNotApplied, fadBothFailed} {
		t.Run(shape+"/user_retry", func(t *testing.T) {
			e := newContEnv(t)
			r, video := e.failedAfterDecision(t, shape)
			e.editConfiguration(t)
			rAttempts := e.routeActionAttempts(t, r)
			m := e.mark(t, video)
			entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)

			require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))

			e.requireCompletedUnderR(t, m, r, e.latestRun(t), video, rAttempts)
		})
		t.Run(shape+"/automatic_retry", func(t *testing.T) {
			e := newContEnv(t)
			r, video := e.failedAfterDecision(t, shape)
			e.editConfiguration(t)
			rAttempts := e.routeActionAttempts(t, r)
			m := e.mark(t, video)
			entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)

			e.setMode(contLofi, contModeQuota)
			require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
			first := e.latestRun(t)
			e.setMode(contLofi, "")
			require.Equal(t, "deferred", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
			require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending'`, video))
			e.requireClass(t, video, state.VideoClassFailedAfterDecision)
			e.requireNoEvaluation(t, m, first, video)

			recv := e.scheduled(t)
			e.requireCompletedUnderR(t, m, r, recv, video, rAttempts)
		})
	}
}

// K28 (a): the user's retry sends "Lofi"; "Study" is refused for quota. The
// next scheduled run sends only "Study" under R's decision.
func TestK28a_QuotaAfterFirstSendThenNextRunCompletes(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	e.editConfiguration(t)
	m := e.mark(t, video)
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	e.setMode(contStudy, contModeQuota)
	require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
	e.setMode(contStudy, "")
	require.Equal(t, "deferred", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	e.requireClass(t, video, state.VideoClassPartlyDone)

	recv := e.scheduled(t)
	e.requireNoEvaluation(t, m, recv, video)
	require.Equal(t, 1, countInsertions(e, contLofi))
	require.Equal(t, 1, countInsertions(e, contStudy))
	require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	continued, err := e.stateStore.ListContinuedActions(e.ctx, recv, video)
	require.NoError(t, err)
	for _, c := range continued {
		require.Equal(t, r, c.DecisionRunID)
	}
}

// K29 (AC6, unreadable decision): nothing is sent, nothing is evaluated, V
// stays failed with original_decision_unavailable and one active Errors
// entry, on a user retry and again on a second one.
func TestK29_UnreadableOriginalDecision(t *testing.T) {
	for _, tc := range []struct {
		name  string
		spoil func(t *testing.T, e *contEnv, r, video int64)
	}{
		{"configuration row removed", func(t *testing.T, e *contEnv, r, _ int64) {
			e.exec(t, `UPDATE run SET config_version_id=NULL WHERE id=?`, r)
		}},
		{"snapshot route without a decision row (prefix)", func(t *testing.T, e *contEnv, r, video int64) {
			// R also evaluated the third route "Rock" (not_matched); an
			// interrupted evaluation would have left only the prefix.
			e.exec(t, `DELETE FROM route_decision WHERE run_id=? AND video_id=? AND decision='not_matched'`, r, video)
		}},
		{"matched route has no target", func(t *testing.T, e *contEnv, r, _ int64) {
			id := e.one(t, `SELECT config_version_id FROM run WHERE id=?`, r)
			e.exec(t, `UPDATE config_version SET snapshot=json_set(snapshot,'$.routes[1].actions',json('[]')) WHERE id=?`, id)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newContEnv(t)
			_, err := router.NewStore(e.pipeline.db).CreateRoute(e.ctx, &router.Route{Name: "Rock", EvaluationOrder: 3, IsEnabled: true, ConditionComposition: "AND",
				Conditions: []router.RouteCondition{{ConditionIndex: 0, Field: "title", Operator: "contains", Value: "rock"}},
				Actions:    []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: "PLrock"}}})
			require.NoError(t, err)
			r, video := e.failedAfterDecision(t, fadNotApplied)
			require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM route_decision WHERE run_id=? AND video_id=? AND decision='not_matched'`, r, video))
			tc.spoil(t, e, r, video)
			m := e.mark(t, video)
			attempts := e.allAttempts()
			for i := 0; i < 2; i++ {
				entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
				require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
				recv := e.latestRun(t)
				require.Equal(t, attempts, e.allAttempts(), "zero sends")
				e.requireNoEvaluation(t, m, recv, video)
				require.Equal(t, "failed", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
				require.Contains(t, e.text(t, `SELECT error_message FROM run_video_outcome WHERE run_id=? AND video_id=?`, recv, video), "code=original_decision_unavailable")
				require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video))
			}
		})
	}
}

// K30 (send safety): (a) R's failed "Lofi" attempt left its guard (the product
// shape). The user's retry sends nothing for "Lofi", records it not_attempted
// mutation_application_uncertain, and V stays failed in Errors with no
// evaluation. (b) a version-0 R: the legacy veto refuses; nothing is sent.
func TestK30_SendSafety(t *testing.T) {
	t.Run("held guard", func(t *testing.T) {
		e := newContEnv(t)
		_, video := e.failedAfterDecision(t, fadGuardKept)
		e.editConfiguration(t)
		m := e.mark(t, video)
		attempts := e.allAttempts()
		entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
		require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
		recv := e.latestRun(t)
		require.Equal(t, attempts, e.allAttempts(), "nothing is sent")
		e.requireNoEvaluation(t, m, recv, video)
		require.Equal(t, "mutation_application_uncertain", e.text(t, `SELECT outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, recv, video, contLofi))
		require.Equal(t, "not_attempted", e.text(t, `SELECT outcome FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, recv, video, contLofi))
		require.Equal(t, "failed", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
		require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video))
		e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	})
	t.Run("version-0 decision run", func(t *testing.T) {
		e := newContEnv(t)
		r, video := e.failedAfterDecision(t, fadNotApplied)
		e.exec(t, `UPDATE run SET action_authority_version=0, mutation_safety_version=0 WHERE id=?`, r)
		attempts := e.allAttempts()
		entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
		require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, entry, true))
		require.Equal(t, attempts, e.allAttempts(), "the legacy veto refuses; nothing is sent")
		require.Equal(t, "failed", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	})
}

// K34 (ii) (F1): a Stop during an in-flight continuation send. The provider
// holds the "Lofi" insert; the user stops the retry run after admission. The
// next new run classifies V failed_after_decision under R, evaluates nothing,
// sends nothing to "Lofi" (guard veto) and V stays retained.
func TestK34_StopDuringInFlightContinuationSend(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	e.editConfiguration(t)
	m := e.mark(t, video)
	g := holdPlaylistInserts(e.server)
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	done := make(chan error, 1)
	go func() { done <- e.pipeline.RetryQueueEntry(e.ctx, entry, true) }()
	select {
	case <-g.entered:
	case err := <-done:
		t.Fatalf("retry returned before the send: %v", err)
	case <-time.After(30 * time.Second):
		t.Fatal("the send never reached the provider")
	}
	recv := e.latestRun(t)
	_, err := e.pipeline.StopRun(e.ctx, recv)
	require.NoError(t, err)
	g.releaseAfterAbandon(t)
	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(30 * time.Second):
		t.Fatal("retry did not return")
	}
	g.settle(t)
	e.server.setGate(nil)

	require.Equal(t, "mutation_application_uncertain", e.text(t, `SELECT outcome_reason FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, recv, video, contLofi))
	require.Equal(t, "failed", e.text(t, `SELECT outcome FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, recv, video, contLofi))
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM playlist_send_guard WHERE video_id=? AND target_playlist_id=?`, video, contLofi), "guard kept")
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=?`, video, recv), "no Errors entry from the stopped run")
	require.Equal(t, int64(1), e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending' AND deferral_reason='stopped_by_user'`, video))
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	require.Equal(t, r, e.one(t, `SELECT `+state.DecisionOfRecordRun+` FROM video v WHERE v.id=?`, video))
	lofiPosts := e.attemptsAt(contLofi)

	next := e.scheduled(t)
	e.requireNoEvaluation(t, m, next, video)
	require.Equal(t, lofiPosts, e.attemptsAt(contLofi), "nothing is sent to Lofi")
	require.Equal(t, "not_attempted", e.text(t, `SELECT outcome FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, next, video, contLofi))
	require.NotEqual(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
	require.False(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video)+e.one(t, `SELECT COUNT(*) FROM deferred_item WHERE video_id=? AND status='pending'`, video) == 0, "V stays retained")
}

// K37 (a) (F1): in a retry run continuing R, "Lofi" fails and the
// prior_action_failed write for "Study" fails, so the error is run-stopping
// and the sweep re-queues the claimed rows with no Errors entry. The next
// claim continues under R and sends "Study"; "Lofi" is held by its guard.
func TestK37a_RunStoppingFaultInContinuation(t *testing.T) {
	e := newContEnv(t)
	r, video := e.failedAfterDecision(t, fadNotApplied)
	e.editConfiguration(t)
	m := e.mark(t, video)
	e.exec(t, `CREATE TRIGGER k37_fault BEFORE INSERT ON executed_action WHEN NEW.outcome_reason='prior_action_failed' BEGIN SELECT RAISE(ABORT,'injected'); END`)
	e.setMode(contLofi, contModePermanent)
	entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
	_ = e.pipeline.RetryQueueEntry(e.ctx, entry, true)
	recv := e.latestRun(t)
	e.exec(t, `DROP TRIGGER k37_fault`)
	e.setMode(contLofi, "")
	require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=?`, video, recv), "no Errors entry from the faulted run")
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	require.Equal(t, r, e.one(t, `SELECT `+state.DecisionOfRecordRun+` FROM video v WHERE v.id=?`, video))
	e.requireNoEvaluation(t, m, recv, video)

	// The claimed rows are queued again; take whichever row holds V.
	var id int64
	var errorQueue bool
	if n := e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND status='active'`, video); n > 0 {
		id, errorQueue = e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video), true
	} else {
		id = e.one(t, `SELECT id FROM deferred_item WHERE video_id=? AND status='pending'`, video)
	}
	lofi := e.attemptsAt(contLofi)
	require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, id, errorQueue))
	next := e.latestRun(t)
	e.requireNoEvaluation(t, m, next, video)
	require.Equal(t, lofi, e.attemptsAt(contLofi), "Lofi is held by its guard")
	require.Equal(t, "not_attempted", e.text(t, `SELECT outcome FROM executed_action WHERE run_id=? AND video_id=? AND target_playlist_id=?`, next, video, contLofi))
}

// K38 (F3): a claim made by the old code (reset to not_yet_evaluated) is in
// flight at the upgrade. On resume the normalization moves V to evaluated
// under the exact receipt and the continuation sends under R, with no
// evaluation, no invalid transition and no new Errors entry. Variant
// "evaluating". Variant: the receipt was removed before the resume.
func TestK38_ClaimInFlightAtUpgrade(t *testing.T) {
	for _, tc := range []struct {
		name, state string
		removed     bool
	}{
		{"not_yet_evaluated", "not_yet_evaluated", false},
		{"evaluating", "evaluating", false},
		{"receipt removed", "not_yet_evaluated", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newContEnv(t)
			r, video := e.failedAfterDecision(t, fadNotApplied)
			e.editConfiguration(t)
			m := e.mark(t, video)
			entry := e.one(t, `SELECT id FROM error_entry WHERE video_id=? AND status='active'`, video)
			recv := e.claimAsOldCode(t, entry, video, tc.state)
			if tc.removed {
				require.NoError(t, e.qs.DismissErrorEntry(e.ctx, entry))
			}
			attempts := e.allAttempts()
			require.NoError(t, e.pipeline.RecoverStartup(e.ctx))
			e.requireNoEvaluation(t, m, recv, video)
			if tc.removed {
				require.Equal(t, attempts, e.allAttempts(), "nothing is sent")
				require.Equal(t, tc.state, e.text(t, `SELECT processing_state FROM video WHERE id=?`, video), "nothing is normalized")
				return
			}
			require.Equal(t, 1, countInsertions(e, contLofi))
			require.Equal(t, 1, countInsertions(e, contStudy))
			require.Equal(t, "accepted", e.text(t, `SELECT final_outcome FROM video WHERE id=?`, video))
			require.Zero(t, e.one(t, `SELECT COUNT(*) FROM error_entry WHERE video_id=? AND run_id=?`, video, recv), "no new Errors entry")
			continued, err := e.stateStore.ListContinuedActions(e.ctx, recv, video)
			require.NoError(t, err)
			for _, c := range continued {
				require.Equal(t, r, c.DecisionRunID)
			}
		})
	}
}

// claimAsOldCode creates a receiving run that owns V's Errors claim, leaves V
// at the given state (as the pre-§13 claim reset did) and interrupts the run.
func (e *contEnv) claimAsOldCode(t *testing.T, entry, video int64, processing string) int64 {
	t.Helper()
	versioner := config.NewService(router.NewStore(e.pipeline.db), config.NewStore(e.pipeline.db))
	run := &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning, ActionAuthorityVersion: 1}
	initiator := state.InitiatedByQueueRetry
	run.InitiatedBy = &initiator
	var err error
	run.ConfigVersionID, err = versioner.ActiveVersionID(e.ctx)
	require.NoError(t, err)
	require.NoError(t, e.qs.WithRetryTx(e.ctx, func(tx *sql.Tx) error {
		run.ID, err = e.stateStore.CreateGuardedMutationRunTx(e.ctx, tx, run, true)
		if err != nil {
			return err
		}
		var claimed bool
		if _, _, claimed, err = e.qs.ClaimErrorGroupReceiptTx(e.ctx, tx, entry, run.ID, time.Now()); err != nil {
			return err
		}
		require.True(t, claimed)
		if _, err = tx.ExecContext(e.ctx, `UPDATE run SET current_phase=? WHERE id=?`, string(PhaseActionExecution), run.ID); err != nil {
			return err
		}
		_, err = tx.ExecContext(e.ctx, `UPDATE video SET processing_state=?, final_outcome='not_yet_evaluated' WHERE id=?`, processing, video)
		return err
	}))
	require.NoError(t, e.stateStore.InterruptRun(e.ctx, run.ID, "test: in flight at upgrade"))
	return run.ID
}

func (e *contEnv) insertDecision(t *testing.T, run, video, route int64, order int) int64 {
	t.Helper()
	res, err := e.pipeline.db.ExecContext(e.ctx, `INSERT INTO route_decision(run_id,video_id,route_id,decision,evaluation_order) VALUES(?,?,?,'matched',?)`, run, video, route, order)
	require.NoError(t, err)
	id, err := res.LastInsertId()
	require.NoError(t, err)
	return id
}

// K33 (rule 2b, main-loop filter): an older run R′ with its own matched
// decision for V does not route V once V is failed_after_decision under a
// newer decision run R, even after the user dismissed V's Errors entry. R
// itself keeps V.
func TestK33_MainLoopFilterDropsFailedAfterDecisionOfAnotherRun(t *testing.T) {
	e := newContEnv(t)
	older, video := e.failedAfterDecision(t, fadNotApplied) // R′, with its own matched decision
	res, err := e.pipeline.db.ExecContext(e.ctx, `INSERT INTO run (started_at, run_type, status, action_authority_version, mutation_safety_version, config_version_id) SELECT ?, 'manual', 'completed', 1, 1, config_version_id FROM run WHERE id=?`, time.Now().UTC(), older)
	require.NoError(t, err)
	r, err := res.LastInsertId()
	require.NoError(t, err)
	e.insertDecision(t, r, video, e.routeID, 1)
	e.insertDecision(t, r, video, e.studyID, 2)
	e.exec(t, `INSERT INTO error_entry(video_id,run_id,error_category,error_message,status) VALUES(?,?,'runtime','m','active')`, video, r)
	// The user dismisses every Errors entry.
	e.exec(t, `UPDATE error_entry SET status='dismissed' WHERE video_id=?`, video)
	e.requireClass(t, video, state.VideoClassFailedAfterDecision)
	require.Equal(t, r, e.one(t, `SELECT `+state.DecisionOfRecordRun+` FROM video v WHERE v.id=?`, video))

	v, err := e.stateStore.GetVideo(e.ctx, video)
	require.NoError(t, err)
	kept, err := e.pipeline.withoutUnroutableVideos(e.ctx, older, []*state.Video{v})
	require.NoError(t, err)
	require.Empty(t, kept, "R′ drops V")
	kept, err = e.pipeline.withoutUnroutableVideos(e.ctx, r, []*state.Video{v})
	require.NoError(t, err)
	require.Len(t, kept, 1, "R keeps V")
}

// inFlightSendGate holds every playlist insert at the provider so a test can
// Stop the run while a send is in flight. The scenario is "the provider never
// answered before the Stop", so the gate releases only after the client has
// abandoned the request; releasing earlier lets a success response race the
// cancellation, and the executor rightly records a send that succeeded.
type inFlightSendGate struct {
	server                      *mockYouTubeServer
	entered, abandoned, release chan struct{}
	enteredOnce, abandonedOnce  sync.Once
}

func holdPlaylistInserts(server *mockYouTubeServer) *inFlightSendGate {
	g := &inFlightSendGate{server: server, entered: make(chan struct{}), abandoned: make(chan struct{}), release: make(chan struct{})}
	server.setGate(func(req *http.Request) {
		if req.Method != http.MethodPost || !strings.Contains(req.URL.Path, "playlistItems") {
			return
		}
		// net/http only notices a client closing the connection (and cancels
		// req.Context()) once the request body has been read. Buffer it so the
		// handler still sees the body.
		body, _ := io.ReadAll(req.Body)
		req.Body = io.NopCloser(bytes.NewReader(body))
		g.enteredOnce.Do(func() { close(g.entered) })
		select {
		case <-req.Context().Done():
			g.abandonedOnce.Do(func() { close(g.abandoned) })
		case <-g.release:
		}
		<-g.release
	})
	return g
}

// releaseAfterAbandon waits until the client has abandoned a held send, then
// lets the provider answer.
func (g *inFlightSendGate) releaseAfterAbandon(t *testing.T) {
	t.Helper()
	defer close(g.release)
	select {
	case <-g.abandoned:
	case <-time.After(30 * time.Second):
		t.Fatal("Stop did not abandon the in-flight send")
	}
}

// settle waits until the provider has finished serving the released sends, so
// their attempts are recorded before the test snapshots them. Call it after
// the run has returned, when the pipeline issues no further requests.
func (g *inFlightSendGate) settle(t *testing.T) {
	t.Helper()
	if !g.server.waitHandled(30 * time.Second) {
		t.Fatal("the provider never finished the released send")
	}
}
