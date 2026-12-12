package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/playlists"
	"github.com/bateau84/YuHaul/internal/server"
)

// Composition tests for ADR-039 (P1, P3, P4, P7–P10, P13): the real server,
// the saved-list service, the production playlistFetcher, a real auth service
// and quota ledger on migrated SQLite, and a counting fake YouTube.

type savedPlaylistsHarness struct {
	t        *testing.T
	db       *sql.DB
	fetcher  *playlistFetcher
	handler  http.Handler
	logs     *bytes.Buffer
	requests atomic.Int32
	respond  atomic.Pointer[func(w http.ResponseWriter, r *http.Request)]
}

func newSavedPlaylistsHarness(t *testing.T) *savedPlaylistsHarness {
	t.Helper()
	h := &savedPlaylistsHarness{t: t, logs: &bytes.Buffer{}}
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.requests.Add(1)
		respond := h.respond.Load()
		if respond == nil {
			t.Errorf("unexpected YouTube request %s %s", r.Method, r.URL.Path)
			http.Error(w, "unexpected", http.StatusTeapot)
			return
		}
		(*respond)(w, r)
	}))
	t.Cleanup(fake.Close)
	h.fetcher, h.db = newTestPlaylistFetcher(t, fake.URL)
	logger := slog.New(slog.NewTextHandler(h.logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	svc := playlists.NewService(h.db, h.fetcher.auth, h.fetcher, playlists.WithLogger(logger))
	h.handler = server.NewServer(&fakePipeline{}, pipeline.NewBroadcaster(),
		server.WithServerLogger(logger), server.WithPlaylistList(svc)).Handler()
	return h
}

// serve answers playlists.list from pages keyed by pageToken ("" first);
// a token missing from pages gets fail (status, body).
func (h *savedPlaylistsHarness) serve(pages map[string][]string, next map[string]string, failStatus int, failBody string) {
	fn := func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/playlists" {
			http.NotFound(w, r)
			return
		}
		ids, ok := pages[r.URL.Query().Get("pageToken")]
		if !ok {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(failStatus)
			_, _ = io.WriteString(w, failBody)
			return
		}
		items := make([]map[string]any, 0, len(ids))
		for _, id := range ids {
			items = append(items, map[string]any{"id": id, "snippet": map[string]any{"title": "Title " + id}})
		}
		resp := map[string]any{"items": items}
		if tok, ok := next[r.URL.Query().Get("pageToken")]; ok {
			resp["nextPageToken"] = tok
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(resp)
	}
	h.respond.Store(&fn)
}

func (h *savedPlaylistsHarness) forbidYouTube() { h.respond.Store(nil) }

func (h *savedPlaylistsHarness) do(method, path string) (int, string) {
	rec := httptest.NewRecorder()
	h.handler.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec.Code, rec.Body.String()
}

type savedListBody struct {
	Status    string               `json:"status"`
	FetchedAt *string              `json:"fetched_at"`
	Playlists []playlists.Playlist `json:"playlists"`
}

func decodeSavedList(t *testing.T, body string) savedListBody {
	t.Helper()
	var b savedListBody
	if err := json.Unmarshal([]byte(body), &b); err != nil {
		t.Fatalf("decode %q: %v", body, err)
	}
	return b
}

func pageIDs(from, to int) []string {
	var ids []string
	for i := from; i < to; i++ {
		ids = append(ids, fmt.Sprintf("PL%03d", i))
	}
	return ids
}

func (h *savedPlaylistsHarness) ledgerRows() (rows int, units int, quotaRows int) {
	h.t.Helper()
	if err := h.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(units_consumed),0),
		COALESCE(SUM(CASE WHEN outcome_category = 'quota' THEN 1 ELSE 0 END),0)
		FROM quota_ledger WHERE operation_type = 'playlists_list'`).Scan(&rows, &units, &quotaRows); err != nil {
		h.t.Fatalf("ledger: %v", err)
	}
	return rows, units, quotaRows
}

func (h *savedPlaylistsHarness) noErrorLogs() {
	h.t.Helper()
	if strings.Contains(h.logs.String(), "level=ERROR") {
		h.t.Fatalf("unexpected ERROR log: %s", h.logs.String())
	}
}

// loadTwoPages refreshes 75 playlists over two pages and forbids YouTube after.
func (h *savedPlaylistsHarness) loadTwoPages() {
	h.t.Helper()
	h.serve(map[string][]string{"": pageIDs(0, 50), "p2": pageIDs(50, 75)}, map[string]string{"": "p2"}, 400, `{}`)
	if code, body := h.do(http.MethodPost, "/api/playlists/refresh"); code != http.StatusOK {
		h.t.Fatalf("refresh = %d %s", code, body)
	}
	h.forbidYouTube()
	h.requests.Store(0)
}

func TestSavedPlaylists_DisabledWithRetainedCredentials(t *testing.T) {
	for _, tc := range []struct {
		name, method, path, status string
		code                       int
		malformedTime              bool
	}{
		{"get", http.MethodGet, "/api/playlists", "not_connected", http.StatusOK, false},
		{"refresh", http.MethodPost, "/api/playlists/refresh", "not_connected", http.StatusConflict, false},
		{"refresh malformed timestamp", http.MethodPost, "/api/playlists/refresh", "not_connected", http.StatusConflict, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newSavedPlaylistsHarness(t)
			h.loadTwoPages()
			if tc.malformedTime {
				if _, err := h.db.Exec(`UPDATE saved_playlist_list SET fetched_at = 'not-a-timestamp'`); err != nil {
					t.Fatal(err)
				}
			}
			before, _, _ := h.ledgerRows()
			logger := slog.New(slog.NewTextHandler(h.logs, nil))
			svc := playlists.NewService(h.db, auth.NewDisabledService(), h.fetcher, playlists.WithLogger(logger))
			h.handler = server.NewServer(&fakePipeline{}, pipeline.NewBroadcaster(),
				server.WithServerLogger(logger), server.WithPlaylistList(svc)).Handler()
			code, body := h.do(tc.method, tc.path)
			if code != tc.code || !strings.Contains(body, tc.status) {
				t.Fatalf("response = %d %s, want %d %s", code, body, tc.code, tc.status)
			}
			var lists, tokens int
			if err := h.db.QueryRow(`SELECT (SELECT COUNT(*) FROM saved_playlist_list), (SELECT COUNT(*) FROM auth_tokens)`).Scan(&lists, &tokens); err != nil {
				t.Fatal(err)
			}
			after, _, _ := h.ledgerRows()
			if lists != 0 || tokens != 1 || after != before || h.requests.Load() != 0 {
				t.Fatalf("lists=%d tokens=%d ledger before=%d after=%d provider=%d", lists, tokens, before, after, h.requests.Load())
			}
		})
	}
}

func TestSavedPlaylists_RefreshAllPagesThenGetIsFree(t *testing.T) { // P7, P1
	h := newSavedPlaylistsHarness(t)
	h.serve(map[string][]string{"": pageIDs(0, 50), "p2": pageIDs(50, 75)}, map[string]string{"": "p2"}, 400, `{}`)

	code, body := h.do(http.MethodPost, "/api/playlists/refresh")
	if code != http.StatusOK {
		t.Fatalf("refresh = %d %s", code, body)
	}
	got := decodeSavedList(t, body)
	if got.Status != "loaded" || got.FetchedAt == nil || len(got.Playlists) != 75 {
		t.Fatalf("refresh body = %+v", got)
	}
	for i, pl := range got.Playlists {
		if want := fmt.Sprintf("PL%03d", i); pl.PlaylistID != want || pl.PlaylistName != "Title "+want {
			t.Fatalf("playlist[%d] = %+v, want %s in upstream order", i, pl, want)
		}
	}
	if rows, units, _ := h.ledgerRows(); rows != 2 || units != 2 {
		t.Fatalf("ledger rows=%d units=%d, want 2/2 (one per page)", rows, units)
	}

	h.forbidYouTube()
	before := h.requests.Load()
	code, body = h.do(http.MethodGet, "/api/playlists")
	if code != http.StatusOK || !strings.Contains(body, `"status":"loaded"`) || decodeSavedList(t, body).FetchedAt == nil {
		t.Fatalf("get = %d %s", code, body)
	}
	if len(decodeSavedList(t, body).Playlists) != 75 {
		t.Fatal("get did not return the saved 75")
	}
	if h.requests.Load() != before {
		t.Fatal("GET called YouTube")
	}
	if rows, _, _ := h.ledgerRows(); rows != 2 {
		t.Fatalf("GET added ledger rows: %d", rows)
	}
}

func TestSavedPlaylists_GetNeverCallsYouTube(t *testing.T) { // P2, P3, P4
	t.Run("connected, nothing saved", func(t *testing.T) {
		h := newSavedPlaylistsHarness(t)
		code, body := h.do(http.MethodGet, "/api/playlists")
		if code != http.StatusOK || body != `{"status":"not_loaded","fetched_at":null,"playlists":[]}`+"\n" {
			t.Fatalf("get = %d %q", code, body)
		}
		if h.requests.Load() != 0 || h.logs.Len() != 0 {
			t.Fatalf("requests=%d logs=%q", h.requests.Load(), h.logs.String())
		}
	})
	t.Run("no account", func(t *testing.T) {
		h := newSavedPlaylistsHarness(t)
		h.loadTwoPages()
		if _, err := h.db.Exec(`DELETE FROM auth_tokens`); err != nil {
			t.Fatal(err)
		}
		h.logs.Reset()
		code, body := h.do(http.MethodGet, "/api/playlists")
		if code != http.StatusOK || !strings.Contains(body, `"status":"not_connected"`) {
			t.Fatalf("get = %d %q", code, body)
		}
		if h.requests.Load() != 0 || h.logs.Len() != 0 {
			t.Fatalf("requests=%d logs=%q, want no request and no log line", h.requests.Load(), h.logs.String())
		}
	})
	t.Run("zero budget with a loaded copy", func(t *testing.T) {
		h := newSavedPlaylistsHarness(t)
		h.loadTwoPages()
		if err := h.fetcher.ledger.SetDailyLimit(context.Background(), 2); err != nil { // the loaded pages used both units (0 would mean unlimited)
			t.Fatal(err)
		}
		code, body := h.do(http.MethodGet, "/api/playlists")
		if code != http.StatusOK || len(decodeSavedList(t, body).Playlists) != 75 {
			t.Fatalf("get = %d %s", code, body)
		}
		if h.requests.Load() != 0 {
			t.Fatal("GET called YouTube")
		}
	})
}

func TestSavedPlaylists_LaterPageFailureKeepsPreviousCopy(t *testing.T) { // P8
	h := newSavedPlaylistsHarness(t)
	h.loadTwoPages()
	h.serve(map[string][]string{"": pageIDs(100, 150)}, map[string]string{"": "p2"}, 500, `{"error":{"code":500,"errors":[{"reason":"backendError"}]}}`)

	code, body := h.do(http.MethodPost, "/api/playlists/refresh")
	if code != http.StatusBadGateway || body != `{"error":"failed to refresh playlists"}`+"\n" {
		t.Fatalf("refresh = %d %q", code, body)
	}
	if !strings.Contains(h.logs.String(), "level=WARN") {
		t.Fatalf("want one WARN line, logs=%q", h.logs.String())
	}
	h.noErrorLogs()
	if rows, _, _ := h.ledgerRows(); rows != 4 {
		t.Fatalf("ledger rows = %d, want 2 earlier + 2 for this refresh's pages", rows)
	}
	h.forbidYouTube()
	_, body = h.do(http.MethodGet, "/api/playlists")
	if got := decodeSavedList(t, body); len(got.Playlists) != 75 || got.Playlists[0].PlaylistID != "PL000" {
		t.Fatalf("previous copy not kept: %+v", got)
	}
}

func TestSavedPlaylists_LocalBudgetExhausted(t *testing.T) { // P9
	h := newSavedPlaylistsHarness(t)
	h.loadTwoPages()
	if err := h.fetcher.ledger.SetDailyLimit(context.Background(), 2); err != nil { // the loaded pages used both units (0 would mean unlimited)
		t.Fatal(err)
	}
	h.logs.Reset()
	code, body := h.do(http.MethodPost, "/api/playlists/refresh")
	if code != http.StatusTooManyRequests || body != `{"error":"quota_exhausted"}`+"\n" {
		t.Fatalf("refresh = %d %q", code, body)
	}
	if h.requests.Load() != 0 {
		t.Fatalf("YouTube requests = %d, want 0", h.requests.Load())
	}
	if rows, _, _ := h.ledgerRows(); rows != 2 {
		t.Fatalf("ledger rows = %d, want unchanged 2", rows)
	}
	h.noErrorLogs()
	if n := strings.Count(h.logs.String(), "level=INFO"); n > 1 {
		t.Fatalf("INFO lines = %d, want at most 1", n)
	}
	_, body = h.do(http.MethodGet, "/api/playlists")
	if len(decodeSavedList(t, body).Playlists) != 75 {
		t.Fatal("copy changed")
	}
}

func TestSavedPlaylists_ProviderQuotaRefusal(t *testing.T) { // P10
	for _, reason := range []string{"quotaExceeded", "dailyLimitExceeded"} {
		t.Run(reason, func(t *testing.T) {
			h := newSavedPlaylistsHarness(t)
			h.loadTwoPages()
			h.serve(map[string][]string{}, nil, 403, `{"error":{"code":403,"errors":[{"reason":"`+reason+`","domain":"youtube.quota"}]}}`)
			h.logs.Reset()
			code, body := h.do(http.MethodPost, "/api/playlists/refresh")
			if code != http.StatusTooManyRequests || body != `{"error":"quota_exhausted"}`+"\n" {
				t.Fatalf("refresh = %d %q", code, body)
			}
			if rows, units, quotaRows := h.ledgerRows(); rows != 3 || units != 3 || quotaRows != 1 {
				t.Fatalf("ledger rows=%d units=%d quota=%d, want one more 1-unit quota row", rows, units, quotaRows)
			}
			h.noErrorLogs()
			h.forbidYouTube()
			_, body = h.do(http.MethodGet, "/api/playlists")
			if len(decodeSavedList(t, body).Playlists) != 75 {
				t.Fatal("copy changed")
			}
		})
	}
}

func TestSavedPlaylists_RefreshWithoutAccount(t *testing.T) { // P11
	h := newSavedPlaylistsHarness(t)
	if _, err := h.db.Exec(`DELETE FROM auth_tokens`); err != nil {
		t.Fatal(err)
	}
	code, body := h.do(http.MethodPost, "/api/playlists/refresh")
	if code != http.StatusConflict || body != `{"error":"not_connected"}`+"\n" || h.requests.Load() != 0 {
		t.Fatalf("refresh = %d %q requests=%d", code, body, h.requests.Load())
	}
}

func TestSavedPlaylists_ConcurrentRefreshesOneSequence(t *testing.T) { // P12
	h := newSavedPlaylistsHarness(t)
	release := make(chan struct{})
	entered := make(chan struct{}, 1)
	fn := func(w http.ResponseWriter, r *http.Request) {
		select {
		case entered <- struct{}{}:
		default:
		}
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"items":[{"id":"PLa","snippet":{"title":"A"}}]}`)
	}
	h.respond.Store(&fn)
	var wg sync.WaitGroup
	codes := make([]int, 2)
	bodies := make([]string, 2)
	wg.Add(1)
	go func() { defer wg.Done(); codes[0], bodies[0] = h.do(http.MethodPost, "/api/playlists/refresh") }()
	<-entered
	wg.Add(1)
	go func() { defer wg.Done(); codes[1], bodies[1] = h.do(http.MethodPost, "/api/playlists/refresh") }()
	time.Sleep(50 * time.Millisecond) // let the second request reach the wait
	close(release)
	wg.Wait()
	if codes[0] != 200 || codes[1] != 200 || bodies[0] != bodies[1] {
		t.Fatalf("codes=%v bodies=%q", codes, bodies)
	}
	if n := h.requests.Load(); n != 1 {
		t.Fatalf("YouTube requests = %d, want one page sequence", n)
	}
}

func TestSavedPlaylists_SaveFailureAfterFetch(t *testing.T) { // P13
	h := newSavedPlaylistsHarness(t)
	h.loadTwoPages()
	if _, err := h.db.Exec(`CREATE TRIGGER fail_save BEFORE UPDATE ON saved_playlist_list BEGIN SELECT RAISE(ABORT, 'disk full'); END`); err != nil {
		t.Fatal(err)
	}
	h.serve(map[string][]string{"": pageIDs(200, 210)}, nil, 400, `{}`)
	h.logs.Reset()
	code, body := h.do(http.MethodPost, "/api/playlists/refresh")
	if code != http.StatusInternalServerError || body != `{"error":"failed to save playlists"}`+"\n" {
		t.Fatalf("refresh = %d %q", code, body)
	}
	if n := strings.Count(h.logs.String(), "level=ERROR"); n != 1 {
		t.Fatalf("ERROR lines = %d, want 1: %s", n, h.logs.String())
	}
	if rows, _, _ := h.ledgerRows(); rows != 3 {
		t.Fatalf("ledger rows = %d, want the fetched page retained (3)", rows)
	}
	h.forbidYouTube()
	_, body = h.do(http.MethodGet, "/api/playlists")
	if got := decodeSavedList(t, body); len(got.Playlists) != 75 {
		t.Fatalf("copy changed: %d", len(got.Playlists))
	}
}

func TestSavedPlaylists_BlobCleanup(t *testing.T) {
	for _, touch := range []string{"refresh", "startup"} {
		for _, tc := range []struct {
			column string
			value  []byte
			zero   bool
		}{
			{"authorization_id", []byte("other"), false}, {"fetched_at", []byte("bad-time"), false}, {"playlists", []byte(`["bad playlist"]`), false},
			{"authorization_id", nil, true}, {"fetched_at", nil, true},
		} {
			name := touch + "/" + tc.column
			if tc.zero {
				name += "/empty"
			}
			t.Run(name, func(t *testing.T) {
				h := newSavedPlaylistsHarness(t)
				h.loadTwoPages()
				var err error
				if tc.zero {
					_, err = h.db.Exec("UPDATE saved_playlist_list SET " + tc.column + " = zeroblob(0)")
				} else {
					_, err = h.db.Exec("UPDATE saved_playlist_list SET "+tc.column+" = ?", tc.value)
				}
				if err != nil {
					t.Fatal(err)
				}
				var beforeToken, afterToken string
				tokenQuery := tokenSnapshotQuery
				if err := h.db.QueryRow(tokenQuery).Scan(&beforeToken); err != nil {
					t.Fatal(err)
				}
				before, units, quota := h.ledgerRows()
				logger := slog.New(slog.NewTextHandler(h.logs, nil))
				svc := playlists.NewService(h.db, auth.NewDisabledService(), h.fetcher, playlists.WithLogger(logger))
				ctx, cancel := context.WithTimeout(context.Background(), time.Second)
				defer cancel()
				if touch == "startup" {
					if err := svc.DeleteUnservable(ctx); err != nil {
						t.Fatal(err)
					}
				} else {
					handler := server.NewServer(&fakePipeline{}, pipeline.NewBroadcaster(), server.WithServerLogger(logger), server.WithPlaylistList(svc)).Handler()
					rec := httptest.NewRecorder()
					handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/playlists/refresh", nil).WithContext(ctx))
					if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "not_connected") {
						t.Fatalf("response %d %s", rec.Code, rec.Body.String())
					}
				}
				var rows int
				if err := h.db.QueryRow(`SELECT count(*) FROM saved_playlist_list`).Scan(&rows); err != nil {
					t.Fatal(err)
				}
				if err := h.db.QueryRow(tokenQuery).Scan(&afterToken); err != nil {
					t.Fatal(err)
				}
				a, u, q := h.ledgerRows()
				if rows != 0 || beforeToken != afterToken || a != before || u != units || q != quota || h.requests.Load() != 0 {
					t.Fatalf("rows=%d tokenChanged=%v ledger=%d/%d/%d provider=%d", rows, beforeToken != afterToken, a, u, q, h.requests.Load())
				}
			})
		}
	}
}

// Capture every persisted token column, preserving NULL and blob representations.
const tokenSnapshotQuery = `SELECT json_array(quote(id), quote(provider), quote(encrypted_access_token),
 quote(encrypted_refresh_token), quote(token_type), quote(expiry), quote(scopes),
 quote(connected_at), quote(updated_at), quote(authorization_id), quote(credential_revision),
 quote(access_rejected), quote(renewal_failure)) FROM auth_tokens`
