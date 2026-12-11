package state

import (
	"context"
	"errors"
	"testing"
	"time"
)

type terminalCall struct {
	runID      int64
	status     RunStatus
	seenStatus string // the row's status read from inside the observer
}

// The observer fires once per autocommit terminal UPDATE that changed the row,
// at a point where the row already reads terminal (ARS-013 A20, ADR-045).
func TestTerminalCommitObserverFiresAtEachAutocommitTerminalWrite(t *testing.T) {
	writers := []struct {
		name  string
		want  RunStatus
		write func(context.Context, *Store, int64) error
	}{
		{"CompleteRun", RunStatusCompleted, func(ctx context.Context, s *Store, id int64) error { return s.CompleteRun(ctx, id, 1, 0) }},
		{"FailRun", RunStatusFailed, func(ctx context.Context, s *Store, id int64) error { return s.FailRun(ctx, id, "boom", 1, 0) }},
		{"FailRunWithScanOutcome", RunStatusFailed, func(ctx context.Context, s *Store, id int64) error {
			return s.FailRunWithScanOutcome(ctx, id, "boom", 1, 0, ScanOutcomeNoSourceScanned)
		}},
		{"InterruptRun", RunStatusInterrupted, func(ctx context.Context, s *Store, id int64) error { return s.InterruptRun(ctx, id, "x") }},
		{"InterruptRunWithCause", RunStatusInterrupted, func(ctx context.Context, s *Store, id int64) error {
			return s.InterruptRunWithCause(ctx, id, "x", InterruptCauseTimeLimit)
		}},
	}
	for _, w := range writers {
		t.Run(w.name, func(t *testing.T) {
			m := newTestMachine(t)
			s := m.store
			id := seedRun(t, m)
			var calls []terminalCall
			ctx := WithTerminalCommit(context.Background(), func(runID int64, status RunStatus) {
				var seen string
				if err := s.db.QueryRow(`SELECT status FROM run WHERE id = ?`, runID).Scan(&seen); err != nil {
					t.Errorf("read inside observer: %v", err)
				}
				calls = append(calls, terminalCall{runID, status, seen})
			})
			if err := w.write(ctx, s, id); err != nil {
				t.Fatalf("write: %v", err)
			}
			want := []terminalCall{{id, w.want, string(w.want)}}
			if len(calls) != 1 || calls[0] != want[0] {
				t.Fatalf("observer calls = %+v, want %+v", calls, want)
			}

			// Zero rows changed (a stop marker is present): no call.
			calls = nil
			other := seedRun(t, m)
			if _, err := s.db.Exec(`UPDATE run SET stop_requested_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), other); err != nil {
				t.Fatal(err)
			}
			if err := w.write(ctx, s, other); !errors.Is(err, ErrNotFound) {
				t.Fatalf("write with stop marker: err = %v, want ErrNotFound", err)
			}
			if len(calls) != 0 {
				t.Fatalf("observer fired for zero rows: %+v", calls)
			}

			// A context without the observer is unaffected.
			third := seedRun(t, m)
			if err := w.write(context.Background(), s, third); err != nil {
				t.Fatalf("write without observer: %v", err)
			}
			if len(calls) != 0 {
				t.Fatalf("observer fired without being installed: %+v", calls)
			}
		})
	}
}

// The transactional stop writer never calls the observer; its caller marks
// after commit.
func TestTerminalCommitObserverIgnoresTransactionalStop(t *testing.T) {
	m := newTestMachine(t)
	s := m.store
	id := seedRun(t, m)
	if _, err := s.db.Exec(`UPDATE run SET stop_requested_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), id); err != nil {
		t.Fatal(err)
	}
	fired := 0
	ctx := WithTerminalCommit(context.Background(), func(int64, RunStatus) { fired++ })
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.StopRunTx(ctx, tx, id, "diag:v1 phase=unknown operation=stop_run code=stopped_by_user", 0, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if fired != 0 {
		t.Fatalf("observer fired %d times for a transactional writer", fired)
	}
}

type rowsAffectedResult struct {
	n   int64
	err error
}

func (r rowsAffectedResult) LastInsertId() (int64, error) { return 0, nil }
func (r rowsAffectedResult) RowsAffected() (int64, error) { return r.n, r.err }

// An error from RowsAffected proves nothing, so the observer does not fire
// (ARS-013 A17 (e)).
func TestTerminalCommitObserverNeedsProvenRowsAffected(t *testing.T) {
	fired := 0
	ctx := WithTerminalCommit(context.Background(), func(int64, RunStatus) { fired++ })
	notifyTerminalCommit(ctx, rowsAffectedResult{n: 1, err: errors.New("driver")}, 1, RunStatusCompleted)
	notifyTerminalCommit(ctx, rowsAffectedResult{n: 0}, 1, RunStatusCompleted)
	notifyTerminalCommit(ctx, rowsAffectedResult{n: 2}, 1, RunStatusCompleted)
	if fired != 0 {
		t.Fatalf("observer fired %d times without a proven single-row change", fired)
	}
	notifyTerminalCommit(ctx, rowsAffectedResult{n: 1}, 1, RunStatusCompleted)
	if fired != 1 {
		t.Fatalf("observer fired %d times for a proven change, want 1", fired)
	}
}
