package stats

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/quota"
)

// quotaGoldenPath is shared with the web's Vitest contract test, so the
// server's wire names and the web's QuotaBudget/QuotaBreakdown types are
// checked against one document.
const quotaGoldenPath = "../../web/src/api/contracts/analytics-quota.golden.json"

// TestHandler_QuotaWireContract seeds the real ledger, calls
// GET /api/analytics/quota, and compares the decoded body with the golden.
// The bucket date and reset time come from the wall clock, so those two
// values are checked for form and then aligned with the golden; every key
// and every other value of budget and breakdown must match exactly. The
// quota insights parts (day, days, forecast; ARS-026) are covered by
// quota_insights_test.go and only checked for presence here.
func TestHandler_QuotaWireContract(t *testing.T) {
	ctx := context.Background()
	db, statsStore, _, cleanup := setupStatsTest(t)
	defer cleanup()

	ledger := quota.New(db, quota.WithDefaultLimit(1000))
	require.NoError(t, ledger.RecordCalls(ctx, sql.NullInt64{}, quota.OpVideosList, 51))
	require.NoError(t, ledger.RecordCalls(ctx, sql.NullInt64{}, quota.OpPlaylistItemsInsert, 2))
	service := NewService(statsStore, &fakeSettings{}, ledger)
	handler := NewHandler(service, slog.New(slog.NewTextHandler(io.Discard, nil))).Handler()

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/analytics/quota", nil))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

	var got map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &got))
	golden := readQuotaGolden(t)

	budget, ok := got["budget"].(map[string]any)
	require.True(t, ok, "budget object missing: %s", rec.Body.String())
	resetAt, ok := budget["reset_at"].(string)
	require.True(t, ok, "budget.reset_at missing: %s", rec.Body.String())
	parsed, err := time.Parse(time.RFC3339, resetAt)
	require.NoError(t, err)
	assert.Equal(t, time.UTC, parsed.Location(), "reset_at must be UTC")
	budget["reset_at"] = golden["budget"].(map[string]any)["reset_at"]

	goldenDate := golden["breakdown"].([]any)[0].(map[string]any)["date"]
	if rows, ok := got["breakdown"].([]any); ok {
		for _, r := range rows {
			if row, ok := r.(map[string]any); ok {
				_, err := time.Parse(time.DateOnly, row["date"].(string))
				require.NoError(t, err)
				row["date"] = goldenDate
			}
		}
	}

	for _, part := range []string{"day", "days", "forecast"} {
		assert.Contains(t, got, part)
	}
	assert.Equal(t, golden, map[string]any{"budget": got["budget"], "breakdown": got["breakdown"]})
}

func readQuotaGolden(t *testing.T) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(quotaGoldenPath)
	require.NoError(t, err)
	var golden map[string]any
	require.NoError(t, json.Unmarshal(raw, &golden))
	return golden
}
