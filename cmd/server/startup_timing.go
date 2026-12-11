package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/bateau84/YuHaul/internal/metadata"
)

// Startup stages that run before the HTTP listener opens. They are the only
// stage names the startup stage log lines may carry.
const (
	stageOpenDatabase          = "open_database"
	stagePrepareSearchIndex    = "prepare_search_index"
	stageStartupClassification = "startup_classification"
)

// startupTimer measures the pre-listen startup stages against the moment main
// began and remembers which stage is running, so a shutdown signal can name
// it. Every value it logs is a fixed stage or signal name or an integer
// millisecond or count; it never logs a path, identifier, title, SQL or error
// text. That lets an operator see which stage consumed the startup-probe
// budget, or was running when the process was told to stop, without the line
// being a data exposure.
type startupTimer struct {
	began  time.Time
	logger *slog.Logger

	mu         sync.Mutex // guards stage and stageStart; signalled runs on another goroutine
	stage      string     // "" between stages
	stageStart time.Time
}

func newStartupTimer(began time.Time, logger *slog.Logger) *startupTimer {
	return &startupTimer{began: began, logger: logger}
}

// sinceStartMS is the whole milliseconds elapsed since main began.
func (t *startupTimer) sinceStartMS() int64 { return time.Since(t.began).Milliseconds() }

// start logs that stage began. A stage that is killed before it finishes still
// leaves this line behind.
func (t *startupTimer) start(ctx context.Context, stage string) {
	t.mu.Lock()
	t.stage, t.stageStart = stage, time.Now()
	t.mu.Unlock()
	t.logger.InfoContext(ctx, "startup stage started", "stage", stage, "since_start_ms", t.sinceStartMS())
}

// finished logs one INFO line for the running stage, which has just succeeded.
// extra is further fixed key/integer pairs (recovered_runs).
func (t *startupTimer) finished(ctx context.Context, extra ...any) {
	t.mu.Lock()
	stage, stageStart := t.stage, t.stageStart
	t.stage = ""
	t.mu.Unlock()
	attrs := append([]any{
		"stage", stage,
		"duration_ms", time.Since(stageStart).Milliseconds(),
		"since_start_ms", t.sinceStartMS(),
	}, extra...)
	t.logger.InfoContext(ctx, "startup stage finished", attrs...)
}

// signalled logs the receipt of a shutdown signal. During a stage it is a WARN
// naming the stage, because startup did not complete; otherwise it is an INFO
// receipt line.
func (t *startupTimer) signalled(ctx context.Context, sig string) {
	t.mu.Lock()
	stage, stageStart := t.stage, t.stageStart
	t.mu.Unlock()
	if stage == "" {
		t.logger.InfoContext(ctx, "shutdown signal received", "signal", sig, "since_start_ms", t.sinceStartMS())
		return
	}
	t.logger.WarnContext(ctx, "startup interrupted", "stage", stage, "signal", sig,
		"stage_elapsed_ms", time.Since(stageStart).Milliseconds(), "since_start_ms", t.sinceStartMS())
}

// stageInterrupted reports whether a pre-listen stage error is the shutdown
// signal's cancellation (ADR-037 §3): the stage was interrupted, not failed,
// so it logs no ERROR and main exits 0. Any other error, even one returned
// after a signal, is a failure.
func stageInterrupted(ctx context.Context, err error) bool {
	return ctx.Err() != nil && errors.Is(err, context.Canceled)
}

// signalCause is the cancellation cause of a context ended by a signal.
type signalCause struct{ name string }

func (c signalCause) Error() string { return "received " + c.name }

// notifySignals is signal.NotifyContext that also reports which signal ended
// the context: onSignal runs with the signal's name before ctx is cancelled,
// and signalName(ctx) returns it afterwards. stop releases the signals so a
// second one takes the default action (terminates the process).
func notifySignals(parent context.Context, onSignal func(name string), sigs ...os.Signal) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithCancelCause(parent)
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, sigs...)
	done := make(chan struct{})
	go func() {
		select {
		case s := <-ch:
			name := sigName(s)
			onSignal(name)
			cancel(signalCause{name: name})
		case <-done:
		case <-ctx.Done():
		}
	}()
	var once sync.Once
	return ctx, func() {
		once.Do(func() {
			signal.Stop(ch)
			close(done)
			cancel(nil)
		})
	}
}

// signalName is the name of the signal that ended ctx, or "" when ctx was not
// ended by a signal from notifySignals.
func signalName(ctx context.Context) string {
	var c signalCause
	if errors.As(context.Cause(ctx), &c) {
		return c.name
	}
	return ""
}

func sigName(s os.Signal) string {
	switch s {
	case syscall.SIGINT:
		return "SIGINT"
	case syscall.SIGTERM:
		return "SIGTERM"
	case syscall.SIGHUP:
		return "SIGHUP"
	case syscall.SIGUSR1:
		return "SIGUSR1"
	case syscall.SIGUSR2:
		return "SIGUSR2"
	default:
		return s.String()
	}
}

// logReconcileProgress logs the startup title-search reconcile every 10 s, so a
// slow cold-cache scan (held_ms grows) can be told apart from waiting on the
// write lock (lock_wait_ms grows). A warm start finishes first and logs none.
func logReconcileProgress(ctx context.Context, logger *slog.Logger) metadata.ReconcileOption {
	return metadata.WithReconcileProgress(10*time.Second, func(p metadata.ReconcileProgress) {
		logger.InfoContext(ctx, "title search reconcile progress", "phase", p.Phase, "batches", p.Batches,
			"added", p.Added, "purged", p.Purged, "orphans_removed", p.OrphansRemoved,
			"lock_wait_ms", p.LockWait.Milliseconds(), "held_ms", p.Held.Milliseconds(),
			"elapsed_ms", p.Elapsed.Milliseconds())
	})
}
