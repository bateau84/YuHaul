package pipeline

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/store"
)

// The re-queue log line reports how long phase A took, how long phase B
// waited for the writer lock and how long it held it (ARS-017 §4 step 8,
// ADR-027 Decision 11). These tests read the real line from a real
// RequeueStranded over a migrated SQLite file; the seam only adds delay or a
// failure around the real body.

type requeueLogEnv struct {
	p    *Pipeline
	logs *bytes.Buffer
	ctx  context.Context
}

func newRequeueLogEnv(t *testing.T, stranded int) *requeueLogEnv {
	t.Helper()
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "requeue-log.db"))
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	res, err := db.ExecContext(ctx, `INSERT INTO run (started_at, run_type, status, action_authority_version, mutation_safety_version, completed_at)
VALUES ('2026-01-01T00:00:00Z', 'manual', 'failed', 1, 1, '2026-01-01T01:00:00Z')`)
	require.NoError(t, err)
	run, err := res.LastInsertId()
	require.NoError(t, err)
	for i := 0; i < stranded; i++ {
		_, err := db.ExecContext(ctx, `INSERT INTO video (video_id, channel_id, discovered_in_run_id, processing_state) VALUES (?, 'UC1', ?, 'not_yet_evaluated')`,
			fmt.Sprintf("log-%03d", i), run)
		require.NoError(t, err)
	}
	logs := &bytes.Buffer{}
	p := &Pipeline{db: db, logger: slog.New(slog.NewJSONHandler(logs, nil))}
	p.OpenProducers()
	return &requeueLogEnv{p: p, logs: logs, ctx: ctx}
}

// line returns the one record with message msg.
func (e *requeueLogEnv) line(t *testing.T, msg string) map[string]any {
	t.Helper()
	var found []map[string]any
	for _, raw := range bytes.Split(bytes.TrimSpace(e.logs.Bytes()), []byte("\n")) {
		var rec map[string]any
		require.NoError(t, json.Unmarshal(raw, &rec), string(raw))
		if rec["msg"] == msg {
			found = append(found, rec)
		}
	}
	require.Len(t, found, 1, "log lines: %s", e.logs.String())
	return found[0]
}

func ms(t *testing.T, rec map[string]any, field string) time.Duration {
	t.Helper()
	v, ok := rec[field].(float64)
	require.True(t, ok, "field %s missing or not a number: %v", field, rec)
	return time.Duration(v) * time.Millisecond
}

// delayed wraps the real WithRetryTx: wait is spent before the body starts
// (counted as lock wait), hold after it returns (counted as hold).
func delayed(qs func(context.Context, func(*sql.Tx) error) error, wait, hold time.Duration, fail error) func(context.Context, func(*sql.Tx) error) error {
	return func(ctx context.Context, body func(*sql.Tx) error) error {
		return qs(ctx, func(tx *sql.Tx) error {
			time.Sleep(wait)
			if err := body(tx); err != nil {
				return err
			}
			time.Sleep(hold)
			return fail
		})
	}
}

func TestRequeueLogCarriesPhaseTimings(t *testing.T) {
	e := newRequeueLogEnv(t, 3)
	qs, err := queue.NewStore(e.p.db)
	require.NoError(t, err)
	e.p.requeueTx = delayed(qs.WithRetryTx, 30*time.Millisecond, 60*time.Millisecond, nil)

	result, err := e.p.RequeueStranded(e.ctx, nil)
	require.NoError(t, err)
	require.Equal(t, 3, result.Requeued)

	rec := e.line(t, "stranded videos requeued")
	require.Equal(t, "INFO", rec["level"], "a hold under busy_timeout is not a warning")
	require.EqualValues(t, 3, rec["requeued"])
	ms(t, rec, "phase_a_ms")
	require.GreaterOrEqual(t, ms(t, rec, "lock_wait_ms"), 30*time.Millisecond)
	require.GreaterOrEqual(t, ms(t, rec, "writer_lock_held_ms"), 60*time.Millisecond)
	require.Less(t, ms(t, rec, "writer_lock_held_ms"), store.BusyTimeout)
}

func TestRequeueLogWithNothingToRequeueHasNoPhaseB(t *testing.T) {
	e := newRequeueLogEnv(t, 0)
	_, err := e.p.RequeueStranded(e.ctx, nil)
	require.NoError(t, err)
	rec := e.line(t, "stranded videos requeued")
	ms(t, rec, "phase_a_ms")
	require.NotContains(t, rec, "lock_wait_ms")
	require.NotContains(t, rec, "writer_lock_held_ms")
}

func TestRequeueFailureLinesCarryTheTimingsTheyReached(t *testing.T) {
	t.Run("phase B failed after the body", func(t *testing.T) {
		e := newRequeueLogEnv(t, 2)
		qs, err := queue.NewStore(e.p.db)
		require.NoError(t, err)
		e.p.requeueTx = delayed(qs.WithRetryTx, 0, 20*time.Millisecond, errors.New("injected"))
		_, err = e.p.RequeueStranded(e.ctx, nil)
		require.ErrorIs(t, err, ErrRequeueNotApplied)
		rec := e.line(t, "stranded videos requeue not applied")
		ms(t, rec, "phase_a_ms")
		ms(t, rec, "lock_wait_ms")
		require.GreaterOrEqual(t, ms(t, rec, "writer_lock_held_ms"), 20*time.Millisecond)
	})
	t.Run("phase B failed before the body", func(t *testing.T) {
		e := newRequeueLogEnv(t, 2)
		e.p.requeueTx = func(context.Context, func(*sql.Tx) error) error { return errors.New("no lock") }
		_, err := e.p.RequeueStranded(e.ctx, nil)
		require.ErrorIs(t, err, ErrRequeueNotApplied)
		rec := e.line(t, "stranded videos requeue not applied")
		ms(t, rec, "phase_a_ms")
		require.NotContains(t, rec, "lock_wait_ms")
		require.NotContains(t, rec, "writer_lock_held_ms")
	})
	t.Run("commit failed", func(t *testing.T) {
		e := newRequeueLogEnv(t, 2)
		qs, err := queue.NewStore(e.p.db)
		require.NoError(t, err)
		e.p.requeueTx = func(ctx context.Context, body func(*sql.Tx) error) error {
			if err := qs.WithRetryTx(ctx, body); err != nil {
				return err
			}
			return fmt.Errorf("%w: injected", queue.ErrCommit)
		}
		_, err = e.p.RequeueStranded(e.ctx, nil)
		require.ErrorIs(t, err, ErrRequeueOutcomeUnknown)
		rec := e.line(t, "stranded videos requeue commit failed")
		ms(t, rec, "lock_wait_ms")
		ms(t, rec, "writer_lock_held_ms")
	})
	t.Run("phase A failed", func(t *testing.T) {
		e := newRequeueLogEnv(t, 2)
		ctx, cancel := context.WithCancel(e.ctx)
		cancel()
		_, err := e.p.RequeueStranded(ctx, nil)
		require.ErrorIs(t, err, ErrRequeueNotApplied)
		rec := e.line(t, "stranded videos requeue not applied")
		ms(t, rec, "phase_a_ms")
		require.NotContains(t, rec, "writer_lock_held_ms")
	})
}

// The line becomes a warning exactly when the hold reaches the store's
// busy_timeout, the point at which a concurrent writer may have failed.
func TestRequeueLogLevelFollowsBusyTimeout(t *testing.T) {
	require.Equal(t, slog.LevelInfo, requeueLogLevel(store.BusyTimeout-time.Millisecond))
	require.Equal(t, slog.LevelWarn, requeueLogLevel(store.BusyTimeout))
	require.Equal(t, slog.LevelWarn, requeueLogLevel(store.BusyTimeout+time.Second))
}
