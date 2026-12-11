package store_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/bateau84/YuHaul/internal/store"
	"github.com/stretchr/testify/require"
)

// T17 (ARS-024 §10): a database at 033 upgrades keeping every deferred row,
// ID, closed_reason and the sequence high-water mark; the new reason is
// accepted; channel.last_completed_scan_run_id exists, is NULL on existing
// rows and is cleared when its run is deleted.
func TestMigration035AddsDiscoveryReasonAndCompletionMark(t *testing.T) {
	path := filepath.Join(t.TempDir(), "m035.db")
	db := migrateTo(t, path, 33)
	seed025(t, db)
	_, err := db.Exec(`UPDATE deferred_item SET closed_reason='final_outcome' WHERE id=3`)
	require.NoError(t, err)
	_, err = db.Exec(`INSERT INTO channel (channel_id, channel_name, total_discovered) VALUES ('UCaaaaaaaaaaaaaaaaaaaaaa','A',1)`)
	require.NoError(t, err)
	const dump = dumpDeferred + `||'|'||ifnull(closed_reason,'')`
	before := dumpRows(t, db, dump)
	var seqBefore int
	require.NoError(t, db.QueryRow(`SELECT seq FROM sqlite_sequence WHERE name='deferred_item'`).Scan(&seqBefore))
	require.NoError(t, db.Close())

	db = migrateTo(t, path, 35)
	require.Equal(t, before, dumpRows(t, db, dump))
	var seq int
	require.NoError(t, db.QueryRow(`SELECT seq FROM sqlite_sequence WHERE name='deferred_item'`).Scan(&seq))
	require.Equal(t, seqBefore, seq)
	require.Contains(t, tableSQL(t, db, "deferred_item"), "'discovery_processing_pending'")
	for _, idx := range []string{"idx_deferred_item_status", "deferred_item_retry_owner", "deferred_item_video_status"} {
		var n int
		require.NoError(t, db.QueryRow(`SELECT COUNT(*) FROM sqlite_schema WHERE type='index' AND name=?`, idx).Scan(&n))
		require.Equal(t, 1, n, idx)
	}
	_, err = db.Exec(`INSERT INTO deferred_item (video_id,run_id,deferral_reason,status) VALUES (1,1,'discovery_processing_pending','pending')`)
	require.NoError(t, err)
	_, err = db.Exec(`INSERT INTO deferred_item (video_id,run_id,deferral_reason,status) VALUES (1,1,'bogus','pending')`)
	require.Error(t, err)

	var mark *int64
	require.NoError(t, db.QueryRow(`SELECT last_completed_scan_run_id FROM channel`).Scan(&mark))
	require.Nil(t, mark)
	_, err = db.Exec(`UPDATE channel SET last_completed_scan_run_id=2`)
	require.NoError(t, err)
	_, err = db.Exec(`DELETE FROM run WHERE id=2`)
	require.NoError(t, err)
	require.NoError(t, db.QueryRow(`SELECT last_completed_scan_run_id FROM channel`).Scan(&mark))
	require.Nil(t, mark)
	requireHealthy(t, db)
	require.NoError(t, db.Close())

	// The full migration path (with the Go schema steps) still opens.
	db2, err := store.Open(context.Background(), path)
	require.NoError(t, err)
	require.NoError(t, db2.Close())
}
