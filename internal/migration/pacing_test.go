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

// rival counts what a competing writer saw: importer commits and its own wins.
type rival struct {
	wins, commits atomic.Int64
	stop          func()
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
			r.commits.Add(v - seen)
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
	// The importer's last commit is its success marker, after which the lock
	// stays free; wait until the competitor has seen it.
	require.Eventually(t, func() bool { return r.commits.Load() >= int64(chunks+1) }, 5*time.Second, time.Millisecond)
	require.Eventually(t, func() bool { return r.wins.Load() >= r.commits.Load()-1 }, time.Second, time.Millisecond,
		"the competitor wins the free lock after the marker")
	r.stop()
	wins, commits := int(r.wins.Load()), int(r.commits.Load())
	require.NoError(t, err)
	require.True(t, p.Completed)
	assert.Equal(t, rows, p.Inserted)
	assert.Equal(t, chunks+1, commits, "one commit per chunk, then the success marker")
	// The competitor should win after each of the chunks-1 gaps, after the
	// last chunk (the lock is free while the marker is prepared) and after the
	// marker. The Eventually above allows one lost gap for a descheduled
	// goroutine on a loaded host.
	t.Logf("competitor won %d of %d commits", wins, commits)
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
