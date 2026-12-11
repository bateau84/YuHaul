package queue

import (
	"context"
	"database/sql"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// ARS-024 §9.2: one due pending item per saved video; an existing pending
// item, a final video and a user-removed item are left alone; the outcome row
// is not touched; only the three discovery reasons are accepted.
func TestHandOffDiscovered(t *testing.T) {
	ctx := context.Background()
	s := newTestStore(t)
	db := s.db
	other, r := retryRun(t, db), retryRun(t, db)
	vNew := seedVideo(t, db, r, "new")
	vPending := seedVideo(t, db, r, "pend")
	vFinal := seedVideo(t, db, r, "final")
	vRemoved := seedVideo(t, db, r, "removed")
	_, err := db.Exec(`UPDATE video SET final_outcome='accepted', processing_state='completed' WHERE id=?`, vFinal)
	require.NoError(t, err)
	future := time.Now().UTC().Add(time.Hour)
	pendID, err := s.CreateDeferredItem(ctx, &DeferredItem{VideoID: vPending, RunID: other, Reason: DeferredReasonQuotaExhausted, Status: DeferredStatusPending, RetryAfter: &future, CreatedAt: time.Now().UTC()})
	require.NoError(t, err)
	_, err = db.Exec(`INSERT INTO deferred_item(video_id,run_id,deferral_reason,status) VALUES (?,?,'discovery_processing_pending','discarded')`, vRemoved, r)
	require.NoError(t, err)

	var created int
	require.NoError(t, s.WithRetryTx(ctx, func(tx *sql.Tx) error {
		created, err = s.HandOffDiscoveredTx(ctx, tx, r, DeferredReasonDiscoveryProcessingPending, []int64{vNew, vPending, vFinal, vRemoved})
		return err
	}))
	require.Equal(t, 1, created)
	rows := deferredRows(t, db, vNew)
	require.Len(t, rows, 1)
	require.Equal(t, deferredRow{ID: rows[0].ID, RunID: r, Reason: "discovery_processing_pending", Status: "pending"}, rows[0])
	require.Equal(t, pendID, deferredRows(t, db, vPending)[0].ID)
	require.True(t, deferredRows(t, db, vPending)[0].RetryAfter.Valid, "existing pending item kept unchanged")
	require.Empty(t, deferredRows(t, db, vFinal))
	require.Len(t, deferredRows(t, db, vRemoved), 1)

	// Idempotent: a second handoff creates nothing.
	require.NoError(t, s.WithRetryTx(ctx, func(tx *sql.Tx) error {
		created, err = s.HandOffDiscoveredTx(ctx, tx, r, DeferredReasonQuotaExhausted, []int64{vNew})
		return err
	}))
	require.Zero(t, created)

	for _, bad := range []DeferredReason{DeferredReasonStoppedByUser, DeferredReasonAPIRateLimited, DeferredReasonRequeuedByUser} {
		err := s.WithRetryTx(ctx, func(tx *sql.Tx) error {
			_, err := s.HandOffDiscoveredTx(ctx, tx, r, bad, []int64{vNew})
			return err
		})
		require.Error(t, err, bad)
	}
	require.True(t, DeferredReasonDiscoveryProcessingPending.Valid())
}
