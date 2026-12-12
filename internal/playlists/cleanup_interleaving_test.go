package playlists_test

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/playlists"
	"modernc.org/sqlite"
)

// deleteBarrierDriver delegates every database operation to SQLite. It only
// pauses cleanup immediately before SQLite executes the conditional delete.
type deleteBarrierDriver struct {
	dsn     string
	entered chan int
	proceed chan struct{}
}

func TestRefresh_DisabledReobservesReplacedSQLiteValues(t *testing.T) {
	for _, tc := range []struct{ name, initial, replacement string }{
		{"authorization storage", "authorization_id = zeroblob(0)", "authorization_id = x'01'"},
		{"authorization equivalent bytes different storage", "authorization_id = x'616263'", "authorization_id = 'abc'"},
		{"timestamp storage", "fetched_at = zeroblob(0)", "fetched_at = ''"},
		{"timestamp content", "fetched_at = zeroblob(0)", "fetched_at = x'01'"},
		{"payload content", "playlists = '[]'", `playlists = '[{"playlist_id":"new","playlist_name":"new"}]'`},
		{"payload storage", "playlists = '[]'", "playlists = CAST('[]' AS BLOB)"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t, true)
			f.load(t, pls(1))
			if _, err := f.db.Exec("UPDATE saved_playlist_list SET " + tc.initial); err != nil {
				t.Fatal(err)
			}
			var path string
			if err := f.db.QueryRow(`SELECT file FROM pragma_database_list WHERE name = 'main'`).Scan(&path); err != nil {
				t.Fatal(err)
			}
			barrier := &deleteBarrierDriver{dsn: path, entered: make(chan int), proceed: make(chan struct{})}
			db := sql.OpenDB(barrier)
			db.SetMaxOpenConns(1)
			t.Cleanup(func() { _ = db.Close() })
			svc := playlists.NewService(db, auth.NewDisabledService(), f.fetcher)
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			done := make(chan error, 1)
			go func() { _, err := svc.Refresh(ctx); done <- err }()
			wait := func(want int) {
				t.Helper()
				select {
				case n := <-barrier.entered:
					if n != want {
						t.Fatalf("delete attempt %d, want %d", n, want)
					}
				case err := <-done:
					t.Fatalf("refresh ended before delete %d: %v", want, err)
				case <-ctx.Done():
					t.Fatal(ctx.Err())
				}
			}
			wait(1)
			if _, err := f.db.Exec("UPDATE saved_playlist_list SET " + tc.replacement); err != nil {
				t.Fatal(err)
			}
			barrier.proceed <- struct{}{}
			wait(2)
			if f.savedRows(t) != 1 {
				t.Fatal("replacement deleted by stale observation")
			}
			barrier.proceed <- struct{}{}
			select {
			case err := <-done:
				if !errors.Is(err, playlists.ErrNotConnected) {
					t.Fatalf("refresh: %v", err)
				}
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			if f.savedRows(t) != 0 || f.fetcher.calls.Load() != 0 {
				t.Fatal("cleanup or provider calls incorrect")
			}
		})
	}
}

func (d *deleteBarrierDriver) Connect(context.Context) (driver.Conn, error) {
	c, err := (&sqlite.Driver{}).Open(d.dsn)
	if err != nil {
		return nil, err
	}
	return &deleteBarrierConn{Conn: c, barrier: d}, nil
}

func (d *deleteBarrierDriver) Driver() driver.Driver { return &sqlite.Driver{} }

type deleteBarrierConn struct {
	driver.Conn
	barrier *deleteBarrierDriver
	deletes int
}

func (c *deleteBarrierConn) QueryContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	return c.Conn.(driver.QueryerContext).QueryContext(ctx, query, args)
}

func (c *deleteBarrierConn) ExecContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	if strings.Contains(query, "DELETE FROM saved_playlist_list") {
		c.deletes++
		select {
		case c.barrier.entered <- c.deletes:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		select {
		case <-c.barrier.proceed:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	return c.Conn.(driver.ExecerContext).ExecContext(ctx, query, args)
}

func TestSaved_ConcurrentRefreshSameTimestampReobserved(t *testing.T) {
	f := newFixture(t, true)
	f.load(t, pls(1))
	originalTime := f.now
	var path string
	if err := f.db.QueryRow(`SELECT file FROM pragma_database_list WHERE name = 'main'`).Scan(&path); err != nil {
		t.Fatal(err)
	}
	barrier := &deleteBarrierDriver{dsn: path, entered: make(chan int), proceed: make(chan struct{})}
	db := sql.OpenDB(barrier)
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })
	svc := playlists.NewService(db, f.auth, f.fetcher, playlists.WithClock(func() time.Time { return f.now }))

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	fetchStarted, fetchRelease := make(chan struct{}), make(chan struct{})
	var release sync.Once
	defer release.Do(func() { close(fetchRelease) })
	f.fetcher.fetch = func(ctx context.Context, _ int32) ([]playlists.Playlist, error) {
		close(fetchStarted)
		select {
		case <-fetchRelease:
			return pls(2), nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	refreshDone := make(chan error, 1)
	go func() { _, err := f.svc.Refresh(ctx); refreshDone <- err }()
	select {
	case <-fetchStarted:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	f.now = originalTime.Add(playlists.MaxAge)
	savedDone := make(chan error, 1)
	go func() { _, err := svc.Saved(ctx); savedDone <- err }()
	waitDelete := func(want int) {
		t.Helper()
		select {
		case n := <-barrier.entered:
			if n != want {
				t.Fatalf("delete attempt = %d, want %d", n, want)
			}
		case err := <-savedDone:
			t.Fatalf("Saved ended before delete %d: %v", want, err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	waitDelete(1)
	f.now = originalTime
	release.Do(func() { close(fetchRelease) })
	select {
	case err := <-refreshDone:
		if err != nil {
			t.Fatalf("refresh: %v", err)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	var timestamp, payload string
	if err := f.db.QueryRow(`SELECT fetched_at, playlists FROM saved_playlist_list WHERE id = 1`).Scan(&timestamp, &payload); err != nil {
		t.Fatal(err)
	}
	if timestamp != originalTime.Format(time.RFC3339Nano) || !strings.Contains(payload, "PL001") {
		t.Fatalf("refresh row = %s %s", timestamp, payload)
	}
	f.now = originalTime.Add(playlists.MaxAge)
	select {
	case barrier.proceed <- struct{}{}:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	waitDelete(2)
	var stillThere int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM saved_playlist_list WHERE playlists = ?`, payload).Scan(&stillThere); err != nil || stillThere != 1 {
		t.Fatalf("replacement before second delete: rows=%d err=%v", stillThere, err)
	}
	select {
	case barrier.proceed <- struct{}{}:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	select {
	case err := <-savedDone:
		if err != nil {
			t.Fatal(err)
		}
	case <-ctx.Done():
		t.Fatal(fmt.Errorf("Saved did not finish: %w", ctx.Err()))
	}
	if f.savedRows(t) != 0 {
		t.Fatal("expired replacement was not cleaned up")
	}
}
