package main

import (
	"context"
	"log/slog"
	"time"
)

// Startup stages that run before the HTTP listener opens. They are the only
// stage names the "startup stage finished" log line may carry.
const (
	stageOpenDatabase          = "open_database"
	stagePrepareSearchIndex    = "prepare_search_index"
	stageStartupClassification = "startup_classification"
)

// startupTimer measures the pre-listen startup stages against the moment main
// began. Every value it logs is a fixed stage name or an integer millisecond
// or count; it never logs a path, identifier, title, SQL or error text. That
// lets an operator see which stage consumed the startup-probe budget without
// the line being a data exposure.
type startupTimer struct{ began time.Time }

func newStartupTimer(began time.Time) startupTimer { return startupTimer{began: began} }

// sinceStartMS is the whole milliseconds elapsed since main began.
func (t startupTimer) sinceStartMS() int64 { return time.Since(t.began).Milliseconds() }

// finished logs one INFO line for a stage that began at stageStart and has just
// succeeded. extra is further fixed key/integer pairs (recovered_runs).
func (t startupTimer) finished(ctx context.Context, logger *slog.Logger, stage string, stageStart time.Time, extra ...any) {
	attrs := append([]any{
		"stage", stage,
		"duration_ms", time.Since(stageStart).Milliseconds(),
		"since_start_ms", t.sinceStartMS(),
	}, extra...)
	logger.InfoContext(ctx, "startup stage finished", attrs...)
}
