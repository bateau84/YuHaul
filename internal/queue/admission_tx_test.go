package queue

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/store"
)

// WithAdmissionTx is the bounded writer scope of the final POST admission.

// newSharedStore opens a file-backed store. These tests need two connections
// contending for one database's writer; storetest.Open's ":memory:" gives
// every pooled connection its own private database, so nothing would contend.
func newSharedStore(t *testing.T) *Store {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "q.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	s, err := NewStore(db)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// holdWriter runs a retry transaction that holds the writer until release is
// closed, and returns once it holds it. An early holder error fails the test.
func holdWriter(t *testing.T, s *Store) (release chan struct{}, holder <-chan error) {
	t.Helper()
	held, rel := make(chan struct{}), make(chan struct{})
	h := make(chan error, 1)
	go func() {
		h <- s.WithRetryTx(context.Background(), func(*sql.Tx) error { close(held); <-rel; return nil })
	}()
	select {
	case <-held:
	case err := <-h:
		t.Fatalf("holder ended before holding the writer: %v", err)
	}
	return rel, h
}

func TestWithAdmissionTxHoldsTheWriterOnlyForTheScope(t *testing.T) {
	ctx := context.Background()
	s := newSharedStore(t)
	entered, finish := make(chan struct{}), make(chan struct{})
	done := make(chan error, 1)
	go func() {
		// The bound only has to outlast the competing writer's 150 ms wait,
		// which now ends on its context (ADR-046), not at store.BusyTimeout.
		done <- s.WithAdmissionTx(ctx, 2*time.Second, func(_ context.Context, tx *sql.Tx) error {
			close(entered)
			<-finish
			return nil
		})
	}()
	<-entered
	// Another writer cannot proceed while the scope holds the writer.
	other, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
	start := time.Now()
	err := s.WithRetryTx(other, func(*sql.Tx) error { return nil })
	waited := time.Since(start)
	cancel()
	if err == nil {
		t.Fatal("a second writer ran inside the admission scope")
	}
	if waited > time.Second {
		t.Fatalf("the competing writer waited %v; its 150 ms context was not honoured", waited)
	}
	close(finish)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	// Released: the writer is free again before the caller does anything else.
	if err := s.WithRetryTx(ctx, func(*sql.Tx) error { return nil }); err != nil {
		t.Fatalf("writer not released after the scope: %v", err)
	}
}

func TestWithAdmissionTxCancelEndsOnlyTheWait(t *testing.T) {
	ctx := context.Background()
	s := newSharedStore(t)

	// ADR-046 Confirmation 1: holdWriter returns only once the writer is held,
	// so the waiter is contended from its first attempt; the cancel fires
	// 300 ms into that wait. A return before the cancel, or the old 5 s
	// busy_timeout, fails.
	t.Run("cancel while waiting for the writer", func(t *testing.T) {
		release, holder := holdWriter(t, s)
		defer func() {
			close(release)
			if err := <-holder; err != nil {
				t.Fatal(err)
			}
		}()
		reqCtx, cancel := context.WithCancel(ctx)
		var cancelledAt atomic.Int64
		timer := time.AfterFunc(300*time.Millisecond, func() { cancelledAt.Store(time.Now().UnixNano()); cancel() })
		defer timer.Stop()
		ran := false
		start := time.Now()
		err := s.WithAdmissionTx(reqCtx, 30*time.Second, func(context.Context, *sql.Tx) error { ran = true; return nil })
		returned := time.Now()
		if !errors.Is(err, context.Canceled) || errors.Is(err, ErrAdmissionWriterUnavailable) || ran {
			t.Fatalf("err=%v ran=%v, want the request's cancellation and no admission", err, ran)
		}
		if at := cancelledAt.Load(); at == 0 || returned.UnixNano() < at {
			t.Fatalf("returned before the cancel (after %v)", returned.Sub(start))
		}
		if d := returned.Sub(start); d > 1500*time.Millisecond {
			t.Fatalf("returned after %v, want within 1.5s", d)
		}
	})

	t.Run("cancel after the writer is held does not interrupt the scope", func(t *testing.T) {
		reqCtx, cancel := context.WithCancel(ctx)
		err := s.WithAdmissionTx(reqCtx, 5*time.Second, func(txCtx context.Context, tx *sql.Tx) error {
			cancel()
			var n int
			if err := tx.QueryRowContext(txCtx, `SELECT count(*) FROM run`).Scan(&n); err != nil {
				return err // the transaction must survive the request's cancellation
			}
			return nil
		})
		if err != nil {
			t.Fatalf("request cancellation tore the writer scope: %v", err)
		}
	})

	// ADR-046 Confirmation 2: the 100 ms bound, not busy_timeout, ends the wait.
	t.Run("a bounded wait runs out", func(t *testing.T) {
		release, holder := holdWriter(t, s)
		start := time.Now()
		err := s.WithAdmissionTx(ctx, 100*time.Millisecond, func(context.Context, *sql.Tx) error {
			t.Error("fn ran without the writer")
			return nil
		})
		elapsed := time.Since(start)
		close(release)
		if herr := <-holder; herr != nil {
			t.Fatal(herr)
		}
		if !errors.Is(err, ErrAdmissionWriterUnavailable) || !errors.Is(err, store.ErrWriterWaitBound) {
			t.Fatalf("err=%v, want ErrAdmissionWriterUnavailable wrapping ErrWriterWaitBound", err)
		}
		if errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("a bound must stay distinguishable from a request deadline: %v", err)
		}
		if got := diag.Classify(err, "unknown", "unknown").SQLite; got != "SQLITE_BUSY" {
			t.Fatalf("diag SQLite=%q, want SQLITE_BUSY (err=%v)", got, err)
		}
		if elapsed < 100*time.Millisecond || elapsed > 1500*time.Millisecond {
			t.Fatalf("returned after %v, want between the bound (100ms) and 1.5s", elapsed)
		}
	})

	t.Run("an error rolls back and releases", func(t *testing.T) {
		boom := errors.New("boom")
		if err := s.WithAdmissionTx(ctx, time.Second, func(context.Context, *sql.Tx) error { return boom }); !errors.Is(err, boom) {
			t.Fatalf("err=%v", err)
		}
		if err := s.WithRetryTx(ctx, func(*sql.Tx) error { return nil }); err != nil {
			t.Fatal(err)
		}
	})
}

// WithRetryTx passes one context as both the wait and the transaction context
// (run_now, stop and finalization callers, often under a deadline). Reaching
// that deadline while the writer is held is the caller's deadline, never a
// writer-wait bound (ADR-046 bound-deadline rule).
func TestWithRetryTxDeadlineWhileContendedIsDeadlineExceeded(t *testing.T) {
	s := newSharedStore(t)
	release, holder := holdWriter(t, s)
	defer func() {
		close(release)
		if err := <-holder; err != nil {
			t.Fatal(err)
		}
	}()
	for i := range 20 {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
		err := s.WithRetryTx(ctx, func(*sql.Tx) error { t.Error("fn ran without the writer"); return nil })
		cancel()
		if !errors.Is(err, context.DeadlineExceeded) || errors.Is(err, store.ErrWriterWaitBound) {
			t.Fatalf("run %d: err=%v, want DeadlineExceeded and not ErrWriterWaitBound", i, err)
		}
	}
}
