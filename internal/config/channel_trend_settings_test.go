package config

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/channeltrend"
)

// BR-045 AC7, ARS-022 §2.3 and §5.4: the owner sets the channel trend's period
// lengths; defaults 30 and 90 days; bounds 1–365 and 1–730.

func putSettings(t *testing.T, h http.Handler, body string) (int, map[string]any) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, "/api/settings", strings.NewReader(body)))
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &decoded), rec.Body.String())
	return rec.Code, decoded
}

func TestChannelTrendSettings(t *testing.T) {
	ctx := context.Background()
	db, _, _, _, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()

	got := readSettings(t, h)
	assert.Equal(t, float64(30), got["channel_trend_recent_days"])
	assert.Equal(t, float64(90), got["channel_trend_earlier_days"])

	code, body := putSettings(t, h, `{"channel_trend_recent_days": 14, "channel_trend_earlier_days": 730}`)
	require.Equal(t, http.StatusOK, code, body)
	assert.Equal(t, float64(14), body["channel_trend_recent_days"])
	assert.Equal(t, float64(730), body["channel_trend_earlier_days"])

	// Only the given field changes.
	code, body = putSettings(t, h, `{"channel_trend_earlier_days": 60}`)
	require.Equal(t, http.StatusOK, code, body)
	assert.Equal(t, float64(14), body["channel_trend_recent_days"])
	assert.Equal(t, float64(60), body["channel_trend_earlier_days"])

	for _, tc := range []struct{ body, field string }{
		{`{"channel_trend_recent_days": 0}`, channeltrend.RecentKey},
		{`{"channel_trend_recent_days": 366}`, channeltrend.RecentKey},
		{`{"channel_trend_recent_days": 7.5}`, channeltrend.RecentKey},
		{`{"channel_trend_earlier_days": 731}`, channeltrend.EarlierKey},
		{`{"channel_trend_earlier_days": -1}`, channeltrend.EarlierKey},
		// A valid recent value is not saved when the earlier one is refused.
		{`{"channel_trend_recent_days": 7, "channel_trend_earlier_days": 0}`, channeltrend.EarlierKey},
		// Nothing else is written either.
		{`{"duplicate_threshold": 0.73, "channel_trend_recent_days": 0}`, channeltrend.RecentKey},
	} {
		code, body := putSettings(t, h, tc.body)
		assert.Equal(t, http.StatusBadRequest, code, tc.body)
		assert.Equal(t, map[string]any{"error": "invalid_setting", "field": tc.field}, body, tc.body)
	}
	got = readSettings(t, h)
	assert.Equal(t, float64(14), got["channel_trend_recent_days"])
	assert.Equal(t, float64(60), got["channel_trend_earlier_days"])
	assert.Equal(t, 0.5, got["duplicate_threshold"], "the refused request wrote nothing")

	recent, earlier, err := channeltrend.Days(ctx, NewStore(db))
	require.NoError(t, err)
	assert.Equal(t, [2]int{14, 60}, [2]int{recent, earlier})
}
