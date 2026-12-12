package migration_test

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/migration"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// seedRows returns a source with n importable rows.
func seedRows(t *testing.T, n int) (*sql.DB, *migration.SourceSchema) {
	t.Helper()
	vals := make([]string, n)
	for i := range n {
		vals[i] = fmt.Sprintf("('y%03d', 'Paced title number %03d')", i, i)
	}
	return seedSource(t, "INSERT INTO videos (video_id, title) VALUES "+strings.Join(vals, ",")+";")
}

// pacedDest opens the importer's pool and a competitor's single connection
// over one destination file in WAL mode, as store.Open configures the
// server's database. The importer waits for the lock as the server's pool
// does (store.BusyTimeout); the competitor has no busy handler, so it gets the
// lock only when it is free at the moment it asks.
func pacedDest(t *testing.T) (importer *sql.DB, competitor *sql.Conn) {
	t.Helper()
	_, path := openDestDBFile(t)
	importer, err := sql.Open("sqlite", path+"?_journal_mode=WAL&_busy_timeout=5000")
	require.NoError(t, err)
	t.Cleanup(func() { _ = importer.Close() })
	other, err := sql.Open("sqlite", path+"?_journal_mode=WAL")
	require.NoError(t, err)
	t.Cleanup(func() { _ = other.Close() })
	competitor, err = other.Conn(context.Background())
	require.NoError(t, err)
	t.Cleanup(func() { _ = competitor.Close() })
	_, err = competitor.ExecContext(context.Background(), "PRAGMA busy_timeout = 0")
	require.NoError(t, err)
	return importer, competitor
}

// rival counts a competing writer's wins.
type rival struct {
	wins atomic.Int64
	stop func()
}

// competitor tries to take the write lock once in each gap of the importer.
// It sees a commit as a change of PRAGMA data_version on its own connection,
// waits half of MinWriteGap, and then tries BEGIN IMMEDIATE once, without a
// busy handler. A paced importer is then inside its gap, so the try wins (it
// calls onWin and commits nothing, so data_version does not move). An unpaced
// importer is by then inside its next chunk, so the try fails. Trying at once
// after the commit would not tell them apart: BeginTx is deferred, so even an
// unpaced importer leaves the lock free for the microseconds before a chunk's
// first write. It runs until stop or the end of the test.
func competitor(t *testing.T, conn *sql.Conn, onWin func()) *rival {
	t.Helper()
	ctx := context.Background()
	version := func() int64 {
		var v int64
		if err := conn.QueryRowContext(ctx, "PRAGMA data_version").Scan(&v); err != nil {
			t.Errorf("data_version: %v", err)
		}
		return v
	}
	r := &rival{}
	done, exited := make(chan struct{}), make(chan struct{})
	stopped := func() bool {
		select {
		case <-done:
			return true
		default:
			return false
		}
	}
	seen := version()
	go func() {
		defer close(exited)
		for !stopped() {
			v := version()
			if v == seen {
				continue // no new commit yet
			}
			seen = v
			// The importer just committed: try once, inside the gap.
			time.Sleep(store.MinWriteGap / 2)
			if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err == nil {
				if onWin != nil {
					onWin()
				}
				if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
					t.Errorf("competitor commit: %v", err)
				}
				r.wins.Add(1)
			}
		}
	}()
	var once sync.Once
	r.stop = func() { once.Do(func() { close(done); <-exited }) }
	t.Cleanup(r.stop)
	return r
}

// ADR-048 / ARS-002: the importer leaves the write lock free for a gap after
// each chunk but the last, so a writer with no busy handler can take it.
func TestRunChunkedGapLetsAnotherWriterIn(t *testing.T) {
	// Enough rows per chunk that an unpaced importer is still inside its next
	// chunk 15 ms after a commit.
	const rows, chunk = 400, 20
	chunks := rows / chunk
	src, schema := seedRows(t, rows)
	dest, conn := pacedDest(t)
	r := competitor(t, conn, nil)

	imp := migration.NewImporterWithChunkSize(src, dest, "batch-gap", chunk)
	p, err := imp.RunChunked(context.Background(), schema, nil)
	require.NoError(t, err)
	require.True(t, p.Completed)
	assert.Equal(t, rows, p.Inserted)
	require.Equal(t, chunks, p.Pacing.Transactions)
	// The importer commits each chunk and then its success marker. data_version
	// only says that something changed since the competitor last looked, so
	// two commits inside one lost gap look like one; count commits from the
	// importer, not the competitor. The lock is free after the marker, so the
	// competitor's last try wins; wait for it.
	commits := chunks + 1
	need := commits - 2 // one lost gap, for a descheduled goroutine on a loaded host
	require.Eventually(t, func() bool { return int(r.wins.Load()) >= need }, 5*time.Second, time.Millisecond,
		"the competitor took the lock in nearly every gap: won %d of %d", r.wins.Load(), commits)
	r.stop()
	t.Logf("competitor won %d of %d commits", r.wins.Load(), commits)
}

// A cancel that arrives during a gap returns through the ordinary
// cancellation path: committed chunks are kept, reported and counted.
func TestRunChunkedCancelDuringGapKeepsCommittedChunks(t *testing.T) {
	src, schema := seedRows(t, 6)
	dest, conn := pacedDest(t)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// The competitor wins the gap after the first chunk and cancels while it
	// holds the lock, so the cancel lands inside the importer's Gap.
	competitor(t, conn, cancel)

	var reported []int
	imp := migration.NewImporterWithChunkSize(src, dest, "batch-gap-cancel", 2)
	p, err := imp.RunChunked(ctx, schema, func(s migration.Progress) {
		reported = append(reported, s.Processed)
	})
	require.ErrorIs(t, err, context.Canceled)
	require.True(t, p.Cancelled)
	require.False(t, p.Completed)
	assert.Equal(t, 2, p.Processed)
	assert.Equal(t, 2, p.Inserted)
	assert.Equal(t, []int{2}, reported, "the committed chunk is still reported")
	requireReconciled(t, p)
	require.NotNil(t, p.TotalCorpusSize)
	assert.EqualValues(t, 2, *p.TotalCorpusSize)
	assert.Equal(t, 2, destCount(t, dest))
}

// ADR-048: a chunk whose hold is over 1.25 × TargetWriteHold makes the next
// chunk smaller. The target is forced to 1 ns, so every real hold is long and
// the next chunk shrinks to the floor of 1 row; the rows still all commit.
func TestRunChunkedShrinksChunksAfterALongHold(t *testing.T) {
	src, schema := seedRows(t, 12)
	dest := openDestDB(t)
	pinPacing(t, time.Nanosecond)

	var processed []int
	imp := migration.NewImporterWithChunkSize(src, dest, "batch-shrink", 10)
	p, err := imp.RunChunked(context.Background(), schema, func(s migration.Progress) {
		processed = append(processed, s.Processed)
	})
	require.NoError(t, err)
	require.True(t, p.Completed)
	assert.Equal(t, 12, p.Inserted)
	assert.Equal(t, []int{10, 11, 12}, processed, "the first chunk is the configured 10 rows; after its long hold each chunk is 1 row")
}

// PR #46 review: the progress callback runs outside PacingTurn. With the
// callback parked, another paced loop can still take the turn.
func TestRunChunkedReportsOutsideThePacingTurn(t *testing.T) {
	src, schema := seedRows(t, 4)
	dest := openDestDB(t)

	parked, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	done := make(chan error, 1)
	imp := migration.NewImporterWithChunkSize(src, dest, "batch-report-turn", 2)
	go func() {
		_, err := imp.RunChunked(context.Background(), schema, func(migration.Progress) {
			once.Do(func() { close(parked); <-release })
		})
		done <- err
	}()
	<-parked
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	err := store.PacingTurn.Lock(ctx)
	if err == nil {
		store.PacingTurn.Unlock()
	}
	close(release)
	require.NoError(t, <-done)
	require.NoError(t, err, "the turn is free while the progress callback runs")
}

// ADR-048: no gap follows the last chunk. With a 2 s gap, a one-chunk
// import finishes well inside one gap even on a loaded host; the two-chunk
// control waits one gap.
func TestRunChunkedNoGapAfterTheLastChunk(t *testing.T) {
	// Both gap lengths: a first hold over OverLimitHold (a slow fsync) picks
	// the long gap, which must not be shorter than the control expects.
	oldMin, oldLong := store.MinWriteGap, store.LongWriteGap
	store.MinWriteGap, store.LongWriteGap = 2*time.Second, 2*time.Second
	t.Cleanup(func() { store.MinWriteGap, store.LongWriteGap = oldMin, oldLong })

	run := func(rows, chunk int) time.Duration {
		src, schema := seedRows(t, rows)
		dest := openDestDB(t)
		start := time.Now()
		p, err := migration.NewImporterWithChunkSize(src, dest, "batch-last-gap", chunk).RunChunked(context.Background(), schema, nil)
		require.NoError(t, err)
		require.True(t, p.Completed)
		return time.Since(start)
	}
	assert.GreaterOrEqual(t, run(4, 2), store.MinWriteGap, "control: two chunks have one gap between them")
	assert.Less(t, run(4, 10), store.MinWriteGap/2, "one chunk: no gap after it")
}

// PR #46 review: five small imports leave the learned start size unchanged.
// Each import's single chunk is short, so the pacer wants to grow; the start
// of the next import must still be 100, not 200, 400, 800, 1000.
func TestRunChunkedSmallImportsKeepTheStartSize(t *testing.T) {
	pinPacing(t, time.Hour) // every hold is short: the pacer wants to grow
	for i := range 5 {
		src, schema := seedRows(t, 5)
		dest, _ := newDestDBFile(t)
		p, err := migration.NewImporterWithChunkSize(src, dest, fmt.Sprintf("batch-small-%d", i), 1000).RunChunked(context.Background(), schema, nil)
		require.NoError(t, err)
		require.Equal(t, 1, p.Pacing.Transactions)
	}
	assert.Equal(t, 100, store.NewWritePacer("import", 100, 1, 1000).Size())
}

// ADR-048: the run's pacer counters are on Progress, so callers can log them.
func TestRunChunkedReportsPacerStats(t *testing.T) {
	src, schema := seedRows(t, 6)
	dest := openDestDB(t)
	var last migration.Progress
	p, err := migration.NewImporterWithChunkSize(src, dest, "batch-stats", 2).RunChunked(context.Background(), schema, func(s migration.Progress) { last = s })
	require.NoError(t, err)
	assert.Equal(t, 3, p.Pacing.Transactions)
	assert.Positive(t, p.Pacing.Longest)
	assert.Equal(t, 3, last.Pacing.Transactions, "snapshots carry the counters too")
}

// ADR-048: the importer holds store.PacingTurn across a chunk and the gap
// after it. With a 500 ms gap, the turn is still held once the first chunk is
// visible to another connection.
func TestRunChunkedHoldsTheTurnAcrossTheGap(t *testing.T) {
	src, schema := seedRows(t, 4)
	dest, conn := pacedDest(t)
	// Both gap lengths: a first hold over OverLimitHold picks the long gap.
	oldMin, oldLong := store.MinWriteGap, store.LongWriteGap
	store.MinWriteGap, store.LongWriteGap = 500*time.Millisecond, 500*time.Millisecond
	t.Cleanup(func() { store.MinWriteGap, store.LongWriteGap = oldMin, oldLong })

	done := make(chan error, 1)
	go func() {
		_, err := migration.NewImporterWithChunkSize(src, dest, "batch-turn", 2).RunChunked(context.Background(), schema, nil)
		done <- err
	}()
	// The first chunk's commit is visible here before its gap ends.
	require.Eventually(t, func() bool {
		var n int
		return conn.QueryRowContext(context.Background(), "SELECT COUNT(*) FROM title_fingerprint").Scan(&n) == nil && n >= 2
	}, 5*time.Second, time.Millisecond)
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	lockErr := store.PacingTurn.Lock(ctx)
	if lockErr == nil {
		store.PacingTurn.Unlock()
	}
	require.NoError(t, <-done)
	require.ErrorIs(t, lockErr, context.DeadlineExceeded, "the turn is held during the gap after the first chunk")
}

// The inverse: while the test holds the turn, the importer waits for it, so
// under a short context it is cancelled with nothing committed.
func TestRunChunkedWaitsForThePacingTurn(t *testing.T) {
	src, schema := seedRows(t, 4)
	dest := openDestDB(t)
	require.NoError(t, store.PacingTurn.Lock(context.Background()))
	defer store.PacingTurn.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	p, err := migration.NewImporterWithChunkSize(src, dest, "batch-wait", 2).RunChunked(ctx, schema, nil)
	require.ErrorIs(t, err, context.DeadlineExceeded)
	assert.True(t, p.Cancelled)
	assert.Zero(t, p.Processed)
	assert.Zero(t, destCount(t, dest), "no chunk ran without the turn")
}
