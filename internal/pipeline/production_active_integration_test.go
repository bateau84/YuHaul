//go:build integration

package pipeline

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// ProductionRunActive reports the execution lock the scheduler's catch-up
// rule relies on (BR-016 AC4.d): held by a Run Now admission, free after it.
func TestProductionRunActiveFollowsTheExecutionLock(t *testing.T) {
	e := newRunNowEnv(t)
	require.False(t, e.pipeline.ProductionRunActive(), "no run admitted")

	adm, err := e.pipeline.AdmitRunNow(e.ctx)
	require.NoError(t, err)
	require.True(t, e.pipeline.ProductionRunActive(), "an admission holds the lock")

	adm.Release()
	require.False(t, e.pipeline.ProductionRunActive(), "released")
}
