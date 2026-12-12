package metadata_test

import (
	"context"
	"database/sql"
	"fmt"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// setGaps forces both gap lengths for one test, so the gap is d whether or
// not the last hold was over OverLimitHold (a slow first hold would otherwise
// pick the 110 ms long gap and leave the turn check little margin).
func setGaps(t *testing.T, d time.Duration) {
	t.Helper()
	oldMin, oldLong := store.MinWriteGap, store.LongWriteGap
	store.MinWriteGap, store.LongWriteGap = d, d
	t.Cleanup(func() { store.MinWriteGap, store.LongWriteGap = oldMin, oldLong })
}

// pacedLoops are the search-index write loops, each set up to need at least
// two transactions. run runs the loop once.
func pacedLoops() []struct {
	name  string
	setup func(t *testing.T) (run func(ctx context.Context) error)
} {
	return []struct {
		name  string
		setup func(t *testing.T) (run func(ctx context.Context) error)
	}{
		{"ExpireStale", func(t *testing.T) func(context.Context) error {
			ms, _ := openIndexDB(t)
			later := seedHeld(t, ms, 10, "turn")
			var logs logRecords
			mgr := lifecycleManager(t, ms, later, &logs)
			pinPacer(t, "expire", 5)
			return func(ctx context.Context) error { _, err := mgr.ExpireStale(ctx); return err }
		}},
		{"ReconcileSearchIndex", func(t *testing.T) func(context.Context) error {
			setBatch(t, 2)
			ms, _ := openIndexDB(t)
			for i := range 6 {
				put(t, ms, fmt.Sprintf("turn%d", i), fmt.Sprintf("Turn title %d", i), nil)
			}
			pinPacer(t, "reconcile", 2)
			return func(ctx context.Context) error {
				_, err := metadata.ReconcileSearchIndex(ctx, ms.DB(), idxNow)
				return err
			}
		}},
		{"OptimizeSearchIndex", func(t *testing.T) func(context.Context) error {
			ms := optimizeFixture(t, 300)
			old := metadata.OptimizeMergePages
			metadata.OptimizeMergePages = 2
			t.Cleanup(func() { metadata.OptimizeMergePages = old })
			pinPacer(t, "optimize", 2)
			return func(ctx context.Context) error {
				_, err := metadata.OptimizeSearchIndex(ctx, ms.DB())
				return err
			}
		}},
	}
}

// ADR-048: each paced loop holds store.PacingTurn across a transaction and
// the gap after it. With a 500 ms gap, the turn is still held right after the
// first COMMIT (signalled from the Commit hook).
func TestPacedLoopsHoldTheTurnAcrossTheGap(t *testing.T) {
	for _, loop := range pacedLoops() {
		t.Run(loop.name, func(t *testing.T) {
			run := loop.setup(t)
			setGaps(t, 500*time.Millisecond)
			firstCommit := make(chan struct{})
			commits := 0
			metadata.SetTestHooks(t, metadata.TestHooks{Commit: func(ctx context.Context, c *sql.Conn) error {
				_, err := c.ExecContext(ctx, "COMMIT")
				if commits++; commits == 1 {
					close(firstCommit)
				}
				return err
			}})

			done := make(chan error, 1)
			go func() { done <- run(context.Background()) }()
			<-firstCommit
			ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
			defer cancel()
			lockErr := store.PacingTurn.Lock(ctx)
			if lockErr == nil {
				store.PacingTurn.Unlock()
			}
			require.NoError(t, <-done)
			require.ErrorIs(t, lockErr, context.DeadlineExceeded, "the turn is held during the gap after the first transaction")
			assert.GreaterOrEqual(t, commits, 2)
		})
	}
}

// The inverse: while the test holds the turn, each loop waits for it, so
// under a short context it returns the context's error and commits nothing.
func TestPacedLoopsWaitForThePacingTurn(t *testing.T) {
	for _, loop := range pacedLoops() {
		t.Run(loop.name, func(t *testing.T) {
			run := loop.setup(t)
			commits := 0
			metadata.SetTestHooks(t, metadata.TestHooks{Commit: func(ctx context.Context, c *sql.Conn) error {
				commits++
				_, err := c.ExecContext(ctx, "COMMIT")
				return err
			}})
			require.NoError(t, store.PacingTurn.Lock(context.Background()))
			defer store.PacingTurn.Unlock()

			ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
			defer cancel()
			require.ErrorIs(t, run(ctx), context.DeadlineExceeded)
			assert.Zero(t, commits, "no transaction ran without the turn")
		})
	}
}
