package metadata_test

import (
	"context"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A slow cold-cache reconcile must be distinguishable from lock waits while it
// runs: the progress callback reports the phase, committed batches and the
// cumulative lock-wait and hold time.
func TestPrepareSearchIndexReportsReconcileProgress(t *testing.T) {
	ctx := context.Background()
	ms, _ := openIndexDB(t)
	db := ms.DB()
	now := time.Now().UTC()
	seedRaw(t, db, 7, now)
	setBatch(t, 2)

	var got []metadata.ReconcileProgress
	stats, err := metadata.PrepareSearchIndex(ctx, db, now,
		metadata.WithReconcileProgress(0, func(p metadata.ReconcileProgress) { got = append(got, p) }))
	require.NoError(t, err)

	require.Len(t, got, stats.Reconcile.Batches, "an interval of 0 reports every committed batch")
	for i, p := range got {
		assert.Equal(t, i+1, p.Batches)
		assert.Contains(t, []string{"fts_orphans", "doc_check", "add_missing", "done"}, p.Phase)
		assert.Positive(t, p.Held, "batch %d held the write lock", i+1)
		assert.GreaterOrEqual(t, p.LockWait, time.Duration(0))
		if i > 0 {
			assert.GreaterOrEqual(t, p.Held, got[i-1].Held, "hold time is cumulative")
			assert.GreaterOrEqual(t, p.LockWait, got[i-1].LockWait, "lock wait is cumulative")
			assert.GreaterOrEqual(t, p.Added, got[i-1].Added)
		}
	}
	last := got[len(got)-1]
	assert.Equal(t, "done", last.Phase)
	assert.Equal(t, 7, last.Added)
}

// The default (no option) reports nothing, and a long interval suppresses
// reports for a fast reconcile, so a warm start logs no progress noise.
func TestPrepareSearchIndexProgressHonoursInterval(t *testing.T) {
	ms, _ := openIndexDB(t)
	db := ms.DB()
	now := time.Now().UTC()
	seedRaw(t, db, 5, now)
	setBatch(t, 1)

	calls := 0
	_, err := metadata.PrepareSearchIndex(context.Background(), db, now,
		metadata.WithReconcileProgress(time.Hour, func(metadata.ReconcileProgress) { calls++ }))
	require.NoError(t, err)
	assert.Zero(t, calls)
}
