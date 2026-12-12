package store_test

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// R4c–R4e (ARS-020 §10.10, ADR-048): a holder loop on real SQLite against a
// waiter that uses the store's own busy handler. Holds are sleeps inside
// BEGIN IMMEDIATE … COMMIT, so -race does not lengthen them.

// lockRig is a file-backed database opened twice with the store's DSN: one
// pool for holders and one for the waiter.
type lockRig struct{ holders, waiter *sql.DB }

func newLockRig(t *testing.T) lockRig {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rig.db")
	h, err := store.Open(context.Background(), path)
	require.NoError(t, err)
	t.Cleanup(func() { _ = h.Close() })
	w, err := store.Open(context.Background(), path)
	require.NoError(t, err)
	t.Cleanup(func() { _ = w.Close() })
	return lockRig{holders: h, waiter: w}
}

// span is one holder interval: from taking the pacing turn to releasing it.
type span struct{ from, to time.Time }

// holder is one paced loop. holds gives the n-th hold (0-based); gap, when
// non-nil, replaces the pacer's gap (the old rule). It runs until stop closes,
// and records each turn it held.
type holder struct {
	holds  func(n int) time.Duration
	gap    func(held time.Duration) time.Duration
	paced  bool // take PacingTurn and use the pacer's Gap
	key    string
	turns  []span
	failed error
}

func (h *holder) run(ctx context.Context, db *sql.DB, started chan<- time.Time, stop <-chan struct{}) {
	conn, err := db.Conn(ctx)
	if err != nil {
		h.failed = err
		return
	}
	defer conn.Close()
	p := store.NewWritePacer(h.key, 10, 1, 10)
	for n := 0; ; n++ {
		select {
		case <-stop:
			return
		default:
		}
		if h.paced {
			if err := store.PacingTurn.Lock(ctx); err != nil {
				h.failed = err
				return
			}
		}
		from := time.Now()
		if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
			h.failed = fmt.Errorf("holder begin: %w", err)
			if h.paced {
				store.PacingTurn.Unlock()
			}
			return
		}
		if n == 0 && started != nil {
			started <- time.Now()
		}
		hold := h.holds(n)
		time.Sleep(hold)
		if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
			h.failed = fmt.Errorf("holder commit: %w", err)
			if h.paced {
				store.PacingTurn.Unlock()
			}
			return
		}
		p.Committed(time.Since(from), 0)
		select {
		case <-stop:
		default:
			if h.gap != nil {
				time.Sleep(h.gap(hold))
			} else {
				_ = p.Gap(ctx)
			}
		}
		if h.paced {
			h.turns = append(h.turns, span{from, time.Now()})
			store.PacingTurn.Unlock()
		}
	}
}

// waitOnce measures one waiter: it arrives at started+arrive and runs
// BEGIN IMMEDIATE with the pool's busy_timeout. It returns how long it waited,
// or the error (SQLITE_BUSY when it ran out of time).
func waitOnce(ctx context.Context, db *sql.DB, started time.Time, arrive time.Duration) (time.Duration, error) {
	conn, err := db.Conn(ctx)
	if err != nil {
		return 0, err
	}
	defer conn.Close()
	time.Sleep(time.Until(started.Add(arrive)))
	t0 := time.Now()
	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return time.Since(t0), err
	}
	waited := time.Since(t0)
	_, err = conn.ExecContext(ctx, "COMMIT")
	return waited, err
}

// waitFunc measures one waiter arriving at started+arrive.
type waitFunc func(ctx context.Context, db *sql.DB, started time.Time, arrive time.Duration) (time.Duration, error)

// helperWaiters are ADR-046's helper as the waiter (ADR-048: the overshoot
// margin is thin, so R4c also runs with the helper's own back-off).
var helperWaiters = map[string]waitFunc{
	"BeginImmediate": func(ctx context.Context, db *sql.DB, started time.Time, arrive time.Duration) (time.Duration, error) {
		time.Sleep(time.Until(started.Add(arrive)))
		conn, waited, err := store.BeginImmediate(ctx, db, store.WriterWait{Op: "r4c"})
		if err != nil {
			return waited, err
		}
		defer conn.Close()
		_, err = conn.ExecContext(ctx, "COMMIT")
		return waited, err
	},
	"BeginWriterTx": func(ctx context.Context, db *sql.DB, started time.Time, arrive time.Duration) (time.Duration, error) {
		time.Sleep(time.Until(started.Add(arrive)))
		tx, waited, err := store.BeginWriterTx(ctx, ctx, db, store.WriterWait{Op: "r4c"})
		if err != nil {
			return waited, err
		}
		return waited, tx.Commit()
	},
}

// phaseRun runs holders and one waiter that arrives arrive after the first
// holder's first BEGIN; holders stop once the waiter has finished.
func phaseRun(t *testing.T, rig lockRig, arrive time.Duration, holders ...*holder) (time.Duration, error) {
	t.Helper()
	return phaseRunWith(t, rig, waitOnce, arrive, holders...)
}

// phaseRunWith is phaseRun with the given waiter.
func phaseRunWith(t *testing.T, rig lockRig, wait waitFunc, arrive time.Duration, holders ...*holder) (time.Duration, error) {
	t.Helper()
	store.ResetWritePacerSizes()
	ctx := context.Background()
	stop := make(chan struct{})
	started := make(chan time.Time, 1)
	var wg sync.WaitGroup
	for i, h := range holders {
		wg.Add(1)
		var s chan<- time.Time
		if i == 0 {
			s = started
		}
		go func() { defer wg.Done(); h.run(ctx, rig.holders, s, stop) }()
	}
	waited, err := wait(ctx, rig.waiter, <-started, arrive)
	close(stop)
	wg.Wait()
	for _, h := range holders {
		require.NoError(t, h.failed)
	}
	return waited, err
}

// phases returns n arrival offsets spread over one cycle.
func phases(n int, cycle time.Duration) []time.Duration {
	out := make([]time.Duration, n)
	for i := range out {
		out[i] = cycle * time.Duration(i) / time.Duration(n)
	}
	return out
}

// attempts is how often a phase that missed its bound is rerun before the
// test fails. A missed bound caused by the pacing rule repeats at the same
// phase; one caused by a descheduled goroutine on a loaded host does not.
const attempts = 3

// R4c: paced holders serve a waiter at every arrival phase, whether it waits
// in SQLite's busy handler or in ADR-046's helper.
func TestR4cPacedHolderServesEveryPhase(t *testing.T) {
	ms := time.Millisecond
	cases := []struct {
		name   string
		holds  func(n int) time.Duration
		arrive []time.Duration
		bound  time.Duration
	}{
		{"40 ms holds", func(int) time.Duration { return 40 * ms }, phases(20, 70*ms), 400 * ms},
		{"98 ms holds", func(int) time.Duration { return 98 * ms }, phases(20, 128*ms), 400 * ms},
		{"300 ms first hold, then 70 ms", func(n int) time.Duration {
			if n == 0 {
				return 300 * ms
			}
			return 70 * ms
		}, []time.Duration{20 * ms}, time.Second},
		{"steady 170 ms holds", func(int) time.Duration { return 170 * ms }, phases(20, 280*ms), time.Second},
	}
	waiters := []struct {
		name string
		wait waitFunc
	}{
		{"SQLite busy handler", waitOnce},
		{"ADR-046 BeginImmediate", helperWaiters["BeginImmediate"]},
		{"ADR-046 BeginWriterTx", helperWaiters["BeginWriterTx"]},
	}
	rig := newLockRig(t)
	for _, w := range waiters {
		for _, tc := range cases {
			t.Run(w.name+"/"+tc.name, func(t *testing.T) {
				for i, at := range tc.arrive {
					var waited time.Duration
					var err error
					for range attempts {
						waited, err = phaseRunWith(t, rig, w.wait, at, &holder{holds: tc.holds, paced: true, key: "r4c"})
						if err == nil && waited <= tc.bound {
							break
						}
					}
					require.NoError(t, err, "phase %d (%v)", i, at)
					assert.LessOrEqual(t, waited, tc.bound, "phase %d (%v): waiter served in time", i, at)
				}
			})
		}
	}
}

// oldRule is the superseded §10.10 yield: an 80 ms hold, then a 20 ms gap
// (clamp(held/2, 1, 20 ms)), no long gap and no turn.
func oldRule() *holder {
	return &holder{
		holds: func(int) time.Duration { return 80 * time.Millisecond },
		gap:   func(held time.Duration) time.Duration { return min(max(held/2, time.Millisecond), 20*time.Millisecond) },
		key:   "r4d",
	}
}

// r4dStarves runs the old rule at 20 phases with busy_timeout 2000 and
// reports whether some phase waited at least 1 s or got SQLITE_BUSY.
func r4dStarves(t *testing.T, rig lockRig) (bool, time.Duration) {
	t.Helper()
	_, err := rig.waiter.Exec("PRAGMA busy_timeout = 2000")
	require.NoError(t, err)
	rig.waiter.SetMaxOpenConns(1)
	worst := time.Duration(0)
	for _, at := range phases(20, 100*time.Millisecond) {
		waited, err := phaseRun(t, rig, at, oldRule())
		worst = max(worst, waited)
		if err != nil || waited >= time.Second {
			return true, waited
		}
	}
	return false, worst
}

// R4d: the control. The same rig with the old rule starves some phase. Its
// inconclusive rate was measured first: 0 of 20 runs under -race (ARS-020
// §10.10), so an inconclusive control fails the test.
func TestR4dOldRuleStarvesSomePhase(t *testing.T) {
	rig := newLockRig(t)
	starved, worst := r4dStarves(t, rig)
	require.True(t, starved, "control inconclusive: no phase waited 1 s or got SQLITE_BUSY (worst %v)", worst)
}

// R4e: two paced loops and a waiter. The waiter is served within 1 s at every
// phase, and one holder's turn (hold and gap) never overlaps the other's.
func TestR4eTwoPacedLoops(t *testing.T) {
	rig := newLockRig(t)
	hold := func(int) time.Duration { return 40 * time.Millisecond }
	var overlaps atomic.Int64
	for i, at := range phases(20, 140*time.Millisecond) {
		var waited time.Duration
		var err error
		for range attempts {
			a := &holder{holds: hold, paced: true, key: "r4e-a"}
			b := &holder{holds: hold, paced: true, key: "r4e-b"}
			waited, err = phaseRun(t, rig, at, a, b)
			for _, x := range a.turns {
				for _, y := range b.turns {
					if x.from.Before(y.to) && y.from.Before(x.to) {
						overlaps.Add(1)
					}
				}
			}
			if err == nil && waited <= time.Second {
				break
			}
		}
		require.NoError(t, err, "phase %d", i)
		assert.LessOrEqual(t, waited, time.Second, "phase %d (%v): waiter served in time", i, at)
	}
	assert.Zero(t, overlaps.Load(), "the turn covers each hold and its gap")
}
