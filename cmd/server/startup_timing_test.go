package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// V4 (unit part): one stage line carries only the fixed stage name and integer
// millisecond/count fields, and since_start_ms is measured from main's start.
func TestStartupTimerFinishedLogsOnlySafeFields(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))
	timer := newStartupTimer(time.Now().Add(-2 * time.Second))

	timer.finished(context.Background(), logger, stageStartupClassification, time.Now().Add(-50*time.Millisecond), "recovered_runs", 3)

	var line map[string]any
	require.NoError(t, json.Unmarshal(bytes.TrimSpace(buf.Bytes()), &line), buf.String())
	require.Equal(t, "startup stage finished", line["msg"])
	require.Equal(t, "INFO", line["level"])
	require.Equal(t, "startup_classification", line["stage"])
	require.ElementsMatch(t, []string{"time", "level", "msg", "stage", "duration_ms", "since_start_ms", "recovered_runs"}, keys(line))
	require.GreaterOrEqual(t, line["duration_ms"], float64(50))
	require.GreaterOrEqual(t, line["since_start_ms"], float64(2000))
	require.Equal(t, float64(3), line["recovered_runs"])
	require.False(t, strings.Contains(buf.String(), "path"), "no path is logged")
}

func keys(m map[string]any) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
