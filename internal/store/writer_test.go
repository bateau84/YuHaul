package store_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"modernc.org/sqlite"
)

// ADR-046: write-lock-first waits honour cancellation and bounds. Every test
// uses a file-backed database opened with the production DSN (store.Open) and
// a second *sql.DB on the same file that holds BEGIN IMMEDIATE, so the wait is
// a real SQLite write-lock wait, not a pool wait.

type writerFixture struct {
	db     *sql.DB // the waiter's pool
	holder *sql.DB // a separate pool on the same file
}

var (
	writerTemplateOnce sync.Once
	writerTemplate     []byte
	writerTemplateErr  error
)

// newWriterFixture copies a migrated database file (migrating once per test
// binary keeps -race runs fast), opens it with store.Open (the production DSN)
// for the waiter, and opens a second pool on the same file for the holder.
func newWriterFixture(t *testing.T) writerFixture {
	t.Helper()
	writerTemplateOnce.Do(func() {
		path := filepath.Join(os.TempDir(), fmt.Sprintf("yuhaul-writer-template-%d.db", os.Getpid()))
		defer os.Remove(path)
		db, err := store.Open(context.Background(), path)
		if err != nil {
			writerTemplateErr = err
			return
		}
		if _, err := db.Exec(`CREATE TABLE writer_probe (x INTEGER); PRAGMA wal_checkpoint(TRUNCATE);`); err != nil {
			writerTemplateErr = err
			_ = db.Close()
			return
		}
		if err := db.Close(); err != nil {
			writerTemplateErr = err
			return
		}
		writerTemplate, writerTemplateErr = os.ReadFile(path)
	})
	require.NoError(t, writerTemplateErr)
	path := filepath.Join(t.TempDir(), "writer.db")
	require.NoError(t, os.WriteFile(path, writerTemplate, 0o600))
	db, err := store.Open(context.Background(), path)
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	holder, err := sql.Open("sqlite", path+"?_journal_mode=WAL")
	require.NoError(t, err)
	t.Cleanup(func() { _ = holder.Close() })
	return writerFixture{db: db, holder: holder}
}

// hold takes the write lock on the holder pool and returns once it is held.
// release ends the hold (idempotent).
func (f writerFixture) hold(t *testing.T) (release func()) {
	t.Helper()
	ctx := context.Background()
	conn, err := f.holder.Conn(ctx)
	require.NoError(t, err)
	_, err = conn.ExecContext(ctx, `BEGIN IMMEDIATE`)
	require.NoError(t, err)
	var once sync.Once
	release = func() {
		once.Do(func() {
			_, _ = conn.ExecContext(ctx, `ROLLBACK`)
			_ = conn.Close()
		})
	}
	t.Cleanup(release)
	return release
}

func isSQLiteBusy(err error) bool {
	var se *sqlite.Error
	return errors.As(err, &se) && se.Code()&0xff == 5
}

// shape runs one of the two helper entry points and ends the transaction it
// returns with commit (or rollback when commit is false).
type shape struct {
	name  string
	begin func(waitCtx context.Context, db *sql.DB, w store.WriterWait) (end func(commit bool) error, waited time.Duration, err error)
}

var shapes = []shape{
	{"BeginWriterTx", func(waitCtx context.Context, db *sql.DB, w store.WriterWait) (func(bool) error, time.Duration, error) {
		tx, waited, err := store.BeginWriterTx(waitCtx, waitCtx, db, w)
		if err != nil {
			return nil, waited, err
		}
		return func(commit bool) error {
			if _, err := tx.Exec(`INSERT INTO writer_probe (x) VALUES (1)`); err != nil {
				return err
			}
			if commit {
				return tx.Commit()
			}
			return tx.Rollback()
		}, waited, nil
	}},
	{"BeginImmediate", func(waitCtx context.Context, db *sql.DB, w store.WriterWait) (func(bool) error, time.Duration, error) {
		conn, waited, err := store.BeginImmediate(waitCtx, db, w)
		if err != nil {
			return nil, waited, err
		}
		return func(commit bool) error {
			defer conn.Close()
			ctx := context.Background()
			if _, err := conn.ExecContext(ctx, `INSERT INTO writer_probe (x) VALUES (1)`); err != nil {
				return err
			}
			stmt := `ROLLBACK`
			if commit {
				stmt = `COMMIT`
			}
			_, err := conn.ExecContext(ctx, stmt)
			return err
		}, waited, nil
	}},
}

func TestWriterWaitEndsOnCancel(t *testing.T) {
	for _, sh := range shapes {
		t.Run(sh.name, func(t *testing.T) {
			t.Parallel()
			f := newWriterFixture(t)
			f.hold(t)
			ctx, cancel := context.WithCancel(context.Background())
			var cancelledAt time.Time
			var mu sync.Mutex
			start := time.Now()
			timer := time.AfterFunc(300*time.Millisecond, func() {
				mu.Lock()
				cancelledAt = time.Now()
				mu.Unlock()
				cancel()
			})
			defer timer.Stop()
			_, _, err := sh.begin(ctx, f.db, store.WriterWait{Op: "test"})
			returned := time.Now()
			require.ErrorIs(t, err, context.Canceled)
			mu.Lock()
			defer mu.Unlock()
			assert.False(t, returned.Before(cancelledAt), "returned before the cancel")
			assert.Less(t, returned.Sub(start), 1500*time.Millisecond, "the cancel was not honoured promptly")
		})
	}
}

func TestWriterWaitPreservesCancelCause(t *testing.T) {
	f := newWriterFixture(t)
	f.hold(t)
	stopped := errors.New("stopped by user")
	ctx, cancel := context.WithCancelCause(context.Background())
	cancel(stopped)
	_, _, err := store.BeginWriterTx(ctx, ctx, f.db, store.WriterWait{Op: "test"})
	require.ErrorIs(t, err, context.Canceled)
	require.ErrorIs(t, err, stopped)
}

func TestWriterWaitReachesItsBound(t *testing.T) {
	for _, sh := range shapes {
		t.Run(sh.name, func(t *testing.T) {
			t.Parallel()
			f := newWriterFixture(t)
			f.hold(t)
			start := time.Now()
			_, _, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test", Bound: 100 * time.Millisecond})
			elapsed := time.Since(start)
			require.ErrorIs(t, err, store.ErrWriterWaitBound)
			assert.True(t, isSQLiteBusy(err), "the bound must wrap the last SQLITE_BUSY: %v", err)
			assert.NotErrorIs(t, err, context.DeadlineExceeded)
			assert.GreaterOrEqual(t, elapsed, 100*time.Millisecond)
			assert.Less(t, elapsed, 1500*time.Millisecond)
		})
	}

	t.Run("txCtx deadline equal to the bound is still a bound", func(t *testing.T) {
		t.Parallel()
		f := newWriterFixture(t)
		f.hold(t)
		txCtx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		start := time.Now()
		_, _, err := store.BeginWriterTx(context.Background(), txCtx, f.db, store.WriterWait{Op: "test", Bound: 100 * time.Millisecond})
		require.ErrorIs(t, err, store.ErrWriterWaitBound)
		assert.NotErrorIs(t, err, context.DeadlineExceeded)
		assert.Less(t, time.Since(start), 1500*time.Millisecond)
	})

	t.Run("a negative bound is rejected", func(t *testing.T) {
		f := newWriterFixture(t)
		_, _, err := store.BeginWriterTx(context.Background(), context.Background(), f.db, store.WriterWait{Op: "test", Bound: -time.Second})
		require.Error(t, err)
	})
}

func TestWriterWaitGivesUpAtBusyTimeout(t *testing.T) {
	for _, sh := range shapes {
		t.Run(sh.name, func(t *testing.T) {
			t.Parallel()
			f := newWriterFixture(t)
			f.hold(t)
			start := time.Now()
			_, _, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test"})
			elapsed := time.Since(start)
			require.ErrorIs(t, err, store.ErrWriterBusy)
			assert.Equal(t, "SQLITE_BUSY", diag.Classify(err, "unknown", "unknown").SQLite)
			assert.GreaterOrEqual(t, elapsed, store.BusyTimeout)
			assert.Less(t, elapsed, store.BusyTimeout+time.Second)
		})
	}
}

func TestWriterWaitAcquiresAfterRelease(t *testing.T) {
	for _, sh := range shapes {
		t.Run(sh.name, func(t *testing.T) {
			t.Parallel()
			f := newWriterFixture(t)
			release := f.hold(t)
			var releasedAt time.Time
			var mu sync.Mutex
			timer := time.AfterFunc(200*time.Millisecond, func() {
				release()
				mu.Lock()
				releasedAt = time.Now()
				mu.Unlock()
			})
			defer timer.Stop()
			end, waited, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test"})
			acquired := time.Now()
			require.NoError(t, err)
			require.NoError(t, end(true))
			mu.Lock()
			rel := releasedAt
			mu.Unlock()
			// The release is stamped after ROLLBACK returns, so allow the
			// waiter to win the lock a moment before the stamp.
			assert.False(t, acquired.Before(rel.Add(-50*time.Millisecond)), "acquired before the release")
			assert.Less(t, acquired.Sub(rel), time.Second)
			assert.GreaterOrEqual(t, waited, 150*time.Millisecond)
			var n int
			require.NoError(t, f.db.QueryRow(`SELECT count(*) FROM writer_probe`).Scan(&n))
			assert.Equal(t, 1, n, "the acquired transaction must commit a real write")
		})
	}
}

// markConnection creates a connection-scoped TEMP table on the pool's only
// connection, so a later borrow can tell whether it got the same physical
// connection back or a new one.
func markConnection(t *testing.T, db *sql.DB) {
	t.Helper()
	_, err := db.Exec(`CREATE TEMP TABLE IF NOT EXISTS conn_marker (x)`)
	require.NoError(t, err)
}

// borrowState borrows the pool's connection (failing if it is not returned
// within 2 s) and reports its busy_timeout and whether it is the marked one.
func borrowState(t *testing.T, db *sql.DB) (busyMS int64, marked bool) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	conn, err := db.Conn(ctx)
	require.NoError(t, err, "the connection was not returned to the pool")
	defer conn.Close()
	require.NoError(t, conn.QueryRowContext(ctx, `PRAGMA busy_timeout`).Scan(&busyMS))
	var n int
	require.NoError(t, conn.QueryRowContext(ctx, `SELECT count(*) FROM temp.sqlite_master WHERE name = 'conn_marker'`).Scan(&n))
	return busyMS, n == 1
}

func TestWriterWaitRestoresAndReturnsTheConnection(t *testing.T) {
	wantMS := store.BusyTimeout.Milliseconds()
	type outcome struct {
		name string
		run  func(t *testing.T, f writerFixture, sh shape)
		// keepsConnection: the same physical connection must come back.
		keepsConnection bool
	}
	outcomes := []outcome{
		{"acquired then committed", func(t *testing.T, f writerFixture, sh shape) {
			end, _, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test"})
			require.NoError(t, err)
			require.NoError(t, end(true))
		}, true},
		{"acquired then rolled back", func(t *testing.T, f writerFixture, sh shape) {
			end, _, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test"})
			require.NoError(t, err)
			require.NoError(t, end(false))
		}, true},
		{"cancelled wait", func(t *testing.T, f writerFixture, sh shape) {
			release := f.hold(t)
			defer release()
			ctx, cancel := context.WithCancel(context.Background())
			time.AfterFunc(100*time.Millisecond, cancel)
			_, _, err := sh.begin(ctx, f.db, store.WriterWait{Op: "test"})
			require.ErrorIs(t, err, context.Canceled)
		}, true},
		{"bound", func(t *testing.T, f writerFixture, sh shape) {
			release := f.hold(t)
			defer release()
			_, _, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test", Bound: 50 * time.Millisecond})
			require.ErrorIs(t, err, store.ErrWriterWaitBound)
		}, true},
		{"busy limit", func(t *testing.T, f writerFixture, sh shape) {
			release := f.hold(t)
			defer release()
			_, _, err := sh.begin(context.Background(), f.db, store.WriterWait{Op: "test"})
			require.ErrorIs(t, err, store.ErrWriterBusy)
		}, true},
	}
	for _, sh := range shapes {
		for _, oc := range outcomes {
			t.Run(sh.name+"/"+oc.name, func(t *testing.T) {
				t.Parallel()
				f := newWriterFixture(t)
				f.db.SetMaxOpenConns(1)
				markConnection(t, f.db)
				oc.run(t, f, sh)
				busy, marked := borrowState(t, f.db)
				assert.Equal(t, wantMS, busy)
				if oc.keepsConnection {
					assert.True(t, marked, "the restored connection should have been pooled, not replaced")
				}
			})
		}
	}

	t.Run("BeginWriterTx/acquired then txCtx cancelled", func(t *testing.T) {
		t.Parallel()
		f := newWriterFixture(t)
		f.db.SetMaxOpenConns(1)
		txCtx, cancel := context.WithCancel(context.Background())
		tx, _, err := store.BeginWriterTx(context.Background(), txCtx, f.db, store.WriterWait{Op: "test"})
		require.NoError(t, err)
		cancel()
		// database/sql rolls the Tx back when txCtx ends.
		require.Eventually(t, func() bool { return errors.Is(tx.Commit(), sql.ErrTxDone) }, 2*time.Second, 10*time.Millisecond)
		busy, _ := borrowState(t, f.db)
		assert.Equal(t, wantMS, busy)
	})
}

func TestWriterWaitDiscardsAConnectionItCannotRestore(t *testing.T) {
	for _, sh := range shapes {
		t.Run(sh.name, func(t *testing.T) {
			f := newWriterFixture(t)
			f.db.SetMaxOpenConns(1)
			markConnection(t, f.db)
			f.hold(t)
			restoreFault := errors.New("injected restore failure")
			defer store.SetWriterRestoreFault(func() error { return restoreFault })()
			ctx, cancel := context.WithCancel(context.Background())
			time.AfterFunc(100*time.Millisecond, cancel)
			_, _, err := sh.begin(ctx, f.db, store.WriterWait{Op: "test"})
			require.ErrorIs(t, err, context.Canceled, "the outcome, not the cleanup error, is returned")
			require.NotErrorIs(t, err, restoreFault)
			busy, marked := borrowState(t, f.db)
			assert.False(t, marked, "an unrestored connection must be discarded, not pooled")
			assert.Equal(t, store.BusyTimeout.Milliseconds(), busy)
		})
	}
}

func TestBeginWriterTxReleasesItsGoroutine(t *testing.T) {
	f := newWriterFixture(t)
	before := runtime.NumGoroutine()
	for range 20 {
		tx, _, err := store.BeginWriterTx(context.Background(), context.Background(), f.db, store.WriterWait{Op: "test"})
		require.NoError(t, err)
		require.NoError(t, tx.Commit())
	}
	assert.Eventually(t, func() bool { return runtime.NumGoroutine() <= before+1 }, 2*time.Second, 10*time.Millisecond,
		"goroutines leaked: before=%d now=%d", before, runtime.NumGoroutine())
}

type recordedLog struct {
	level slog.Level
	msg   string
	attrs map[string]slog.Value
}

type recordingHandler struct {
	mu      sync.Mutex
	records []recordedLog
}

func (h *recordingHandler) Enabled(context.Context, slog.Level) bool { return true }
func (h *recordingHandler) Handle(_ context.Context, r slog.Record) error {
	rec := recordedLog{level: r.Level, msg: r.Message, attrs: map[string]slog.Value{}}
	r.Attrs(func(a slog.Attr) bool { rec.attrs[a.Key] = a.Value; return true })
	h.mu.Lock()
	h.records = append(h.records, rec)
	h.mu.Unlock()
	return nil
}
func (h *recordingHandler) WithAttrs([]slog.Attr) slog.Handler { return h }
func (h *recordingHandler) WithGroup(string) slog.Handler      { return h }
func (h *recordingHandler) all() []recordedLog {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]recordedLog(nil), h.records...)
}

func TestWriterWaitLogging(t *testing.T) {
	t.Run("uncontended acquisition logs nothing", func(t *testing.T) {
		f := newWriterFixture(t)
		h := &recordingHandler{}
		tx, _, err := store.BeginWriterTx(context.Background(), context.Background(), f.db, store.WriterWait{Op: "test", Logger: slog.New(h)})
		require.NoError(t, err)
		require.NoError(t, tx.Commit())
		assert.Empty(t, h.all())
	})
	t.Run("cancellation", func(t *testing.T) {
		f := newWriterFixture(t)
		f.hold(t)
		h := &recordingHandler{}
		ctx, cancel := context.WithCancel(context.Background())
		time.AfterFunc(100*time.Millisecond, cancel)
		_, _, err := store.BeginWriterTx(ctx, ctx, f.db, store.WriterWait{Op: "queue_admission", Logger: slog.New(h)})
		require.ErrorIs(t, err, context.Canceled)
		recs := h.all()
		require.Len(t, recs, 1)
		assert.Equal(t, slog.LevelInfo, recs[0].level)
		assert.Equal(t, "sqlite writer wait ended by cancellation", recs[0].msg)
		assert.Equal(t, "queue_admission", recs[0].attrs["op"].String())
		assert.Equal(t, "canceled", recs[0].attrs["cause"].String())
		assert.Contains(t, recs[0].attrs, "waited_ms")
		assert.Positive(t, recs[0].attrs["attempts"].Int64())
	})
	t.Run("deadline", func(t *testing.T) {
		f := newWriterFixture(t)
		f.hold(t)
		h := &recordingHandler{}
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		_, _, err := store.BeginImmediate(ctx, f.db, store.WriterWait{Op: "test", Logger: slog.New(h)})
		require.ErrorIs(t, err, context.DeadlineExceeded)
		recs := h.all()
		require.Len(t, recs, 1)
		assert.Equal(t, "sqlite writer wait ended by cancellation", recs[0].msg)
		assert.Equal(t, "deadline", recs[0].attrs["cause"].String())
	})
	t.Run("bound", func(t *testing.T) {
		f := newWriterFixture(t)
		f.hold(t)
		h := &recordingHandler{}
		_, _, err := store.BeginWriterTx(context.Background(), context.Background(), f.db, store.WriterWait{Op: "test", Bound: 100 * time.Millisecond, Logger: slog.New(h)})
		require.ErrorIs(t, err, store.ErrWriterWaitBound)
		recs := h.all()
		require.Len(t, recs, 1)
		assert.Equal(t, slog.LevelWarn, recs[0].level)
		assert.Equal(t, "sqlite writer wait reached its bound", recs[0].msg)
		assert.Equal(t, int64(100), recs[0].attrs["bound_ms"].Int64())
	})
	t.Run("busy limit", func(t *testing.T) {
		t.Parallel()
		f := newWriterFixture(t)
		f.hold(t)
		h := &recordingHandler{}
		_, _, err := store.BeginImmediate(context.Background(), f.db, store.WriterWait{Op: "test", Logger: slog.New(h)})
		require.ErrorIs(t, err, store.ErrWriterBusy)
		recs := h.all()
		require.Len(t, recs, 1)
		assert.Equal(t, slog.LevelWarn, recs[0].level)
		assert.Equal(t, "sqlite writer wait reached busy_timeout", recs[0].msg)
	})
	t.Run("acquired after a long wait", func(t *testing.T) {
		t.Parallel()
		f := newWriterFixture(t)
		release := f.hold(t)
		time.AfterFunc(1100*time.Millisecond, release)
		h := &recordingHandler{}
		tx, waited, err := store.BeginWriterTx(context.Background(), context.Background(), f.db, store.WriterWait{Op: "test", Logger: slog.New(h)})
		require.NoError(t, err)
		require.NoError(t, tx.Commit())
		assert.GreaterOrEqual(t, waited, time.Second)
		recs := h.all()
		require.Len(t, recs, 1)
		assert.Equal(t, slog.LevelInfo, recs[0].level)
		assert.Equal(t, "sqlite writer acquired after waiting", recs[0].msg)
	})
}

// A deadline on a context passed as both waitCtx and txCtx is the caller's
// deadline, not a bound: the outcome must be DeadlineExceeded every time,
// never a race with the clock that sometimes reports ErrWriterWaitBound.
func TestWriterWaitSharedContextDeadlineIsNotABound(t *testing.T) {
	f := newWriterFixture(t)
	f.hold(t)
	for i := range 20 {
		h := &recordingHandler{}
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
		_, _, err := store.BeginWriterTx(ctx, ctx, f.db, store.WriterWait{Op: "test", Logger: slog.New(h)})
		cancel()
		require.ErrorIs(t, err, context.DeadlineExceeded, "run %d", i)
		require.NotErrorIs(t, err, store.ErrWriterWaitBound, "run %d", i)
		recs := h.all()
		require.Len(t, recs, 1, "run %d", i)
		assert.Equal(t, slog.LevelInfo, recs[0].level, "run %d", i)
		assert.Equal(t, "sqlite writer wait ended by cancellation", recs[0].msg, "run %d", i)
		assert.Equal(t, "deadline", recs[0].attrs["cause"].String(), "run %d", i)
	}
}

// The helper's pauses must equal SQLite's own busy-handler back-off, so
// helper writers compete for a freed lock on the same terms as writers still
// waiting in SQLite's handler (ADR-046; ADR-048 relies on it). This is
// sqliteDefaultBusyCallback's delays[] in modernc.org/sqlite v1.58.0
// (lib/sqlite.go, _delays): the last value repeats for every later pause.
func TestWriterPausesMatchSQLiteBusyBackoff(t *testing.T) {
	sqliteDelaysMS := []int64{1, 2, 5, 10, 15, 20, 25, 25, 25, 50, 50, 100}
	for i := range 40 {
		want := sqliteDelaysMS[min(i, len(sqliteDelaysMS)-1)]
		assert.Equal(t, time.Duration(want)*time.Millisecond, store.WriterPause(i), "pause %d", i)
	}
}

// The pacer tests (ADR-048) model waiters with busyDelays; they must keep
// using the same schedule as the writer helper.
func TestWritePacerBusyDelaysEqualWriterPauses(t *testing.T) {
	for i := range len(busyDelays) + 5 {
		want := 100 * time.Millisecond
		if i < len(busyDelays) {
			want = busyDelays[i] * time.Millisecond
		}
		assert.Equal(t, want, store.WriterPause(i), "pause %d", i)
	}
}
