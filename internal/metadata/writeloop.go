package metadata

import (
	"context"
	"time"

	"github.com/bateau84/YuHaul/internal/store"
)

// writeLoop runs the transactions of one search-index write loop: reconcile,
// optimize or ExpireStale. A paced loop (ADR-048, ARS-020 §10.10) takes
// store.PacingTurn for each transaction and the gap after it, sizes each
// transaction with a store.WritePacer, and leaves the gap after every
// transaction but the last. An unpaced loop (startup, before any other writer
// exists) takes no turn, leaves no gap and always uses its full size.
type writeLoop struct {
	pacer *store.WritePacer // nil when unpaced
	full  int               // the unpaced size
}

func pacedLoop(key string, start, minSize, maxSize int) *writeLoop {
	return &writeLoop{pacer: store.NewWritePacer(key, start, min(minSize, maxSize), maxSize)}
}

func unpacedLoop(size int) *writeLoop { return &writeLoop{full: size} }

// size is the number of units the next transaction should take.
func (l *writeLoop) size() int {
	if l.pacer == nil {
		return l.full
	}
	return l.pacer.Size()
}

// stats returns the pacer's counters; they are zero for an unpaced loop.
func (l *writeLoop) stats() store.PacerStats {
	if l.pacer == nil {
		return store.PacerStats{}
	}
	return l.pacer.Stats()
}

// stepResult is one transaction of a loop.
type stepResult struct {
	committed bool          // the transaction committed
	hold      time.Duration // work + commit, when committed
	txErr     error         // the transaction failed (and rolled back)
	stopErr   error         // ctx ended while waiting for the turn or in the gap
}

// step runs tx as one transaction. tx returns its two measures (work: write
// lock taken to the start of COMMIT; commit: COMMIT alone), whether it was the
// loop's last transaction, and its error. On a paced loop it holds the turn
// across the transaction and the following gap, released by defer so that a
// panic cannot leave it held.
func (l *writeLoop) step(ctx context.Context, tx func() (work, commit time.Duration, last bool, err error)) stepResult {
	if l.pacer == nil {
		work, commit, _, err := tx()
		if err != nil {
			return stepResult{txErr: err}
		}
		return stepResult{committed: true, hold: work + commit}
	}
	if err := store.PacingTurn.Lock(ctx); err != nil {
		return stepResult{stopErr: err}
	}
	defer store.PacingTurn.Unlock()
	work, commit, last, err := tx()
	if err != nil {
		return stepResult{txErr: err}
	}
	l.pacer.Committed(work, commit)
	r := stepResult{committed: true, hold: work + commit}
	if !last {
		r.stopErr = l.pacer.Gap(ctx)
	}
	return r
}

// pacerLogAttrs are the pacer counters for a loop's log record. They carry no
// identifiers.
func pacerLogAttrs(s store.PacerStats) []any {
	return []any{
		"pacer_transactions", s.Transactions,
		"pacer_longest_hold_ms", s.Longest.Milliseconds(),
		"pacer_over_limit", s.OverLimit,
		"pacer_long_gaps", s.LongGaps,
		"pacer_at_min_over_target", s.AtMinOverTarget,
	}
}
