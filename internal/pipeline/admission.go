package pipeline

import (
	"context"
	"errors"
	"time"

	"github.com/bateau84/YuHaul/internal/state"
)

// Defaults of the ending wait (ADR-045, ARS-013 §2.2.1). p.endingWarnAfter and
// p.endingBound override them in tests only.
const (
	endingWaitWarnAfter = 2 * time.Second
	endingWaitBound     = 30 * time.Second
)

// ErrProductionEndingStalled is returned by an admission whose wait for an
// already-ended production run to release execution reached its bound. It is
// a server fault about the previous haul, never a concurrent-run refusal.
var ErrProductionEndingStalled = errors.New("the previous haul is still finishing")

// Closed action values of the admission log lines.
const (
	admissionRunNow    = "run_now"
	admissionDiscard   = "discard"
	admissionEndLegacy = "end_legacy"
	admissionRequeue   = "requeue"
)

// acquireInitiation takes the initiation section, the one-slot semaphore that
// serializes the decision sections of Run Now, Discard, Mark as ended and
// Requeue. It gives up when ctx ends. Lock order: initiation, then the gate,
// then runsMu, then runControl.mu. A free section is taken at once, even with
// an ended context, so the outcome never depends on select's random choice;
// the context only bounds waiting for a busy section.
func (p *Pipeline) acquireInitiation(ctx context.Context) error {
	sem := p.initiationSem()
	select {
	case sem <- struct{}{}:
		return nil
	default:
	}
	select {
	case sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// releaseInitiation gives the initiation section back.
func (p *Pipeline) releaseInitiation() {
	select {
	case <-p.initiationSem():
	default:
		panic("pipeline: release of a free initiation section")
	}
}

// initiationSem returns the semaphore, creating it on first use so that a
// Pipeline built without NewPipeline (tests) also has one.
func (p *Pipeline) initiationSem() chan struct{} {
	p.initiationOnce.Do(func() { p.initiation = make(chan struct{}, 1) })
	return p.initiation
}

// acquireForAdmission takes the production gate for a user action (Run Now,
// Discard, Mark as ended, Requeue). It refuses with ErrProductionRunActive
// only while a production run is genuinely working, or the holder has no
// run. When the holder's terminal state is already committed it waits for
// the release instead, logging a WARN once the wait passes endingWarnAfter,
// and returns ErrProductionEndingStalled at endingBound. A context end
// returns the context's error. On nil the caller holds the gate with no
// holder run.
func (p *Pipeline) acquireForAdmission(ctx context.Context, action string) error {
	if p.gate.TryLock(0) {
		return nil
	}
	warnAfter, bound := p.endingWarnAfter, p.endingBound
	if warnAfter <= 0 {
		warnAfter = endingWaitWarnAfter
	}
	if bound <= 0 {
		bound = endingWaitBound
	}
	start := time.Now()
	warn := time.NewTimer(warnAfter)
	defer warn.Stop()
	stall := time.NewTimer(bound)
	defer stall.Stop()
	warnC := warn.C
	waited, warned := false, false
	var endedRun int64
	for {
		held, holderRun, holderEnded, released := p.gate.state()
		if !held {
			if p.gate.TryLock(0) {
				if waited {
					level := p.logger.InfoContext
					if warned {
						level = p.logger.WarnContext
					}
					level(ctx, "production admission waited for an ended run",
						"action", action, "ended_run_id", endedRun, "waited_us", time.Since(start).Microseconds())
				}
				return nil
			}
			continue
		}
		if holderRun == 0 || !holderEnded {
			p.logger.InfoContext(ctx, "production admission refused", "action", action, "holder_run_id", holderRun)
			return ErrProductionRunActive
		}
		waited, endedRun = true, holderRun
	waitRelease:
		for {
			select {
			case <-released:
				// A new holder is judged afresh on the next pass.
				break waitRelease
			case <-ctx.Done():
				p.logger.InfoContext(ctx, "production admission abandoned",
					"action", action, "ended_run_id", endedRun, "waited_us", time.Since(start).Microseconds())
				return ctx.Err()
			case <-warnC:
				warnC, warned = nil, true
				p.logger.WarnContext(ctx, "production admission still waiting for an ended run",
					"action", action, "ended_run_id", endedRun, "waited_us", time.Since(start).Microseconds(),
					"warn_after_ms", warnAfter.Milliseconds())
			case <-stall.C:
				p.logger.ErrorContext(ctx, "production admission ended-run wait exceeded its bound",
					"action", action, "ended_run_id", endedRun, "waited_us", time.Since(start).Microseconds(),
					"bound_ms", bound.Milliseconds())
				return ErrProductionEndingStalled
			}
		}
	}
}

// markRunEnded records that runID's terminal state is committed: on its
// control, if registered, and on the gate, if runID holds it. It never blocks,
// never touches the database and holds at most one lock at a time. It is
// idempotent.
func (p *Pipeline) markRunEnded(runID int64) {
	if ctl := p.control(runID); ctl != nil {
		ctl.markEnded()
	}
	p.gate.MarkEnded(runID)
	if hook := p.afterRunEnded; hook != nil {
		hook(runID)
	}
}

// withEndedMark installs the terminal-commit observer that marks the run
// ended the moment its terminal row is committed (ARS-013 §2.2.1).
func (p *Pipeline) withEndedMark(ctx context.Context) context.Context {
	return state.WithTerminalCommit(ctx, func(runID int64, _ state.RunStatus) { p.markRunEnded(runID) })
}

// ProductionRunActive reports whether a production run is genuinely working in
// this process: the gate is held, and not by a run whose terminal state is
// already committed. A run row left 'running' by an earlier process (a
// stranded legacy run) is not active.
func (p *Pipeline) ProductionRunActive() bool {
	held, holderRun, holderEnded, _ := p.gate.state()
	return held && !(holderRun != 0 && holderEnded)
}
