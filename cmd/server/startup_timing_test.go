package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func jsonLogger(buf *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewJSONHandler(buf, nil))
}

func logLines(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, raw := range bytes.Split(bytes.TrimSpace(buf.Bytes()), []byte("\n")) {
		if len(raw) == 0 {
			continue
		}
		var line map[string]any
		require.NoError(t, json.Unmarshal(raw, &line), string(raw))
		out = append(out, line)
	}
	return out
}

// V4 (unit part): a stage logs a "started" line before it runs and a
// "finished" line carrying only the fixed stage name and integer
// millisecond/count fields; since_start_ms is measured from main's start.
func TestStartupTimerStageLinesLogOnlySafeFields(t *testing.T) {
	var buf bytes.Buffer
	timer := newStartupTimer(time.Now().Add(-2*time.Second), jsonLogger(&buf))

	timer.start(context.Background(), stageStartupClassification)
	time.Sleep(5 * time.Millisecond)
	timer.finished(context.Background(), "recovered_runs", 3)

	lines := logLines(t, &buf)
	require.Len(t, lines, 2)
	started, finished := lines[0], lines[1]

	require.Equal(t, "startup stage started", started["msg"])
	require.Equal(t, "INFO", started["level"])
	require.Equal(t, "startup_classification", started["stage"])
	require.ElementsMatch(t, []string{"time", "level", "msg", "stage", "since_start_ms"}, keys(started))

	require.Equal(t, "startup stage finished", finished["msg"])
	require.Equal(t, "INFO", finished["level"])
	require.Equal(t, "startup_classification", finished["stage"])
	require.ElementsMatch(t, []string{"time", "level", "msg", "stage", "duration_ms", "since_start_ms", "recovered_runs"}, keys(finished))
	require.GreaterOrEqual(t, finished["duration_ms"], float64(5))
	require.GreaterOrEqual(t, finished["since_start_ms"], float64(2000))
	require.Equal(t, float64(3), finished["recovered_runs"])
	require.False(t, strings.Contains(buf.String(), "path"), "no path is logged")
}

// A signal that arrives while a stage runs is logged at once, naming the stage
// and the signal, even if the stage never returns (a kill after the grace
// period would otherwise leave no trace of where startup was).
func TestStartupTimerSignalDuringStageLogsInterrupted(t *testing.T) {
	var buf bytes.Buffer
	timer := newStartupTimer(time.Now(), jsonLogger(&buf))
	timer.start(context.Background(), stagePrepareSearchIndex)

	timer.signalled(context.Background(), "SIGTERM")

	lines := logLines(t, &buf)
	require.Len(t, lines, 2)
	line := lines[1]
	require.Equal(t, "startup interrupted", line["msg"])
	require.Equal(t, "WARN", line["level"])
	require.Equal(t, "prepare_search_index", line["stage"])
	require.Equal(t, "SIGTERM", line["signal"])
	require.ElementsMatch(t, []string{"time", "level", "msg", "stage", "signal", "stage_elapsed_ms", "since_start_ms"}, keys(line))
}

// Between stages and after startup, a signal is an ordinary shutdown request.
func TestStartupTimerSignalOutsideStageLogsReceipt(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*startupTimer)
	}{
		{"between stages", func(tm *startupTimer) {
			tm.start(context.Background(), stageOpenDatabase)
			tm.finished(context.Background())
		}},
		{"before any stage", func(*startupTimer) {}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var buf bytes.Buffer
			timer := newStartupTimer(time.Now(), jsonLogger(&buf))
			tc.setup(timer)
			buf.Reset()

			timer.signalled(context.Background(), "SIGINT")

			lines := logLines(t, &buf)
			require.Len(t, lines, 1)
			require.Equal(t, "shutdown signal received", lines[0]["msg"])
			require.Equal(t, "INFO", lines[0]["level"])
			require.Equal(t, "SIGINT", lines[0]["signal"])
			require.NotContains(t, lines[0], "stage")
		})
	}
}

// notifySignals cancels its context on a real delivered signal, reports the
// signal to onSignal first, and exposes it through signalName.
func TestNotifySignalsCancelsWithSignalCause(t *testing.T) {
	got := make(chan string, 1)
	ctx, stop := notifySignals(context.Background(), func(s string) { got <- s }, syscall.SIGUSR1)
	defer stop()
	require.Empty(t, signalName(ctx))

	require.NoError(t, syscall.Kill(syscall.Getpid(), syscall.SIGUSR1))

	select {
	case <-ctx.Done():
	case <-time.After(5 * time.Second):
		t.Fatal("context was not cancelled by the signal")
	}
	require.Equal(t, "SIGUSR1", <-got)
	require.Equal(t, "SIGUSR1", signalName(ctx))
}

func TestNotifySignalsStopReleasesWithoutCause(t *testing.T) {
	ctx, stop := notifySignals(context.Background(), func(string) { t.Error("no signal was sent") }, syscall.SIGUSR2)
	stop()
	<-ctx.Done()
	require.Empty(t, signalName(ctx))
}

func keys(m map[string]any) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

// V7 (ADR-037 §3): a stage error is an interruption (no ERROR, exit 0) only
// when the signal context is cancelled and the error is that cancellation.
func TestStageInterrupted(t *testing.T) {
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	live := context.Background()
	for _, tc := range []struct {
		name string
		ctx  context.Context
		err  error
		want bool
	}{
		{"wrapped cancellation after signal", cancelled, fmt.Errorf("metadata: reconcile search index: %w", context.Canceled), true},
		{"non-cancellation error after signal", cancelled, errors.New("disk I/O error"), false},
		{"deadline after signal", cancelled, context.DeadlineExceeded, false},
		{"cancellation error without signal", live, context.Canceled, false},
		{"no error", cancelled, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.want, stageInterrupted(tc.ctx, tc.err))
		})
	}
}
