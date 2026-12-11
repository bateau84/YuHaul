package queue

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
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

	t.Run("cancel while waiting for the writer", func(t *testing.T) {
		release, holder := holdWriter(t, s)
		reqCtx, cancel := context.WithCancel(ctx)
		ran := false
		errc := make(chan error, 1)
		go func() {
			errc <- s.WithAdmissionTx(reqCtx, 30*time.Second, func(context.Context, *sql.Tx) error { ran = true; return nil })
		}()
		cancel()
		if err := <-errc; !errors.Is(err, context.Canceled) || ran {
			t.Fatalf("err=%v ran=%v, want a cancelled wait that never ran", err, ran)
		}
		close(release)
		if err := <-holder; err != nil {
			t.Fatal(err)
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

	t.Run("a bounded wait runs out", func(t *testing.T) {
		release, holder := holdWriter(t, s)
		err := s.WithAdmissionTx(ctx, 100*time.Millisecond, func(context.Context, *sql.Tx) error { return nil })
		close(release)
		<-holder
		if err == nil {
			t.Fatal("the wait for the writer was unbounded")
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

// ADR-046: on a file-backed database with the writer held by another
// connection, the request's cancel and the scope's bound end the wait
// promptly, not after SQLite's 5 s busy_timeout.
func TestWithAdmissionTxContendedWriterHonoursCancelAndBound(t *testing.T) {
	s := newSharedStore(t)
	hold := func(t *testing.T) {
		release, holder := holdWriter(t, s)
		t.Cleanup(func() {
			close(release)
			if err := <-holder; err != nil {
				t.Errorf("holder: %v", err)
			}
		})
	}

	t.Run("cancel", func(t *testing.T) {
		hold(t)
		ctx, cancel := context.WithCancel(context.Background())
		timer := time.AfterFunc(300*time.Millisecond, cancel)
		defer timer.Stop()
		ran := false
		start := time.Now()
		err := s.WithAdmissionTx(ctx, 5*time.Second, func(context.Context, *sql.Tx) error { ran = true; return nil })
		elapsed := time.Since(start)
		if !errors.Is(err, context.Canceled) || errors.Is(err, ErrAdmissionWriterUnavailable) || ran {
			t.Fatalf("err=%v ran=%v, want the request's cancellation and no admission", err, ran)
		}
		if elapsed < 300*time.Millisecond || elapsed > 1500*time.Millisecond {
			t.Fatalf("returned after %v, want between the cancel (300ms) and 1.5s", elapsed)
		}
	})

	t.Run("bound", func(t *testing.T) {
		hold(t)
		start := time.Now()
		err := s.WithAdmissionTx(context.Background(), 100*time.Millisecond, func(context.Context, *sql.Tx) error {
			t.Fatal("fn ran without the writer")
			return nil
		})
		elapsed := time.Since(start)
		if !errors.Is(err, ErrAdmissionWriterUnavailable) {
			t.Fatalf("err=%v, want ErrAdmissionWriterUnavailable", err)
		}
		if got := diag.Classify(err, "unknown", "unknown").SQLite; got != "SQLITE_BUSY" {
			t.Fatalf("diag SQLite=%q, want SQLITE_BUSY (err=%v)", got, err)
		}
		if elapsed < 100*time.Millisecond || elapsed > 1500*time.Millisecond {
			t.Fatalf("returned after %v, want between the bound (100ms) and 1.5s", elapsed)
		}
	})
}
