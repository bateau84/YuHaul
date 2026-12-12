package playlists_test

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/playlists"
	"github.com/bateau84/YuHaul/internal/store"
)

// fixture is a real migrated SQLite database, a real auth.Service with one
// stored authorization, a counting fetcher and a controllable clock.
type fixture struct {
	db      *sql.DB
	tokens  *auth.SQLiteTokenStore
	auth    *auth.Service
	fetcher *countingFetcher
	now     time.Time
	logs    *bytes.Buffer
	svc     *playlists.Service
}

type countingFetcher struct {
	calls atomic.Int32
	fetch func(ctx context.Context, call int32) ([]playlists.Playlist, error)
}

type oauthTransport struct{}

func (oauthTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	body := `{"access_token":"access","refresh_token":"refresh","token_type":"Bearer","expires_in":3600}`
	if r.URL.Path == "/revoke" {
		body = ""
	}
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
}

type pausedBinder struct {
	binder playlists.Binder
	bound  chan struct{}
	resume chan struct{}
	inside bool
}

func (b *pausedBinder) Bind(ctx context.Context) (auth.AuthorizationBinding, error) {
	return b.binder.Bind(ctx)
}

func (b *pausedBinder) WithBinding(ctx context.Context, fn func(auth.AuthorizationBinding, error) error) error {
	if !b.inside {
		close(b.bound)
		<-b.resume
	}
	return b.binder.WithBinding(ctx, func(binding auth.AuthorizationBinding, err error) error {
		if b.inside {
			close(b.bound)
			<-b.resume
		}
		return fn(binding, err)
	})
}

type pausedInitialBind struct {
	playlists.Binder
	bound  chan struct{}
	resume chan struct{}
	once   sync.Once
}

func (b *pausedInitialBind) Bind(ctx context.Context) (auth.AuthorizationBinding, error) {
	binding, err := b.Binder.Bind(ctx)
	b.once.Do(func() {
		close(b.bound)
		<-b.resume
	})
	return binding, err
}

func TestRefresh_StaleNoAccountDoesNotDeleteReplacement(t *testing.T) {
	f := newFixture(t, false)
	b := &pausedInitialBind{Binder: f.auth, bound: make(chan struct{}), resume: make(chan struct{})}
	svc := f.newService(b)
	done := make(chan error, 1)
	go func() {
		_, err := svc.Refresh(context.Background())
		done <- err
	}()
	<-b.bound
	f.connect(t)
	f.load(t, pls(2))
	close(b.resume)
	if err := <-done; !errors.Is(err, playlists.ErrUpstream) {
		t.Fatalf("refresh error = %v, want upstream failure after binding replacement", err)
	}
	got, err := f.svc.Saved(context.Background())
	if err != nil || got.Status != playlists.StatusLoaded || len(got.Playlists) != 2 {
		t.Fatalf("replacement lost: got %+v, err %v", got, err)
	}
}

func TestSaved_ConcurrentAuthorizationRefreshSurvivesCleanup(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	b := &pausedBinder{binder: f.auth, bound: make(chan struct{}), resume: make(chan struct{})}
	svc := f.newService(b)
	type result struct {
		list playlists.List
		err  error
	}
	done := make(chan result, 1)
	go func() {
		list, err := svc.Saved(context.Background())
		done <- result{list, err}
	}()
	<-b.bound
	f.connect(t)
	f.load(t, pls(2))
	var beforeID, beforeTime, beforeItems string
	if err := f.db.QueryRow(`SELECT authorization_id, fetched_at, playlists FROM saved_playlist_list WHERE id = 1`).Scan(&beforeID, &beforeTime, &beforeItems); err != nil {
		t.Fatal(err)
	}
	close(b.resume)
	res := <-done
	if res.err != nil || res.list.Status != playlists.StatusLoaded || len(res.list.Playlists) != 2 {
		t.Fatalf("delayed saved = %+v, err %v; want new list", res.list, res.err)
	}
	var afterID, afterTime, afterItems string
	if err := f.db.QueryRow(`SELECT authorization_id, fetched_at, playlists FROM saved_playlist_list WHERE id = 1`).Scan(&afterID, &afterTime, &afterItems); err != nil {
		t.Fatal(err)
	}
	if afterID != beforeID || afterTime != beforeTime || afterItems != beforeItems {
		t.Fatal("replacement row changed during delayed Saved")
	}
	got, err := f.svc.Saved(context.Background())
	if err != nil || got.Status != playlists.StatusLoaded || len(got.Playlists) != 2 {
		t.Fatalf("new authorization list lost: got %+v, err %v", got, err)
	}
	if calls := f.fetcher.calls.Load(); calls != 0 {
		t.Fatalf("Saved called fetcher %d times", calls)
	}
}

func TestSaved_CleanupBeforeAuthorizationRefresh(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	f.now = f.now.Add(playlists.MaxAge)
	oldToken, err := f.tokens.Load(context.Background())
	if err != nil || oldToken == nil {
		t.Fatalf("old authorization: %v, %v", oldToken, err)
	}
	store := &callbackLoadBarrier{SQLiteTokenStore: f.tokens, entered: make(chan struct{}), resume: make(chan struct{})}
	authSvc, err := auth.NewService(&auth.ServiceConfig{
		ClientID: "c", ClientSecret: "s", RedirectURL: "http://localhost/cb",
		EncryptionKey: strings.Repeat("k", 32), HTTPClient: &http.Client{Transport: oauthTransport{}},
	}, store, auth.NewInMemoryStateStore())
	if err != nil {
		t.Fatal(err)
	}
	attempt, err := authSvc.InitiateOAuth(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	connectDone := make(chan error, 1)
	go func() {
		_, err := authSvc.HandleOAuthCallback(context.Background(), "code", attempt.State)
		connectDone <- err
	}()
	<-store.entered // The callback exchanged its code and read the old credentials.
	var releaseLoad sync.Once
	defer releaseLoad.Do(func() { close(store.resume) })
	b := &pausedBinder{binder: authSvc, bound: make(chan struct{}), resume: make(chan struct{}), inside: true}
	var releaseCleanup sync.Once
	defer releaseCleanup.Do(func() { close(b.resume) })
	svc := f.newService(b)
	done := make(chan error, 1)
	go func() {
		_, err := svc.Saved(context.Background())
		done <- err
	}()
	<-b.bound
	releaseLoad.Do(func() { close(store.resume) })
	// The callback has passed its first lock and store read. Observe it waiting
	// at its publication lock, not merely that its goroutine was scheduled.
	deadline := time.Now().Add(5 * time.Second)
	for {
		buf := make([]byte, 1<<20)
		n := runtime.Stack(buf, true)
		waiting := false
		for _, stack := range strings.Split(string(buf[:n]), "\n\n") {
			if strings.Contains(stack, "sync.Mutex.Lock") && strings.Contains(stack, "auth.(*Service).HandleOAuthCallback") {
				waiting = true
				break
			}
		}
		if waiting {
			break
		}
		select {
		case err := <-connectDone:
			t.Fatalf("callback published before cleanup completed: %v", err)
		default:
		}
		if time.Now().After(deadline) {
			t.Fatal("callback did not reach the guarded publication lock")
		}
		runtime.Gosched()
	}
	if rows := f.savedRows(t); rows != 1 {
		t.Fatalf("cleanup ran before barrier: %d rows", rows)
	}
	current, err := f.tokens.Load(context.Background())
	if err != nil || current == nil || current.AuthorizationID != oldToken.AuthorizationID {
		t.Fatalf("authorization changed across guarded cleanup: %v, %v", current, err)
	}
	releaseCleanup.Do(func() { close(b.resume) })
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if rows := f.savedRows(t); rows != 0 {
		t.Fatalf("expired A copy remains: %d rows", rows)
	}
	if err := <-connectDone; err != nil {
		t.Fatal(err)
	}
	current, err = f.tokens.Load(context.Background())
	if err != nil || current == nil || current.AuthorizationID == oldToken.AuthorizationID {
		t.Fatalf("callback did not publish a new authorization: %v, %v", current, err)
	}
	f.svc = f.newService(authSvc)
	f.load(t, pls(2))
	got, err := f.svc.Saved(context.Background())
	if err != nil || got.Status != playlists.StatusLoaded || len(got.Playlists) != 2 {
		t.Fatalf("new authorization list lost: got %+v, err %v", got, err)
	}
}

type callbackLoadBarrier struct {
	*auth.SQLiteTokenStore
	entered chan struct{}
	resume  chan struct{}
	first   atomic.Bool
}

func (s *callbackLoadBarrier) Load(ctx context.Context) (*auth.TokenRecord, error) {
	record, err := s.SQLiteTokenStore.Load(ctx)
	if s.first.CompareAndSwap(false, true) {
		close(s.entered)
		<-s.resume
	}
	return record, err
}

func TestSaved_NotConfiguredDeletesExistingCopy(t *testing.T) {
	for _, touch := range []string{"startup", "saved", "refresh", "enabled"} {
		t.Run(touch, func(t *testing.T) {
			f := newFixture(t, true)
			f.load(t, pls(1))
			svc := f.newService(auth.NewDisabledService())
			switch touch {
			case "startup":
				if err := svc.DeleteUnservable(context.Background()); err != nil {
					t.Fatal(err)
				}
			case "saved":
				got, err := svc.Saved(context.Background())
				if err != nil || got.Status != playlists.StatusNotConnected {
					t.Fatalf("got %+v, err %v; want not connected", got, err)
				}
			case "refresh":
				ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
				defer cancel()
				if _, err := svc.Refresh(ctx); !errors.Is(err, playlists.ErrNotConnected) {
					t.Fatalf("refresh: %v, want not connected", err)
				}
			case "enabled":
				got, err := f.svc.Saved(context.Background())
				if err != nil || got.Status != playlists.StatusLoaded || len(got.Playlists) != 1 {
					t.Fatalf("enabled got %+v, err %v", got, err)
				}
			}
			wantRows := 0
			if touch == "enabled" {
				wantRows = 1
			}
			if rows := f.savedRows(t); rows != wantRows {
				t.Fatalf("saved rows = %d, want %d", rows, wantRows)
			}
			record, err := f.tokens.Load(context.Background())
			if err != nil || record == nil {
				t.Fatalf("retained token: %v, %v", record, err)
			}
			var quota int
			if err := f.db.QueryRow(`SELECT COUNT(*) FROM quota_ledger`).Scan(&quota); err != nil || quota != 0 {
				t.Fatalf("quota rows = %d, err %v", quota, err)
			}
			if calls := f.fetcher.calls.Load(); calls != 0 {
				t.Fatalf("provider calls = %d", calls)
			}
			if f.logs.Len() != 0 {
				t.Fatalf("unexpected logs: %s", f.logs.String())
			}
		})
	}
}

func TestRefresh_DisabledCleansMalformedSavedCopy(t *testing.T) {
	for _, tc := range []struct {
		name, column string
		value        any
	}{
		{"timestamp", "fetched_at", "not-a-timestamp"},
		{"payload", "playlists", `["not a playlist"]`},
		{"blob timestamp", "fetched_at", []byte("not-a-timestamp")},
		{"blob payload", "playlists", []byte(`["not a playlist"]`)},
		{"zero blob timestamp", "fetched_at", []byte{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t, true)
			f.load(t, pls(1))
			query := "UPDATE saved_playlist_list SET " + tc.column + " = ?"
			if tc.name == "zero blob timestamp" {
				query = "UPDATE saved_playlist_list SET " + tc.column + " = zeroblob(?)"
				tc.value = 0
			}
			if _, err := f.db.Exec(query, tc.value); err != nil {
				t.Fatal(err)
			}
			if _, err := f.svc.Saved(context.Background()); !errors.Is(err, playlists.ErrLocal) {
				t.Fatalf("connected Saved error = %v, want local failure", err)
			}
			if f.savedRows(t) != 1 {
				t.Fatal("connected Saved removed malformed row")
			}
			before, err := f.tokens.Load(context.Background())
			if err != nil || before == nil {
				t.Fatalf("load token: %v", err)
			}
			svc := f.newService(auth.NewDisabledService())
			ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
			defer cancel()
			if _, err := svc.Refresh(ctx); !errors.Is(err, playlists.ErrNotConnected) {
				t.Fatalf("disabled Refresh error = %v, want not connected", err)
			}
			after, err := f.tokens.Load(context.Background())
			if err != nil || after == nil || after.AuthorizationID != before.AuthorizationID || after.CredentialRevision != before.CredentialRevision {
				t.Fatalf("token changed: before=%+v after=%+v err=%v", before, after, err)
			}
			var quota int
			if err := f.db.QueryRow(`SELECT COUNT(*) FROM quota_ledger`).Scan(&quota); err != nil || quota != 0 {
				t.Fatalf("quota rows = %d, err %v", quota, err)
			}
			if rows, calls := f.savedRows(t), f.fetcher.calls.Load(); rows != 0 || calls != 0 {
				t.Fatalf("saved rows=%d provider calls=%d, want none", rows, calls)
			}
		})
	}
}

func TestRefresh_DisabledCleansZeroBlobAuthorization(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	if _, err := f.db.Exec(`UPDATE saved_playlist_list SET authorization_id = zeroblob(0)`); err != nil {
		t.Fatal(err)
	}
	before, err := f.tokens.Load(context.Background())
	if err != nil || before == nil {
		t.Fatalf("load token: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	if _, err := f.newService(auth.NewDisabledService()).Refresh(ctx); !errors.Is(err, playlists.ErrNotConnected) {
		t.Fatalf("refresh: %v", err)
	}
	after, err := f.tokens.Load(context.Background())
	if err != nil || after == nil || after.AuthorizationID != before.AuthorizationID || after.CredentialRevision != before.CredentialRevision {
		t.Fatalf("token changed: before=%+v after=%+v err=%v", before, after, err)
	}
	var quota int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM quota_ledger`).Scan(&quota); err != nil || quota != 0 {
		t.Fatalf("quota rows = %d, err %v", quota, err)
	}
	if rows, calls := f.savedRows(t), f.fetcher.calls.Load(); rows != 0 || calls != 0 {
		t.Fatalf("saved rows=%d provider calls=%d, want none", rows, calls)
	}
}

type blockingLoadStore struct {
	*auth.SQLiteTokenStore
	entered chan struct{}
	resume  chan struct{}
}

func (s *blockingLoadStore) Load(ctx context.Context) (*auth.TokenRecord, error) {
	close(s.entered)
	<-s.resume
	return s.SQLiteTokenStore.Load(ctx)
}

func TestSaved_DisconnectBeforeTokenDeletion(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	store := &blockingLoadStore{SQLiteTokenStore: f.tokens, entered: make(chan struct{}), resume: make(chan struct{})}
	svc, err := auth.NewService(&auth.ServiceConfig{
		ClientID: "c", ClientSecret: "s", RedirectURL: "http://localhost/cb",
		EncryptionKey: strings.Repeat("k", 32), HTTPClient: &http.Client{Transport: oauthTransport{}},
	}, store, auth.NewInMemoryStateStore())
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- svc.Disconnect(context.Background()) }()
	<-store.entered
	var release sync.Once
	defer release.Do(func() { close(store.resume) })
	got, err := f.newService(svc).Saved(context.Background())
	if err != nil || got.Status != playlists.StatusNotConnected || f.savedRows(t) != 0 {
		t.Fatalf("got %+v, err %v, rows %d", got, err, f.savedRows(t))
	}
	record, err := f.tokens.Load(context.Background())
	if err != nil || record == nil {
		t.Fatalf("token before disconnect completes: %v, %v", record, err)
	}
	release.Do(func() { close(store.resume) })
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

type failingLoadStore struct{ *auth.SQLiteTokenStore }

func (s failingLoadStore) Load(context.Context) (*auth.TokenRecord, error) {
	return nil, errors.New("token read failed")
}

func TestSaved_AuthStoreFailureRetainsCopy(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	svc, err := auth.NewService(&auth.ServiceConfig{
		ClientID: "c", ClientSecret: "s", RedirectURL: "http://localhost/cb",
		EncryptionKey: strings.Repeat("k", 32),
	}, failingLoadStore{f.tokens}, auth.NewInMemoryStateStore())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.newService(svc).Saved(context.Background()); !errors.Is(err, playlists.ErrLocal) {
		t.Fatalf("Saved error = %v, want local failure", err)
	}
	if rows := f.savedRows(t); rows != 1 {
		t.Fatalf("saved rows = %d, want 1", rows)
	}
}

func TestCleanup_DeleteFailure(t *testing.T) {
	for _, touch := range []string{"saved", "startup", "refresh"} {
		t.Run(touch, func(t *testing.T) {
			f := newFixture(t, true)
			f.load(t, pls(1))
			if _, err := f.db.Exec(`CREATE TRIGGER reject_cleanup BEFORE DELETE ON saved_playlist_list BEGIN SELECT RAISE(FAIL, 'cleanup denied'); END`); err != nil {
				t.Fatal(err)
			}
			svc := f.newService(auth.NewDisabledService())
			switch touch {
			case "saved":
				got, err := svc.Saved(context.Background())
				if err != nil || got.Status != playlists.StatusNotConnected || !strings.Contains(f.logs.String(), "cleanup denied") {
					t.Fatalf("Saved = %+v, err %v, logs %q", got, err, f.logs.String())
				}
			case "startup":
				if err := svc.DeleteUnservable(context.Background()); !errors.Is(err, playlists.ErrLocal) {
					t.Fatalf("startup error = %v", err)
				}
			case "refresh":
				if _, err := svc.Refresh(context.Background()); !errors.Is(err, playlists.ErrLocal) {
					t.Fatalf("refresh error = %v", err)
				}
			}
			if rows := f.savedRows(t); rows != 1 {
				t.Fatalf("saved rows = %d, want 1", rows)
			}
		})
	}
}

func TestSaved_ReobservesRowReplacedAtDelete(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	f.now = f.now.Add(playlists.MaxAge)
	// Simulate a row replacement at the SQLite delete boundary. IGNORE makes
	// the outer delete affect zero rows; the next observation must see it.
	query := fmt.Sprintf(`CREATE TRIGGER replace_during_cleanup BEFORE DELETE ON saved_playlist_list
		BEGIN
			UPDATE saved_playlist_list SET fetched_at = '%s',
				playlists = '[{"playlist_id":"replacement","playlist_name":"new"}]' WHERE id = 1;
			SELECT RAISE(IGNORE);
		END`, f.now.Format(time.RFC3339Nano))
	if _, err := f.db.Exec(query); err != nil {
		t.Fatal(err)
	}
	got, err := f.svc.Saved(context.Background())
	if err != nil || got.Status != playlists.StatusLoaded || len(got.Playlists) != 1 || got.Playlists[0].PlaylistID != "replacement" {
		t.Fatalf("Saved after replacement = %+v, err %v", got, err)
	}
}

func (f *countingFetcher) FetchPlaylists(ctx context.Context, _ auth.AuthorizationBinding) ([]playlists.Playlist, error) {
	n := f.calls.Add(1)
	if f.fetch == nil {
		return nil, errors.New("fetcher must not be called")
	}
	return f.fetch(ctx, n)
}

func newFixture(t *testing.T, connected bool) *fixture {
	t.Helper()
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	encKey := strings.Repeat("k", 32)
	tokens, err := auth.NewSQLiteTokenStore(db, []byte(encKey))
	if err != nil {
		t.Fatalf("token store: %v", err)
	}
	authSvc, err := auth.NewService(&auth.ServiceConfig{
		ClientID: "c", ClientSecret: "s", RedirectURL: "http://localhost/cb", EncryptionKey: encKey,
		HTTPClient: &http.Client{Transport: oauthTransport{}},
	}, tokens, auth.NewInMemoryStateStore())
	if err != nil {
		t.Fatalf("auth service: %v", err)
	}
	f := &fixture{db: db, tokens: tokens, auth: authSvc, fetcher: &countingFetcher{},
		now: time.Date(2026, 12, 10, 8, 40, 0, 0, time.UTC), logs: &bytes.Buffer{}}
	if connected {
		f.connect(t)
	}
	f.svc = f.newService(authSvc)
	return f
}

func (f *fixture) newService(binder playlists.Binder) *playlists.Service {
	return playlists.NewService(f.db, binder, f.fetcher,
		playlists.WithClock(func() time.Time { return f.now }),
		playlists.WithLogger(slog.New(slog.NewTextHandler(f.logs, &slog.HandlerOptions{Level: slog.LevelDebug}))))
}

// connect exercises the actual authorization transition against a fake provider.
func (f *fixture) connect(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	attempt, err := f.auth.InitiateOAuth(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.auth.HandleOAuthCallback(ctx, "code", attempt.State); err != nil {
		t.Fatalf("OAuth callback: %v", err)
	}
}

func (f *fixture) savedRows(t *testing.T) int {
	t.Helper()
	var n int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM saved_playlist_list`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func pls(n int) []playlists.Playlist {
	out := make([]playlists.Playlist, n)
	for i := range out {
		out[i] = playlists.Playlist{PlaylistID: fmt.Sprintf("PL%03d", i), PlaylistName: fmt.Sprintf("Title %03d", i)}
	}
	return out
}

// load performs one successful refresh of the given list at f.now.
func (f *fixture) load(t *testing.T, list []playlists.Playlist) {
	t.Helper()
	f.fetcher.fetch = func(context.Context, int32) ([]playlists.Playlist, error) { return list, nil }
	if _, err := f.svc.Refresh(context.Background()); err != nil {
		t.Fatalf("refresh: %v", err)
	}
	f.fetcher.fetch = nil
	f.fetcher.calls.Store(0)
}

func TestSaved_LoadedCopyNeverCallsFetcher(t *testing.T) { // P1
	f := newFixture(t, true)
	f.load(t, pls(3))
	f.now = f.now.Add(time.Hour)

	got, err := f.svc.Saved(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != playlists.StatusLoaded || len(got.Playlists) != 3 || got.Playlists[2].PlaylistID != "PL002" {
		t.Fatalf("got %+v, want loaded 3 in order", got)
	}
	if got.FetchedAt == nil || !got.FetchedAt.Equal(time.Date(2026, 12, 10, 8, 40, 0, 0, time.UTC)) {
		t.Fatalf("fetched_at = %v, want time of the refresh", got.FetchedAt)
	}
	if n := f.fetcher.calls.Load(); n != 0 {
		t.Fatalf("fetcher calls = %d, want 0", n)
	}
}

func TestSaved_ConnectedWithoutCopyIsNotLoaded(t *testing.T) { // P2
	f := newFixture(t, true)
	got, err := f.svc.Saved(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != playlists.StatusNotLoaded || got.FetchedAt != nil || got.Playlists == nil || len(got.Playlists) != 0 {
		t.Fatalf("got %+v, want not_loaded with empty non-nil list", got)
	}
}

func TestSaved_NotConnectedAndNotConfigured(t *testing.T) { // P3
	for name, binder := range map[string]func(*fixture) playlists.Binder{
		"no account":     func(f *fixture) playlists.Binder { return f.auth },
		"not configured": func(*fixture) playlists.Binder { return auth.NewDisabledService() },
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t, false)
			svc := f.newService(binder(f))
			got, err := svc.Saved(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			if got.Status != playlists.StatusNotConnected || got.FetchedAt != nil || len(got.Playlists) != 0 {
				t.Fatalf("got %+v, want not_connected", got)
			}
			if f.fetcher.calls.Load() != 0 || f.logs.Len() != 0 {
				t.Fatalf("calls=%d logs=%q, want none", f.fetcher.calls.Load(), f.logs.String())
			}
		})
	}
}

func TestSaved_ThirtyDayBoundary(t *testing.T) { // P5
	f := newFixture(t, true)
	f.load(t, pls(2))
	start := f.now

	f.now = start.Add(30*24*time.Hour - time.Second)
	if got, _ := f.svc.Saved(context.Background()); got.Status != playlists.StatusLoaded {
		t.Fatalf("at +30d-1s status = %s, want loaded", got.Status)
	}
	f.now = start.Add(30 * 24 * time.Hour)
	got, err := f.svc.Saved(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != playlists.StatusNotLoaded {
		t.Fatalf("at +30d status = %s, want not_loaded", got.Status)
	}
	if n := f.savedRows(t); n != 0 {
		t.Fatalf("expired rows = %d, want deleted", n)
	}
}

func TestSaved_OtherAuthorizationOrDisconnectDeletesCopy(t *testing.T) { // P6
	t.Run("new authorization", func(t *testing.T) {
		f := newFixture(t, true)
		f.load(t, pls(2))
		f.connect(t)
		got, err := f.svc.Saved(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != playlists.StatusNotLoaded || f.savedRows(t) != 0 {
			t.Fatalf("status=%s rows=%d, want not_loaded and deleted", got.Status, f.savedRows(t))
		}
	})
	t.Run("disconnect", func(t *testing.T) {
		f := newFixture(t, true)
		f.load(t, pls(2))
		if err := f.auth.Disconnect(context.Background()); err != nil {
			t.Fatal(err)
		}
		got, err := f.svc.Saved(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != playlists.StatusNotConnected || f.savedRows(t) != 0 {
			t.Fatalf("status=%s rows=%d, want not_connected and deleted", got.Status, f.savedRows(t))
		}
	})
}

func TestRefresh_ReplacesCopyOnlyOnSuccess(t *testing.T) { // P7/P8 at service level
	f := newFixture(t, true)
	f.load(t, pls(2))
	f.fetcher.fetch = func(context.Context, int32) ([]playlists.Playlist, error) { return nil, errors.New("page 2 failed") }
	if _, err := f.svc.Refresh(context.Background()); !errors.Is(err, playlists.ErrUpstream) {
		t.Fatalf("err = %v, want ErrUpstream", err)
	}
	got, _ := f.svc.Saved(context.Background())
	if got.Status != playlists.StatusLoaded || len(got.Playlists) != 2 {
		t.Fatalf("after failed refresh got %+v, want previous copy", got)
	}
}

func TestRefresh_NotConnectedDeletesCopyAndSendsNothing(t *testing.T) { // P11
	f := newFixture(t, true)
	f.load(t, pls(2))
	if err := f.auth.Disconnect(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.Refresh(context.Background()); !errors.Is(err, playlists.ErrNotConnected) {
		t.Fatalf("err = %v, want ErrNotConnected", err)
	}
	if f.fetcher.calls.Load() != 0 || f.savedRows(t) != 0 {
		t.Fatalf("calls=%d rows=%d, want 0/0", f.fetcher.calls.Load(), f.savedRows(t))
	}
}

func TestRefresh_ConcurrentRefreshesShareOneSequence(t *testing.T) { // P12
	f := newFixture(t, true)
	release := make(chan struct{})
	entered := make(chan struct{})
	f.fetcher.fetch = func(ctx context.Context, call int32) ([]playlists.Playlist, error) {
		if call == 1 {
			close(entered)
			<-release
		}
		return pls(5), nil
	}
	var wg sync.WaitGroup
	results := make([]playlists.List, 2)
	errs := make([]error, 2)
	wg.Add(1)
	go func() { defer wg.Done(); results[0], errs[0] = f.svc.Refresh(context.Background()) }()
	<-entered
	wg.Add(1)
	waiting := make(chan struct{})
	go func() { defer wg.Done(); close(waiting); results[1], errs[1] = f.svc.Refresh(context.Background()) }()
	<-waiting
	time.Sleep(20 * time.Millisecond) // let the second request reach the wait
	close(release)
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("refresh %d: %v", i, err)
		}
	}
	if n := f.fetcher.calls.Load(); n != 1 {
		t.Fatalf("fetch sequences = %d, want 1", n)
	}
	if len(results[1].Playlists) != 5 || !results[0].FetchedAt.Equal(*results[1].FetchedAt) {
		t.Fatalf("waiting refresh got %+v, want the same copy", results[1])
	}
}

func TestRefresh_WaiterRunsOwnSequenceAfterFailure(t *testing.T) {
	f := newFixture(t, true)
	release := make(chan struct{})
	entered := make(chan struct{})
	f.fetcher.fetch = func(ctx context.Context, call int32) ([]playlists.Playlist, error) {
		if call == 1 {
			close(entered)
			<-release
			return nil, errors.New("upstream failed")
		}
		return pls(1), nil
	}
	first := make(chan error, 1)
	go func() { _, err := f.svc.Refresh(context.Background()); first <- err }()
	<-entered
	second := make(chan error, 1)
	go func() { _, err := f.svc.Refresh(context.Background()); second <- err }()
	time.Sleep(20 * time.Millisecond)
	close(release)
	if err := <-first; !errors.Is(err, playlists.ErrUpstream) {
		t.Fatalf("first err = %v", err)
	}
	if err := <-second; err != nil {
		t.Fatalf("second err = %v, want own successful sequence", err)
	}
	if n := f.fetcher.calls.Load(); n != 2 {
		t.Fatalf("fetch sequences = %d, want 2", n)
	}
}

func TestRefresh_SaveFailureKeepsPreviousCopy(t *testing.T) { // P13 at service level
	f := newFixture(t, true)
	f.load(t, pls(2))
	if _, err := f.db.Exec(`CREATE TRIGGER fail_save BEFORE UPDATE ON saved_playlist_list BEGIN SELECT RAISE(ABORT, 'disk full'); END;
		CREATE TRIGGER fail_save_ins BEFORE INSERT ON saved_playlist_list BEGIN SELECT RAISE(ABORT, 'disk full'); END;`); err != nil {
		t.Fatal(err)
	}
	f.fetcher.fetch = func(context.Context, int32) ([]playlists.Playlist, error) { return pls(9), nil }
	if _, err := f.svc.Refresh(context.Background()); !errors.Is(err, playlists.ErrLocal) {
		t.Fatalf("err = %v, want ErrLocal", err)
	}
	got, _ := f.svc.Saved(context.Background())
	if len(got.Playlists) != 2 {
		t.Fatalf("got %d playlists, want previous 2", len(got.Playlists))
	}
}

func TestDeleteUnservable_AtStartup(t *testing.T) { // P14
	t.Run("expired", func(t *testing.T) {
		f := newFixture(t, true)
		f.load(t, pls(1))
		f.now = f.now.Add(31 * 24 * time.Hour)
		if err := f.svc.DeleteUnservable(context.Background()); err != nil {
			t.Fatal(err)
		}
		if f.savedRows(t) != 0 {
			t.Fatal("expired copy not deleted")
		}
	})
	t.Run("other authorization", func(t *testing.T) {
		f := newFixture(t, true)
		f.load(t, pls(1))
		f.connect(t)
		if err := f.svc.DeleteUnservable(context.Background()); err != nil {
			t.Fatal(err)
		}
		if f.savedRows(t) != 0 {
			t.Fatal("copy of a non-current authorization not deleted")
		}
	})
	t.Run("servable kept", func(t *testing.T) {
		f := newFixture(t, true)
		f.load(t, pls(1))
		if err := f.svc.DeleteUnservable(context.Background()); err != nil {
			t.Fatal(err)
		}
		if f.savedRows(t) != 1 {
			t.Fatal("servable copy deleted")
		}
	})
}

func TestCleanup_BlobAuthorizationAndIgnoredDelete(t *testing.T) {
	for _, ignored := range []bool{false, true} {
		t.Run(fmt.Sprintf("ignored=%v", ignored), func(t *testing.T) {
			f := newFixture(t, true)
			f.load(t, pls(1))
			if _, err := f.db.Exec(`UPDATE saved_playlist_list SET authorization_id = ?`, []byte("other")); err != nil {
				t.Fatal(err)
			}
			if ignored {
				if _, err := f.db.Exec(`CREATE TRIGGER ignore_cleanup BEFORE DELETE ON saved_playlist_list BEGIN SELECT RAISE(IGNORE); END`); err != nil {
					t.Fatal(err)
				}
			}
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			err := f.newService(auth.NewDisabledService()).DeleteUnservable(ctx)
			if ignored {
				if !errors.Is(err, playlists.ErrLocal) {
					t.Fatalf("ignored delete error = %v", err)
				}
				if f.savedRows(t) != 1 {
					t.Fatal("row lost")
				}
			} else if err != nil || f.savedRows(t) != 0 {
				t.Fatalf("cleanup error = %v", err)
			}
			if f.fetcher.calls.Load() != 0 {
				t.Fatal("provider called")
			}
		})
	}
}
