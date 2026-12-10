package state

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// ProductionRunActivity is the durable run history the scheduler uses to decide
// whether a scheduled time was missed while YuHaul was down (BR-016 AC4).
type ProductionRunActivity struct {
	// LastInitiatedStart is the start of the newest production run started by
	// the schedule or by Run Now (including rows from before initiated_by was
	// recorded). Queue retries and simulations are excluded. Nil when no such
	// run exists.
	LastInitiatedStart *time.Time
	// Active reports whether any production run, including a queue retry, is
	// currently running.
	Active bool
}

// ProductionRunActivity reads the scheduler's view of production runs.
func (s *Store) ProductionRunActivity(ctx context.Context) (ProductionRunActivity, error) {
	var act ProductionRunActivity
	var last time.Time
	err := s.db.QueryRowContext(ctx,
		`SELECT started_at FROM run
		 WHERE run_type IN ('manual','scheduled')
		   AND (initiated_by IS NULL OR initiated_by IN (?, ?))
		 ORDER BY started_at DESC, id DESC LIMIT 1;`,
		InitiatedBySchedule, InitiatedByRunNow).Scan(&last)
	switch {
	case errors.Is(err, sql.ErrNoRows):
	case err != nil:
		return act, fmt.Errorf("reading last production run start: %w", err)
	default:
		act.LastInitiatedStart = &last
	}
	if err := s.db.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM run
		 WHERE run_type IN ('manual','scheduled') AND status = ?);`,
		RunStatusRunning).Scan(&act.Active); err != nil {
		return act, fmt.Errorf("checking for an active production run: %w", err)
	}
	return act, nil
}
