package stats

import (
	"encoding/json"
	"flag"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// quotaGoldenPath is shared with the web's contract test
// (web/src/api/analytics-quota.contract.test.tsx), which type-checks it
// against QuotaInsights, compares its key paths with the web's mock and
// renders the Quota page from it. One document, two sides: renaming a field
// on either side fails a test.
const quotaGoldenPath = "../../web/src/api/contracts/analytics-quota.golden.json"

var updateQuotaGolden = flag.Bool("update-quota-golden", false, "rewrite the quota wire golden from the real handler")

// TestHandler_QuotaWireContract seeds a ledger with every response variant
// (a haul and an outside-haul session, failed, refused and unrecorded calls,
// a status-less failure, a quota refusal, an estimate), calls the real
// handler at a fixed clock with the scheduler on, and compares the whole
// decoded body with the golden. The clock is fixed, so no value needs
// normalising.
func TestHandler_QuotaWireContract(t *testing.T) {
	f := newQuotaFixture(t, oslo1540)
	f.sched.st = scheduleOn("2026-12-11T18:00:00+01:00").st
	for _, c := range []int{288, 400, 905} {
		f.costedRun("completed", c)
	}
	haul := f.run("manual", "run_now", "completed", nil, nil)
	f.row("2026-12-11", "playlists_list", 1, 1, nil, at(8, 42, 10), "success", 200)
	f.row("2026-12-11", "playlist_items_list", 68, 68, haul, at(9, 12, 5), nil, nil)
	f.row("2026-12-11", "playlist_items_insert", 400, 8, haul, at(9, 14, 0), "success", 200)
	f.row("2026-12-11", "playlist_items_insert", 50, 1, haul, at(9, 15, 0), "transient", 500)
	f.row("2026-12-11", "videos_list", 1, 1, haul, at(9, 15, 40), "transient", nil)
	f.row("2026-12-11", "playlist_items_insert", 1, 1, haul, at(9, 15, 41), "quota", 403)

	rec := f.request("")
	require.Equal(t, 200, rec.Code, rec.Body.String())
	var got map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &got))

	if *updateQuotaGolden {
		pretty, err := json.MarshalIndent(got, "", "  ")
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(quotaGoldenPath, append(pretty, '\n'), 0o644))
	}
	raw, err := os.ReadFile(quotaGoldenPath)
	require.NoError(t, err)
	var golden map[string]any
	require.NoError(t, json.Unmarshal(raw, &golden))
	assert.Equal(t, golden, got)

	budget := got["budget"].(map[string]any)
	reset, err := time.Parse(time.RFC3339, budget["reset_at"].(string))
	require.NoError(t, err)
	assert.Equal(t, time.UTC, reset.Location(), "reset_at must be UTC")
}
