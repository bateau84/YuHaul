package store

import (
	"context"
	"math"
	"slices"
	"sync"
	"time"
)

// Pacing of write loops (ADR-048, ARS-020 §10.10). A loop that commits write
// transactions back to back sizes each to hold the write lock for about
// TargetWriteHold and leaves the lock free after it, so that writers whose
// SQLite busy handler only polls find it free. A waiter's tries are at most
// 25 ms apart up to 128 ms and at most 100 ms apart after that, so a short gap
// over 25 ms serves a waiter that arrives late in a hold, and a long gap over
// 100 ms serves every waiter.
//
// TargetWriteHold is set from the hold spike; the others follow from the
// waiter's tries. They are variables so that tests can force them.
var (
	TargetWriteHold = 60 * time.Millisecond  // set from the hold spike (ARS-020 §10.10)
	MinWriteGap     = 30 * time.Millisecond  // > 25 ms, the largest spacing of tries up to 128 ms
	LongWriteGap    = 110 * time.Millisecond // > 100 ms, the largest spacing of tries ever
	OverLimitHold   = 120 * time.Millisecond // < 128 ms, the short gap's limit
	LongGapEvery    = 8                      // every Nth gap is long
)

// PacingTurn is the process-wide turn of paced write loops. A loop takes it
// before a transaction and releases it after the following gap, or after its
// last transaction, so two paced loops never take each other's gaps. Writers
// that are not paced loops do not use it.
var PacingTurn = pacingTurn{slot: make(chan struct{}, 1)}

type pacingTurn struct{ slot chan struct{} }

// Lock takes the turn, or returns ctx's error if ctx ends first.
func (t *pacingTurn) Lock(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	select {
	case t.slot <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Unlock releases the turn. It panics if the turn is not held.
func (t *pacingTurn) Unlock() {
	select {
	case <-t.slot:
	default:
		panic("store: PacingTurn.Unlock of an unheld turn")
	}
}

// learnedSizes holds, per loop key, the size the loop used last in this
// process, so the next run starts there.
var learnedSizes sync.Map // string -> int

// ResetWritePacerSizes forgets every learned size. Tests use it so that one
// test's sizes do not carry into the next.
func ResetWritePacerSizes() { learnedSizes.Clear() }

// PacerStats describes one paced loop run.
type PacerStats struct {
	Transactions    int           // commits recorded
	Longest         time.Duration // longest measured hold (work + commit)
	OverLimit       int           // measured holds over OverLimitHold
	LongGaps        int           // gaps of LongWriteGap
	AtMinOverTarget int           // transactions at minSize whose sizing estimate was still over TargetWriteHold
}

// Number of recent COMMIT durations whose minimum is the checkpoint-free
// commit cost, and number of recent sizing estimates whose median sizes.
const (
	recentCommits   = 8
	recentEstimates = 3
)

// WritePacer sizes and spaces one paced loop's transactions. It is not safe
// for concurrent use; each loop run owns one.
type WritePacer struct {
	key                    string
	size, minSize, maxSize int
	lastHold               time.Duration   // work + commit of the last transaction
	commits                []time.Duration // the last recentCommits COMMIT durations
	estimates              []time.Duration // the last recentEstimates sizing estimates
	gaps                   int
	stats                  PacerStats
}

// NewWritePacer starts at the size the loop named key last used in this
// process, or at start the first time. Sizes stay in [minSize, maxSize].
func NewWritePacer(key string, start, minSize, maxSize int) *WritePacer {
	size := start
	if v, ok := learnedSizes.Load(key); ok {
		size = v.(int)
	}
	p := &WritePacer{key: key, minSize: minSize, maxSize: maxSize}
	p.size = p.clamp(size)
	return p
}

// Size is the number of units the next transaction should take.
func (p *WritePacer) Size() int { return p.size }

// Stats returns the run's counters so far.
func (p *WritePacer) Stats() PacerStats { return p.stats }

func (p *WritePacer) clamp(n int) int { return min(max(n, p.minSize), p.maxSize) }

// keepLast appends v and keeps at most n values.
func keepLast(s []time.Duration, v time.Duration, n int) []time.Duration {
	s = append(s, v)
	if len(s) > n {
		s = s[len(s)-n:]
	}
	return s
}

// median of up to three values; the mean of the two middle values for an even
// count.
func median(vs []time.Duration) time.Duration {
	s := slices.Clone(vs)
	slices.Sort(s)
	if len(s)%2 == 1 {
		return s[len(s)/2]
	}
	return (s[len(s)/2-1] + s[len(s)/2]) / 2
}

// Committed records the last transaction in two parts: work, from taking the
// write lock to the start of COMMIT, and commit, the duration of COMMIT. Their
// sum is the measured hold, which decides the gap. COMMIT may run a WAL
// checkpoint after the lock is released, so sizing uses work plus the shortest
// COMMIT among the last 8, which is checkpoint-free, and resizes on the median
// of the last 3 such estimates. It remembers the size under the key for the
// next run (the size this transaction used), and counts holds over
// OverLimitHold.
func (p *WritePacer) Committed(work, commit time.Duration) {
	hold := work + commit
	p.lastHold = hold
	p.stats.Transactions++
	p.stats.Longest = max(p.stats.Longest, hold)
	if hold > OverLimitHold {
		p.stats.OverLimit++
	}

	p.commits = keepLast(p.commits, commit, recentCommits)
	p.estimates = keepLast(p.estimates, work+slices.Min(p.commits), recentEstimates)
	est := max(median(p.estimates), time.Microsecond)

	target := TargetWriteHold
	if p.size == p.minSize && est > target {
		p.stats.AtMinOverTarget++
	}
	want := int(math.Round(float64(p.size) * float64(target) / float64(est)))
	next := p.size
	switch {
	case est*4 > target*5: // over 1.25 × target
		next = min(want, p.size-1)
	case est*4 < target*3: // under 0.75 × target
		next = min(max(want, p.size+1), 2*p.size)
	}
	// Remember the size this transaction used, not the next one: the next run
	// starts at "the size the loop used last" (ADR-048 rule 2). The resize
	// assumes the transaction used p.size units, which a run's short last
	// transaction does not; learning its resize would ratchet the start up.
	learnedSizes.Store(p.key, p.size)
	p.size = p.clamp(next)
}

// Gap leaves the write lock free: MinWriteGap, or LongWriteGap when the last
// measured hold exceeded OverLimitHold or this is the LongGapEvery-th gap. It
// returns early with ctx's error if ctx ends. Call it after every commit
// except the last, while holding PacingTurn.
func (p *WritePacer) Gap(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	p.gaps++
	d := MinWriteGap
	if p.lastHold > OverLimitHold || (LongGapEvery > 0 && p.gaps%LongGapEvery == 0) {
		d = LongWriteGap
		p.stats.LongGaps++
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}
