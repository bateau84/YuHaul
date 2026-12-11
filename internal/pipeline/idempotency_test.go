//go:build integration

package pipeline

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/oauth2"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/discovery"
	"github.com/bateau84/YuHaul/internal/duplicate"
	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/bateau84/YuHaul/internal/youtube"
)

// idempotencyTestEnv holds the real pipeline and its dependencies for one
// integration test. Every dependency is a real implementation; only the
// YouTube API is replaced by a deterministic mock server.
type idempotencyTestEnv struct {
	stateStore    *state.Store
	machine       *state.Machine
	pipeline      *Pipeline
	server        *mockYouTubeServer
	ledger        *quota.Ledger
	playlistID    string
	routeID       int64
	targetVideoID string
}

// fakeMetadataFetcher satisfies metadata.Manager's Fetcher interface. The
// idempotency tests use freshly fetched metadata, so no refresh is required.
type fakeMetadataFetcher struct{}

func (f *fakeMetadataFetcher) FetchMetadata(ctx context.Context, videoIDs []string) ([]metadata.TransientMetadata, error) {
	return nil, nil
}

// mockYouTubeServer serves deterministic YouTube Data API v3 responses and
// records playlist insertions so tests can assert on real pipeline output.
type mockYouTubeServer struct {
	server        *httptest.Server
	mu            sync.Mutex
	insertions    []playlistInsertion
	subscriptions []string
	channels      []mockChannel
	videos        []mockVideo
	// Test hooks for simulating process loss around a provider mutation.
	// beforeInsert runs after the request is received and before it is applied;
	// afterInsert runs after it is applied and before the response is written.
	beforeInsert func()
	afterInsert  func()
	// insertDecision sees every playlist POST before it is applied. A non-zero
	// status makes the server answer with that status and body and record no
	// insertion (a provider failure).
	insertDecision func(playlistID, videoID string) (int, string)
	// requests counts every HTTP request the endpoint received.
	requests atomic.Int64
	// gate, when set, runs for every request before it is handled; it may block
	// to hold the request in flight. log records when each request started.
	gate func(r *http.Request)
	log  []requestRecord
	// handling tracks requests still being served, including held ones.
	handling sync.WaitGroup
}

type requestRecord struct {
	Method, Path string
	At           time.Time
}

// RequestLog returns every request the endpoint received, in arrival order.
func (m *mockYouTubeServer) RequestLog() []requestRecord {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]requestRecord(nil), m.log...)
}

// waitHandled reports whether every request received so far has been fully
// served within timeout.
func (m *mockYouTubeServer) waitHandled(timeout time.Duration) bool {
	idle := make(chan struct{})
	go func() { m.handling.Wait(); close(idle) }()
	select {
	case <-idle:
		return true
	case <-time.After(timeout):
		return false
	}
}

func (m *mockYouTubeServer) setGate(g func(r *http.Request)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.gate = g
}

type playlistInsertion struct {
	PlaylistID string
	VideoID    string
}

type mockChannel struct {
	ID                string
	Title             string
	UploadsPlaylistID string
}

type mockVideo struct {
	ID              string
	Title           string
	ChannelID       string
	ChannelTitle    string
	Description     string
	DurationSeconds int
	PublishedAt     time.Time
	ThumbnailURL    string
}

func newMockYouTubeServer(channels []mockChannel, videos []mockVideo) *mockYouTubeServer {
	m := &mockYouTubeServer{
		subscriptions: []string{"UC1"},
		channels:      channels,
		videos:        videos,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/subscriptions", m.handleSubscriptions)
	mux.HandleFunc("/channels", m.handleChannels)
	mux.HandleFunc("/playlistItems", m.handlePlaylistItems)
	mux.HandleFunc("/videos", m.handleVideos)
	m.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		m.handling.Add(1)
		defer m.handling.Done()
		m.requests.Add(1)
		m.mu.Lock()
		m.log = append(m.log, requestRecord{Method: r.Method, Path: r.URL.Path, At: time.Now()})
		gate := m.gate
		m.mu.Unlock()
		if gate != nil {
			gate(r)
		}
		mux.ServeHTTP(w, r)
	}))
	return m
}

func (m *mockYouTubeServer) URL() string {
	return m.server.URL
}

// Requests is the number of HTTP requests the endpoint has received.
func (m *mockYouTubeServer) Requests() int { return int(m.requests.Load()) }

func (m *mockYouTubeServer) Close() {
	m.server.Close()
}

func (m *mockYouTubeServer) Insertions() []playlistInsertion {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]playlistInsertion, len(m.insertions))
	copy(out, m.insertions)
	return out
}

func (m *mockYouTubeServer) ResetInsertions() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.insertions = nil
}

func (m *mockYouTubeServer) recordInsertion(playlistID, videoID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.insertions = append(m.insertions, playlistInsertion{PlaylistID: playlistID, VideoID: videoID})
}

func (m *mockYouTubeServer) handleSubscriptions(w http.ResponseWriter, r *http.Request) {
	items := make([]map[string]any, len(m.subscriptions))
	for i, ch := range m.subscriptions {
		items[i] = map[string]any{
			"snippet": map[string]any{
				"resourceId": map[string]any{"channelId": ch},
			},
		}
	}
	writeJSON(w, map[string]any{"items": items})
}

func (m *mockYouTubeServer) handleChannels(w http.ResponseWriter, r *http.Request) {
	items := make([]map[string]any, len(m.channels))
	for i, ch := range m.channels {
		items[i] = map[string]any{
			"id": ch.ID,
			"snippet": map[string]any{
				"title": ch.Title,
			},
			"contentDetails": map[string]any{
				"relatedPlaylists": map[string]any{
					"uploads": ch.UploadsPlaylistID,
				},
			},
		}
	}
	writeJSON(w, map[string]any{"items": items})
}

func (m *mockYouTubeServer) handlePlaylistItems(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		var body struct {
			Snippet struct {
				PlaylistID string `json:"playlistId"`
				ResourceID struct {
					VideoID string `json:"videoId"`
				} `json:"resourceId"`
			} `json:"snippet"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if m.insertDecision != nil {
			if status, payload := m.insertDecision(body.Snippet.PlaylistID, body.Snippet.ResourceID.VideoID); status != 0 {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(status)
				_, _ = io.WriteString(w, payload)
				return
			}
		}
		if m.beforeInsert != nil {
			m.beforeInsert()
		}
		m.recordInsertion(body.Snippet.PlaylistID, body.Snippet.ResourceID.VideoID)
		if m.afterInsert != nil {
			m.afterInsert()
		}
		writeJSON(w, map[string]any{"id": "inserted-item", "snippet": body.Snippet})
		return
	}

	items := make([]map[string]any, len(m.videos))
	for i, v := range m.videos {
		items[i] = map[string]any{
			"snippet": map[string]any{
				"title":       v.Title,
				"channelId":   v.ChannelID,
				"publishedAt": v.PublishedAt.Format(time.RFC3339Nano),
				"resourceId":  map[string]any{"videoId": v.ID, "kind": "youtube#video"},
				"thumbnails": map[string]any{
					"default": map[string]any{"url": v.ThumbnailURL},
				},
			},
			// A first scan filters by the video's own publication time.
			"contentDetails": map[string]any{"videoPublishedAt": v.PublishedAt.Format(time.RFC3339Nano)},
		}
	}
	writeJSON(w, map[string]any{"items": items})
}

func (m *mockYouTubeServer) handleVideos(w http.ResponseWriter, r *http.Request) {
	items := make([]map[string]any, len(m.videos))
	for i, v := range m.videos {
		dur := "PT0S"
		if v.DurationSeconds > 0 {
			dur = formatISODuration(v.DurationSeconds)
		}
		items[i] = map[string]any{
			"id": v.ID,
			"snippet": map[string]any{
				"title":        v.Title,
				"channelId":    v.ChannelID,
				"channelTitle": v.ChannelTitle,
				"description":  v.Description,
				"publishedAt":  v.PublishedAt.Format(time.RFC3339Nano),
				"thumbnails": map[string]any{
					"default": map[string]any{"url": v.ThumbnailURL},
				},
			},
			"contentDetails": map[string]any{
				"duration": dur,
			},
		}
	}
	writeJSON(w, map[string]any{"items": items})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func formatISODuration(seconds int) string {
	m := seconds / 60
	s := seconds % 60
	return "PT" + itoa(m) + "M" + itoa(s) + "S"
}

func itoa(n int) string {
	// Avoid importing strconv just for this helper.
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}

func setupIdempotencyTest(t *testing.T, videos []mockVideo) *idempotencyTestEnv {
	t.Helper()
	return setupIdempotencyTestOpen(t, videos, nil)
}

// setupIdempotencyTestOpen is setupIdempotencyTest with an optional database
// opener, for tests that need a seam below database/sql. A nil opener uses
// store.Open.
func setupIdempotencyTestOpen(t *testing.T, videos []mockVideo, open func(ctx context.Context, path string) (*sql.DB, error)) *idempotencyTestEnv {
	t.Helper()
	ctx := context.Background()

	dir := t.TempDir()
	path := filepath.Join(dir, "idempotency.db")

	if open == nil {
		open = store.Open
	}
	db, err := open(ctx, path)
	require.NoError(t, err)
	t.Cleanup(func() {
		_ = db.Close()
		_ = os.Remove(path)
	})

	stateStore, err := state.NewStore(db)
	require.NoError(t, err)
	machine := state.NewMachine(stateStore)

	ledger := quota.New(db, quota.WithDefaultLimit(1_000_000))

	mock := newMockYouTubeServer([]mockChannel{
		{ID: "UC1", Title: "Test Channel", UploadsPlaylistID: "UUPL1"},
	}, videos)
	t.Cleanup(mock.Close)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	discoveryFactory := func(ctx context.Context, token *oauth2.Token, recorder youtube.CostRecorder) *youtube.Client {
		return youtube.NewClient(ctx, token,
			youtube.WithBaseURL(mock.URL()),
			youtube.WithHTTPClient(mock.server.Client()),
			youtube.WithRecorder(recorder),
			youtube.WithLogger(logger),
		)
	}
	key := []byte("01234567890123456789012345678901")
	tokens, err := auth.NewSQLiteTokenStore(db, key)
	require.NoError(t, err)
	require.NoError(t, tokens.Save(ctx, &auth.TokenRecord{Provider: "youtube", AccessToken: "local-test", RefreshToken: "local-refresh", TokenType: "Bearer", Expiry: time.Now().Add(time.Hour), Scopes: auth.DefaultScopes()}))
	authService, err := auth.NewService(&auth.ServiceConfig{ClientID: "test", ClientSecret: "test", RedirectURL: "http://localhost/callback", EncryptionKey: string(key)}, tokens, auth.NewInMemoryStateStore())
	require.NoError(t, err)
	disc := discovery.NewEngine(authService, machine, ledger, db,
		discovery.WithClientFactory(discoveryFactory),
		discovery.WithBaseURL(mock.URL()),
		discovery.WithLogger(logger),
	)

	metaStore := metadata.NewStore(db)
	meta := metadata.NewManager(metaStore, &fakeMetadataFetcher{}, ledger,
		metadata.WithLogger(logger),
	)

	detector := duplicate.NewDetector(db, duplicate.WithLogger(logger))

	routerStore := router.NewStore(db)
	cfgStore := config.NewStore(db)
	versioner := config.NewService(routerStore, cfgStore)

	routeID, err := routerStore.CreateRoute(ctx, &router.Route{
		Name:                 "Jazz",
		EvaluationOrder:      1,
		IsEnabled:            true,
		ConditionComposition: "OR",
		Conditions: []router.RouteCondition{
			{
				ConditionIndex: 0,
				Field:          router.ConditionFieldTitle,
				Operator:       router.ConditionOperatorContains,
				Value:          "jazz",
			},
		},
		Actions: []router.RouteAction{
			{
				ActionIndex:      0,
				ActionType:       "playlist_insert",
				TargetPlaylistID: "PLjazz",
			},
		},
	})
	require.NoError(t, err)

	routerEngine := router.NewEngine(routerStore)

	executor := NewExecutor(db, ledger, authService,
		WithExecutorLogger(logger),
		WithYouTubeBaseURL(mock.URL()),
	)

	broadcast := NewBroadcaster()
	p := NewPipeline(db, machine, stateStore, disc, detector, routerEngine, executor, ledger, meta, authService, broadcast,
		WithVersioner(versioner),
		WithConfigStore(cfgStore),
		WithLogger(logger),
	)

	targetVideoID := ""
	if len(videos) > 0 {
		targetVideoID = videos[0].ID
	}

	return &idempotencyTestEnv{
		stateStore:    stateStore,
		machine:       machine,
		pipeline:      p,
		server:        mock,
		ledger:        ledger,
		playlistID:    "PLjazz",
		routeID:       routeID,
		targetVideoID: targetVideoID,
	}
}

func (env *idempotencyTestEnv) runProductionRun(t *testing.T) int64 {
	t.Helper()
	ctx := context.Background()
	run, err := env.pipeline.StartRun(ctx, state.RunTypeManual)
	require.NoError(t, err)
	env.pipeline.Execute(ctx, run.ID)

	loaded, err := env.stateStore.GetRun(ctx, run.ID)
	require.NoError(t, err)
	require.Equal(t, state.RunStatusCompleted, loaded.Status, "run %d did not complete: %v", run.ID, loaded.InterruptReason)
	return run.ID
}

func makeJazzVideo(id string, publishedAt time.Time) mockVideo {
	return mockVideo{
		ID:              id,
		Title:           "Jazz Live Session",
		ChannelID:       "UC1",
		ChannelTitle:    "Test Channel",
		Description:     "A great jazz session",
		DurationSeconds: 270,
		PublishedAt:     publishedAt,
		ThumbnailURL:    "http://example.com/thumb.jpg",
	}
}

// TestIdempotency_SameRunReexecution verifies INV-3: executing the same
// completed run a second time produces zero new playlist insertions.
func TestIdempotency_SameRunReexecution(t *testing.T) {
	ctx := context.Background()
	publishedAt := time.Now().UTC().Add(-1 * time.Hour)
	env := setupIdempotencyTest(t, []mockVideo{makeJazzVideo("V1", publishedAt)})

	runID := env.runProductionRun(t)

	before := env.server.Insertions()
	require.Len(t, before, 1, "first run should insert exactly one video")
	assert.Equal(t, "V1", before[0].VideoID)

	// Re-execute the same run. The pipeline must read the durable state it
	// already produced and skip all work rather than call YouTube again.
	env.pipeline.Execute(ctx, runID)

	after := env.server.Insertions()
	assert.Len(t, after, 1, "re-executing a completed run produced new insertions")

	loaded, err := env.stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, 1, loaded.VideosAccepted)
	assert.Equal(t, 1, loaded.VideosDiscovered)
}

// TestIdempotency_CrashResume verifies INV-3: resuming an interrupted run
// after some actions already succeeded does not double-insert those actions.
func TestIdempotency_CrashResume(t *testing.T) {
	ctx := context.Background()
	publishedAt := time.Now().UTC().Add(-1 * time.Hour)
	env := setupIdempotencyTest(t, []mockVideo{
		makeJazzVideo("V1", publishedAt),
		makeJazzVideo("V2", publishedAt.Add(1*time.Minute)),
	})

	// Drive real capture, discovery, routing and the first insertion, then stop
	// before the second video. No fabricated success or decision is injected.
	p := env.pipeline
	run, err := p.StartRun(ctx, state.RunTypeManual)
	require.NoError(t, err)
	runID := run.ID
	vs, err := p.phaseDiscovery(ctx, runID)
	require.NoError(t, err)
	vs, err = p.phaseExclusion(ctx, runID, vs)
	require.NoError(t, err)
	require.NoError(t, p.phaseDuplicateDetection(ctx, runID, vs))
	vs, err = p.phaseRouting(ctx, runID, vs)
	require.NoError(t, err)
	require.Len(t, vs, 2)
	_, err = p.executeVideoActions(ctx, runID, vs[0])
	require.NoError(t, err)
	require.NoError(t, env.stateStore.SetRunPhase(ctx, runID, string(PhaseActionExecution)))
	require.NoError(t, env.stateStore.InterruptRun(ctx, runID, "injected interruption after first completion"))

	// Resume the interrupted run.
	env.pipeline.Execute(ctx, runID)

	loaded, err := env.stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	require.Equal(t, state.RunStatusCompleted, loaded.Status)

	insertions := env.server.Insertions()
	require.Len(t, insertions, 2, "resume should insert only the pending video")
	assert.Equal(t, "V2", insertions[1].VideoID)
	var routed int
	require.NoError(t, p.db.QueryRowContext(ctx, `SELECT total_routed FROM channel WHERE channel_id='UC1'`).Scan(&routed))
	require.Equal(t, 2, routed, "recovery must not finalize the first video twice")
}

// TestIdempotency_RetryCompletedAction verifies that retrying an already
// completed action through the executor is a no-op, not a duplicate.
func TestIdempotency_RetryCompletedAction(t *testing.T) {
	ctx := context.Background()
	publishedAt := time.Now().UTC().Add(-1 * time.Hour)
	env := setupIdempotencyTest(t, []mockVideo{makeJazzVideo("V1", publishedAt)})

	runID := env.runProductionRun(t)
	require.Len(t, env.server.Insertions(), 1)

	v, err := env.stateStore.GetVideoByExternalID(ctx, "V1")
	require.NoError(t, err)

	decisions, err := env.stateStore.GetRouteDecisionsForVideo(ctx, v.ID)
	require.NoError(t, err)
	require.Len(t, decisions, 1)

	// Completed runs are inspection-only, even when a direct caller supplies
	// genuine historical matches. Receiving-run idempotency is tested separately.
	outcome, err := env.pipeline.executor.Execute(ctx, runID, v.ID, []RouteMatch{
		{RouteDecisionID: decisions[0].ID, RouteID: env.routeID},
	})
	require.ErrorContains(t, err, "no production action authority")
	assert.Equal(t, state.FinalOutcomeFailed, outcome)

	assert.Len(t, env.server.Insertions(), 1, "retrying a completed action produced a new insertion")
}

// TestIdempotency_RediscoverySkipsRoutedVideo verifies that a video already
// routed by a prior run is not inserted again when the pipeline encounters it
// in a subsequent run's discovery feed.
func TestIdempotency_RediscoverySkipsRoutedVideo(t *testing.T) {
	ctx := context.Background()
	publishedAt := time.Now().UTC().Add(-1 * time.Hour)
	env := setupIdempotencyTest(t, []mockVideo{makeJazzVideo("V1", publishedAt)})

	run1ID := env.runProductionRun(t)
	require.Len(t, env.server.Insertions(), 1)

	run1, err := env.stateStore.GetRun(ctx, run1ID)
	require.NoError(t, err)

	// Run 2 returns the same video with a publishedAt after run 1 started,
	// bypassing the channel watermark guard. The video_id uniqueness guard
	// in discovery prevents re-insertion into the video table, so no new
	// action is executed.
	env.server.videos = []mockVideo{makeJazzVideo("V1", run1.StartedAt.Add(1*time.Minute))}

	run2ID := env.runProductionRun(t)

	run2, err := env.stateStore.GetRun(ctx, run2ID)
	require.NoError(t, err)
	assert.Equal(t, 0, run2.VideosDiscovered, "re-discovered video should not create a new video record")
	assert.Equal(t, 0, run2.VideosAccepted)
	assert.Len(t, env.server.Insertions(), 1, "re-discovering a routed video produced a new insertion")
}

// BR-008 AC8 / OC-004: the assembled import → native persistence → duplicate
// evaluation path must not record a self-match. V1 arrives with an imported
// reference under its own ID, native discovery re-upserts that ID with its
// normal false flag before evaluation, and a distinct V2 with the same title
// must still be recorded against V1's reference.
func TestIdempotency_ImportedSameIDReferenceProducesNoSelfMatch(t *testing.T) {
	ctx := context.Background()
	publishedAt := time.Now().UTC().Add(-1 * time.Hour)
	env := setupIdempotencyTest(t, []mockVideo{
		makeJazzVideo("V1", publishedAt),
		makeJazzVideo("V2", publishedAt.Add(1*time.Minute)),
	})

	batchID := "batch-import"
	v1RefID, err := duplicate.SaveFingerprint(ctx, env.pipeline.db, "V1", "UC1",
		"user_import", "Jazz Live Session", true, &batchID)
	require.NoError(t, err)

	runID := env.runProductionRun(t)

	// Native discovery persisted V1 with its normal false flag before the
	// duplicate phase; the imported eligibility must survive it (ADR-013).
	var isRef int
	require.NoError(t, env.pipeline.db.QueryRowContext(ctx,
		`SELECT is_duplicate_reference FROM title_fingerprint WHERE video_id = 'V1';`).Scan(&isRef))
	require.Equal(t, 1, isRef)

	var selfMatches int
	require.NoError(t, env.pipeline.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM duplicate_match dm
		   INNER JOIN video v ON v.id = dm.video_id
		  WHERE v.video_id = 'V1';`).Scan(&selfMatches))
	require.Zero(t, selfMatches, "V1 must not be persisted as a duplicate of itself")

	var distinctMatches int
	require.NoError(t, env.pipeline.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM duplicate_match dm
		   INNER JOIN video v ON v.id = dm.video_id
		  WHERE v.video_id = 'V2';`).Scan(&distinctMatches))
	require.Equal(t, 1, distinctMatches, "a distinct video with the same title must still be recorded")

	var matchedFingerprintID int64
	require.NoError(t, env.pipeline.db.QueryRowContext(ctx,
		`SELECT matched_fingerprint_id FROM duplicate_match dm
		   INNER JOIN video v ON v.id = dm.video_id
		  WHERE v.video_id = 'V2';`).Scan(&matchedFingerprintID))
	require.Equal(t, v1RefID, matchedFingerprintID, "the distinct match must reference V1's row")

	loaded, err := env.stateStore.GetRun(ctx, runID)
	require.NoError(t, err)
	assert.Equal(t, 2, loaded.VideosAccepted, "self-match suppression must not stop routing")
}
