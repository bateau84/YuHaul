package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/state"
)

// delayedOverviewProvider takes delay to answer, then returns overview or err.
type delayedOverviewProvider struct {
	delay    time.Duration
	overview *Overview
	err      error
}

func (p *delayedOverviewProvider) Overview(context.Context) (*Overview, error) {
	time.Sleep(p.delay)
	return p.overview, p.err
}

// slowOverviewServer builds a server whose logger writes JSON lines to buf.
func slowOverviewServer(p OverviewProvider, slowAfter time.Duration) (*Server, *bytes.Buffer) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug}))
	srv := NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), WithServerLogger(logger), WithOverviewProvider(p))
	if slowAfter >= 0 {
		srv.overviewSlowAfter = slowAfter
	}
	return srv, &buf
}

func getOverview(srv *Server, ctx context.Context) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/api/overview", nil).WithContext(ctx)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	return rec
}

// logLines decodes every JSON log line whose msg is msg.
func logLines(t *testing.T, buf *bytes.Buffer, msg string) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		require.NoError(t, json.Unmarshal([]byte(line), &m), line)
		if m["msg"] == msg {
			out = append(out, m)
		}
	}
	return out
}

func keysOf[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	return keys
}

// requireWhole requires k to be a JSON number with a whole value.
func requireWhole(t *testing.T, line map[string]any, k string) float64 {
	t.Helper()
	v, ok := line[k].(float64)
	require.True(t, ok, "%s must be a number: %v", k, line[k])
	require.Equal(t, float64(int64(v)), v, "%s must be a whole number", k)
	return v
}

// The default threshold is the documented 500 ms.
func TestOverviewSlowThresholdIsFiveHundredMilliseconds(t *testing.T) {
	srv, _ := slowOverviewServer(&fakeOverviewProvider{overview: &Overview{}}, -1)
	assert.Equal(t, 500*time.Millisecond, srv.overviewSlowAfter)
}

// V5: at or above the default threshold the handler writes exactly one WARN
// with only the allowed keys, and the response body carries no timing.
func TestHandleOverviewSlowWarnsOnceWithSafeKeysAndLeavesBodyUnchanged(t *testing.T) {
	last := &state.Run{ID: 7, Status: state.RunStatusCompleted, StartedAt: time.Now().UTC()}
	timings := &OverviewTimings{
		ListRuns: 410 * time.Millisecond, QuotaBudget: 3 * time.Millisecond,
		ActiveErrors: 70 * time.Millisecond, PendingDeferred: 40 * time.Millisecond,
		Runs: 1234, ActiveErrorCount: 56, PendingDeferredCount: 78,
	}
	overview := func(tm *OverviewTimings) *Overview {
		return &Overview{LastRun: last, RunsToday: 3, Quota: map[string]any{"remaining": 10}, ErrorCount: 56, DeferredCount: 78, Timings: tm}
	}

	srv, buf := slowOverviewServer(&delayedOverviewProvider{delay: 520 * time.Millisecond, overview: overview(timings)}, -1)
	rec := getOverview(srv, context.Background())
	require.Equal(t, http.StatusOK, rec.Code)

	lines := logLines(t, buf, "overview slow")
	require.Len(t, lines, 1, "exactly one slow line:\n%s", buf.String())
	line := lines[0]
	assert.Equal(t, "WARN", line["level"])
	assert.Equal(t, "ok", line["outcome"])
	assert.ElementsMatch(t, []string{
		"time", "level", "msg", "outcome", "total_ms", "provider_ms", "projection_ms",
		"list_runs_ms", "quota_budget_ms", "active_errors_ms", "pending_deferred_ms",
		"runs", "active_errors", "pending_deferred",
	}, keysOf(line))
	total := requireWhole(t, line, "total_ms")
	provider := requireWhole(t, line, "provider_ms")
	projection := requireWhole(t, line, "projection_ms")
	assert.GreaterOrEqual(t, total, float64(500))
	assert.GreaterOrEqual(t, provider, float64(500))
	assert.LessOrEqual(t, provider+projection, total)
	assert.Equal(t, float64(410), requireWhole(t, line, "list_runs_ms"))
	assert.Equal(t, float64(1234), requireWhole(t, line, "runs"))
	assert.Equal(t, float64(56), requireWhole(t, line, "active_errors"))
	assert.Equal(t, float64(78), requireWhole(t, line, "pending_deferred"))

	// The timings never reach the client: the body is byte-identical to the
	// body of the same overview without timings, and has the documented keys.
	plainSrv, _ := slowOverviewServer(&fakeOverviewProvider{overview: overview(nil)}, -1)
	plain := getOverview(plainSrv, context.Background())
	assert.Equal(t, plain.Body.String(), rec.Body.String())
	var body map[string]json.RawMessage
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	assert.ElementsMatch(t, []string{"last_run", "runs_today", "quota", "error_count", "deferred_count", "schedule_status"}, keysOf(body))
	assert.NotContains(t, rec.Body.String(), "timings")
	assert.NotContains(t, rec.Body.String(), "_ms")
}

// V5: below the threshold nothing is logged.
func TestHandleOverviewBelowThresholdLogsNothing(t *testing.T) {
	srv, buf := slowOverviewServer(&fakeOverviewProvider{overview: &Overview{Timings: &OverviewTimings{}}}, -1)
	require.Equal(t, http.StatusOK, getOverview(srv, context.Background()).Code)
	assert.Empty(t, logLines(t, buf, "overview slow"), buf.String())

	// A call that is slow relative to a raised threshold is also not logged.
	srv, buf = slowOverviewServer(&delayedOverviewProvider{delay: 20 * time.Millisecond, overview: &Overview{}}, time.Hour)
	require.Equal(t, http.StatusOK, getOverview(srv, context.Background()).Code)
	assert.Empty(t, logLines(t, buf, "overview slow"), buf.String())
}

// V5: a provider error is one slow WARN with outcome=error, no per-step keys,
// no error text, and the existing ERROR line and 500 response are unchanged.
func TestHandleOverviewSlowErrorOutcome(t *testing.T) {
	const secret = "token=abc123 /data/yuhaul.db SELECT title"
	srv, buf := slowOverviewServer(&fakeOverviewProvider{err: errors.New(secret)}, 0)
	rec := getOverview(srv, context.Background())

	require.Equal(t, http.StatusInternalServerError, rec.Code)
	assert.JSONEq(t, `{"error":"failed to load overview"}`, rec.Body.String())
	require.Len(t, logLines(t, buf, "overview failed"), 1)
	lines := logLines(t, buf, "overview slow")
	require.Len(t, lines, 1)
	assert.Equal(t, "error", lines[0]["outcome"])
	assert.ElementsMatch(t, []string{"time", "level", "msg", "outcome", "total_ms", "provider_ms", "projection_ms"}, keysOf(lines[0]))
	slow, _ := json.Marshal(lines[0])
	assert.NotContains(t, string(slow), "abc123")
}

// V5: a client that left is outcome=client_aborted, still nothing written and
// still no ERROR line.
func TestHandleOverviewSlowClientAbortedOutcome(t *testing.T) {
	srv, buf := slowOverviewServer(&fakeOverviewProvider{err: context.Canceled}, 0)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	rec := getOverview(srv, ctx)

	assert.Empty(t, rec.Body.String())
	assert.Empty(t, logLines(t, buf, "overview failed"))
	lines := logLines(t, buf, "overview slow")
	require.Len(t, lines, 1)
	assert.Equal(t, "client_aborted", lines[0]["outcome"])
	assert.ElementsMatch(t, []string{"time", "level", "msg", "outcome", "total_ms", "provider_ms", "projection_ms"}, keysOf(lines[0]))
}

// blockingReadPipeline blocks the run-control read that projects last_run
// until the request context ends, as a slow database read does for a client
// that disconnects.
type blockingReadPipeline struct{ *fakePipeline }

func (blockingReadPipeline) DiscardableRun(ctx context.Context) (int64, string, bool, error) {
	<-ctx.Done()
	return 0, "", false, ctx.Err()
}

// failingResponseWriter accepts the header and then fails every body write,
// as a connection that closed under the handler. onWrite runs before the
// failure is returned.
type failingResponseWriter struct {
	*httptest.ResponseRecorder
	onWrite func()
}

func (w *failingResponseWriter) Write([]byte) (int, error) {
	if w.onWrite != nil {
		w.onWrite()
	}
	return 0, errors.New("write: token=abc123 broken pipe")
}

// requireSafeSlowLine requires exactly one slow WARN with the given outcome
// and only the allowed keys (the step timings are present: the provider
// answered), and no raw error text.
func requireSafeSlowLine(t *testing.T, buf *bytes.Buffer, outcome string) {
	t.Helper()
	lines := logLines(t, buf, "overview slow")
	require.Len(t, lines, 1, buf.String())
	assert.Equal(t, outcome, lines[0]["outcome"])
	assert.ElementsMatch(t, []string{
		"time", "level", "msg", "outcome", "total_ms", "provider_ms", "projection_ms",
		"list_runs_ms", "quota_budget_ms", "active_errors_ms", "pending_deferred_ms",
		"runs", "active_errors", "pending_deferred",
	}, keysOf(lines[0]))
	raw, _ := json.Marshal(lines[0])
	assert.NotContains(t, string(raw), "abc123")
	assert.NotContains(t, string(raw), "broken pipe")
}

// A client that disconnects while last_run is projected is outcome
// client_aborted, not ok, and nothing is written to it.
func TestHandleOverviewSlowClientAbortedDuringProjection(t *testing.T) {
	overview := &Overview{
		LastRun: &state.Run{ID: 7, Status: state.RunStatusCompleted, StartedAt: time.Now().UTC()},
		Timings: &OverviewTimings{},
	}
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug}))
	srv := NewServer(blockingReadPipeline{&fakePipeline{}}, pipeline.NewBroadcaster(),
		WithServerLogger(logger), WithOverviewProvider(&fakeOverviewProvider{overview: overview}))
	srv.overviewSlowAfter = 0

	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(20*time.Millisecond, cancel)
	rec := getOverview(srv, ctx)

	assert.Empty(t, rec.Body.String(), "nothing is written after the client left")
	assert.Empty(t, rec.Header().Get("Content-Type"))
	assert.Empty(t, logLines(t, &buf, "overview failed"))
	requireSafeSlowLine(t, &buf, "client_aborted")
}

// A response that cannot be written is outcome error, or client_aborted when
// the client is gone, never ok. The response contract is unchanged: the
// handler still encodes the same JSON body.
func TestHandleOverviewSlowResponseWriteFailure(t *testing.T) {
	overview := &Overview{RunsToday: 3, Timings: &OverviewTimings{}}
	get := func(srv *Server, ctx context.Context, onWrite func()) *failingResponseWriter {
		w := &failingResponseWriter{ResponseRecorder: httptest.NewRecorder(), onWrite: onWrite}
		req := httptest.NewRequest(http.MethodGet, "/api/overview", nil).WithContext(ctx)
		srv.Handler().ServeHTTP(w, req)
		return w
	}

	srv, buf := slowOverviewServer(&fakeOverviewProvider{overview: overview}, 0)
	w := get(srv, context.Background(), nil)
	assert.Equal(t, http.StatusOK, w.Code)
	assert.Equal(t, "application/json", w.Header().Get("Content-Type"))
	requireSafeSlowLine(t, buf, "error")

	srv, buf = slowOverviewServer(&fakeOverviewProvider{overview: overview}, 0)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	get(srv, ctx, cancel)
	requireSafeSlowLine(t, buf, "client_aborted")
}

// cancelOnWriteResponseWriter ends the request while the body is written and
// still accepts the bytes with a nil error, as a buffered net/http writer does
// after the client disconnected.
type cancelOnWriteResponseWriter struct {
	*httptest.ResponseRecorder
	cancel context.CancelFunc
}

func (w *cancelOnWriteResponseWriter) Write(b []byte) (int, error) {
	w.cancel()
	return w.ResponseRecorder.Write(b)
}

// A request that ends during the body write is client_aborted even though the
// write returned nil; the body is still the unchanged overview JSON.
func TestHandleOverviewSlowCancelledDuringSuccessfulWrite(t *testing.T) {
	overview := &Overview{RunsToday: 3, Timings: &OverviewTimings{}}
	srv, buf := slowOverviewServer(&fakeOverviewProvider{overview: overview}, 0)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	w := &cancelOnWriteResponseWriter{ResponseRecorder: httptest.NewRecorder(), cancel: cancel}
	req := httptest.NewRequest(http.MethodGet, "/api/overview", nil).WithContext(ctx)
	srv.Handler().ServeHTTP(w, req)

	require.Equal(t, http.StatusOK, w.Code)
	plainSrv, _ := slowOverviewServer(&fakeOverviewProvider{overview: overview}, -1)
	assert.Equal(t, getOverview(plainSrv, context.Background()).Body.String(), w.Body.String())
	requireSafeSlowLine(t, buf, "client_aborted")
}
