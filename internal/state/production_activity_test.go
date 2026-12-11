package state

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestProductionRunActivity(t *testing.T) {
	ctx := context.Background()
	m := newTestMachine(t)

	act, err := m.store.ProductionRunActivity(ctx)
	require.NoError(t, err)
	require.Nil(t, act.LastInitiatedStart, "no run yet")
	require.False(t, act.Active)

	base := time.Date(2026, 12, 10, 6, 0, 0, 0, time.UTC)
	schedule, runNow, retry := InitiatedBySchedule, InitiatedByRunNow, InitiatedByQueueRetry
	create := func(at time.Time, typ RunType, status RunStatus, by *string) {
		t.Helper()
		_, err := m.store.CreateRun(ctx, &Run{StartedAt: at, RunType: typ, Status: status, InitiatedBy: by})
		require.NoError(t, err)
	}
	create(base, RunTypeScheduled, RunStatusCompleted, &schedule)
	create(base.Add(time.Hour), RunTypeManual, RunStatusCompleted, &runNow)
	// A legacy production run recorded before initiated_by existed counts.
	create(base.Add(90*time.Minute), RunTypeScheduled, RunStatusCompleted, nil)
	// Neither a queue retry nor a simulation is a scheduler or Run Now start.
	create(base.Add(2*time.Hour), RunTypeManual, RunStatusCompleted, &retry)
	create(base.Add(3*time.Hour), RunTypeDryRun, RunStatusCompleted, nil)

	act, err = m.store.ProductionRunActivity(ctx)
	require.NoError(t, err)
	require.NotNil(t, act.LastInitiatedStart)
	require.True(t, act.LastInitiatedStart.Equal(base.Add(90*time.Minute)), "got %s", act.LastInitiatedStart)
	require.False(t, act.Active)

	// Any running production run, including a queue retry, is active.
	create(base.Add(4*time.Hour), RunTypeManual, RunStatusRunning, &retry)
	act, err = m.store.ProductionRunActivity(ctx)
	require.NoError(t, err)
	require.True(t, act.Active)
}
