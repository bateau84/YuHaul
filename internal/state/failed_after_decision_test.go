package state

import (
	"context"
	"database/sql"
	"errors"
	"testing"
)

// actionReason inserts an executed_action with an outcome and an optional
// reason ("" stores NULL).
func (f *finalFixture) actionReason(run, video, decision int64, target, outcome, reason string) {
	var r any
	if reason != "" {
		r = reason
	}
	f.exec(`INSERT INTO executed_action(route_decision_id,run_id,video_id,action_type,target_playlist_id,outcome,outcome_reason) VALUES(?,?,?,'playlist_insert',?,?,?)`,
		decision, run, video, target, outcome, r)
}

func (f *finalFixture) guard(run, video, decision int64, target string) {
	f.exec(`INSERT INTO playlist_send_guard(video_id,target_playlist_id,action_type,run_id,route_decision_id,authorization_id,prepared_at) VALUES(?,?,'playlist_insert',?,?,'auth','2026-12-09T00:00:00Z')`,
		video, target, run, decision)
}

func (f *finalFixture) classOf(id int64) VideoClass {
	f.t.Helper()
	c, _, err := ClassifyVideoTx(context.Background(), f.db, id)
	if err != nil {
		f.t.Fatal(err)
	}
	return c
}

// K23: classification of failed_after_decision (ARS-018 §13.1, §13.9 item 29).
func TestK23_FailedAfterDecisionClassification(t *testing.T) {
	f := newFinalFixture(t)
	r1 := f.run("scheduled")
	r := f.run("scheduled")
	later := f.run("manual")
	dry, bt := f.run("dry_run"), f.run("backtest")

	type seed struct {
		name string
		id   int64
		want VideoClass
	}
	var seeds []seed
	add := func(name string, want VideoClass, id int64) { seeds = append(seeds, seed{name, id, want}) }
	n := 0
	vid := func(outcome string) int64 {
		n++
		return f.video("k23-"+string(rune('a'+n)), "failed", outcome)
	}
	matched := func(run int64) (int64, int64) {
		v := vid("failed")
		return v, f.decision(run, v, 1, "matched")
	}

	for _, st := range []string{"active", "resolved", "dismissed"} {
		v, _ := matched(r)
		f.errorEntry(v, r, st, nil)
		add("(a) Errors entry from R, "+st, VideoClassFailedAfterDecision, v)
	}
	{
		v, d := matched(r)
		f.actionReason(r, v, d, "PL", "failed", "")
		add("(b) failed action written by R", VideoClassFailedAfterDecision, v)
		v, d = matched(r)
		f.actionReason(later, v, d, "PL", "failed", "")
		add("(b) failed action written by a later continuation run", VideoClassFailedAfterDecision, v)
		v, d = matched(r)
		f.actionReason(r, v, d, "PL", "not_attempted", "mutation_application_uncertain")
		add("(c) not_attempted mutation_application_uncertain", VideoClassFailedAfterDecision, v)
		v, d = matched(r)
		f.guard(r, v, d, "PL")
		add("(d) guard held", VideoClassFailedAfterDecision, v)
	}
	for _, reason := range []string{"quota_exhausted", "authorization_pending"} {
		v, d := matched(r)
		f.actionReason(r, v, d, "PL", "deferred", reason)
		add("deferred row only, "+reason, VideoClassOpen, v)
	}
	{
		v, d := matched(r)
		f.actionReason(r, v, d, "PL", "not_attempted", "")
		add("not_attempted with NULL reason", VideoClassOpen, v)

		v = vid("deferred")
		old := f.decision(r1, v, 1, "matched")
		f.actionReason(r1, v, old, "PL", "failed", "")
		f.guard(r1, v, old, "PL2")
		f.decision(r, v, 1, "matched")
		add("failure evidence under an older decision only", VideoClassOpen, v)

		v = vid("failed")
		f.decision(r, v, 1, "matched")
		f.exec(`INSERT INTO error_entry(video_id,run_id,error_category,error_message,status) VALUES(?,?,'authorization','m','active')`, v, r1)
		add("authorization entry with an older origin R1 (F2)", VideoClassOpen, v)

		v, d = matched(r)
		f.errorEntry(v, r, "active", nil)
		f.action(r, v, f.decision(r, v, 2, "matched"), "PL2", "succeeded")
		_ = d
		add("plus a production success", VideoClassPartlyDone, v)
	}
	for _, out := range []string{"accepted", "rejected", "excluded", "unavailable_on_youtube"} {
		v := f.video("k23-final-"+out, "completed", out)
		f.errorEntry(v, r, "resolved", nil)
		f.decision(r, v, 1, "matched")
		add("final "+out, VideoClassFinal, v)
	}
	{
		v, d := matched(r)
		f.actionReason(r, v, d, "PL", "deferred", "quota_exhausted")
		f.deferred(v, r, "pending", nil)
		add("matched and quota deferred, no Errors entry", VideoClassOpen, v)

		v = vid("failed")
		f.errorEntry(v, r, "active", nil)
		add("Errors entry but no production decision", VideoClassOpen, v)

		v, d = matched(r)
		f.actionReason(r, v, d, "PL", "deferred", "quota_exhausted")
		f.errorEntry(v, later, "active", nil)
		add("deferred by R, then failed before deciding in R2", VideoClassOpen, v)

		v = vid("failed")
		f.decision(r, v, 1, "not_matched")
		f.decision(r, v, 2, "skipped")
		f.errorEntry(v, r, "active", nil)
		add("R decided not_matched/skipped only", VideoClassOpen, v)

		for _, sim := range []int64{dry, bt} {
			v = vid("failed")
			f.decision(sim, v, 1, "matched")
			f.errorEntry(v, sim, "active", nil)
			add("simulation only", VideoClassOpen, v)
		}
	}
	// The decision of record is chosen by route_decision.id, not run id: r1
	// (lower run id) writes the newest decision.
	idOrder := vid("failed")
	f.decision(r, idOrder, 1, "matched")
	f.decision(r1, idOrder, 1, "matched")
	f.errorEntry(idOrder, r1, "active", nil)
	add("newest decision by id belongs to the lower-id run", VideoClassFailedAfterDecision, idOrder)
	idOrder2 := vid("failed")
	f.decision(r, idOrder2, 1, "matched")
	f.decision(r1, idOrder2, 1, "matched")
	f.errorEntry(idOrder2, r, "active", nil)
	add("evidence only for the superseded higher-id run", VideoClassOpen, idOrder2)

	for _, s := range seeds {
		if got := f.classOf(s.id); got != s.want {
			t.Errorf("%s: got %s, want %s", s.name, got, s.want)
		}
	}

	// The class survives the claim reset and outcome moves.
	v, _ := matched(r)
	f.errorEntry(v, r, "retrying", later)
	for _, upd := range []string{
		`UPDATE video SET processing_state='evaluated', final_outcome='not_yet_evaluated' WHERE id=?`,
		`UPDATE video SET processing_state='not_yet_evaluated', final_outcome='not_yet_evaluated' WHERE id=?`,
		`UPDATE video SET processing_state='deferred', final_outcome='deferred' WHERE id=?`,
		`UPDATE video SET processing_state='failed', final_outcome='failed' WHERE id=?`,
	} {
		f.exec(upd, v)
		if got := f.classOf(v); got != VideoClassFailedAfterDecision {
			t.Errorf("after %q: got %s", upd, got)
		}
	}
	if !VideoClassFailedAfterDecision.ContinuesOriginalDecision() || !VideoClassPartlyDone.ContinuesOriginalDecision() ||
		VideoClassOpen.ContinuesOriginalDecision() || VideoClassFinal.ContinuesOriginalDecision() {
		t.Error("ContinuesOriginalDecision must hold exactly for partly_done and failed_after_decision")
	}
}

// K24 (state part): the failure branch of OriginalDecisionTx.
func TestK24_OriginalDecisionFromFailure(t *testing.T) {
	ctx := context.Background()
	for _, status := range []string{"completed", "failed", "stopped"} {
		f := newFinalFixture(t)
		r := f.exec(`INSERT INTO run(started_at,run_type,status) VALUES('2026-11-01T00:00:00Z','scheduled','running')`)
		if status == "stopped" {
			f.exec(`UPDATE run SET stop_requested_at='2026-11-01T00:01:00Z' WHERE id=?`, r)
		}
		f.exec(`UPDATE run SET status=? WHERE id=?`, status, r)
		v := f.video("v", "failed", "failed")
		d3 := f.exec(`INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(?,?,3,1,'matched')`, v, r)
		f.exec(`INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(?,?,2,2,'not_matched')`, v, r)
		d1 := f.exec(`INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(?,?,1,3,'matched')`, v, r)
		f.errorEntry(v, r, "active", nil)
		od, err := OriginalDecisionTx(ctx, f.db, v)
		if err != nil {
			t.Fatalf("%s: %v", status, err)
		}
		if od.RunID != r || !od.FromFailure || len(od.Matched) != 2 ||
			od.Matched[0] != (RouteDecisionRef{d3, 3}) || od.Matched[1] != (RouteDecisionRef{d1, 1}) {
			t.Errorf("%s: got %+v", status, od)
		}
	}
	f := newFinalFixture(t)
	r := f.run("scheduled")
	v := f.video("open", "failed", "failed")
	f.decision(r, v, 1, "matched")
	if _, err := OriginalDecisionTx(ctx, f.db, v); !errors.Is(err, ErrOriginalDecisionUnavailable) {
		t.Errorf("predicate false: got %v, want unavailable", err)
	}
	// Partly done keeps FromFailure false.
	p := f.video("partly", "failed", "failed")
	f.action(r, p, f.decision(r, p, 1, "matched"), "PL", "succeeded")
	od, err := OriginalDecisionTx(ctx, f.db, p)
	if err != nil || od.FromFailure || od.RunID != r {
		t.Errorf("partly done: got %+v, %v", od, err)
	}
}

// K23/K33 (unit): RoutableByRun rule 2b.
func TestRoutableByRunRule2b(t *testing.T) {
	f := newFinalFixture(t)
	older, r := f.run("scheduled"), f.run("scheduled")
	v := f.video("v", "failed", "failed")
	f.decision(older, v, 1, "matched")
	f.decision(r, v, 1, "matched")
	f.errorEntry(v, r, "dismissed", nil)
	routable := func(run int64) bool {
		var ok bool
		if err := f.db.QueryRow(`SELECT `+RoutableByRun+` FROM video v WHERE v.id = :id`, sql.Named("run", run), sql.Named("id", v)).Scan(&ok); err != nil {
			t.Fatal(err)
		}
		return ok
	}
	if routable(older) {
		t.Error("an older run must not route a failed_after_decision video of another decision run")
	}
	if !routable(r) {
		t.Error("the decision run itself keeps the video")
	}
}
