package state

import (
	"context"
	"testing"
)

// K31 (ARS-018 §13.6, §13.9 item 37): the cross-run send clause accepts a
// failed_after_decision video continued under its decision of record. Real
// migrated SQLite. The DecisionRunID 0 / equal-to-RunID and C5 cases are the
// unchanged K12 tests in playlist_guard_test.go.

// failedAfterDecisionFixture turns continuationFixture's partly done video into
// a failed_after_decision one: no success, and an Errors entry from D.
func failedAfterDecisionFixture(t *testing.T) (*Store, PlaylistSendClaim, int64) {
	t.Helper()
	s, c, d := continuationFixture(t, 1)
	for _, q := range []string{
		`DELETE FROM executed_action`,
		`UPDATE video SET processing_state='evaluated', final_outcome='not_yet_evaluated' WHERE id=1`,
	} {
		if _, err := s.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec(`INSERT INTO error_entry(video_id,run_id,error_category,error_message,status) VALUES(1,?,'runtime','m','resolved')`, d); err != nil {
		t.Fatal(err)
	}
	if c, _, err := ClassifyVideoTx(context.Background(), s.db, 1); err != nil || c != VideoClassFailedAfterDecision {
		t.Fatalf("fixture class = %s, %v", c, err)
	}
	return s, c, d
}

func TestK31_ContinuedSendClauseForFailedAfterDecision(t *testing.T) {
	const authErr = "state: playlist claim lacks captured run-owned action authority"
	ctx := context.Background()

	t.Run("decision_of_record_claimed", func(t *testing.T) {
		s, c, _ := failedAfterDecisionFixture(t)
		result, g, err := s.ClaimPlaylistSend(ctx, c, timeNow())
		if err != nil || result != PlaylistClaimed || g == nil {
			t.Fatalf("claim = %q, %v, %v; want claimed", result, g, err)
		}
		at := timeNow()
		if err := s.ResolvePlaylistSend(ctx, *g, ActionOutcomeSucceeded, nil, &at); err != nil {
			t.Fatal(err)
		}
		// After the first success the success branch authorizes the rest.
		if cl, _, _ := ClassifyVideoTx(ctx, s.db, 1); cl != VideoClassPartlyDone {
			t.Fatalf("class after first success = %s", cl)
		}
		if _, err := s.db.Exec(`UPDATE config_version SET snapshot=? WHERE id=1`,
			`{"routes":[{"id":1,"actions":[{"action_type":"playlist_insert","target_playlist_id":"PL exact"},{"action_type":"playlist_insert","target_playlist_id":"PL second"}]}]}`); err != nil {
			t.Fatal(err)
		}
		c.TargetPlaylistID = "PL second"
		result, g, err = s.ClaimPlaylistSend(ctx, c, timeNow())
		if err != nil || result != PlaylistClaimed || g == nil {
			t.Fatalf("second target claim = %q, %v, %v; want claimed", result, g, err)
		}
	})

	for _, tc := range []struct {
		name   string
		mutate func(*testing.T, *Store, *PlaylistSendClaim, int64)
	}{
		{"older_matched_run_not_decision_of_record", func(t *testing.T, s *Store, c *PlaylistSendClaim, d int64) {
			// A newer production run D2 decided and failed; D is superseded.
			d2, err := s.CreateRun(ctx, &Run{StartedAt: timeNow(), RunType: RunTypeManual, Status: RunStatusCompleted, ConfigVersionID: ptrInt64(1), ActionAuthorityVersion: 1})
			if err != nil {
				t.Fatal(err)
			}
			for _, q := range []string{
				`INSERT INTO route_decision(video_id,run_id,route_id,evaluation_order,decision) VALUES(1,?,1,1,'matched')`,
				`INSERT INTO error_entry(video_id,run_id,error_category,error_message,status) VALUES(1,?,'runtime','m','resolved')`,
			} {
				if _, err := s.db.Exec(q, d2); err != nil {
					t.Fatal(err)
				}
			}
		}},
		{"no_errors_entry_from_decision_run", func(t *testing.T, s *Store, c *PlaylistSendClaim, d int64) {
			if _, err := s.db.Exec(`DELETE FROM error_entry`); err != nil {
				t.Fatal(err)
			}
		}},
		{"success_under_third_run", func(t *testing.T, s *Store, c *PlaylistSendClaim, d int64) {
			if _, err := s.db.Exec(`INSERT INTO executed_action(route_decision_id,run_id,video_id,action_type,target_playlist_id,outcome) VALUES(1,?,1,'playlist_insert','PL other','succeeded')`, c.RunID); err != nil {
				t.Fatal(err)
			}
		}},
		{"receiving_run_lacks_exact_receipt", func(t *testing.T, s *Store, c *PlaylistSendClaim, d int64) {
			if _, err := s.db.Exec(`DELETE FROM deferred_item`); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, c, d := failedAfterDecisionFixture(t)
			tc.mutate(t, s, &c, d)
			result, g, err := s.ClaimPlaylistSend(ctx, c, timeNow())
			if err == nil || err.Error() != authErr || result != "" || g != nil {
				t.Fatalf("claim = %q, %v, %v; want authority error", result, g, err)
			}
			if n := guardCount(t, s); n != 0 {
				t.Fatalf("guards = %d, want 0", n)
			}
		})
	}
}
