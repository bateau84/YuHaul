package queue

import (
	"context"
	"database/sql"
	"testing"
	"time"
)

// K25 (ARS-018 §13.3, §13.9 item 31): the claim resets a failed_after_decision
// video like a partly done one, through the user's Errors claim, the user's
// deferred claim and the automatic batch claim. Open and partly done resets
// and the receipt/provenance shape are unchanged.
func TestK25_ClaimResetForFailedAfterDecision(t *testing.T) {
	type seeded struct{ video, errID, item int64 }
	seed := func(t *testing.T, s *Store, origin int64, kind string) seeded {
		route := exec(t, s.db, `INSERT INTO route(name,evaluation_order,condition_composition) VALUES(?,1,'AND')`, "r-"+kind)
		video := seedVideo(t, s.db, origin, kind)
		exec(t, s.db, `UPDATE video SET processing_state='failed', final_outcome='failed', error_message='x' WHERE id=?`, video)
		var out seeded
		out.video = video
		switch kind {
		case "failed_after_decision":
			exec(t, s.db, `INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(?,?,?,1,'matched')`, video, origin, route)
		case "partly_done":
			d := exec(t, s.db, `INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(?,?,?,1,'matched')`, video, origin, route)
			exec(t, s.db, `INSERT INTO executed_action(route_decision_id,run_id,video_id,action_type,target_playlist_id,outcome) VALUES(?,?,?,'playlist_insert','PL1','succeeded')`, d, origin, video)
		case "open":
			// failed before any decision
		}
		out.errID = exec(t, s.db, `INSERT INTO error_entry(video_id,run_id,error_category,error_message,status) VALUES(?,?,'runtime','m','active')`, video, origin)
		out.item = deferredSibling(t, s, video, origin, DeferredStatusPending)
		return out
	}
	want := map[string][2]string{
		"failed_after_decision": {"evaluated", "not_yet_evaluated"},
		"partly_done":           {"evaluated", "not_yet_evaluated"},
		"open":                  {"not_yet_evaluated", "not_yet_evaluated"},
	}
	paths := map[string]func(t *testing.T, s *Store, run int64, x seeded) RetryGroupReceipt{
		"errors_claim": func(t *testing.T, s *Store, run int64, x seeded) RetryGroupReceipt {
			var r RetryGroupReceipt
			retryRequireNoError(t, s.WithRetryTx(context.Background(), func(tx *sql.Tx) error {
				var err error
				var ok bool
				r, _, ok, err = s.ClaimErrorGroupReceiptTx(context.Background(), tx, x.errID, run, time.Now())
				if err == nil && !ok {
					t.Fatal("not claimed")
				}
				return err
			}))
			return r
		},
		"deferred_claim": func(t *testing.T, s *Store, run int64, x seeded) RetryGroupReceipt {
			r, res := claimResult(t, s, x.item, run)
			if res != ClaimTaken {
				t.Fatalf("result %v", res)
			}
			return r
		},
		"batch_claim": func(t *testing.T, s *Store, run int64, x seeded) RetryGroupReceipt {
			var bc BatchClaim
			retryRequireNoError(t, s.WithRetryTx(context.Background(), func(tx *sql.Tx) error {
				var err error
				bc, err = s.ClaimDeferredBatchTx(context.Background(), tx, run, []DeferredItem{{ID: x.item}}, time.Now())
				return err
			}))
			if len(bc.Receipts) != 1 {
				t.Fatalf("batch receipts %+v", bc)
			}
			return bc.Receipts[0]
		},
	}
	for path, claim := range paths {
		for kind, w := range want {
			t.Run(path+"/"+kind, func(t *testing.T) {
				s := newTestStore(t)
				origin, run := retryRun(t, s.db), retryRun(t, s.db)
				x := seed(t, s, origin, kind)
				receipt := claim(t, s, run, x)
				var process, outcome string
				var msg sql.NullString
				if err := s.db.QueryRow(`SELECT processing_state, final_outcome, error_message FROM video WHERE id=?`, x.video).Scan(&process, &outcome, &msg); err != nil {
					t.Fatal(err)
				}
				if process != w[0] || outcome != w[1] || msg.Valid {
					t.Fatalf("reset to %s/%s msg=%v, want %s/%s and no message", process, outcome, msg, w[0], w[1])
				}
				if receipt.ReceivingRunID != run || receipt.VideoID != x.video || len(receipt.Deferred) != 1 {
					t.Fatalf("receipt shape %+v", receipt)
				}
				if wantErrors := map[string]int{"errors_claim": 1}[path]; len(receipt.Errors) != wantErrors {
					t.Fatalf("receipt errors %d, want %d", len(receipt.Errors), wantErrors)
				}
				var prov sql.NullString
				if err := s.db.QueryRow(`SELECT retry_claim_provenance FROM run_video_outcome WHERE run_id=? AND video_id=?`, run, x.video).Scan(&prov); err != nil || !prov.Valid {
					t.Fatalf("provenance %v, %v", prov, err)
				}
			})
		}
	}
}
