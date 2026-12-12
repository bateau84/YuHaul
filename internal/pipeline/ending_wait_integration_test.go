//go:build integration

package pipeline

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/state"
)

// Tests for ADR-045 (ARS-013 §2.2.1, §8.3 A12–A21): an admission never refuses
// because of a production run whose terminal state is already committed. The
// holder is paused in afterRunEnded, which the terminal-commit observer calls
// at the commit itself, before the writer's read-back or recompute.

// logSink captures the pipeline's JSON log lines.
type logSink struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (s *logSink) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buf.Write(p)
}

// lines returns the decoded lines whose msg is msg.
func (s *logSink) lines(msg string) []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []map[string]any
	for _, l := range strings.Split(strings.TrimSpace(s.buf.String()), "\n") {
		var m map[string]any
		if json.Unmarshal([]byte(l), &m) == nil && m["msg"] == msg {
			out = append(out, m)
		}
	}
	return out
}

func (e *runNowEnv) captureAdmissionLogs() *logSink {
	s := &logSink{}
	e.pipeline.logger = slog.New(slog.NewJSONHandler(s, &slog.HandlerOptions{Level: slog.LevelDebug}))
	return s
}

const (
	msgWaited    = "production admission waited for an ended run"
	msgStill     = "production admission still waiting for an ended run"
	msgStalled   = "production admission ended-run wait exceeded its bound"
	msgRefused   = "production admission refused"
	msgAbandoned = "production admission abandoned"
)

type pressResult struct {
	adm *RunNowAdmission
	err error
}

// press starts AdmitRunNow in a goroutine.
func (e *runNowEnv) press(ctx context.Context) <-chan pressResult {
	out := make(chan pressResult, 1)
	go func() {
		adm, err := e.pipeline.AdmitRunNow(ctx)
		out <- pressResult{adm, err}
	}()
	return out
}

func requireNotReturned[T any](t *testing.T, ch <-chan T, d time.Duration, what string) {
	t.Helper()
	select {
	case v := <-ch:
		t.Fatalf("%s returned while the ended holder still held the gate: %+v", what, v)
	case <-time.After(d):
	}
}

func receive[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(60 * time.Second):
		t.Fatalf("%s did not return", what)
		panic("unreachable")
	}
}

// endingSeam pauses the holder at the first terminal commit of a run and,
// from inside the pause, checks the row and presses Run Now.
type endingSeam struct {
	once      sync.Once
	endedRun  int64
	seen      string // status read on the pool from inside the hook
	calls     atomic.Int32
	pressed   <-chan pressResult
	hookErr   error
	pauseFor  time.Duration
	pauseOpen chan struct{} // if non-nil, the hook waits for it instead
	ready     chan struct{} // closed once the press is started and checked
}

func (e *runNowEnv) installSeam(t *testing.T, s *endingSeam) {
	t.Helper()
	s.ready = make(chan struct{})
	e.pipeline.afterRunEnded = func(runID int64) {
		s.calls.Add(1)
		s.once.Do(func() {
			s.endedRun = runID
			if err := e.db().QueryRow(`SELECT status FROM run WHERE id = ?`, runID).Scan(&s.seen); err != nil {
				s.hookErr = err
			}
			s.pressed = e.press(e.ctx)
			select {
			case r := <-s.pressed:
				s.hookErr = errors.Join(s.hookErr, errors.New("press returned while the holder was paused: "+errString(r.err)))
				ch := make(chan pressResult, 1)
				ch <- r
				s.pressed = ch
				close(s.ready)
				return
			case <-time.After(50 * time.Millisecond):
			}
			close(s.ready)
			if s.pauseOpen != nil {
				<-s.pauseOpen
			} else {
				time.Sleep(s.pauseFor)
			}
		})
	}
	t.Cleanup(func() { e.pipeline.afterRunEnded = nil })
}

func errString(err error) string {
	if err == nil {
		return "<nil>"
	}
	return err.Error()
}

// admitted checks the press after the holder released the gate, then runs the
// admitted run to its end.
func (e *runNowEnv) admitted(t *testing.T, s *endingSeam) *RunNowAdmission {
	t.Helper()
	require.NoError(t, s.hookErr)
	r := receive(t, s.pressed, "the press")
	require.NoError(t, r.err, "a press after an ended haul is never refused")
	return r.adm
}

func (e *runNowEnv) requireWaitedOnce(t *testing.T, logs *logSink, action string, ended int64) {
	t.Helper()
	waited := logs.lines(msgWaited)
	require.Len(t, waited, 1)
	require.Equal(t, action, waited[0]["action"])
	require.EqualValues(t, ended, waited[0]["ended_run_id"])
	require.Empty(t, logs.lines(msgRefused))
}

// A21: the debugger's regression. A press made at the moment run N's row reads
// completed is not refused; it waits and is admitted after the release.
func TestA21_RunNowRightAfterCompletedCommit(t *testing.T) {
	e := newRunNowEnv(t)
	s := &endingSeam{pauseFor: 100 * time.Millisecond}
	e.installSeam(t, s)
	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	adm.Execute(e.ctx)
	require.Equal(t, string(state.RunStatusCompleted), s.seen)
	next := e.admitted(t, s)
	require.False(t, next.Resumed())
	require.NotEqual(t, adm.RunID(), next.RunID())
	next.Release()
}

// A12: every ending marks the run at its terminal commit, and a press made
// there waits and is admitted, never refused.
func TestA12_EndingMatrix(t *testing.T) {
	t.Run("a completed through Execute", func(t *testing.T) {
		e := newRunNowEnv(t)
		logs := e.captureAdmissionLogs()
		s := &endingSeam{pauseFor: 50 * time.Millisecond}
		e.installSeam(t, s)
		adm, err := e.pipeline.AdmitRunNow(e.ctx)
		require.NoError(t, err)
		adm.Execute(e.ctx)
		require.Equal(t, "completed", s.seen)
		next := e.admitted(t, s)
		require.False(t, next.Resumed())
		next.Release()
		e.requireWaitedOnce(t, logs, admissionRunNow, adm.RunID())
	})
	t.Run("b completed through RetryQueueEntry", func(t *testing.T) {
		e := newRunNowEnv(t)
		adm, done := e.stalledRunNow(t)
		e.stop(t, adm.RunID(), StopAccepted)
		waitDone(t, done)
		v3, err := e.stateStore.GetVideoByExternalID(e.ctx, "V3")
		require.NoError(t, err)
		var itemID int64
		require.NoError(t, e.db().QueryRow(`SELECT id FROM deferred_item WHERE video_id=? AND status='pending'`, v3.ID).Scan(&itemID))
		qs, err := queue.NewStore(e.db())
		require.NoError(t, err)
		e.pipeline.queueStore = qs
		e.stallOn()
		logs := e.captureAdmissionLogs()
		s := &endingSeam{pauseFor: 50 * time.Millisecond}
		e.installSeam(t, s)
		require.NoError(t, e.pipeline.RetryQueueEntry(e.ctx, itemID, false))
		require.Equal(t, "completed", s.seen)
		next := e.admitted(t, s)
		next.Release()
		e.requireWaitedOnce(t, logs, admissionRunNow, s.endedRun)
		require.NotEqual(t, adm.RunID(), s.endedRun)
	})
	t.Run("e interrupted at the time limit resumes the same run", func(t *testing.T) {
		e := newRunNowEnv(t)
		logs := e.captureAdmissionLogs()
		s := &endingSeam{pauseFor: 50 * time.Millisecond}
		e.installSeam(t, s)
		e.stallOn("V2")
		adm := e.interruptedAtLimit(t, testLimit)
		require.Equal(t, "interrupted", s.seen)
		e.stallOn()
		next := e.admitted(t, s)
		require.True(t, next.Resumed())
		require.Equal(t, adm.RunID(), next.RunID())
		next.Release()
		e.requireWaitedOnce(t, logs, admissionRunNow, adm.RunID())
	})
	t.Run("g stopped through settleStop", func(t *testing.T) {
		e := newRunNowEnv(t)
		adm, done := e.stalledRunNow(t)
		logs := e.captureAdmissionLogs()
		s := &endingSeam{pauseFor: 50 * time.Millisecond}
		e.installSeam(t, s)
		e.stop(t, adm.RunID(), StopAccepted)
		waitDone(t, done)
		require.Equal(t, "stopped", s.seen)
		next := e.admitted(t, s)
		next.Release()
		e.requireWaitedOnce(t, logs, admissionRunNow, adm.RunID())
	})
	// The remaining endings are driven through their finalizer on a run that
	// holds the gate exactly as executeHeld does: registered, holder of the
	// gate, and with the observer the entry points install.
	direct := []struct {
		name   string
		status string
		end    func(ctx context.Context, p *Pipeline, runID int64)
	}{
		{"c failed through retainThenFail", "failed", func(ctx context.Context, p *Pipeline, id int64) {
			p.retainThenFail(ctx, id, "diag:v1 phase=unknown operation=unknown code=test", "", p.failureRetention(ctx, id, "x"))
		}},
		{"d failed through finalizeFailedRun", "failed", func(ctx context.Context, p *Pipeline, id int64) {
			p.finalizeFailedRun(ctx, id, "diag:v1 phase=unknown operation=unknown code=test")
		}},
		{"f interrupted with no cause", "interrupted", func(ctx context.Context, p *Pipeline, id int64) {
			p.interruptAuthorityRun(ctx, id, "diag:v1 phase=unknown operation=unknown code=test")
		}},
	}
	for _, tc := range direct {
		t.Run(tc.name, func(t *testing.T) {
			e := newRunNowEnv(t)
			logs := e.captureAdmissionLogs()
			s := &endingSeam{pauseFor: 50 * time.Millisecond}
			e.installSeam(t, s)
			id := e.holdAsExecuting(t, func(ctx context.Context, id int64) { tc.end(ctx, e.pipeline, id) })
			require.Equal(t, tc.status, s.seen)
			next := e.admitted(t, s)
			next.Release()
			e.requireWaitedOnce(t, logs, admissionRunNow, id)
		})
	}
}

// holdAsExecuting creates a production run, takes the gate for it as Execute
// does, registers its control, installs the observer, runs end, then
// unregisters and releases in executeHeld's order.
func (e *runNowEnv) holdAsExecuting(t *testing.T, end func(ctx context.Context, runID int64)) int64 {
	t.Helper()
	run, err := e.pipeline.StartRun(e.ctx, state.RunTypeManual)
	require.NoError(t, err)
	e.pipeline.unregisterRun(run.ID) // StartRun's control; Execute registers its own
	e.pipeline.gate.Lock(run.ID)
	ctx := e.pipeline.withEndedMark(e.ctx)
	e.pipeline.registerRun(run.ID)
	end(ctx, run.ID)
	e.pipeline.finishRun(ctx, run.ID)
	e.pipeline.gate.Unlock()
	return run.ID
}

// A13: a holder still working gives an immediate refusal with its run ID.
func TestA13_WorkingHolderRefusesAtOnce(t *testing.T) {
	e := newRunNowEnv(t)
	logs := e.captureAdmissionLogs()
	e.stallOn("V1")
	other, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(e.ctx)
	done := startExecution(func() { other.Execute(ctx) })
	<-e.blocked
	start := time.Now()
	_, err = e.pipeline.AdmitRunNow(e.ctx)
	require.ErrorIs(t, err, ErrProductionRunActive)
	require.Less(t, time.Since(start), time.Second)
	refused := logs.lines(msgRefused)
	require.Len(t, refused, 1)
	require.EqualValues(t, other.RunID(), refused[0]["holder_run_id"])
	require.Empty(t, logs.lines(msgWaited))
	require.True(t, e.pipeline.ProductionRunActive())
	require.True(t, e.pipeline.ExecutingRuns()[other.RunID()])
	cancel()
	waitDone(t, done)
}

// A14: a holder with no registered run is refused at once with holder 0.
func TestA14_HolderWithoutRunRefusesAtOnce(t *testing.T) {
	t.Run("gate held without a run", func(t *testing.T) {
		e := newRunNowEnv(t)
		logs := e.captureAdmissionLogs()
		e.pipeline.gate.Lock(0)
		_, err := e.pipeline.AdmitRunNow(e.ctx)
		e.pipeline.gate.Unlock()
		require.ErrorIs(t, err, ErrProductionRunActive)
		refused := logs.lines(msgRefused)
		require.Len(t, refused, 1)
		require.EqualValues(t, 0, refused[0]["holder_run_id"])
	})
	t.Run("discard paused in its transaction", func(t *testing.T) {
		e := newRunNowEnv(t)
		runID := e.unusableRun(t)
		logs := e.captureAdmissionLogs()
		qs, err := queue.NewStore(e.db())
		require.NoError(t, err)
		inTx, resume := make(chan struct{}), make(chan struct{})
		e.pipeline.discardTx = func(ctx context.Context, body func(*sql.Tx) error) error {
			close(inTx)
			<-resume
			return qs.WithRetryTx(ctx, body)
		}
		discarded := make(chan error, 1)
		go func() { _, err := e.pipeline.DiscardRun(e.ctx, runID); discarded <- err }()
		<-inTx
		// The discard holds the initiation section, so a press would queue
		// there; probe the gate as an admission does with a separate action.
		require.ErrorIs(t, e.pipeline.acquireForAdmission(e.ctx, admissionRequeue), ErrProductionRunActive)
		close(resume)
		require.NoError(t, receive(t, discarded, "discard"))
		refused := logs.lines(msgRefused)
		require.Len(t, refused, 1)
		require.EqualValues(t, 0, refused[0]["holder_run_id"])
	})
}

// A15: a long wait logs WARN once and is still admitted, never refused.
func TestA15_LongWaitWarnsAndIsAdmitted(t *testing.T) {
	e := newRunNowEnv(t)
	logs := e.captureAdmissionLogs()
	e.pipeline.endingWarnAfter = 100 * time.Millisecond
	s := &endingSeam{pauseFor: time.Second}
	e.installSeam(t, s)
	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	done := startExecution(func() { adm.Execute(e.ctx) })
	receive(t, s.ready, "the seam")
	time.Sleep(450 * time.Millisecond)
	require.Len(t, logs.lines(msgStill), 1)
	require.Empty(t, logs.lines(msgRefused))
	waitDone(t, done)
	next := e.admitted(t, s)
	next.Release()
	waited := logs.lines(msgWaited)
	require.Len(t, waited, 1)
	require.Equal(t, "WARN", waited[0]["level"])
	require.GreaterOrEqual(t, waited[0]["waited_us"].(float64), float64(time.Second.Microseconds()))
	require.Len(t, logs.lines(msgStill), 1)
}

// A15b: an ended holder that never releases gives ErrProductionEndingStalled
// at the bound, with an ERROR, and the press never holds the gate.
func TestA15b_StalledHolderGivesEndingStalled(t *testing.T) {
	e := newRunNowEnv(t)
	logs := e.captureAdmissionLogs()
	e.pipeline.endingWarnAfter = 50 * time.Millisecond
	e.pipeline.endingBound = 300 * time.Millisecond
	s := &endingSeam{pauseOpen: make(chan struct{})}
	e.installSeam(t, s)
	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	done := startExecution(func() { adm.Execute(e.ctx) })
	<-s.ready
	runs := e.count(t, `SELECT COUNT(*) FROM run`)
	r := receive(t, s.pressed, "the stalled press")
	require.ErrorIs(t, r.err, ErrProductionEndingStalled)
	require.NotErrorIs(t, r.err, ErrProductionRunActive)
	require.Len(t, logs.lines(msgStill), 1)
	stalled := logs.lines(msgStalled)
	require.Len(t, stalled, 1)
	require.Equal(t, "ERROR", stalled[0]["level"])
	require.EqualValues(t, 300, stalled[0]["bound_ms"])
	held, holder, ended, _ := e.pipeline.gate.state()
	require.True(t, held && ended)
	require.Equal(t, adm.RunID(), holder, "the stalled holder keeps the gate alone")
	require.Equal(t, runs, e.count(t, `SELECT COUNT(*) FROM run`), "nothing was written")
	close(s.pauseOpen)
	waitDone(t, done)
	next, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	next.Release()
}

// A16: cancelling a waiting press returns the context error and nothing else.
func TestA16_CancelWhileWaiting(t *testing.T) {
	e := newRunNowEnv(t)
	logs := e.captureAdmissionLogs()
	pause, ready := make(chan struct{}), make(chan struct{})
	var pressed <-chan pressResult
	var cancelPress context.CancelFunc
	e.pipeline.afterRunEnded = func(int64) {
		ctx, cancel := context.WithCancel(e.ctx)
		cancelPress = cancel
		pressed = e.press(ctx)
		close(ready)
		<-pause
	}
	t.Cleanup(func() { e.pipeline.afterRunEnded = nil })
	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	done := startExecution(func() { adm.Execute(e.ctx) })
	receive(t, ready, "the hook")
	require.False(t, e.pipeline.ProductionRunActive())
	runs := e.count(t, `SELECT COUNT(*) FROM run`)
	requireNotReturned(t, pressed, 50*time.Millisecond, "the press")
	cancelPress()
	r := receive(t, pressed, "the cancelled press")
	require.ErrorIs(t, r.err, context.Canceled)
	require.Nil(t, r.adm)
	require.Len(t, logs.lines(msgAbandoned), 1)
	held, holder, _, _ := e.pipeline.gate.state()
	require.True(t, held)
	require.Equal(t, adm.RunID(), holder, "the press never held the gate")
	close(pause)
	waitDone(t, done)
	require.Equal(t, runs, e.count(t, `SELECT COUNT(*) FROM run`))
}

// A16b: an admission queued behind a waiting press on the initiation section
// gives up when its context ends and changes nothing.
func TestA16b_QueuedAdmissionCancels(t *testing.T) {
	e := newRunNowEnv(t)
	s := &endingSeam{pauseFor: 500 * time.Millisecond}
	e.installSeam(t, s)
	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	done := startExecution(func() { adm.Execute(e.ctx) })
	require.Eventually(t, func() bool { return len(e.pipeline.initiationSem()) == 1 }, 30*time.Second, time.Millisecond)
	runs := e.count(t, `SELECT COUNT(*) FROM run`)

	ctx, cancel := context.WithCancel(e.ctx)
	queuedPress := e.press(ctx)
	queuedDiscard := make(chan error, 1)
	go func() { _, err := e.pipeline.DiscardRun(ctx, adm.RunID()); queuedDiscard <- err }()
	requireNotReturned(t, queuedPress, 20*time.Millisecond, "the queued press")
	cancel()
	require.ErrorIs(t, receive(t, queuedPress, "queued press").err, context.Canceled)
	require.ErrorIs(t, receive(t, queuedDiscard, "queued discard"), context.Canceled)
	require.Equal(t, runs, e.count(t, `SELECT COUNT(*) FROM run`))
	waitDone(t, done)
	next := e.admitted(t, s)
	next.Release()
}

// A17: no mark without a proven commit; a repeated mark is harmless.
func TestA17_MarkOnlyAtACommit(t *testing.T) {
	t.Run("a terminal UPDATE fails on both attempts", func(t *testing.T) {
		e := newRunNowEnv(t)
		_, err := e.db().Exec(`CREATE TRIGGER t_no_complete BEFORE UPDATE OF status ON run WHEN NEW.status = 'completed'
			BEGIN SELECT RAISE(ABORT, 'no completion'); END`)
		require.NoError(t, err)
		marks := atomic.Int32{}
		e.pipeline.afterRunEnded = func(int64) { marks.Add(1) }
		t.Cleanup(func() { e.pipeline.afterRunEnded = nil })
		var refused error
		id := e.holdAsExecuting(t, func(ctx context.Context, id int64) {
			e.pipeline.completeRun(ctx, id)
			_, refused = e.pipeline.AdmitRunNow(e.ctx)
		})
		require.Zero(t, marks.Load())
		require.Equal(t, state.RunStatusRunning, e.run(t, id).Status)
		require.ErrorIs(t, refused, ErrProductionRunActive)
	})
	t.Run("b zero rows with a stop marker", func(t *testing.T) {
		e := newRunNowEnv(t)
		marks := atomic.Int32{}
		e.pipeline.afterRunEnded = func(int64) { marks.Add(1) }
		t.Cleanup(func() { e.pipeline.afterRunEnded = nil })
		e.holdAsExecuting(t, func(ctx context.Context, id int64) {
			_, err := e.db().Exec(`UPDATE run SET stop_requested_at = '2026-12-11T00:00:00Z' WHERE id = ?`, id)
			require.NoError(t, err)
			_, err = e.pipeline.machine.CompleteRun(ctx, id)
			require.Error(t, err)
			require.True(t, e.pipeline.ProductionRunActive())
		})
		require.Zero(t, marks.Load())
	})
	t.Run("c read-back fails after the commit and the retry marks again", func(t *testing.T) {
		e := newRunNowEnv(t)
		s := &endingSeam{pauseFor: 50 * time.Millisecond}
		e.installSeam(t, s)
		var execCancel context.CancelFunc
		hook := e.pipeline.afterRunEnded
		e.pipeline.afterRunEnded = func(id int64) {
			hook(id)
			execCancel() // the first CompleteRun's GetRun now fails
		}
		var ctl *runControl
		id := e.holdAsExecuting(t, func(ctx context.Context, id int64) {
			ctx, execCancel = context.WithCancel(ctx)
			ctl = e.pipeline.control(id)
			e.pipeline.completeRun(ctx, id)
		})
		require.EqualValues(t, 2, s.calls.Load(), "the retry's UPDATE matched again")
		require.True(t, ctl.hasEnded())
		require.Equal(t, state.RunStatusCompleted, e.run(t, id).Status)
		next := e.admitted(t, s)
		next.Release()
	})
	t.Run("d recompute fails after failed commits, then interrupted overwrites", func(t *testing.T) {
		e := newRunNowEnv(t)
		_, err := e.db().Exec(`CREATE TRIGGER t_no_recompute BEFORE UPDATE OF videos_discovered ON run WHEN OLD.status = 'failed'
			BEGIN SELECT RAISE(ABORT, 'no recompute'); END`)
		require.NoError(t, err)
		s := &endingSeam{pauseFor: 50 * time.Millisecond}
		e.installSeam(t, s)
		var statuses []string
		hook := e.pipeline.afterRunEnded
		e.pipeline.afterRunEnded = func(id int64) {
			var st string
			_ = e.db().QueryRow(`SELECT status FROM run WHERE id=?`, id).Scan(&st)
			statuses = append(statuses, st)
			hook(id)
		}
		id := e.holdAsExecuting(t, func(ctx context.Context, id int64) {
			p := e.pipeline
			p.retainThenFail(ctx, id, "diag:v1 phase=unknown operation=unknown code=test", "", p.failureRetention(ctx, id, "x"))
		})
		require.Equal(t, []string{"failed", "interrupted"}, statuses)
		require.Equal(t, state.RunStatusInterrupted, e.run(t, id).Status)
		next := e.admitted(t, s)
		next.Release()
	})
}

// A18: an ended holder released while a scheduler Execute also waits: exactly
// one of them proceeds, and a refused press names the scheduler's run.
func TestA18_PressAgainstABlockedExecute(t *testing.T) {
	e := newRunNowEnv(t)
	e.stallOn()
	const iterations = 30
	admitted, lost := 0, 0
	for i := range iterations {
		runB, err := e.pipeline.StartRun(e.ctx, state.RunTypeScheduled)
		require.NoError(t, err)
		logs := e.captureAdmissionLogs()
		var bDone <-chan struct{}
		var pressed <-chan pressResult
		var once sync.Once
		e.pipeline.afterRunEnded = func(int64) {
			once.Do(func() {
				bDone = startExecution(func() { e.pipeline.Execute(e.ctx, runB.ID) })
				pressed = e.press(e.ctx)
				time.Sleep(time.Duration(i%5) * time.Millisecond)
			})
		}
		adm, err := e.pipeline.AdmitRunNow(e.ctx)
		require.NoError(t, err)
		adm.Execute(e.ctx)
		e.pipeline.afterRunEnded = nil
		r := receive(t, pressed, "press")
		if r.err == nil {
			admitted++
			requireNotReturned(t, bDone, 20*time.Millisecond, "runB while the press holds the gate")
			r.adm.Release()
		} else {
			lost++
			require.ErrorIs(t, r.err, ErrProductionRunActive)
			refused := logs.lines(msgRefused)
			require.Len(t, refused, 1)
			require.EqualValues(t, runB.ID, refused[0]["holder_run_id"])
		}
		waitDone(t, bDone)
	}
	t.Logf("press admitted %d, scheduler won %d", admitted, lost)
}

// A19: the other admissions and readers share the definition of "working".
func TestA19_SharedDefinition(t *testing.T) {
	t.Run("readers during the ending", func(t *testing.T) {
		e := newRunNowEnv(t)
		l14 := e.seedRun(t, e.legacySpec(t, "manual", "running"))
		var active bool
		var executing map[int64]bool
		var endable map[int64]bool
		var preview *StrandedPreview
		var runID int64
		e.pipeline.afterRunEnded = func(id int64) {
			runID = id
			active = e.pipeline.ProductionRunActive()
			executing = e.pipeline.ExecutingRuns()
			var err error
			endable, err = e.pipeline.EndableRuns(e.ctx)
			require.NoError(t, err)
			preview, err = e.pipeline.PreviewStranded(e.ctx)
			require.NoError(t, err)
		}
		t.Cleanup(func() { e.pipeline.afterRunEnded = nil })
		adm, err := e.pipeline.AdmitRunNow(e.ctx)
		require.NoError(t, err)
		adm.Execute(e.ctx)
		require.False(t, active)
		require.False(t, executing[runID])
		require.True(t, endable[l14])
		require.NotEqual(t, RequeueUnavailableProductionRun, preview.UnavailableReason)
	})
	t.Run("readers while working", func(t *testing.T) {
		e := newRunNowEnv(t)
		l14 := e.seedRun(t, e.legacySpec(t, "manual", "running"))
		adm, done := e.stalledRunNow(t)
		require.True(t, e.pipeline.ProductionRunActive())
		require.True(t, e.pipeline.ExecutingRuns()[adm.RunID()])
		endable, err := e.pipeline.EndableRuns(e.ctx)
		require.NoError(t, err)
		require.False(t, endable[l14])
		preview, err := e.pipeline.PreviewStranded(e.ctx)
		require.NoError(t, err)
		require.Equal(t, RequeueUnavailableProductionRun, preview.UnavailableReason)
		e.stop(t, adm.RunID(), StopAccepted)
		waitDone(t, done)
	})
	actions := []struct {
		action string
		do     func(e *runNowEnv, t *testing.T) error
	}{
		{admissionDiscard, func(e *runNowEnv, t *testing.T) error {
			_, err := e.pipeline.DiscardRun(e.ctx, 999999)
			var refused *DiscardRefusedError
			if errors.As(err, &refused) {
				return nil // reached its own checks: not a concurrent-run refusal
			}
			return err
		}},
		{admissionEndLegacy, func(e *runNowEnv, t *testing.T) error {
			_, err := e.pipeline.EndLegacyRun(e.ctx, 999999)
			var refused *EndRefusedError
			if errors.As(err, &refused) {
				return nil
			}
			return err
		}},
		{admissionRequeue, func(e *runNowEnv, t *testing.T) error {
			_, err := e.pipeline.RequeueStranded(e.ctx, nil)
			return err
		}},
	}
	for _, a := range actions {
		t.Run(a.action+" waits and proceeds", func(t *testing.T) {
			e := newRunNowEnv(t)
			logs := e.captureAdmissionLogs()
			var result <-chan error
			var once sync.Once
			e.pipeline.afterRunEnded = func(int64) {
				once.Do(func() {
					ch := make(chan error, 1)
					go func() { ch <- a.do(e, t) }()
					result = ch
					time.Sleep(50 * time.Millisecond)
				})
			}
			t.Cleanup(func() { e.pipeline.afterRunEnded = nil })
			adm, err := e.pipeline.AdmitRunNow(e.ctx)
			require.NoError(t, err)
			adm.Execute(e.ctx)
			require.NoError(t, receive(t, result, a.action))
			e.requireWaitedOnce(t, logs, a.action, adm.RunID())
		})
	}
}

// Measurement only (the critic's probe): time from the terminal commit to the
// gate's release. Logged, not asserted.
func TestEndingWindowMeasure(t *testing.T) {
	var ds []time.Duration
	for range 5 {
		e := newRunNowEnv(t)
		var t0 time.Time
		e.pipeline.afterRunEnded = func(int64) { t0 = time.Now() }
		adm, err := e.pipeline.AdmitRunNow(e.ctx)
		require.NoError(t, err)
		adm.Execute(e.ctx)
		ds = append(ds, time.Since(t0))
	}
	sort.Slice(ds, func(i, j int) bool { return ds[i] < ds[j] })
	t.Logf("terminal commit -> gate released: min=%v median=%v max=%v", ds[0], ds[len(ds)/2], ds[len(ds)-1])
}
