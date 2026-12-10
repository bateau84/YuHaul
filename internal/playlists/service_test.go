package playlists_test

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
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

// connect stores a new authorization (a new authorization ID), as Connect does.
func (f *fixture) connect(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	rec, err := f.tokens.Load(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var expected *auth.CredentialVersion
	if rec != nil {
		expected = &auth.CredentialVersion{AuthorizationID: rec.AuthorizationID, Revision: rec.CredentialRevision}
	}
	now := time.Now().UTC()
	if _, err := f.tokens.ReplaceAuthorization(ctx, expected, &auth.TokenRecord{
		Provider: "youtube", AccessToken: "a", TokenType: "Bearer", Expiry: now.Add(time.Hour), ConnectedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatalf("replace authorization: %v", err)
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
		if err := f.tokens.Delete(context.Background()); err != nil {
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
	if err := f.tokens.Delete(context.Background()); err != nil {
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
