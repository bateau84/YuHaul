package metadata_test

import (
	"context"
	"database/sql"
	"sync/atomic"
	"testing"

	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ARS-020 §10.10, Yield between write transactions: ExpireStale leaves the
// write lock free between its Expire chunks, so a competing writer on another
// pool can take it. After each chunk's COMMIT the competitor tries
// BEGIN IMMEDIATE without a busy handler, in a tight loop, until it wins or
// ExpireStale's next chunk is already committing (the gap is then lost).
func TestExpireStaleYieldsWriteLockBetweenChunks(t *testing.T) {
	ms, path := openIndexDB(t)
	const rows, batch = 450, 50
	chunks := rows / batch
	setBatch(t, batch)
	later := seedHeld(t, ms, rows, "yield")
	pinPacer(t, "expire", batch)
	var logs logRecords
	mgr := lifecycleManager(t, ms, later, &logs)

	other, err := store.Open(context.Background(), path)
	require.NoError(t, err)
	t.Cleanup(func() { _ = other.Close() })
	conn, err := other.Conn(context.Background())
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	_, err = conn.ExecContext(context.Background(), "PRAGMA busy_timeout = 0")
	require.NoError(t, err)

	var committing atomic.Int64 // chunks that have reached their COMMIT
	gaps := make(chan int64, chunks)
	metadata.SetTestHooks(t, metadata.TestHooks{Commit: func(ctx context.Context, c *sql.Conn) error {
		k := committing.Add(1)
		_, err := c.ExecContext(ctx, "COMMIT")
		if err == nil && k < int64(chunks) {
			gaps <- k
		}
		return err
	}})

	won := make(chan int, 1)
	done := make(chan struct{})
	t.Cleanup(func() { close(done); <-won }) // stop the competitor before conn closes
	go func() {
		wins := 0
		defer func() { won <- wins }()
		for {
			var k int64
			select {
			case <-done:
				return
			case got, ok := <-gaps:
				if !ok {
					return
				}
				k = got
			}
			for committing.Load() == k {
				select {
				case <-done:
					return
				default:
				}
				if _, err := conn.ExecContext(context.Background(), "BEGIN IMMEDIATE"); err != nil {
					continue // locked: ExpireStale holds it, or SQLITE_BUSY
				}
				if _, err := conn.ExecContext(context.Background(), "COMMIT"); err != nil {
					t.Errorf("competitor commit: %v", err)
				}
				wins++
				break
			}
		}
	}()

	expired, err := mgr.ExpireStale(context.Background())
	close(gaps)
	require.NoError(t, err)
	assert.Equal(t, rows, expired)
	assert.EqualValues(t, chunks, committing.Load())
	wins := <-won
	won <- wins // for the cleanup's receive
	// Every gap is at least 1 ms against a spinning competitor; allow one
	// lost gap for a descheduled goroutine on a loaded host.
	assert.GreaterOrEqual(t, wins, chunks-2, "the competitor took the lock in nearly every gap between %d chunks", chunks)
}

// ExpireStale stops in the yield when its context ends, and returns the
// chunks already committed with the context's error.
func TestExpireStaleYieldHonoursCancellation(t *testing.T) {
	ms, _ := openIndexDB(t)
	setBatch(t, 50)
	later := seedHeld(t, ms, 150, "cancel")
	pinPacer(t, "expire", 50)
	var logs logRecords
	mgr := lifecycleManager(t, ms, later, &logs)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	metadata.SetTestHooks(t, metadata.TestHooks{Commit: func(c context.Context, conn *sql.Conn) error {
		_, err := conn.ExecContext(c, "COMMIT")
		cancel()
		return err
	}})

	expired, err := mgr.ExpireStale(ctx)
	require.ErrorIs(t, err, context.Canceled)
	// Without the yield the next Expire also fails on ctx, but as an expire
	// transaction error; the prefix shows the yield is where it stopped.
	require.ErrorContains(t, err, "metadata: expire stale: yield: context canceled")
	assert.Equal(t, 50, expired, "the first chunk committed, then the yield saw the cancellation")
	assert.Equal(t, 100, count(t, ms.DB(), "title_search_doc"))
}
