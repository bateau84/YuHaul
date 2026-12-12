package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"modernc.org/sqlite"
)

// WriterWait describes one wait for SQLite's writer (ADR-046).
type WriterWait struct {
	Op     string        // required; low-cardinality log label, e.g. "queue_admission"
	Bound  time.Duration // 0 = no bound beyond the contexts and BusyTimeout; < 0 is a programming error
	Logger *slog.Logger  // nil = slog.Default()
}

// ErrWriterWaitBound reports that the wait's bound deadline passed before the
// write lock was taken. It never wraps context.DeadlineExceeded.
var ErrWriterWaitBound = errors.New("store: writer wait reached its bound")

// ErrWriterBusy reports that BusyTimeout (wall time) passed before the write
// lock was taken. It wraps the last SQLITE_BUSY error.
var ErrWriterBusy = errors.New("store: writer busy")

// writerPauses is SQLite's own busy-handler back-off; later pauses use
// writerPauseCap. Using the same schedule keeps lock fairness against writers
// that still wait in SQLite's handler.
var writerPauses = [...]time.Duration{
	1 * time.Millisecond, 2 * time.Millisecond, 5 * time.Millisecond, 10 * time.Millisecond,
	15 * time.Millisecond, 20 * time.Millisecond, 25 * time.Millisecond, 25 * time.Millisecond,
	25 * time.Millisecond, 50 * time.Millisecond, 50 * time.Millisecond,
}

const writerPauseCap = 100 * time.Millisecond

// writerPause is the pause after the (i+1)th contended attempt.
func writerPause(i int) time.Duration {
	if i < len(writerPauses) {
		return writerPauses[i]
	}
	return writerPauseCap
}

// writerRestoreFault, when set by a test, makes every busy_timeout restore fail.
var writerRestoreFault func() error

// BeginWriterTx returns a plain *sql.Tx that already holds SQLite's write lock.
// waitCtx ends the wait; txCtx owns the transaction (database/sql rolls it back
// when txCtx ends). Most callers pass the same context twice. The caller ends
// the Tx with Commit or Rollback as usual; nothing else is needed: the
// dedicated connection returns to the pool when the Tx ends.
func BeginWriterTx(waitCtx, txCtx context.Context, db *sql.DB, w WriterWait) (*sql.Tx, time.Duration, error) {
	var tx *sql.Tx
	a := writerAcquisition{
		waitCtx: waitCtx, txCtx: txCtx, w: w,
		attempt: func(conn *sql.Conn) (error, error) {
			t, err := conn.BeginTx(txCtx, nil)
			if err != nil {
				return err, nil
			}
			// `run` exists from migration 001; its triggers name other
			// columns, so this statement takes the write lock and fires none.
			if _, err := t.ExecContext(context.WithoutCancel(waitCtx), `UPDATE run SET id = id WHERE 0`); err != nil {
				return err, closeAttemptTx(t)
			}
			tx = t
			return nil, nil
		},
		release: func(*sql.Conn) error { return closeAttemptTx(tx) },
	}
	conn, waited, err := a.run(db)
	if err != nil {
		return nil, waited, err
	}
	// conn.BeginTx holds the Conn's close lock (read side) until the Tx ends,
	// and Conn.Close takes the write side, so this returns the (already
	// restored) connection to the pool exactly when the Tx ends.
	go func() {
		if err := conn.Close(); err != nil && !errors.Is(err, sql.ErrConnDone) {
			a.logger().Warn("sqlite writer wait cleanup failed", "op", w.Op, "error", err)
		}
	}()
	return tx, waited, nil
}

// BeginImmediate returns a dedicated connection inside an open BEGIN IMMEDIATE
// transaction. The caller owns COMMIT/ROLLBACK, cleanup and Close under
// ARS-020 §10.5.
func BeginImmediate(ctx context.Context, db *sql.DB, w WriterWait) (*sql.Conn, time.Duration, error) {
	a := writerAcquisition{
		waitCtx: ctx, w: w,
		attempt: func(conn *sql.Conn) (error, error) {
			_, err := conn.ExecContext(context.WithoutCancel(ctx), `BEGIN IMMEDIATE`)
			if err != nil {
				return err, rollbackConn(ctx, conn)
			}
			return nil, nil
		},
		release: func(conn *sql.Conn) error { return rollbackConn(ctx, conn) },
	}
	return a.run(db)
}

func closeAttemptTx(tx *sql.Tx) error {
	if err := tx.Rollback(); err != nil && !errors.Is(err, sql.ErrTxDone) {
		return fmt.Errorf("roll back writer attempt: %w", err)
	}
	return nil
}

func rollbackConn(ctx context.Context, conn *sql.Conn) error {
	cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
	defer cancel()
	_, err := conn.ExecContext(cctx, `ROLLBACK`)
	if err != nil && !strings.Contains(err.Error(), "no transaction is active") {
		return fmt.Errorf("roll back writer attempt: %w", err)
	}
	return nil
}

// writerAcquisition is one wait for the write lock on a dedicated connection.
type writerAcquisition struct {
	waitCtx context.Context
	txCtx   context.Context // nil for BeginImmediate
	w       WriterWait
	attempt func(*sql.Conn) (error, error) // attempt error and separate cleanup error
	release func(*sql.Conn) error          // ends a held transaction

	start    time.Time
	bound    time.Time // zero when there is no bound deadline
	busy     time.Time
	attempts int
	lastBusy error
}

func (a *writerAcquisition) logger() *slog.Logger {
	if a.w.Logger != nil {
		return a.w.Logger
	}
	return slog.Default()
}

func (a *writerAcquisition) run(db *sql.DB) (*sql.Conn, time.Duration, error) {
	if a.w.Bound < 0 {
		return nil, 0, fmt.Errorf("store: writer wait %q: negative bound %v", a.w.Op, a.w.Bound)
	}
	a.start = time.Now()
	a.busy = a.start.Add(BusyTimeout)
	if a.w.Bound > 0 {
		a.bound = a.start.Add(a.w.Bound)
	}
	// txCtx's deadline is a bound only when it is not also waitCtx's deadline
	// (as in WithAdmissionTx, whose txCtx is detached from the request). When
	// both share it (BeginWriterTx(ctx, ctx)), it is the caller's deadline and
	// must be reported as DeadlineExceeded, not raced against the clock.
	if a.txCtx != nil {
		d, ok := a.txCtx.Deadline()
		wd, wok := a.waitCtx.Deadline()
		if ok && !(wok && wd.Equal(d)) && (a.bound.IsZero() || d.Before(a.bound)) {
			a.bound = d
		}
	}

	borrowCtx, cancel := context.WithDeadline(a.waitCtx, a.deadline())
	conn, err := db.Conn(borrowCtx)
	cancel()
	if err != nil {
		return nil, a.waited(), a.finish(a.outcome(fmt.Errorf("borrow writer connection: %w", err)))
	}

	if _, err := conn.ExecContext(context.WithoutCancel(a.waitCtx), `PRAGMA busy_timeout = 0`); err != nil {
		a.discard(conn)
		return nil, a.waited(), a.finish(a.outcome(fmt.Errorf("disable busy_timeout: %w", err)))
	}

	timer := time.NewTimer(time.Hour)
	timer.Stop()
	defer timer.Stop()
	var txDone <-chan struct{}
	if a.txCtx != nil {
		txDone = a.txCtx.Done()
	}
	for i := 0; ; i++ {
		if err := a.ended(); err != nil {
			a.cleanup(conn, false)
			return nil, a.waited(), a.finish(err)
		}
		a.attempts++
		err, cleanupErr := a.attempt(conn)
		if isBusy(err) {
			a.lastBusy = err
		}
		if cleanupErr != nil {
			a.cleanupWarn(cleanupErr)
			a.discard(conn)
			return nil, a.waited(), a.finish(a.outcome(fmt.Errorf("take write lock: %w", err)))
		}
		if err == nil {
			break
		}
		if !isBusy(err) {
			a.cleanup(conn, false)
			return nil, a.waited(), a.finish(a.outcome(fmt.Errorf("take write lock: %w", err)))
		}
		pause := writerPause(i)
		if rem := time.Until(a.deadline()); rem < pause {
			pause = max(rem, 0)
		}
		timer.Reset(pause)
		select {
		case <-timer.C:
		case <-a.waitCtx.Done():
			timer.Stop()
		case <-txDone:
			timer.Stop()
		}
	}

	// Acquired: restore before anything else uses the connection.
	if err := restoreBusyTimeout(a.waitCtx, conn); err != nil {
		a.cleanupWarn(err)
		if rerr := a.release(conn); rerr != nil {
			a.cleanupWarn(rerr)
		}
		a.discard(conn)
		return nil, a.waited(), a.finish(a.outcome(fmt.Errorf("restore busy_timeout: %w", err)))
	}
	if err := a.waitCtx.Err(); err != nil {
		// The wait's owner left while the lock was being taken: do not hand
		// over a writer nobody is waiting for.
		a.cleanup(conn, true)
		return nil, a.waited(), a.finish(a.ctxErr(a.waitCtx))
	}
	waited := a.waited()
	if waited >= time.Second {
		a.logger().Info("sqlite writer acquired after waiting", "op", a.w.Op, "waited_ms", waited.Milliseconds(), "attempts", a.attempts)
	}
	return conn, waited, nil
}

func (a *writerAcquisition) waited() time.Duration { return time.Since(a.start) }

// deadline is the earlier of the bound deadline and the busy deadline.
func (a *writerAcquisition) deadline() time.Time {
	if !a.bound.IsZero() && a.bound.Before(a.busy) {
		return a.bound
	}
	return a.busy
}

// ended returns the outcome when the wait must stop, in ADR-046's order:
// waitCtx, the bound by the clock, txCtx, the busy deadline by the clock.
func (a *writerAcquisition) ended() error {
	now := time.Now()
	switch {
	case a.waitCtx.Err() != nil:
		return a.ctxErr(a.waitCtx)
	case !a.bound.IsZero() && !now.Before(a.bound):
		if a.lastBusy != nil {
			return fmt.Errorf("%w (%s): %w", ErrWriterWaitBound, a.w.Op, a.lastBusy)
		}
		return fmt.Errorf("%w (%s)", ErrWriterWaitBound, a.w.Op)
	case a.txCtx != nil && a.txCtx.Err() != nil:
		return a.ctxErr(a.txCtx)
	case !now.Before(a.busy):
		if a.lastBusy != nil {
			return fmt.Errorf("%w (%s): %w", ErrWriterBusy, a.w.Op, a.lastBusy)
		}
		return fmt.Errorf("%w (%s)", ErrWriterBusy, a.w.Op)
	}
	return nil
}

// outcome reports a context or clock outcome when one applies, else cause.
func (a *writerAcquisition) outcome(cause error) error {
	if err := a.ended(); err != nil {
		return err
	}
	return fmt.Errorf("store: writer wait (%s): %w", a.w.Op, cause)
}

func (a *writerAcquisition) ctxErr(ctx context.Context) error {
	err := ctx.Err()
	if cause := context.Cause(ctx); cause != nil && cause != err {
		return fmt.Errorf("store: writer wait (%s): %w: %w", a.w.Op, err, cause)
	}
	return fmt.Errorf("store: writer wait (%s): %w", a.w.Op, err)
}

// finish writes the outcome record for a wait that ended without the lock.
func (a *writerAcquisition) finish(err error) error {
	l := a.logger()
	attrs := []any{"op", a.w.Op, "waited_ms", a.waited().Milliseconds(), "attempts", a.attempts}
	switch {
	case errors.Is(err, ErrWriterWaitBound):
		l.Warn("sqlite writer wait reached its bound", append(attrs, "bound_ms", a.bound.Sub(a.start).Milliseconds())...)
	case errors.Is(err, ErrWriterBusy):
		l.Warn("sqlite writer wait reached busy_timeout", attrs...)
	case errors.Is(err, context.Canceled):
		l.Info("sqlite writer wait ended by cancellation", append(attrs, "cause", "canceled")...)
	case errors.Is(err, context.DeadlineExceeded):
		l.Info("sqlite writer wait ended by cancellation", append(attrs, "cause", "deadline")...)
	}
	return err
}

// cleanup ends an exit that does not hand the lock to the caller: close the
// held transaction (when held), restore busy_timeout, and release the
// connection; a connection that cannot be confirmed clean is discarded.
// Failures are logged, never returned (ADR-046).
func (a *writerAcquisition) cleanup(conn *sql.Conn, held bool) {
	ok := true
	if held {
		if err := a.release(conn); err != nil {
			a.cleanupWarn(err)
			ok = false
		}
	}
	if ok {
		if err := restoreBusyTimeout(a.waitCtx, conn); err != nil {
			a.cleanupWarn(err)
			ok = false
		}
	}
	if !ok {
		a.discard(conn)
		return
	}
	if err := conn.Close(); err != nil {
		a.cleanupWarn(err)
	}
}

// discard removes the physical connection from the pool (ARS-020 §10.5).
func (a *writerAcquisition) discard(conn *sql.Conn) {
	if err := conn.Raw(func(any) error { return driver.ErrBadConn }); err != nil && !errors.Is(err, driver.ErrBadConn) {
		a.cleanupWarn(err)
	}
	if err := conn.Close(); err != nil && !errors.Is(err, sql.ErrConnDone) {
		a.cleanupWarn(err)
	}
}

func (a *writerAcquisition) cleanupWarn(err error) {
	a.logger().Warn("sqlite writer wait cleanup failed", "op", a.w.Op, "error", err)
}

// restoreBusyTimeout sets the connection's busy_timeout back to BusyTimeout
// and reads it back; anything but an exact read-back is an error.
func restoreBusyTimeout(ctx context.Context, conn *sql.Conn) error {
	if writerRestoreFault != nil {
		if err := writerRestoreFault(); err != nil {
			return err
		}
	}
	cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
	defer cancel()
	want := BusyTimeout.Milliseconds()
	if _, err := conn.ExecContext(cctx, fmt.Sprintf(`PRAGMA busy_timeout = %d`, want)); err != nil {
		return fmt.Errorf("restore busy_timeout: %w", err)
	}
	var got int64
	if err := conn.QueryRowContext(cctx, `PRAGMA busy_timeout`).Scan(&got); err != nil {
		return fmt.Errorf("read back busy_timeout: %w", err)
	}
	if got != want {
		return fmt.Errorf("busy_timeout reads %d, want %d", got, want)
	}
	return nil
}

func isBusy(err error) bool {
	var se *sqlite.Error
	return errors.As(err, &se) && se.Code()&0xff == 5
}
