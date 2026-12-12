package metadata

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func openInternalDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "w.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// inWriteTxHeld splits a transaction into work (lock taken to the start of
// COMMIT) and commit (COMMIT alone). A checkpoint-like slow COMMIT must land
// in commit only, or the pacer would size on it (ADR-048).
func TestInWriteTxHeldSplitsWorkAndCommit(t *testing.T) {
	db := openInternalDB(t)
	hooks = testHooks{commit: func(ctx context.Context, c *sql.Conn) error {
		time.Sleep(150 * time.Millisecond)
		_, err := c.ExecContext(ctx, "COMMIT")
		return err
	}}
	t.Cleanup(func() { hooks = testHooks{} })

	work, commit, err := inWriteTxHeld(context.Background(), db, func(*sql.Conn) error {
		time.Sleep(300 * time.Millisecond)
		return nil
	})
	require.NoError(t, err)
	assert.GreaterOrEqual(t, work, 300*time.Millisecond)
	assert.Less(t, work, 450*time.Millisecond, "work excludes the COMMIT")
	assert.GreaterOrEqual(t, commit, 150*time.Millisecond)
	assert.Less(t, commit, 300*time.Millisecond, "commit excludes the work")
}

// writeLoop leaves no gap after the loop's last transaction; the control
// waits one gap.
func TestWriteLoopNoGapAfterTheLastTransaction(t *testing.T) {
	old := store.MinWriteGap
	store.MinWriteGap = 500 * time.Millisecond
	t.Cleanup(func() { store.MinWriteGap = old })
	store.ResetWritePacerSizes()
	t.Cleanup(store.ResetWritePacerSizes)

	step := func(last bool) time.Duration {
		l := pacedLoop("nogap", 10, 1, 10)
		start := time.Now()
		r := l.step(context.Background(), func() (time.Duration, time.Duration, bool, error) {
			return time.Millisecond, time.Millisecond, last, nil
		})
		require.True(t, r.committed)
		require.NoError(t, r.stopErr)
		return time.Since(start)
	}
	assert.GreaterOrEqual(t, step(false), store.MinWriteGap, "control: a gap follows a transaction that is not the last")
	assert.Less(t, step(true), store.MinWriteGap/2, "no gap after the last transaction")
}

// The reconcile's scan page scales with the batch size: 2,000 rows per
// IndexWriteBatch changes, at least 10.
func TestScanPageScalesWithSize(t *testing.T) {
	old := IndexWriteBatch
	IndexWriteBatch = 200
	t.Cleanup(func() { IndexWriteBatch = old })
	assert.Equal(t, 10, scanPageFor(1))
	assert.Equal(t, 2000, scanPageFor(200))
	assert.Equal(t, 8000, scanPageFor(800))
}
