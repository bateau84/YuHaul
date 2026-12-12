package metadata

import (
	"context"
	"database/sql"
	"testing"
	"time"
)

// TestHooks exposes the transaction-boundary hooks to external tests.
type TestHooks struct {
	BeforeCommit func(ReconcileStats) error
	// BeforeBegin runs just before store.BeginImmediate starts the wait.
	BeforeBegin func()
	Rollback    func(ctx context.Context, c *sql.Conn) error
	Commit      func(ctx context.Context, c *sql.Conn) error
}

// SetTestHooks installs hooks until the test ends. Tests that use it must not
// run in parallel.
func SetTestHooks(t testing.TB, h TestHooks) {
	t.Helper()
	hooks = testHooks{beforeCommit: h.BeforeCommit, beforeBegin: h.BeforeBegin, rollback: h.Rollback, commit: h.Commit}
	t.Cleanup(func() { hooks = testHooks{} })
}

// ReconcileAtFixedSize runs the reconcile unpaced with batches of size
// changes, for tests of a batch's own bounds rather than of pacing.
func ReconcileAtFixedSize(ctx context.Context, db *sql.DB, now time.Time, size int) (ReconcileStats, error) {
	return reconcileSearchIndex(ctx, db, now, unpacedLoop(size))
}
