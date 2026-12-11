package queue

import (
	"context"
	"database/sql"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

func requeuedRows(t *testing.T, db *sql.DB) map[int64][]string {
	t.Helper()
	rows, err := db.Query(`SELECT video_id, run_id || '|' || status || '|' || retry_count || '|' || COALESCE(retry_after, 'NULL') || '|' || COALESCE(retry_run_id, 'NULL') || '|' || created_at
FROM deferred_item WHERE deferral_reason = 'requeued_by_user' ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[int64][]string{}
	for rows.Next() {
		var id int64
		var line string
		if err := rows.Scan(&id, &line); err != nil {
			t.Fatal(err)
		}
		out[id] = append(out[id], line)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

func insertRequeued(t *testing.T, s *Store, plan []RequeueItem, now time.Time) (int, error) {
	t.Helper()
	var n int
	err := s.WithRetryTx(context.Background(), func(tx *sql.Tx) error {
		var err error
		n, err = s.InsertRequeuedTx(context.Background(), tx, plan, now)
		return err
	})
	return n, err
}

// A planned video that no longer qualifies is skipped; the others get exactly
// one pending item with the shared fields (ARS-017 §4, BR-037 AC3, AC6, AC10).
func TestInsertRequeuedTxRechecksEachVideoUnderTheWriter(t *testing.T) {
	s := newTestStore(t)
	db := s.db
	run := seedRun(t, db)
	origin := seedRun(t, db)
	video := func(ext, state string, outcome any) int64 {
		t.Helper()
		res, err := db.Exec(`INSERT INTO video (video_id, channel_id, discovered_in_run_id, processing_state, final_outcome) VALUES (?, 'UC1', ?, ?, ?)`, ext, run, state, outcome)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	item := func(v int64, status string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO deferred_item (video_id, run_id, deferral_reason, retry_count, status, created_at) VALUES (?,?,?,?,?,?)`,
			v, run, "quota_exhausted", 0, status, "2026-01-01T00:00:00Z"); err != nil {
			t.Fatal(err)
		}
	}
	plain := video("plain", "not_yet_evaluated", nil)
	unevaluated := video("unevaluated", "discovered", "not_yet_evaluated")
	queued := video("queued", "not_yet_evaluated", nil)
	item(queued, "pending")
	claimed := video("claimed", "not_yet_evaluated", nil)
	item(claimed, "retrying")
	errored := video("errored", "not_yet_evaluated", nil)
	if _, err := db.Exec(`INSERT INTO error_entry (video_id,run_id,error_category,error_message,status,created_at) VALUES (?,?,'runtime','x','active','2026-01-01T00:00:00Z')`, errored, run); err != nil {
		t.Fatal(err)
	}
	removed := video("removed", "not_yet_evaluated", nil)
	item(removed, "discarded")
	completed := video("completed", "completed", "accepted")
	rejected := video("rejected", "evaluated", "rejected")
	unavailable := video("unavailable", "evaluated", "unavailable_on_youtube")
	finishedItem := video("done-item", "not_yet_evaluated", nil)
	item(finishedItem, "completed") // history only: not an active item

	plan := []RequeueItem{{plain, origin}, {unevaluated, origin}, {queued, origin}, {claimed, origin}, {errored, origin},
		{removed, origin}, {completed, origin}, {rejected, origin}, {unavailable, origin}, {finishedItem, origin}}
	now := time.Date(2026, 11, 24, 12, 30, 0, 0, time.FixedZone("x", 3600))
	n, err := insertRequeued(t, s, plan, now)
	if err != nil {
		t.Fatal(err)
	}
	if n != 3 {
		t.Fatalf("inserted %d items, want 3 (plain, unevaluated, finishedItem)", n)
	}
	got := requeuedRows(t, db)
	want := fmt.Sprintf("%d|pending|0|NULL|NULL|2026-11-24T11:30:00Z", origin)
	for _, v := range []int64{plain, unevaluated, finishedItem} {
		if len(got[v]) != 1 || got[v][0] != want {
			t.Errorf("video %d: items %v, want one %q", v, got[v], want)
		}
	}
	for _, v := range []int64{queued, claimed, errored, removed, completed, rejected, unavailable} {
		if len(got[v]) != 0 {
			t.Errorf("video %d must get no item, got %v", v, got[v])
		}
	}

	// Repeating the same plan changes nothing: each video now has its item.
	n, err = insertRequeued(t, s, plan, now.Add(time.Hour))
	if err != nil || n != 0 {
		t.Fatalf("repeat inserted %d, err %v; want 0", n, err)
	}
	if len(requeuedRows(t, db)) != 3 {
		t.Fatal("a repeat changed the items")
	}
}

// The plan is written in chunks of 2,000 pairs inside the caller's transaction:
// every pair of a plan that spans several chunks is written, with one
// created_at, and a failure in a later chunk leaves nothing when the caller
// rolls back.
func TestInsertRequeuedTxChunksShareOneTransaction(t *testing.T) {
	s := newTestStore(t)
	db := s.db
	run := seedRun(t, db)
	const total = 2*requeueChunk + 1
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	plan := make([]RequeueItem, 0, total)
	for i := 0; i < total; i++ {
		res, err := tx.Exec(`INSERT INTO video (video_id, channel_id, discovered_in_run_id, processing_state) VALUES (?, 'UC1', ?, 'not_yet_evaluated')`, fmt.Sprintf("chunk-%05d", i), run)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		plan = append(plan, RequeueItem{id, run})
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}

	n, err := insertRequeued(t, s, plan, time.Now())
	if err != nil || n != total {
		t.Fatalf("inserted %d, err %v; want %d", n, err, total)
	}
	var distinct int
	if err := db.QueryRow(`SELECT COUNT(DISTINCT created_at) FROM deferred_item WHERE deferral_reason='requeued_by_user'`).Scan(&distinct); err != nil || distinct != 1 {
		t.Fatalf("created_at values: %d, err %v; want one shared", distinct, err)
	}

	// A failure in the last chunk rolls the earlier chunks back with it. Ids
	// are sequential, so the row past the second chunk is the one that fails.
	var last int64
	if err := db.QueryRow(`SELECT MAX(id) FROM deferred_item`).Scan(&last); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM deferred_item`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(fmt.Sprintf(`CREATE TRIGGER fail_last AFTER INSERT ON deferred_item
WHEN NEW.id > %d BEGIN SELECT RAISE(ABORT, 'injected'); END`, last+2*requeueChunk)); err != nil {
		t.Fatal(err)
	}
	if n, err := insertRequeued(t, s, plan, time.Now()); err == nil {
		t.Fatalf("the injected failure was not reported (inserted %d)", n)
	}
	var left int
	if err := db.QueryRow(`SELECT COUNT(*) FROM deferred_item`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("%d items survived a failed write, err %v; want none", left, err)
	}
}

func TestInsertRequeuedTxEmptyPlanAndMissingTransaction(t *testing.T) {
	s := newTestStore(t)
	n, err := insertRequeued(t, s, nil, time.Now())
	if err != nil || n != 0 {
		t.Fatalf("empty plan: inserted %d, err %v", n, err)
	}
	if _, err := s.InsertRequeuedTx(context.Background(), nil, []RequeueItem{{1, 1}}, time.Now()); err == nil {
		t.Fatal("a nil transaction must be refused")
	}
}

// requeuePlan returns the EXPLAIN QUERY PLAN lines of query on db: the
// top-level lines and every line.
func requeuePlan(t *testing.T, db *sql.DB, query string) (top, all []string) {
	t.Helper()
	rows, err := db.Query(`EXPLAIN QUERY PLAN `+query, `[[1,1]]`, "x")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		all = append(all, detail)
		if parent == 0 {
			top = append(top, detail)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return top, all
}

// requeuePlanViolations applies ARS-017 §10 invariant 8 to a plan: the only
// SCAN steps are the JSON decode, the materialized pairs and the per-video
// co-routine, and every access to a queue, guard or action table (by name or
// by its alias in the shared predicates) is an index search keyed on the
// video (video_id=), so it reads one video's rows.
func requeuePlanViolations(all []string) []string {
	queueTables := map[string]bool{
		"deferred_item": true, "error_entry": true, "playlist_send_guard": true, "executed_action": true,
		"d": true, "e": true, "g": true, "s": true,
	}
	var bad []string
	for _, line := range all {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		verb, table := fields[0], fields[1]
		switch {
		case verb == "SCAN" && !(strings.HasPrefix(line, "SCAN j VIRTUAL TABLE") || line == "SCAN subject" || line == "SCAN q"):
			bad = append(bad, line)
		case (verb == "SCAN" || verb == "SEARCH") && queueTables[table] &&
			!(verb == "SEARCH" && (strings.Contains(line, " USING INDEX ") || strings.Contains(line, " USING COVERING INDEX ")) &&
				strings.Contains(line, "(video_id=")):
			bad = append(bad, line)
		}
	}
	return bad
}

// The insert must decode the pairs once, walk them, and look each video up by
// primary key. With a plain JOIN the planner drives from the video table
// instead and rescans the pair list per video: 4,001 pairs took 27 s, and
// 100,000 would not finish. Without MATERIALIZED the pair list is inlined and
// json_extract runs again at every use of subject.video_id; the plan then
// scans the virtual table j instead of the materialized subject. Every
// per-row recheck must be an index search (invariant 8): a recheck that scans
// a table, or a lost (video_id, status) index, makes phase B grow with the
// table on every row (ARS-017 §11.9 test 38a).
func TestInsertRequeuedSQLWalksThePairsThenLooksUpEachVideo(t *testing.T) {
	db := newTestStore(t).db
	top, all := requeuePlan(t, db, insertRequeuedSQL)
	joined := strings.Join(top, "\n")
	scan := slices.Index(top, "SCAN subject")
	search := slices.Index(top, "SEARCH v USING INTEGER PRIMARY KEY (rowid=?)")
	decodes := 0
	for _, d := range all {
		if strings.HasPrefix(d, "SCAN j VIRTUAL TABLE") {
			decodes++
		}
	}
	switch {
	// With the pairs materialized the planner keeps them as the outer loop
	// even for a plain JOIN on an empty database (checked by mutation), so the
	// plan alone no longer proves the hint; its text is pinned as well.
	case !strings.Contains(insertRequeuedSQL, "\nCROSS JOIN video v ON v.id = subject.video_id"):
		t.Fatal("the video join is no longer a CROSS JOIN from the pairs")
	case len(top) == 0 || top[0] != "MATERIALIZE subject":
		t.Fatalf("the pairs are no longer decoded once into a materialized subject; top-level plan: %q", top)
	case scan < 0 || search < 0 || scan > search:
		t.Fatalf("join order changed: want SCAN subject before SEARCH v; top-level plan: %q", top)
	case decodes != 1:
		t.Fatalf("the JSON is decoded %d times, want once; plan: %q", decodes, all)
	case strings.Contains(joined, "MULTI-INDEX") || strings.Contains(joined, "SCAN v"):
		t.Fatalf("video is not a primary-key lookup; top-level plan: %q", top)
	}
	if bad := requeuePlanViolations(all); len(bad) > 0 {
		t.Fatalf("per-row work is not index lookups only: %q; plan: %q", bad, all)
	}
}

// The plan check rejects the two regressions it exists for (ARS-017 §11.9
// test 38a mutation checks), so a green plan test is not vacuous.
func TestRequeuePlanCheckRejectsScansAndLostIndexes(t *testing.T) {
	t.Run("dropped (video_id, status) index", func(t *testing.T) {
		for _, index := range []string{"deferred_item_video_status", "error_entry_video_status"} {
			db := newTestStore(t).db
			if _, err := db.Exec(`DROP INDEX ` + index); err != nil {
				t.Fatal(err)
			}
			_, all := requeuePlan(t, db, insertRequeuedSQL)
			if len(requeuePlanViolations(all)) == 0 {
				t.Errorf("without %s the plan check passes; plan: %q", index, all)
			}
		}
	})
	t.Run("search by an index without video_id", func(t *testing.T) {
		for _, line := range []string{
			"SEARCH d USING INDEX deferred_item_status_only (status=?)",
			"SEARCH e USING COVERING INDEX error_entry_status (status=?)",
			"SEARCH s USING INDEX idx_executed_action_run_id (run_id=?)",
		} {
			if len(requeuePlanViolations([]string{line})) == 0 {
				t.Errorf("%q passes the plan check", line)
			}
		}
		if bad := requeuePlanViolations([]string{"SEARCH d USING COVERING INDEX deferred_item_video_status (video_id=? AND status=?)"}); len(bad) > 0 {
			t.Errorf("a video_id search is reported: %q", bad)
		}
	})
	t.Run("only a status index is left", func(t *testing.T) {
		db := newTestStore(t).db
		if _, err := db.Exec(`DROP INDEX deferred_item_video_status; CREATE INDEX deferred_item_status_only ON deferred_item(status)`); err != nil {
			t.Fatal(err)
		}
		_, all := requeuePlan(t, db, insertRequeuedSQL)
		if !slices.ContainsFunc(all, func(l string) bool { return strings.Contains(l, "deferred_item_status_only") }) {
			t.Fatalf("the mutation is vacuous: the plan does not use the status index; plan: %q", all)
		}
		if len(requeuePlanViolations(all)) == 0 {
			t.Errorf("a search by status alone passes the plan check; plan: %q", all)
		}
	})
	t.Run("recheck that scans a table", func(t *testing.T) {
		db := newTestStore(t).db
		scanning := strings.Replace(insertRequeuedSQL, "WHERE v.processing_state",
			"WHERE NOT EXISTS (SELECT 1 FROM executed_action s WHERE +s.run_id = subject.origin_run_id) AND v.processing_state", 1)
		if scanning == insertRequeuedSQL {
			t.Fatal("mutation did not apply")
		}
		_, all := requeuePlan(t, db, scanning)
		if len(requeuePlanViolations(all)) == 0 {
			t.Errorf("a scanning recheck passes the plan check; plan: %q", all)
		}
	})
}
