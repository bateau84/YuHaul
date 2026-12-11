package store_test

import (
	"context"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// busyDelays is SQLite's busy-handler back-off as modernc v1.58.0 builds it,
// which ADR-046's helper copies: these pauses, then 100 ms each. When
// ADR-046's table is merged, derive the offsets from it instead.
var busyDelays = []time.Duration{1, 2, 5, 10, 15, 20, 25, 25, 25, 50, 50}

// tryOffsets returns a waiter's try times relative to its first try, up to
// limit.
func tryOffsets(limit time.Duration) []time.Duration {
	offs := []time.Duration{0}
	at := time.Duration(0)
	for i := 0; at <= limit; i++ {
		step := 100 * time.Millisecond
		if i < len(busyDelays) {
			step = busyDelays[i] * time.Millisecond
		}
		at += step
		offs = append(offs, at)
	}
	return offs
}

func hasTryIn(offs []time.Duration, from, to time.Duration) bool {
	for _, o := range offs {
		if o >= from && o < to {
			return true
		}
	}
	return false
}

// R4a (ARS-020, ADR-048): the gaps' lengths follow from the waiter's tries.
func TestR4aPacingArithmetic(t *testing.T) {
	offs := tryOffsets(6 * time.Second)
	ms := time.Millisecond
	assert.Equal(t, []time.Duration{0, 1 * ms, 3 * ms, 8 * ms, 18 * ms, 33 * ms, 53 * ms, 78 * ms, 103 * ms, 128 * ms, 178 * ms, 228 * ms, 328 * ms}, offs[:13])

	for r := time.Duration(0); r <= 128*ms; r += ms / 2 {
		require.True(t, hasTryIn(offs, r, r+store.MinWriteGap), "a waiter with %v of the hold left has a try in the short gap", r)
	}
	for at := time.Duration(0); at <= 5*time.Second; at += ms / 2 {
		require.True(t, hasTryIn(offs, at, at+store.LongWriteGap), "the long window from %v holds a try", at)
	}
	assert.Less(t, store.OverLimitHold, 128*ms)
}

// interval is one hold of the write lock: [start, end).
type interval struct{ start, end time.Duration }

// schedule returns the holds of a holder that starts with first, then
// alternates hold/gap until horizon. longEvery > 0 applies ADR-048's long gap
// after an over-limit hold and on every longEvery-th gap.
func schedule(first, hold, gap time.Duration, longEvery int, horizon time.Duration) []interval {
	var out []interval
	at, h := time.Duration(0), first
	for n := 1; at < horizon; n++ {
		out = append(out, interval{at, at + h})
		g := gap
		if longEvery > 0 && (h > store.OverLimitHold || n%longEvery == 0) {
			g = store.LongWriteGap
		}
		at += h + g
		h = hold
	}
	return out
}

// firstSuccess returns when a waiter arriving at arrive first tries while the
// lock is free, or false if it does not within limit.
func firstSuccess(holds []interval, offs []time.Duration, arrive, limit time.Duration) (time.Duration, bool) {
	for _, o := range offs {
		if o > limit {
			return 0, false
		}
		at, free := arrive+o, true
		for _, h := range holds {
			if at >= h.start && at < h.end {
				free = false
				break
			}
		}
		if free {
			return o, true
		}
	}
	return 0, false
}

// worstPhase returns the longest wait over arrival phases in [0, span), and
// whether some phase gets no free try within limit.
func worstPhase(holds []interval, span, limit time.Duration) (worst time.Duration, starved bool) {
	offs := tryOffsets(limit)
	for p := time.Duration(0); p < span; p += time.Millisecond / 2 {
		w, ok := firstSuccess(holds, offs, p, limit)
		if !ok {
			return limit, true
		}
		worst = max(worst, w)
	}
	return worst, false
}

// R4a counterexamples: the rules ADR-048 replaced starve some phase.
func TestR4aCounterexamples(t *testing.T) {
	ms := time.Millisecond
	t.Run("80 ms hold, 20 ms gap starves a phase for 2 s", func(t *testing.T) {
		holds := schedule(80*ms, 80*ms, 20*ms, 0, 4*time.Second)
		_, starved := worstPhase(holds, 100*ms, 2*time.Second)
		assert.True(t, starved)
	})
	t.Run("300 ms first hold, then 70/30 without long gaps starves a phase for 2 s", func(t *testing.T) {
		holds := schedule(300*ms, 70*ms, 30*ms, 0, 4*time.Second)
		_, starved := worstPhase(holds, 300*ms, 2*time.Second)
		assert.True(t, starved)
	})
	t.Run("the same holder under ADR-048 serves every phase within 1 s", func(t *testing.T) {
		holds := schedule(300*ms, 70*ms, 30*ms, store.LongGapEvery, 4*time.Second)
		worst, starved := worstPhase(holds, 300*ms, time.Second)
		assert.False(t, starved, "worst wait %v", worst)
	})
}

// setPacing forces the pacing constants for one test and forgets learned sizes.
func setPacing(t *testing.T, target time.Duration) {
	t.Helper()
	old := [...]time.Duration{store.TargetWriteHold, store.MinWriteGap, store.LongWriteGap, store.OverLimitHold}
	oldEvery := store.LongGapEvery
	store.TargetWriteHold = target
	store.ResetWritePacerSizes()
	t.Cleanup(func() {
		store.TargetWriteHold, store.MinWriteGap, store.LongWriteGap, store.OverLimitHold = old[0], old[1], old[2], old[3]
		store.LongGapEvery = oldEvery
		store.ResetWritePacerSizes()
	})
}

// R4b: the resize rule with rounding, the ±1 step, the 2× cap and the clamps.
// One transaction with commit 0 makes the sizing estimate equal to work.
func TestR4bPacerResize(t *testing.T) {
	ms := time.Millisecond
	cases := []struct {
		name             string
		size, minS, maxS int
		est              time.Duration
		want             int
	}{
		{"zero estimate counts as 1 µs and doubles at most", 100, 1, 1000, 0, 200},
		{"1 µs estimate doubles at most", 100, 1, 1000, time.Microsecond, 200},
		{"30 ms is below 0.75 × target: grows to want, capped at 2×", 100, 1, 1000, 30 * ms, 200},
		{"60 ms is the target: unchanged", 100, 1, 1000, 60 * ms, 100},
		{"76 ms is over 1.25 × target: shrinks proportionally, rounded", 100, 1, 1000, 76 * ms, 79},
		{"400 ms shrinks to 15", 100, 1, 1000, 400 * ms, 15},
		{"a shrink that rounds to the same size steps down by 1", 2, 1, 1000, 76 * ms, 1},
		{"a growth that rounds to the same size steps up by 1", 1, 1, 1000, 44 * ms, 2},
		{"growth is clamped to maxSize", 100, 1, 150, time.Microsecond, 150},
		{"shrink is clamped to minSize", 100, 16, 1000, 400 * ms, 16},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			setPacing(t, 60*ms)
			p := store.NewWritePacer("resize", tc.size, tc.minS, tc.maxS)
			require.Equal(t, tc.size, p.Size())
			p.Committed(tc.est, 0)
			assert.Equal(t, tc.want, p.Size())
		})
	}
}

// R4b: sizing uses the median of the last 3 estimates, so one outlier does
// not resize.
func TestR4bPacerSizesOnTheMedianOfThreeEstimates(t *testing.T) {
	ms := time.Millisecond
	setPacing(t, 60*ms)
	p := store.NewWritePacer("median", 100, 1, 1000)
	p.Committed(60*ms, 0)
	p.Committed(60*ms, 0)
	p.Committed(400*ms, 0) // median of 60, 60, 400 is 60
	assert.Equal(t, 100, p.Size())
	p.Committed(400*ms, 0) // median of 60, 400, 400 is 400
	assert.Equal(t, 15, p.Size())
}

// R4b: the first size is start, then the size last used under the same key,
// clamped to the new pacer's range.
func TestR4bPacerLearnsStartSizePerKey(t *testing.T) {
	setPacing(t, 60*time.Millisecond)
	p := store.NewWritePacer("learn", 100, 1, 1000)
	assert.Equal(t, 100, p.Size())
	p.Committed(400*time.Millisecond, 0)
	require.Equal(t, 15, p.Size())

	assert.Equal(t, 15, store.NewWritePacer("learn", 100, 1, 1000).Size(), "the next run starts where this one left off")
	assert.Equal(t, 100, store.NewWritePacer("other", 100, 1, 1000).Size(), "keys do not share sizes")
	assert.Equal(t, 20, store.NewWritePacer("learn", 100, 20, 1000).Size(), "a learned size is clamped to the range")
}

// R4b checkpoint exclusion: a COMMIT that ran a WAL checkpoint after the lock
// was released lengthens the measured hold but not the sizing estimate. Work
// of 40 ms with commits alternating 10 and 150 ms keeps the size (estimate
// 40 + 10 = 50 ms, within 0.75–1.25 × 60 ms), and every 150 ms commit (a
// measured hold of 190 ms) is followed by a long gap.
func TestR4bPacerExcludesCheckpointsFromSizing(t *testing.T) {
	ms := time.Millisecond
	setPacing(t, 60*ms)
	store.MinWriteGap, store.LongWriteGap = 20*ms, 400*ms
	store.LongGapEvery = 1000 // only the measured hold makes a gap long here

	p := store.NewWritePacer("checkpoint", 100, 1, 1000)
	for i := range 6 {
		commit := 10 * ms
		if i%2 == 1 {
			commit = 150 * ms
		}
		p.Committed(40*ms, commit)
		assert.Equal(t, 100, p.Size(), "transaction %d: the size stays steady", i)
		assert.Equal(t, commit == 150*ms, gapLength(t, p) >= store.LongWriteGap, "transaction %d: a long gap exactly after a 190 ms hold", i)
	}
	s := p.Stats()
	assert.Equal(t, 3, s.OverLimit)
	assert.Equal(t, 3, s.LongGaps)
	assert.Equal(t, 190*ms, s.Longest)
}

// R4b no floor: estimates of F + c × size with F = 80 ms are over the target
// at every size, so the size reaches minSize and stays there, and
// AtMinOverTarget counts those transactions.
func TestR4bPacerSettlesAtMinSizeWhenFixedCostIsOverTarget(t *testing.T) {
	setPacing(t, 60*time.Millisecond)
	const fixed, perRow = 80 * time.Millisecond, 100 * time.Microsecond
	p := store.NewWritePacer("min", 100, 2, 1000)
	for range 40 {
		p.Committed(fixed+time.Duration(p.Size())*perRow, 0)
	}
	assert.Equal(t, 2, p.Size())
	assert.Positive(t, p.Stats().AtMinOverTarget)

	// Control: estimates under the target at minSize do not count.
	q := store.NewWritePacer("min-control", 2, 2, 1000)
	q.Committed(60*time.Millisecond, 0)
	assert.Zero(t, q.Stats().AtMinOverTarget)
}

// R4b: Stats counts transactions, the longest measured hold and holds over
// OverLimitHold.
func TestR4bPacerStats(t *testing.T) {
	setPacing(t, 60*time.Millisecond)
	p := store.NewWritePacer("stats", 10, 1, 10)
	p.Committed(40*time.Millisecond, 0)
	p.Committed(100*time.Millisecond, 21*time.Millisecond)
	s := p.Stats()
	assert.Equal(t, 2, s.Transactions)
	assert.Equal(t, 121*time.Millisecond, s.Longest)
	assert.Equal(t, 1, s.OverLimit)
}

// gapLength runs one Gap and returns how long it waited.
func gapLength(t *testing.T, p *store.WritePacer) time.Duration {
	t.Helper()
	start := time.Now()
	require.NoError(t, p.Gap(context.Background()))
	return time.Since(start)
}

// R4b: Gap waits the short gap, the long gap after a measured hold over
// OverLimitHold and on every LongGapEvery-th call, and ends at once with
// ctx's error. The gaps are scaled up so that their lengths are far apart on
// a loaded host.
func TestR4bPacerGapLength(t *testing.T) {
	setPacing(t, 60*time.Millisecond)
	store.MinWriteGap, store.LongWriteGap = 20*time.Millisecond, 400*time.Millisecond
	store.LongGapEvery = 3
	isLong := func(d time.Duration) bool { return d >= store.LongWriteGap }

	p := store.NewWritePacer("gap", 10, 1, 10)
	p.Committed(40*time.Millisecond, 0)
	assert.False(t, isLong(gapLength(t, p)), "1st gap is short")
	p.Committed(111*time.Millisecond, 10*time.Millisecond) // measured hold 121 ms
	assert.True(t, isLong(gapLength(t, p)), "a gap after a measured hold over OverLimitHold is long")
	p.Committed(40*time.Millisecond, 0)
	assert.True(t, isLong(gapLength(t, p)), "the LongGapEvery-th gap is long")
	p.Committed(40*time.Millisecond, 0)
	d := gapLength(t, p)
	assert.False(t, isLong(d), "4th gap is short")
	assert.GreaterOrEqual(t, d, store.MinWriteGap)
	assert.Equal(t, 2, p.Stats().LongGaps)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	start := time.Now()
	require.ErrorIs(t, p.Gap(ctx), context.Canceled)
	assert.Less(t, time.Since(start), store.LongWriteGap/2, "a cancelled gap returns at once")
}

// R4b: PacingTurn is one slot; Lock gives up with ctx's error while another
// holder has the turn.
func TestR4bPacingTurn(t *testing.T) {
	require.NoError(t, store.PacingTurn.Lock(context.Background()))
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	require.ErrorIs(t, store.PacingTurn.Lock(ctx), context.DeadlineExceeded)
	store.PacingTurn.Unlock()

	require.NoError(t, store.PacingTurn.Lock(context.Background()), "the turn is free again after Unlock")
	store.PacingTurn.Unlock()
}
