package scheduler

import (
	"context"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/store"
)

func strp(s string) *string { return &s }

func fixedClock(s string) func() time.Time {
	t := at(s)
	return func() time.Time { return t }
}

// ARS-025 §9 test 5.
func TestStore_SaveScheduleWritesZoneAndMarkTogether(t *testing.T) {
	ctx := context.Background()
	dsn := filepath.Join(t.TempDir(), "scheduler.db")
	db, err := store.Open(ctx, dsn)
	require.NoError(t, err)
	st, err := NewStore(db)
	require.NoError(t, err)

	snap, err := st.Snapshot(ctx)
	require.NoError(t, err)
	assert.False(t, snap.ZoneSaved)
	assert.True(t, snap.SavedAt.IsZero())

	changed, err := st.SaveSchedule(ctx, ScheduleUpdate{Expression: strp("0 6 * * *")}, fixedClock("2027-01-11 05:00:00"))
	require.NoError(t, err)
	assert.True(t, changed)
	snap, err = st.Snapshot(ctx)
	require.NoError(t, err)
	assert.Equal(t, "0 6 * * *", snap.Expression)
	assert.True(t, snap.Enabled)
	assert.Equal(t, at("2027-01-11 05:00:00"), snap.SavedAt)

	// Unchanged update: no mark movement.
	changed, err = st.SaveSchedule(ctx, ScheduleUpdate{Expression: strp("0 6 * * *")}, fixedClock("2027-01-11 05:10:00"))
	require.NoError(t, err)
	assert.False(t, changed)
	snap, err = st.Snapshot(ctx)
	require.NoError(t, err)
	assert.Equal(t, at("2027-01-11 05:00:00"), snap.SavedAt)

	// Zone absent → present moves it.
	changed, err = st.SaveSchedule(ctx, ScheduleUpdate{Zone: strp("Europe/Oslo")}, fixedClock("2027-01-11 05:30:00"))
	require.NoError(t, err)
	assert.True(t, changed)

	// Same zone again: unchanged.
	changed, err = st.SaveSchedule(ctx, ScheduleUpdate{Zone: strp("Europe/Oslo"), Expression: strp("0 6 * * *")}, fixedClock("2027-01-11 05:40:00"))
	require.NoError(t, err)
	assert.False(t, changed)

	// Disabling (empty expression) changes the enabled flag.
	changed, err = st.SaveSchedule(ctx, ScheduleUpdate{Expression: strp("")}, fixedClock("2027-01-11 05:50:00"))
	require.NoError(t, err)
	assert.True(t, changed)

	require.NoError(t, db.Close())
	db, err = store.Open(ctx, dsn)
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	st, err = NewStore(db)
	require.NoError(t, err)
	snap, err = st.Snapshot(ctx)
	require.NoError(t, err)
	assert.True(t, snap.ZoneSaved)
	assert.Equal(t, "Europe/Oslo", snap.Zone)
	assert.False(t, snap.Enabled)
	assert.Equal(t, at("2027-01-11 05:50:00"), snap.SavedAt, "zone and mark survive a reopen (AC7.7)")
}

func TestStore_UnparseableSaveMarkIsAReadError(t *testing.T) {
	ctx := context.Background()
	st, err := NewStore(openTestDB(t))
	require.NoError(t, err)
	_, err = st.db.Exec(`INSERT INTO scheduler_settings (key, value) VALUES ('schedule_saved_at', 'yesterday')`)
	require.NoError(t, err)
	_, err = st.Snapshot(ctx)
	require.Error(t, err)
}

// ARS-025 §9 test 24.
func TestStore_ClaimSlotOnlyOnce(t *testing.T) {
	ctx := context.Background()
	st, err := NewStore(openTestDB(t))
	require.NoError(t, err)
	_, err = st.SaveSchedule(ctx, ScheduleUpdate{Expression: strp("0 */6 * * *")}, fixedClock("2027-01-10 00:00:00"))
	require.NoError(t, err)
	snap, err := st.Snapshot(ctx)
	require.NoError(t, err)

	slot := at("2027-01-11 06:00:00")
	results := make([]bool, 2)
	var wg sync.WaitGroup
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ok, err := st.ClaimSlot(ctx, snap, slot)
			assert.NoError(t, err)
			results[i] = ok
		}()
	}
	wg.Wait()
	assert.ElementsMatch(t, []bool{true, false}, results, "exactly one claim succeeds")
	got, ok, err := st.HandledSlot(ctx)
	require.NoError(t, err)
	require.True(t, ok)
	assert.Equal(t, slot, got)
}

func TestStore_ClaimSlotRefusesAfterAScheduleChange(t *testing.T) {
	ctx := context.Background()
	st, err := NewStore(openTestDB(t))
	require.NoError(t, err)
	_, err = st.SaveSchedule(ctx, ScheduleUpdate{Expression: strp("0 */6 * * *")}, fixedClock("2027-01-10 00:00:00"))
	require.NoError(t, err)
	seen, err := st.Snapshot(ctx)
	require.NoError(t, err)
	_, err = st.SaveSchedule(ctx, ScheduleUpdate{Zone: strp("Europe/Oslo")}, fixedClock("2027-01-11 06:00:10"))
	require.NoError(t, err)

	ok, err := st.ClaimSlot(ctx, seen, at("2027-01-11 06:00:00"))
	require.NoError(t, err)
	assert.False(t, ok)
	_, has, err := st.HandledSlot(ctx)
	require.NoError(t, err)
	assert.False(t, has, "a refused claim writes nothing")
}

// ARS-025 §9 test 23: the save moment is read after the write lock is held.
func TestStore_SaveMomentIsReadAfterTheLock(t *testing.T) {
	ctx := context.Background()
	st, err := NewStore(openTestDB(t))
	require.NoError(t, err)

	var mu sync.Mutex
	clock := at("2027-01-11 05:00:00")
	now := func() time.Time { mu.Lock(); defer mu.Unlock(); return clock }

	holder, err := st.db.BeginTx(ctx, nil)
	require.NoError(t, err)
	_, err = holder.ExecContext(ctx, `INSERT INTO scheduler_settings (key, value) VALUES ('test_lock', 'x')`)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, err := st.SaveSchedule(ctx, ScheduleUpdate{Zone: strp("Europe/Oslo")}, now)
		done <- err
	}()
	time.Sleep(200 * time.Millisecond) // let SaveSchedule block on the lock
	mu.Lock()
	clock = at("2027-01-11 05:00:07")
	mu.Unlock()
	require.NoError(t, holder.Rollback())
	require.NoError(t, <-done)

	snap, err := st.Snapshot(ctx)
	require.NoError(t, err)
	assert.Equal(t, at("2027-01-11 05:00:07"), snap.SavedAt)
}
