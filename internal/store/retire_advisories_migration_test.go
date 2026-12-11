package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

// ARS-022 §9 M1: migration 034 drops the advisory and retention_signal tables,
// the advisory_* settings and channel.total_retained, and changes nothing else
// about the channel rows.
func TestMigration034RetiresChannelAdvisories(t *testing.T) {
	db, err := sql.Open("sqlite", sqliteDSN(filepath.Join(t.TempDir(), "m034.db")))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := searchMigratorThrough(t, db, 33).Up(); err != nil {
		t.Fatal(err)
	}

	searchExec(t, db, `INSERT INTO channel (id, channel_id, channel_name, first_discovered_at, last_discovered_at,
		total_discovered, total_routed, total_retained, uploads_playlist_id, discovery_enabled)
		VALUES (1,'UCa','Alpha','2026-01-01T00:00:00Z','2026-12-01T00:00:00Z',120,40,40,'UUa',1),
		       (2,'UCb','Beta',NULL,NULL,3,0,0,NULL,0)`)
	searchExec(t, db, `INSERT INTO advisory (channel_id, advisory_type, status, action_taken, acted_upon_at)
		VALUES (1,'low_usefulness','acted_upon','Unsubscribed, too noisy','2026-12-02T00:00:00Z'),
		       (2,'declining_yield','active',NULL,NULL)`)
	searchExec(t, db, `INSERT INTO retention_playlist (playlist_id, playlist_name) VALUES ('PLk','Keepers')`)
	searchExec(t, db, `INSERT INTO retention_signal (video_id, playlist_id, membership_source, is_retention_signal)
		VALUES ('v1','PLk','user_driven',1)`)
	searchExec(t, db, `INSERT OR REPLACE INTO settings (key, value) VALUES
		('advisory_low_usefulness_threshold','0.05'),
		('advisory_high_duplicate_rate_threshold','0.5'),
		('advisory_declining_yield_threshold','0.3'),
		('duplicate_threshold','0.9')`)

	if err := searchMigratorThrough(t, db, 34).Up(); err != nil {
		t.Fatalf("033 to 034: %v", err)
	}

	for _, table := range []string{"advisory", "retention_signal"} {
		if provenanceCount(t, db, `SELECT count(*) FROM sqlite_master WHERE name=?`, table) != 0 {
			t.Fatalf("table %s still exists", table)
		}
	}
	if n := provenanceCount(t, db, `SELECT count(*) FROM sqlite_master WHERE name LIKE 'idx_advisory%' OR name LIKE 'idx_retention_signal%'`); n != 0 {
		t.Fatalf("%d advisory or retention-signal indexes remain", n)
	}
	if n := provenanceCount(t, db, `SELECT count(*) FROM settings WHERE key LIKE 'advisory_%'`); n != 0 {
		t.Fatalf("%d advisory settings remain", n)
	}
	if n := provenanceCount(t, db, `SELECT count(*) FROM settings WHERE key='duplicate_threshold' AND value='0.9'`); n != 1 {
		t.Fatal("an unrelated setting was changed")
	}
	if n := provenanceCount(t, db, `SELECT count(*) FROM pragma_table_info('channel') WHERE name='total_retained'`); n != 0 {
		t.Fatal("channel.total_retained still exists")
	}
	// The keeper designations stay for WP2's migration to carry over.
	if n := provenanceCount(t, db, `SELECT count(*) FROM retention_playlist WHERE playlist_id='PLk' AND playlist_name='Keepers'`); n != 1 {
		t.Fatal("retention_playlist must be left for the keeper migration")
	}

	type row struct {
		id                                int
		channelID, name, first, last, upl sql.NullString
		discovered, routed                int
		enabled                           bool
	}
	want := []row{
		{1, ns("UCa"), ns("Alpha"), ns("2026-01-01T00:00:00Z"), ns("2026-12-01T00:00:00Z"), ns("UUa"), 120, 40, true},
		{2, ns("UCb"), ns("Beta"), sql.NullString{}, sql.NullString{}, sql.NullString{}, 3, 0, false},
	}
	rows, err := db.Query(`SELECT id, channel_id, channel_name, first_discovered_at, last_discovered_at, uploads_playlist_id,
		total_discovered, total_routed, discovery_enabled FROM channel ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var got []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.channelID, &r.name, &r.first, &r.last, &r.upl, &r.discovered, &r.routed, &r.enabled); err != nil {
			t.Fatal(err)
		}
		got = append(got, r)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(got) != len(want) {
		t.Fatalf("channel rows = %d, want %d", len(got), len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("channel row %d changed:\n got %+v\nwant %+v", i, got[i], want[i])
		}
	}
	var check string
	if err := db.QueryRow(`PRAGMA integrity_check`).Scan(&check); err != nil || check != "ok" {
		t.Fatalf("integrity_check = %q: %v", check, err)
	}
	if n := provenanceCount(t, db, `SELECT count(*) FROM pragma_foreign_key_check`); n != 0 {
		t.Fatalf("%d foreign key violations", n)
	}
}

func ns(s string) sql.NullString { return sql.NullString{String: s, Valid: true} }
