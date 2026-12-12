package pipeline

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// ARS-013 A20: the production gate's own contract.

func TestProductionGateExcludes(t *testing.T) {
	var g productionGate
	if !g.TryLock(0) {
		t.Fatal("TryLock of a free gate failed")
	}
	if g.TryLock(0) {
		t.Fatal("TryLock of a held gate succeeded")
	}
	var holders, maxHolders atomic.Int32
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			g.Lock(int64(i + 1))
			n := holders.Add(1)
			for {
				m := maxHolders.Load()
				if n <= m || maxHolders.CompareAndSwap(m, n) {
					break
				}
			}
			time.Sleep(time.Millisecond)
			holders.Add(-1)
			g.Unlock()
		}()
	}
	time.Sleep(5 * time.Millisecond)
	g.Unlock()
	wg.Wait()
	if got := maxHolders.Load(); got != 1 {
		t.Fatalf("max concurrent holders = %d, want 1", got)
	}
}

func TestProductionGateUnlockOfFreeGatePanics(t *testing.T) {
	var g productionGate
	defer func() {
		if recover() == nil {
			t.Fatal("Unlock of a free gate did not panic")
		}
	}()
	g.Unlock()
}

func TestProductionGateReleasedClosesOncePerAcquisition(t *testing.T) {
	var g productionGate
	g.Lock(7)
	_, _, _, first := g.state()
	g.Unlock()
	select {
	case <-first:
	default:
		t.Fatal("released not closed by Unlock")
	}
	g.Lock(8)
	_, _, _, second := g.state()
	if second == first {
		t.Fatal("a new acquisition reused the released channel")
	}
	select {
	case <-second:
		t.Fatal("the new acquisition's released is already closed")
	default:
	}
	g.Unlock()
}

func TestProductionGateHolderFields(t *testing.T) {
	var g productionGate
	g.Lock(5)
	g.MarkEnded(6) // not the holder: no change
	if _, run, ended, _ := g.state(); run != 5 || ended {
		t.Fatalf("state = run %d ended %v, want 5 false", run, ended)
	}
	g.MarkEnded(5)
	g.MarkEnded(5) // idempotent
	if _, _, ended, _ := g.state(); !ended {
		t.Fatal("MarkEnded of the holder did not set ended")
	}
	g.SetHolderRun(9)
	if _, run, ended, _ := g.state(); run != 9 || ended {
		t.Fatalf("after SetHolderRun: run %d ended %v, want 9 false", run, ended)
	}
	g.Unlock()
	if held, run, ended, rel := g.state(); held || run != 0 || ended || rel != nil {
		t.Fatalf("free gate state = %v %d %v %v", held, run, ended, rel)
	}
	g.MarkEnded(9) // free gate: no change
	if !g.TryLock(0) {
		t.Fatal("TryLock after release failed")
	}
	if _, run, ended, _ := g.state(); run != 0 || ended {
		t.Fatalf("fresh acquisition: run %d ended %v", run, ended)
	}
	g.MarkEnded(0) // a holder without a run is never ended
	if _, _, ended, _ := g.state(); ended {
		t.Fatal("MarkEnded(0) marked a holder without a run")
	}
	g.Unlock()
}

// A waiter that read state just before Unlock still wakes.
func TestProductionGateWaiterCannotMissRelease(t *testing.T) {
	for range 200 {
		var g productionGate
		g.Lock(1)
		_, _, _, released := g.state()
		done := make(chan struct{})
		go func() {
			g.Unlock()
			close(done)
		}()
		select {
		case <-released:
		case <-time.After(5 * time.Second):
			t.Fatal("waiter missed the release")
		}
		<-done
	}
}
