package state

import (
	"context"
	"database/sql"
)

// TerminalCommitFunc observes the moment a run's terminal row is committed. It
// runs on the writer's goroutine, inside the writer, before the writer reads
// or writes anything else; it must not block or touch the database.
type TerminalCommitFunc func(runID int64, status RunStatus)

type terminalCommitKey struct{}

// WithTerminalCommit returns ctx carrying fn. The autocommit terminal writers
// (CompleteRun, FailRunWithScanOutcome and so FailRun, InterruptRun,
// InterruptRunWithCause) call fn right after their UPDATE provably changed the
// run's row (ARS-013 §2.2.1, ADR-045). Transactional writers never call it.
func WithTerminalCommit(ctx context.Context, fn TerminalCommitFunc) context.Context {
	return context.WithValue(ctx, terminalCommitKey{}, fn)
}

// changedOneRow reports whether res proves that exactly one row changed. An
// error from RowsAffected proves nothing.
func changedOneRow(res sql.Result) bool {
	n, err := res.RowsAffected()
	return err == nil && n == 1
}

// notifyTerminalCommit calls the observer on ctx, if any, when res proves the
// terminal UPDATE of runID changed its row.
func notifyTerminalCommit(ctx context.Context, res sql.Result, runID int64, status RunStatus) {
	fn, _ := ctx.Value(terminalCommitKey{}).(TerminalCommitFunc)
	if fn == nil || !changedOneRow(res) {
		return
	}
	fn(runID, status)
}
