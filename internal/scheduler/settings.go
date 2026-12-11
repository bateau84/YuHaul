package scheduler

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"time"
)

// Store persists scheduler configuration in SQLite.
type Store struct {
	db *sql.DB
}

// NewStore creates a scheduler settings store backed by db. The
// scheduler_settings table is owned by the central migration system and must
// already exist.
func NewStore(db *sql.DB) (*Store, error) {
	if db == nil {
		return nil, errors.New("scheduler: db is required")
	}
	return &Store{db: db}, nil
}

const (
	keyScheduleExpression = "schedule_expression"
	keyScheduleEnabled    = "schedule_enabled"
	keyHandledSlot        = "handled_slot"
	keyScheduleZone       = "schedule_zone"
	keyScheduleSavedAt    = "schedule_saved_at"
)

// HandledSlot returns the newest scheduled time already acted on (started,
// skipped or failed to start), and whether one is recorded. It is durable so a
// dropped catch-up stays dropped across restarts (BR-016 AC4.d).
func (s *Store) HandledSlot(ctx context.Context) (time.Time, bool, error) {
	v, ok, err := s.get(ctx, keyHandledSlot)
	if err != nil || !ok {
		return time.Time{}, false, err
	}
	t, err := time.Parse(time.RFC3339Nano, v)
	if err != nil {
		return time.Time{}, false, fmt.Errorf("scheduler: parse setting %q: %w", keyHandledSlot, err)
	}
	return t, true, nil
}

// SetHandledSlot records slot as acted on. Production code claims slots with
// ClaimSlot; this remains a seeding helper for tests.
func (s *Store) SetHandledSlot(ctx context.Context, slot time.Time) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("scheduler: begin transaction: %w", err)
	}
	defer tx.Rollback()
	if err := s.setTx(ctx, tx, keyHandledSlot, slot.UTC().Format(time.RFC3339Nano)); err != nil {
		return err
	}
	return tx.Commit()
}

// Schedule holds the user-configured schedule.
type Schedule struct {
	Expression string
	Enabled    bool
}

// GetSchedule returns the stored schedule, or a zero Schedule if none exists.
func (s *Store) GetSchedule(ctx context.Context) (*Schedule, error) {
	expr, _, err := s.get(ctx, keyScheduleExpression)
	if err != nil {
		return nil, err
	}
	enabledStr, ok, err := s.get(ctx, keyScheduleEnabled)
	if err != nil {
		return nil, err
	}
	enabled := false
	if ok {
		enabled, _ = strconv.ParseBool(enabledStr)
	}
	return &Schedule{Expression: expr, Enabled: enabled}, nil
}

// SetSchedule stores the schedule configuration without moving the save mark.
// Production code saves with SaveSchedule; this remains a seeding helper.
func (s *Store) SetSchedule(ctx context.Context, sch *Schedule) error {
	if sch == nil {
		return errors.New("scheduler: schedule is required")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("scheduler: begin transaction: %w", err)
	}
	defer tx.Rollback()

	if err := s.setTx(ctx, tx, keyScheduleExpression, sch.Expression); err != nil {
		return err
	}
	if err := s.setTx(ctx, tx, keyScheduleEnabled, strconv.FormatBool(sch.Enabled)); err != nil {
		return err
	}

	return tx.Commit()
}

func (s *Store) get(ctx context.Context, key string) (string, bool, error) {
	var value string
	err := s.db.QueryRowContext(ctx,
		`SELECT value FROM scheduler_settings WHERE key = ?`, key,
	).Scan(&value)
	if err != nil {
		if err == sql.ErrNoRows {
			return "", false, nil
		}
		return "", false, fmt.Errorf("scheduler: read setting %q: %w", key, err)
	}
	return value, true, nil
}

func (s *Store) setTx(ctx context.Context, tx *sql.Tx, key, value string) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO scheduler_settings (key, value) VALUES (?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, value)
	if err != nil {
		return fmt.Errorf("scheduler: write setting %q: %w", key, err)
	}
	return nil
}

// Snapshot is the schedule state read in one database snapshot.
type Snapshot struct {
	Expression  string
	Enabled     bool
	Zone        string
	ZoneSaved   bool
	SavedAt     time.Time // zero when no save mark is recorded
	HandledSlot time.Time // zero when no slot was acted on
}

// sameSchedule reports whether the schedule fields a claim depends on match.
func (s Snapshot) sameSchedule(o Snapshot) bool {
	return s.Expression == o.Expression && s.Enabled == o.Enabled &&
		s.ZoneSaved == o.ZoneSaved && s.Zone == o.Zone && s.SavedAt.Equal(o.SavedAt)
}

type querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

// Snapshot reads the schedule keys with one statement, so they come from one
// database snapshot (ARS-025 §1.1).
func (s *Store) Snapshot(ctx context.Context) (Snapshot, error) {
	return readSnapshot(ctx, s.db)
}

func readSnapshot(ctx context.Context, q querier) (Snapshot, error) {
	rows, err := q.QueryContext(ctx,
		`SELECT key, value FROM scheduler_settings WHERE key IN (?, ?, ?, ?, ?)`,
		keyScheduleExpression, keyScheduleEnabled, keyScheduleZone, keyScheduleSavedAt, keyHandledSlot)
	if err != nil {
		return Snapshot{}, fmt.Errorf("scheduler: read schedule: %w", err)
	}
	defer rows.Close()
	var snap Snapshot
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return Snapshot{}, fmt.Errorf("scheduler: read schedule: %w", err)
		}
		switch k {
		case keyScheduleExpression:
			snap.Expression = v
		case keyScheduleEnabled:
			snap.Enabled, _ = strconv.ParseBool(v)
		case keyScheduleZone:
			snap.Zone, snap.ZoneSaved = v, true
		case keyScheduleSavedAt, keyHandledSlot:
			t, err := time.Parse(time.RFC3339Nano, v)
			if err != nil {
				return Snapshot{}, fmt.Errorf("scheduler: parse setting %q: %w", k, err)
			}
			if k == keyScheduleSavedAt {
				snap.SavedAt = t
			} else {
				snap.HandledSlot = t
			}
		}
	}
	if err := rows.Err(); err != nil {
		return Snapshot{}, fmt.Errorf("scheduler: read schedule: %w", err)
	}
	return snap, nil
}

// beginWriteTx opens a transaction whose first statement takes SQLite's write
// lock, before any read. Under WAL a deferred transaction that reads and then
// upgrades fails with SQLITE_BUSY at once when another writer committed in
// between, without waiting for busy_timeout, and could act on a stale read.
func (s *Store) beginWriteTx(ctx context.Context) (*sql.Tx, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("scheduler: begin transaction: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE scheduler_settings SET value = value WHERE 0`); err != nil {
		_ = tx.Rollback()
		return nil, fmt.Errorf("scheduler: take write lock: %w", err)
	}
	return tx, nil
}

// ScheduleUpdate is one save of the schedule. A nil field is left unchanged.
// An empty Expression turns scheduling off.
type ScheduleUpdate struct {
	Expression *string
	Zone       *string
}

// SaveSchedule applies u in one transaction. When the expression, enabled
// flag or zone changes, it also records the save moment as schedule_saved_at:
// scheduled times at or before it count as handled (BR-016 AC7.6). The save
// moment is read from now after the write lock is held, so it is later than
// every slot claim committed before this save (ARS-025 §5.5).
func (s *Store) SaveSchedule(ctx context.Context, u ScheduleUpdate, now func() time.Time) (bool, error) {
	tx, err := s.beginWriteTx(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	saveAt := now()
	cur, err := readSnapshot(ctx, tx)
	if err != nil {
		return false, err
	}
	changed := false
	if u.Expression != nil {
		enabled := *u.Expression != ""
		if *u.Expression != cur.Expression {
			if err := s.setTx(ctx, tx, keyScheduleExpression, *u.Expression); err != nil {
				return false, err
			}
			changed = true
		}
		if enabled != cur.Enabled {
			if err := s.setTx(ctx, tx, keyScheduleEnabled, strconv.FormatBool(enabled)); err != nil {
				return false, err
			}
			changed = true
		}
	}
	if u.Zone != nil && (!cur.ZoneSaved || *u.Zone != cur.Zone) {
		if err := s.setTx(ctx, tx, keyScheduleZone, *u.Zone); err != nil {
			return false, err
		}
		changed = true
	}
	if changed {
		if err := s.setTx(ctx, tx, keyScheduleSavedAt, saveAt.UTC().Format(time.RFC3339Nano)); err != nil {
			return false, err
		}
	}
	if err := tx.Commit(); err != nil {
		return false, fmt.Errorf("scheduler: commit schedule: %w", err)
	}
	return changed, nil
}

// ClaimSlot records slot as acted on, but only if the schedule is still the
// one seen and no slot at or after it is recorded. A false result means
// nothing was written: the schedule changed or the slot was already claimed.
func (s *Store) ClaimSlot(ctx context.Context, seen Snapshot, slot time.Time) (bool, error) {
	tx, err := s.beginWriteTx(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	cur, err := readSnapshot(ctx, tx)
	if err != nil {
		return false, err
	}
	if !cur.sameSchedule(seen) || !cur.HandledSlot.Before(slot) {
		return false, nil
	}
	if err := s.setTx(ctx, tx, keyHandledSlot, slot.UTC().Format(time.RFC3339Nano)); err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, fmt.Errorf("scheduler: commit handled slot: %w", err)
	}
	return true, nil
}
