package pipeline

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/discovery"
	"github.com/bateau84/YuHaul/internal/duplicate"
	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/stretchr/testify/require"
)

// ARS-024 §13 assembled cases: the production pipeline with the real discovery
// engine, guarded client, auth, quota and ledger path, against a
// fault-injecting fake YouTube that counts its own requests.

type ytFault int

const (
	ytOK ytFault = iota
	ytReset
	yt503
	ytStall
)

func ucID(c byte) string { return "UC" + strings.Repeat(string(c), 22) }

type faultTube struct {
	mu       sync.Mutex
	channels []string              // subscribed channel IDs, in order
	pages    map[string][][]string // channel ID -> video IDs per page
	faults   map[string][]ytFault  // "<channel>:<page>" -> scripted faults
	reqs     map[string]int        // "<channel>:<page>" -> requests received
	videos   int                   // videos.list requests
	stalled  chan string           // receives "<channel>:<page>" when a stall begins
	server   *httptest.Server
}

func newFaultTube(t *testing.T) *faultTube {
	t.Helper()
	y := &faultTube{pages: map[string][][]string{}, faults: map[string][]ytFault{}, reqs: map[string]int{}, stalled: make(chan string, 16)}
	now := time.Now().UTC()
	mux := http.NewServeMux()
	mux.HandleFunc("/subscriptions", func(w http.ResponseWriter, r *http.Request) {
		y.mu.Lock()
		defer y.mu.Unlock()
		var items []map[string]any
		for _, c := range y.channels {
			items = append(items, map[string]any{"snippet": map[string]any{"resourceId": map[string]any{"channelId": c}}})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
	})
	mux.HandleFunc("/channels", func(w http.ResponseWriter, r *http.Request) {
		y.mu.Lock()
		defer y.mu.Unlock()
		var items []map[string]any
		for _, c := range y.channels {
			items = append(items, map[string]any{"id": c, "snippet": map[string]any{"title": "Title " + c}, "contentDetails": map[string]any{"relatedPlaylists": map[string]any{"uploads": "UU" + c[2:]}}})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
	})
	mux.HandleFunc("/playlistItems", func(w http.ResponseWriter, r *http.Request) {
		ch := "UC" + strings.TrimPrefix(r.URL.Query().Get("playlistId"), "UU")
		page := 1
		if tok := r.URL.Query().Get("pageToken"); tok != "" {
			_, _ = fmt.Sscanf(tok, "p%d", &page)
		}
		key := fmt.Sprintf("%s:%d", ch, page)
		y.mu.Lock()
		y.reqs[key]++
		var f ytFault
		if q := y.faults[key]; len(q) > 0 {
			f, y.faults[key] = q[0], q[1:]
		}
		pages := y.pages[ch]
		y.mu.Unlock()
		switch f {
		case ytReset:
			panic(http.ErrAbortHandler)
		case yt503:
			w.WriteHeader(503)
			_, _ = w.Write([]byte(`{"error":{"errors":[{"reason":"backendError"}]}}`))
			return
		case ytStall:
			y.stalled <- key
			<-r.Context().Done()
			return
		}
		var items []map[string]any
		if page <= len(pages) {
			for i, id := range pages[page-1] {
				at := now.Add(-time.Duration(page*10+i+1) * time.Minute).Format(time.RFC3339Nano)
				items = append(items, map[string]any{
					"snippet":        map[string]any{"title": "Title " + id, "channelId": ch, "publishedAt": at, "resourceId": map[string]any{"videoId": id}},
					"contentDetails": map[string]any{"videoId": id, "videoPublishedAt": at},
				})
			}
		}
		resp := map[string]any{"items": items}
		if page < len(pages) {
			resp["nextPageToken"] = fmt.Sprintf("p%d", page+1)
		}
		_ = json.NewEncoder(w).Encode(resp)
	})
	mux.HandleFunc("/videos", func(w http.ResponseWriter, r *http.Request) {
		y.mu.Lock()
		y.videos++
		y.mu.Unlock()
		var items []map[string]any
		for _, id := range strings.Split(r.URL.Query().Get("id"), ",") {
			items = append(items, map[string]any{"id": id, "snippet": map[string]any{"title": "Title " + id, "channelTitle": "C", "description": "d", "publishedAt": now.Format(time.RFC3339)}, "contentDetails": map[string]any{"duration": "PT2M"}})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"id":"ok"}`))
	})
	y.server = httptest.NewServer(mux)
	t.Cleanup(y.server.Close)
	return y
}

func (y *faultTube) set(fn func(y *faultTube)) {
	y.mu.Lock()
	defer y.mu.Unlock()
	fn(y)
}

func (y *faultTube) requests(key string) int {
	y.mu.Lock()
	defer y.mu.Unlock()
	return y.reqs[key]
}

type resilienceRun struct {
	f    *guardedProductionFixture
	p    *Pipeline
	y    *faultTube
	logs *syncBuffer
}

type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

// panicOn is a slog handler that panics (after an optional side effect) on
// the first record with message msg: a deterministic panic at a chosen point
// of the real pipeline goroutine.
type panicOn struct {
	slog.Handler
	msg    string
	before func()
	once   *sync.Once
}

func (h panicOn) Handle(ctx context.Context, r slog.Record) error {
	if r.Message == h.msg {
		fire := false
		h.once.Do(func() { fire = true })
		if fire {
			if h.before != nil {
				h.before()
			}
			panic("injected panic at " + h.msg)
		}
	}
	return h.Handler.Handle(ctx, r)
}
func (h panicOn) WithAttrs(a []slog.Attr) slog.Handler {
	return panicOn{h.Handler.WithAttrs(a), h.msg, h.before, h.once}
}
func (h panicOn) WithGroup(n string) slog.Handler {
	return panicOn{h.Handler.WithGroup(n), h.msg, h.before, h.once}
}

// tubeFetcher is the bound by-ID read of cmd/server reduced to the real
// auth.DispatchWithQuota and hold finalization against the fake's /videos.
type tubeFetcher struct {
	f *guardedProductionFixture
	y *faultTube
}

func (b tubeFetcher) FetchMetadataBound(ctx context.Context, binding auth.AuthorizationBinding, ids []string) (metadata.FetchResult, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, b.y.server.URL+"/videos?id="+strings.Join(ids, ","), nil)
	if err != nil {
		return metadata.FetchResult{}, err
	}
	runID, _ := quota.RunFromContext(ctx)
	resp, _, hold, err := b.f.auth.DispatchWithQuota(ctx, binding, req, http.DefaultTransport, b.f.ledger, quota.OpVideosList)
	if err != nil {
		return metadata.FetchResult{}, fmt.Errorf("metadata fetcher: get videos by id: %w", fmt.Errorf("execute request: %w", err))
	}
	defer resp.Body.Close()
	if err := hold.Finalize(ctx, sql.NullInt64{Int64: runID, Valid: runID > 0}, quota.OutcomeSuccess, sql.NullInt64{Int64: int64(resp.StatusCode), Valid: true}); err != nil {
		return metadata.FetchResult{}, err
	}
	out := metadata.FetchResult{Complete: true, Returned: ids}
	for _, id := range ids {
		title, channel, description, duration := "Fetched "+id, "Fetched channel", "Fetched description", 90
		out.Details = append(out.Details, metadata.TransientMetadata{VideoID: id, Title: &title, ChannelName: &channel, Description: &description, DurationSeconds: &duration})
	}
	return out, nil
}

var testPolicy = discovery.TransientReadPolicy{AttemptDeadline: 2 * time.Second, RetryDelay: 10 * time.Millisecond, RetryBudget: 20, OutageThreshold: 3}

func newResilienceRun(t *testing.T, y *faultTube, wrap func(slog.Handler) slog.Handler) *resilienceRun {
	t.Helper()
	f := newGuardedProductionFixture(t)
	t.Cleanup(func() { _ = f.db.Close() })
	_, err := f.db.Exec(`UPDATE run SET status='completed', completed_at=? WHERE id=?`, time.Now().UTC(), f.runID)
	require.NoError(t, err)
	logs := &syncBuffer{}
	var h slog.Handler = slog.NewTextHandler(logs, nil)
	if wrap != nil {
		h = wrap(h)
	}
	logger := slog.New(h)
	routerStore, configStore := router.NewStore(f.db), config.NewStore(f.db)
	qs, err := queue.NewStore(f.db)
	require.NoError(t, err)
	f.ledger = quota.New(f.db, quota.WithDefaultLimit(10_000), quota.WithLogger(logger))
	engine := discovery.NewEngine(f.auth, state.NewMachine(f.state), f.ledger, f.db, discovery.WithBaseURL(y.server.URL),
		discovery.WithLogger(logger), discovery.WithTransientReadPolicy(testPolicy))
	p := &Pipeline{
		db: f.db, stateStore: f.state, machine: state.NewMachine(f.state, state.WithLedger(f.ledger)), queueStore: qs, auth: f.auth,
		versioner: config.NewService(routerStore, configStore), configStore: configStore, router: router.NewEngine(routerStore),
		detector: duplicate.NewDetector(f.db), discovery: engine, ledger: f.ledger,
		logger: logger, executor: NewExecutor(f.db, f.ledger, f.auth, WithYouTubeBaseURL(y.server.URL), WithExecutorLogger(logger)),
	}
	p.meta = metadata.NewManager(metadata.NewStore(f.db), nil, f.ledger, metadata.WithLogger(logger),
		metadata.WithBoundFetcher(tubeFetcher{f: f, y: y}))
	p.router.WithRunRoutesValidator(p.ValidateRunRoutes)
	return &resilienceRun{f: f, p: p, y: y, logs: logs}
}

func (r *resilienceRun) start(t *testing.T, ctx context.Context) int64 {
	t.Helper()
	run, err := r.p.StartRun(context.Background(), state.RunTypeManual)
	require.NoError(t, err)
	r.p.Execute(ctx, run.ID)
	return run.ID
}

func (r *resilienceRun) run(t *testing.T, id int64) *state.Run {
	t.Helper()
	run, err := r.f.state.GetRun(context.Background(), id)
	require.NoError(t, err)
	return run
}

func (r *resilienceRun) videoID(t *testing.T, ext string) int64 {
	t.Helper()
	var id int64
	require.NoError(t, r.f.db.QueryRow(`SELECT id FROM video WHERE video_id=?`, ext).Scan(&id))
	return id
}

type queued struct {
	Reason, Status string
	RunID          int64
}

func (r *resilienceRun) queueItems(t *testing.T, ext string) []queued {
	t.Helper()
	rows, err := r.f.db.Query(`SELECT d.deferral_reason, d.status, d.run_id FROM deferred_item d JOIN video v ON v.id=d.video_id WHERE v.video_id=? ORDER BY d.id`, ext)
	require.NoError(t, err)
	defer rows.Close()
	var out []queued
	for rows.Next() {
		var q queued
		require.NoError(t, rows.Scan(&q.Reason, &q.Status, &q.RunID))
		out = append(out, q)
	}
	return out
}

func (r *resilienceRun) count(t *testing.T, query string, args ...any) int {
	t.Helper()
	var n int
	require.NoError(t, r.f.db.QueryRow(query, args...).Scan(&n))
	return n
}

func (r *resilienceRun) outcome(t *testing.T, runID int64, ext string) string {
	t.Helper()
	var o string
	require.NoError(t, r.f.db.QueryRow(`SELECT o.final_outcome FROM run_video_outcome o JOIN video v ON v.id=o.video_id WHERE o.run_id=? AND v.video_id=?`, runID, ext).Scan(&o))
	return o
}

func (r *resilienceRun) decided(t *testing.T, runID int64, ext string) bool {
	t.Helper()
	return r.count(t, `SELECT COUNT(*) FROM route_decision d JOIN video v ON v.id=d.video_id WHERE d.run_id=? AND v.video_id=?`, runID, ext) > 0
}

func handoffCount(t *testing.T, run *state.Run) int {
	t.Helper()
	b, err := json.Marshal(run)
	require.NoError(t, err)
	var out struct {
		Count *int `json:"discovery_handoff_count"`
	}
	require.NoError(t, json.Unmarshal(b, &out))
	require.NotNil(t, out.Count, "production runs report a count")
	return *out.Count
}

// T1/T3 assembled: a reset recovered by retry and a transiently skipped
// channel; the run completes and routes what it saved, including B's page 1.
func TestResilienceRecoveredAndSkippedChannelsStillRoute(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('A'), ucID('B'), ucID('C')}
		y.pages[ucID('A')] = [][]string{{"vA1"}, {"vA2"}}
		y.pages[ucID('B')] = [][]string{{"vB1"}, {"vB2"}}
		y.pages[ucID('C')] = [][]string{{"vC1"}}
		y.faults[ucID('A')+":2"] = []ytFault{ytReset}
		y.faults[ucID('B')+":2"] = []ytFault{yt503, ytReset}
	})
	r := newResilienceRun(t, y, nil)
	id := r.start(t, context.Background())
	run := r.run(t, id)
	require.Equal(t, state.RunStatusCompleted, run.Status, r.logs.String())
	require.Equal(t, 2, y.requests(ucID('A')+":2"))
	require.Equal(t, 2, y.requests(ucID('B')+":2"))
	for _, v := range []string{"vA1", "vA2", "vB1", "vC1"} {
		require.True(t, r.decided(t, id, v), v)
	}
	require.Equal(t, 1, r.count(t, `SELECT COUNT(*) FROM discovery_source_failure WHERE run_id=? AND category='transient'`, id))
	require.Zero(t, handoffCount(t, run))
	require.Equal(t, "completed", *run.DiscoveryScanOutcome)
	// T16: no URL, playlist ID, page token, channel title or error text in logs.
	out := r.logs.String()
	for _, banned := range []string{"http://", "UU" + strings.Repeat("B", 22), "pageToken", "Title UC", "connection reset", "EOF"} {
		require.NotContains(t, out, banned)
	}
}

// T5 + T6: an outage stop fails the run with a transport diagnostic and hands
// every saved video to the queue; the next run claims and routes them without
// counting them as discovered again.
func TestResilienceOutageHandsOffAndNextRunRoutes(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('Z'), ucID('A'), ucID('B'), ucID('C')}
		y.pages[ucID('Z')] = [][]string{{"vZ1", "vZ2"}}
		for _, c := range []byte("ABC") {
			y.pages[ucID(c)] = [][]string{{"v" + string(c)}}
			y.faults[ucID(c)+":1"] = []ytFault{ytReset, ytReset}
		}
	})
	r := newResilienceRun(t, y, nil)
	id := r.start(t, context.Background())
	run := r.run(t, id)
	require.Equal(t, state.RunStatusFailed, run.Status)
	require.Contains(t, *run.InterruptReason, "code=transport_error")
	require.Equal(t, "cut_short", *run.DiscoveryScanOutcome)
	require.Zero(t, y.videos, "no enrichment request after an outage stop")
	require.Nil(t, run.VideosSelected)
	for _, v := range []string{"vZ1", "vZ2"} {
		require.Equal(t, []queued{{"discovery_processing_pending", "pending", id}}, r.queueItems(t, v), v)
		require.Equal(t, "not_yet_evaluated", r.outcome(t, id, v))
	}
	require.Zero(t, r.count(t, `SELECT COUNT(*) FROM error_entry`))
	require.Equal(t, 2, handoffCount(t, run))

	// T6: the next run; Z no longer lists them, and the outage is over.
	y.set(func(y *faultTube) { y.pages[ucID('Z')] = nil })
	next := r.start(t, context.Background())
	nrun := r.run(t, next)
	require.Equal(t, state.RunStatusCompleted, nrun.Status, r.logs.String())
	for _, v := range []string{"vZ1", "vZ2"} {
		require.True(t, r.decided(t, next, v), v)
		require.Equal(t, "completed", r.queueItems(t, v)[0].Status)
	}
	require.Equal(t, 3, nrun.VideosDiscovered, "only vA, vB and vC are new discoveries")
	require.Equal(t, 2, handoffCount(t, r.run(t, id)), "the origin's count does not change")
}

// T12: AC8 with two channels that fail transiently after their first pages.
func TestResilienceNoSourceScannedHandsOffSavedPages(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('A'), ucID('B')}
		y.pages[ucID('A')] = [][]string{{"vA1"}, {"vA2"}}
		y.pages[ucID('B')] = [][]string{{"vB1"}, {"vB2"}}
		y.faults[ucID('A')+":2"] = []ytFault{yt503, yt503}
		y.faults[ucID('B')+":2"] = []ytFault{yt503, yt503}
	})
	r := newResilienceRun(t, y, nil)
	id := r.start(t, context.Background())
	run := r.run(t, id)
	require.Equal(t, state.RunStatusFailed, run.Status)
	require.Equal(t, "no_source_scanned", *run.DiscoveryScanOutcome)
	require.Equal(t, 2, handoffCount(t, run))
	require.Len(t, r.queueItems(t, "vA1"), 1)
}

// T9: a ledger write failure on a transient attempt is not retried; the run
// fails and its saved work is handed off.
func TestResilienceAccountingFailureIsNotRetried(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('A'), ucID('B')}
		y.pages[ucID('A')] = [][]string{{"vA1"}}
		y.pages[ucID('B')] = [][]string{{"vB1"}}
		y.faults[ucID('B')+":1"] = []ytFault{yt503}
	})
	r := newResilienceRun(t, y, nil)
	_, err := r.f.db.Exec(`CREATE TRIGGER fail_transient_ledger BEFORE INSERT ON quota_ledger
		WHEN NEW.outcome_category = 'transient' BEGIN SELECT RAISE(ABORT, 'ledger unavailable'); END`)
	require.NoError(t, err)
	id := r.start(t, context.Background())
	run := r.run(t, id)
	require.Equal(t, state.RunStatusFailed, run.Status)
	require.Equal(t, 1, y.requests(ucID('B')+":1"), "not retried")
	require.Equal(t, []queued{{"discovery_processing_pending", "pending", id}}, r.queueItems(t, "vA1"))
}

// T13: AC10. A resumed run whose only saved video's channel is no longer
// subscribed hands it off and completes.
func TestResilienceUnsubscribedSavedVideoIsHandedOff(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('X')}
		y.pages[ucID('X')] = [][]string{{"vX1"}, {"vX2"}}
		y.faults[ucID('X')+":2"] = []ytFault{ytStall}
	})
	r := newResilienceRun(t, y, nil)
	ctx, cancel := context.WithCancel(context.Background())
	go func() { <-y.stalled; cancel() }()
	id := r.start(t, ctx) // shutdown during X page 2
	require.Equal(t, state.RunStatusInterrupted, r.run(t, id).Status)
	require.Empty(t, r.queueItems(t, "vX1"), "a shutdown keeps ownership with the run")
	var floor sql.NullTime
	require.NoError(t, r.f.db.QueryRow(`SELECT last_discovered_at FROM channel WHERE channel_id=?`, ucID('X')).Scan(&floor))

	y.set(func(y *faultTube) { y.channels = nil })
	before := y.requests(ucID('X') + ":1")
	r.p.Execute(context.Background(), id)
	run := r.run(t, id)
	require.Equal(t, state.RunStatusCompleted, run.Status, r.logs.String())
	require.Equal(t, before, y.requests(ucID('X')+":1"), "no uploads request for X")
	require.Equal(t, 1, handoffCount(t, run))
	require.Equal(t, "not_yet_evaluated", r.outcome(t, id, "vX1"))
	require.False(t, r.decided(t, id, "vX1"))
	require.Zero(t, r.count(t, `SELECT COUNT(*) FROM error_entry`))
	require.Zero(t, r.count(t, `SELECT COUNT(*) FROM discovery_source_failure`))
	var after sql.NullTime
	require.NoError(t, r.f.db.QueryRow(`SELECT last_discovered_at FROM channel WHERE channel_id=?`, ucID('X')).Scan(&after))
	require.Equal(t, floor, after)
}

// T20 (F1, panic variant): after §7 handed V off on resume, a panic during
// routing must not give V a second owner.
func TestResilienceHandedOffVideoNeverAlsoLandsInErrors(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('V'), ucID('A')}
		y.pages[ucID('V')] = [][]string{{"vV1"}}
		y.pages[ucID('A')] = [][]string{{"vA1"}}
		y.faults[ucID('A')+":1"] = []ytFault{ytStall}
	})
	// The panic fires after the routable filter dropped the handed-off V,
	// with the stored phase already past discovery, so sweepStrandedWork
	// (not the discovery sweep) runs: the F1 exclusion is what protects V.
	once := &sync.Once{}
	var r *resilienceRun
	r = newResilienceRun(t, y, func(h slog.Handler) slog.Handler {
		return panicOn{Handler: h, msg: "run members dropped by routable filter", once: once, before: func() {
			_, _ = r.f.db.Exec(`UPDATE run SET current_phase='routing' WHERE status='running'`)
		}}
	})
	ctx, cancel := context.WithCancel(context.Background())
	go func() { <-y.stalled; cancel() }()
	id := r.start(t, ctx)
	require.Equal(t, state.RunStatusInterrupted, r.run(t, id).Status)

	y.set(func(y *faultTube) { y.channels = []string{ucID('A')} })
	r.p.Execute(context.Background(), id)
	run := r.run(t, id)
	require.Equal(t, state.RunStatusFailed, run.Status, r.logs.String())
	require.Contains(t, *run.InterruptReason, "code=panic")
	require.Equal(t, []queued{{"discovery_processing_pending", "pending", id}}, r.queueItems(t, "vV1"))
	require.Zero(t, r.count(t, `SELECT COUNT(*) FROM error_entry e JOIN video v ON v.id=e.video_id WHERE v.video_id='vV1'`))
	require.Equal(t, "not_yet_evaluated", r.outcome(t, id, "vV1"))
}

// T21 (F1 panic path): a panic during discovery after page commits hands the
// saved videos to the queue, not to Errors; also with current_phase NULL.
func TestResiliencePanicDuringDiscoveryHandsOff(t *testing.T) {
	for _, nullPhase := range []bool{false, true} {
		t.Run(fmt.Sprintf("null phase %v", nullPhase), func(t *testing.T) {
			y := newFaultTube(t)
			y.set(func(y *faultTube) {
				y.channels = []string{ucID('A'), ucID('B')}
				y.pages[ucID('A')] = [][]string{{"vA1"}, {"vA2"}}
				y.pages[ucID('B')] = [][]string{{"vB1"}}
				y.faults[ucID('B')+":1"] = []ytFault{yt503}
			})
			once := &sync.Once{}
			var r *resilienceRun
			r = newResilienceRun(t, y, func(h slog.Handler) slog.Handler {
				return panicOn{Handler: h, msg: "discovery: read retried", once: once, before: func() {
					if nullPhase {
						_, _ = r.f.db.Exec(`UPDATE run SET current_phase=NULL WHERE status='running'`)
					}
				}}
			})
			id := r.start(t, context.Background())
			run := r.run(t, id)
			require.Equal(t, state.RunStatusFailed, run.Status)
			require.Contains(t, *run.InterruptReason, "code=panic")
			for _, v := range []string{"vA1", "vA2"} {
				require.Equal(t, []queued{{"discovery_processing_pending", "pending", id}}, r.queueItems(t, v))
			}
			require.Zero(t, r.count(t, `SELECT COUNT(*) FROM error_entry`))
		})
	}
}

// T22 (F7): a time limit during discovery hands the saved videos off before
// the interruption; the next scheduled run routes them and a Run Now resume
// does not route them again. A failed handoff still interrupts and logs; a
// shutdown makes no handoff.
func TestResilienceTimeLimitDuringDiscovery(t *testing.T) {
	setup := func(t *testing.T) (*resilienceRun, *faultTube) {
		y := newFaultTube(t)
		y.set(func(y *faultTube) {
			y.channels = []string{ucID('A'), ucID('B')}
			y.pages[ucID('A')] = [][]string{{"vA1", "vA2"}}
			y.pages[ucID('B')] = [][]string{{"vB1"}}
			y.faults[ucID('B')+":1"] = []ytFault{ytStall}
		})
		return newResilienceRun(t, y, nil), y
	}
	limited := func(y *faultTube, cause error) context.Context {
		ctx, cancel := context.WithCancelCause(context.Background())
		go func() { <-y.stalled; cancel(cause) }()
		return ctx
	}

	t.Run("time limit", func(t *testing.T) {
		r, y := setup(t)
		id := r.start(t, limited(y, ErrRunTimeLimit))
		run := r.run(t, id)
		require.Equal(t, state.RunStatusInterrupted, run.Status)
		require.Equal(t, state.InterruptCauseTimeLimit, *run.InterruptCause)
		require.Equal(t, 2, handoffCount(t, run))
		require.Equal(t, []queued{{"discovery_processing_pending", "pending", id}}, r.queueItems(t, "vA1"))

		next, err := r.p.StartRun(context.Background(), state.RunTypeScheduled)
		require.NoError(t, err)
		r.p.Execute(context.Background(), next.ID)
		require.Equal(t, state.RunStatusCompleted, r.run(t, next.ID).Status, r.logs.String())
		require.True(t, r.decided(t, next.ID, "vA1"))

		r.p.Execute(context.Background(), id) // Run Now resumes the interrupted run
		require.Equal(t, state.RunStatusCompleted, r.run(t, id).Status, r.logs.String())
		require.False(t, r.decided(t, id, "vA1"), "the resumed run does not route a handed-off video again")
		require.True(t, r.decided(t, next.ID, "vB1"), "vB1 was first found by the scheduled run")
	})
	t.Run("handoff fails", func(t *testing.T) {
		r, y := setup(t)
		_, err := r.f.db.Exec(`CREATE TRIGGER no_queue BEFORE INSERT ON deferred_item BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END`)
		require.NoError(t, err)
		id := r.start(t, limited(y, ErrRunTimeLimit))
		run := r.run(t, id)
		require.Equal(t, state.RunStatusInterrupted, run.Status)
		require.Empty(t, r.queueItems(t, "vA1"))
		require.Equal(t, "not_yet_evaluated", r.outcome(t, id, "vA1"))
		require.Contains(t, r.logs.String(), "discovery: time-limit handoff failed")
	})
	t.Run("shutdown", func(t *testing.T) {
		r, y := setup(t)
		id := r.start(t, limited(y, context.Canceled))
		run := r.run(t, id)
		require.Equal(t, state.RunStatusInterrupted, run.Status)
		require.Zero(t, handoffCount(t, run))
		require.Empty(t, r.queueItems(t, "vA1"))
		// T10: the resume routes each saved video exactly once.
		r.p.Execute(context.Background(), id)
		require.Equal(t, state.RunStatusCompleted, r.run(t, id).Status, r.logs.String())
		require.True(t, r.decided(t, id, "vA1"))
		require.Equal(t, 1, r.count(t, `SELECT COUNT(*) FROM video WHERE video_id='vA1'`))
	})
}

// cancelingFetcher is a metadata seam whose FetchForEvaluation ends the run's
// context (Stop) and reports every input failed, as a canceled read does.
type cancelingFetcher struct {
	*metadata.Manager
	cancel context.CancelFunc
}

func (c cancelingFetcher) FetchForEvaluation(ctx context.Context, _ auth.AuthorizationBinding, reqs []metadata.InputRequirement) (metadata.FetchOutcome, error) {
	c.cancel()
	out := metadata.FetchOutcome{Statuses: map[string]metadata.FetchStatus{}}
	for _, r := range reqs {
		out.Statuses[r.VideoID] = metadata.FetchFailed
	}
	return out, nil
}

// T26: Stop during the readiness fetch writes no deferral.
func TestResilienceReadinessWritesNothingWhenInterrupted(t *testing.T) {
	y := newFaultTube(t)
	r := newResilienceRun(t, y, nil)
	ctx, cancel := context.WithCancel(context.Background())
	r.p.meta = cancelingFetcher{Manager: metadata.NewManager(metadata.NewStore(r.f.db), nil, nil), cancel: cancel}
	r.p.executionBinding = &r.f.binding
	run, err := r.p.StartRun(context.Background(), state.RunTypeManual)
	require.NoError(t, err)
	v, err := state.NewMachine(r.f.state).DiscoverVideo(context.Background(), run.ID, "vR1", ucID('R'))
	require.NoError(t, err)
	kept, err := r.p.readyOwnDiscoveries(ctx, run.ID, []*state.Video{v})
	require.ErrorIs(t, err, context.Canceled)
	require.Nil(t, kept)
	require.Equal(t, "not_yet_evaluated", r.outcome(t, run.ID, "vR1"))
	require.Empty(t, r.queueItems(t, "vR1"))
}

// T11: enrichment refused by quota leaves videos without the inputs a route
// needs; they are deferred at readiness, never evaluated on listing data.
func TestResilienceUnenrichedVideosAreDeferredAtReadiness(t *testing.T) {
	y := newFaultTube(t)
	y.set(func(y *faultTube) {
		y.channels = []string{ucID('A')}
		y.pages[ucID('A')] = [][]string{{"vA1"}}
	})
	r := newResilienceRun(t, y, nil)
	ctx := context.Background()
	_, err := router.NewStore(r.f.db).CreateRoute(ctx, &router.Route{Name: "long", EvaluationOrder: 2, IsEnabled: true, ConditionComposition: "AND",
		Conditions: []router.RouteCondition{{ConditionIndex: 0, Field: router.ConditionFieldDurationSeconds, Operator: router.ConditionOperatorGreaterThan, Value: "60"}}})
	require.NoError(t, err)
	// subscriptions + channels + A's page = 3 units: enrichment is refused.
	require.NoError(t, r.f.ledger.SetDailyLimit(ctx, 3+r.count(t, `SELECT COALESCE(SUM(units_consumed),0) FROM quota_ledger`)))
	id := r.start(t, ctx)
	require.Zero(t, y.videos)
	require.False(t, r.decided(t, id, "vA1"), "never evaluated on listing data")
	require.Equal(t, "deferred", r.outcome(t, id, "vA1"))
	require.Equal(t, []queued{{"quota_exhausted", "pending", id}}, r.queueItems(t, "vA1"))
	require.Zero(t, handoffCount(t, r.run(t, id)), "a readiness deferral is not a discovery handoff")
}

// unusableFetcher reports every input unusable, as an unusable by-ID
// response does.
type unusableFetcher struct{ *metadata.Manager }

func (unusableFetcher) FetchForEvaluation(_ context.Context, _ auth.AuthorizationBinding, reqs []metadata.InputRequirement) (metadata.FetchOutcome, error) {
	out := metadata.FetchOutcome{Statuses: map[string]metadata.FetchStatus{}}
	for _, r := range reqs {
		out.Statuses[r.VideoID] = metadata.FetchUnusable
	}
	return out, nil
}

// §8: a readiness deferral recomputes the run's counters in the same
// transaction, so the run read is right before the run ends.
func TestResilienceReadinessDeferralRecomputesCounters(t *testing.T) {
	y := newFaultTube(t)
	r := newResilienceRun(t, y, nil)
	r.p.meta = unusableFetcher{Manager: metadata.NewManager(metadata.NewStore(r.f.db), nil, nil)}
	r.p.executionBinding = &r.f.binding
	run, err := r.p.StartRun(context.Background(), state.RunTypeManual)
	require.NoError(t, err)
	v, err := state.NewMachine(r.f.state).DiscoverVideo(context.Background(), run.ID, "vU1", ucID('U'))
	require.NoError(t, err)
	require.Zero(t, r.run(t, run.ID).VideosDeferred)

	kept, err := r.p.readyOwnDiscoveries(context.Background(), run.ID, []*state.Video{v})
	require.NoError(t, err)
	require.Empty(t, kept)
	require.Equal(t, "deferred", r.outcome(t, run.ID, "vU1"))
	require.Equal(t, []queued{{"discovery_processing_pending", "pending", run.ID}}, r.queueItems(t, "vU1"))
	after := r.run(t, run.ID)
	require.Equal(t, 1, after.VideosDeferred)
	require.Equal(t, 0, after.VideosNotYetEvaluated)
}
