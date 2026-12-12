package pipeline

import "sync"

// productionGate admits one production holder at a time, like the mutex it
// replaces, and also records which run holds it and whether that run's
// terminal state is already committed (ADR-045, ARS-013 §2.2.1). An admission
// that finds an ended holder waits for released instead of refusing.
//
// mu is a leaf lock: it is never held while another lock is taken.
type productionGate struct {
	mu          sync.Mutex
	held        bool
	holderRun   int64         // 0: the holder has no registered production run (yet)
	holderEnded bool          // the holder run's terminal state is committed
	released    chan struct{} // made on each acquisition; closed by Unlock
}

// acquireLocked takes the free gate for holderRun. g.mu must be held.
func (g *productionGate) acquireLocked(holderRun int64) {
	g.held = true
	g.holderRun = holderRun
	g.holderEnded = false
	g.released = make(chan struct{})
}

// Lock blocks until the gate is acquired for holderRun.
func (g *productionGate) Lock(holderRun int64) {
	for {
		g.mu.Lock()
		if !g.held {
			g.acquireLocked(holderRun)
			g.mu.Unlock()
			return
		}
		released := g.released
		g.mu.Unlock()
		<-released
	}
}

// TryLock acquires the gate for holderRun if it is free.
func (g *productionGate) TryLock(holderRun int64) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.held {
		return false
	}
	g.acquireLocked(holderRun)
	return true
}

// SetHolderRun records the run the current holder executes. The caller holds
// the gate.
func (g *productionGate) SetHolderRun(runID int64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.held {
		panic("pipeline: SetHolderRun on a free production gate")
	}
	g.holderRun = runID
	g.holderEnded = false
}

// MarkEnded records that runID's terminal state is committed, only if runID
// holds the gate. It is idempotent.
func (g *productionGate) MarkEnded(runID int64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.held && runID != 0 && g.holderRun == runID {
		g.holderEnded = true
	}
}

// Unlock releases the gate and wakes every waiter on this acquisition.
func (g *productionGate) Unlock() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.held {
		panic("pipeline: Unlock of a free production gate")
	}
	g.held = false
	g.holderRun = 0
	g.holderEnded = false
	close(g.released)
}

// state reads the gate in one critical section. released belongs to the
// observed acquisition (nil when free), so a waiter cannot miss its release.
func (g *productionGate) state() (held bool, holderRun int64, holderEnded bool, released <-chan struct{}) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.held {
		return false, 0, false, nil
	}
	return true, g.holderRun, g.holderEnded, g.released
}
