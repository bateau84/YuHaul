package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/store"
)

// seedCopy builds a migrated database file with one video per §13.8 case.
func seedCopy(t *testing.T) string {
	t.Helper()
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "yuhaul.db")
	db, err := store.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) int64 {
		t.Helper()
		res, err := db.Exec(q, args...)
		if err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	rs := router.NewStore(db)
	var routes []int64
	for i, target := range []string{"PLa", "PLb", "PLc"} {
		id, err := rs.CreateRoute(ctx, &router.Route{Name: target, EvaluationOrder: i + 1, IsEnabled: true, ConditionComposition: "AND",
			Conditions: []router.RouteCondition{{ConditionIndex: 0, Field: "title", Operator: "contains", Value: "x"}},
			Actions:    []router.RouteAction{{ActionIndex: 0, ActionType: "playlist_insert", TargetPlaylistID: target}}})
		if err != nil {
			t.Fatal(err)
		}
		routes = append(routes, id)
	}
	cv, err := config.NewService(rs, config.NewStore(db)).ActiveVersionID(ctx)
	if err != nil {
		t.Fatal(err)
	}
	noTarget := exec(`INSERT INTO config_version(snapshot) SELECT json_set(snapshot,'$.routes[0].actions[0].target_playlist_id','') FROM config_version WHERE id=?`, *cv)
	run := func(config any) int64 {
		return exec(`INSERT INTO run(started_at,run_type,status,config_version_id,action_authority_version,mutation_safety_version) VALUES('2026-12-01T00:00:00Z','scheduled','completed',?,1,1)`, config)
	}
	video := func(ext, state, outcome string) int64 {
		return exec(`INSERT INTO video(video_id,channel_id,processing_state,final_outcome) VALUES(?,'c',?,?)`, ext, state, outcome)
	}
	decide := func(r, v int64, matched ...bool) {
		for i, m := range matched {
			d := "not_matched"
			if m {
				d = "matched"
			}
			exec(`INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(?,?,?,?,?)`, v, r, routes[i], i+1, d)
		}
	}
	errorEntry := func(v, r int64, status string) {
		exec(`INSERT INTO error_entry(video_id,run_id,error_category,error_message,status) VALUES(?,?,'runtime','m',?)`, v, r, status)
	}

	r := run(*cv)
	ok := video("available", "failed", "failed") // count 1, available
	decide(r, ok, true, true, false)
	errorEntry(ok, r, "active")

	prefix := video("prefix", "failed", "failed") // count 1, incomplete
	decide(r, prefix, true)
	errorEntry(prefix, r, "active")

	missing := run(nil)
	noConfig := video("no-config", "failed", "failed") // count 1, configuration
	decide(missing, noConfig, true, false, false)
	errorEntry(noConfig, missing, "active")

	rNoTarget := run(noTarget)
	nt := video("no-target", "failed", "failed") // count 1, matched route without target
	decide(rNoTarget, nt, true, false, false)
	errorEntry(nt, rNoTarget, "active")

	inFlight := video("in-flight", "not_yet_evaluated", "not_yet_evaluated") // counts 1 and 4
	decide(r, inFlight, true, true, true)
	errorEntry(inFlight, r, "retrying")
	exec(`UPDATE error_entry SET retry_run_id=? WHERE video_id=?`, r, inFlight)

	deferred := video("deferred", "deferred", "deferred") // count 3 (deferred)
	decide(r, deferred, true, false, false)
	exec(`INSERT INTO deferred_item(video_id,run_id,deferral_reason,status) VALUES(?,?,'quota_exhausted','pending')`, deferred, r)

	dismissed := video("dismissed", "failed", "failed") // class holds, but no live queue work
	decide(r, dismissed, true, false, false)
	errorEntry(dismissed, r, "dismissed")

	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func digest(t *testing.T, dir string) map[string][32]byte {
	t.Helper()
	out := map[string][32]byte{}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			t.Fatal(err)
		}
		out[e.Name()] = sha256.Sum256(b)
	}
	return out
}

func TestRetryCountsOnSeededCopy(t *testing.T) {
	path := seedCopy(t)
	for _, immutable := range []bool{true, false} {
		before := digest(t, filepath.Dir(path))
		var out bytes.Buffer
		if err := run(context.Background(), path, immutable, &out); err != nil {
			t.Fatal(err)
		}
		want := `count 1  failed_after_decision with live queue work: 5
count 2  of those, original decision unavailable: 3
         configuration: 1
         incomplete_decision: 1
         matched_route_no_target: 1
count 3  open with a matched decision of record and live queue work: 1
         final_outcome=deferred: 1
count 4  continuing retries in flight to normalize: 1
`
		if out.String() != want {
			t.Fatalf("immutable=%v output:\n%s\nwant:\n%s", immutable, out.String(), want)
		}
		after := digest(t, filepath.Dir(path))
		if after["yuhaul.db"] != before["yuhaul.db"] {
			t.Fatalf("immutable=%v: yuhaul.db changed", immutable)
		}
		for name, sum := range after {
			old, existed := before[name]
			switch {
			case existed && name != "yuhaul.db-shm" && old != sum:
				t.Fatalf("immutable=%v: %s changed", immutable, name)
			case !existed && immutable:
				t.Fatalf("immutable=%v: new file %s", immutable, name)
			case !existed && name != "yuhaul.db-shm" && name != "yuhaul.db-wal":
				t.Fatalf("immutable=%v: unexpected new file %s", immutable, name)
			}
		}
		for name := range before {
			if _, ok := after[name]; !ok {
				t.Fatalf("immutable=%v: %s disappeared", immutable, name)
			}
		}
		if !immutable {
			// SQLite's WAL read-only open may create the -shm/-wal companions.
			// Their contents are coordination state, not database content: a
			// -wal it creates is empty, and yuhaul.db is unchanged above.
			if b, err := os.ReadFile(filepath.Join(filepath.Dir(path), "yuhaul.db-wal")); err == nil && len(b) != 0 {
				if _, existed := before["yuhaul.db-wal"]; !existed {
					t.Fatalf("a new -wal file holds %d bytes", len(b))
				}
			}
		}
	}
}

func TestReadOnlyDSNRefusesWrites(t *testing.T) {
	path := seedCopy(t)
	dsn, err := readOnlyDSN(path, false)
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE video SET final_outcome='accepted'`); err == nil {
		t.Fatal("a write through the read-only DSN succeeded")
	}
	if _, err := readOnlyDSN(filepath.Join(t.TempDir(), "missing.db"), false); err == nil {
		t.Fatal("a missing file must not be created")
	}
}
