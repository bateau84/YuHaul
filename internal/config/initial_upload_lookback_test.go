package config

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/lookback"
)

// BR-002 AC12: the initial upload lookback is a saved, read-back Settings
// value that defaults to 1 year and is never changed by a rejected save.

type lookbackReply struct {
	Status int
	Body   map[string]any
}

func putLookback(t *testing.T, h http.Handler, value string) lookbackReply {
	t.Helper()
	body, err := json.Marshal(map[string]string{"value": value})
	require.NoError(t, err)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, "/api/settings/initial-upload-lookback", strings.NewReader(string(body))))
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &decoded), rec.Body.String())
	return lookbackReply{Status: rec.Code, Body: decoded}
}

func readSettings(t *testing.T, h http.Handler) map[string]any {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/settings", nil))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &decoded))
	return decoded
}

func TestInitialUploadLookbackDefaultsToOneYearAndSurvivesRestart(t *testing.T) {
	ctx := context.Background()
	db, _, routes, history, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()

	require.Equal(t, "1 year", readSettings(t, h)["initial_upload_lookback"], "before any save")
	var rows int
	require.NoError(t, db.QueryRowContext(ctx, `SELECT COUNT(*) FROM settings WHERE key = ?`, lookback.SettingKey).Scan(&rows))
	require.Zero(t, rows, "reading the default writes nothing")

	reply := putLookback(t, h, "  30 DAYS and   24 hours ")
	require.Equal(t, http.StatusOK, reply.Status)
	require.Equal(t, "30 days and 24 hours", reply.Body["initial_upload_lookback"], "the response is the canonical value")
	require.Equal(t, "30 days and 24 hours", readSettings(t, h)["initial_upload_lookback"])

	// A new handler and service over the same store is a restart.
	restarted := NewHandler(NewService(routes, history), nil).Handler()
	require.Equal(t, "30 days and 24 hours", readSettings(t, restarted)["initial_upload_lookback"])
}

func TestInitialUploadLookbackRejectionsKeepTheEffectiveValue(t *testing.T) {
	_, _, _, _, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()
	require.Equal(t, http.StatusOK, putLookback(t, h, "2 days").Status)

	cases := map[string]string{
		"":                      "blank",
		"   ":                   "blank",
		"0 days":                "not_positive",
		"-1 day":                "not_positive",
		"1.5 years":             "fractional",
		"1 week":                "unsupported",
		"1 year, 2 days":        "unsupported",
		"1 day and 2 days":      "repeated_unit",
		"99999999999999999 day": "unrepresentable",
		"3000 years":            "unrepresentable",
	}
	for value, reason := range cases {
		reply := putLookback(t, h, value)
		require.Equal(t, http.StatusBadRequest, reply.Status, value)
		require.Equal(t, reason, reply.Body["reason"], value)
		require.NotEmpty(t, reply.Body["error"], value)
		require.Equal(t, "2 days", readSettings(t, h)["initial_upload_lookback"], "a rejected save keeps %q effective", value)
	}
}

func TestInitialUploadLookbackBadBodyIsRejectedWithoutAReason(t *testing.T) {
	_, _, _, _, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()
	for _, body := range []string{``, `not json`, `{"value":5}`, `{"value":` + strings.Repeat("9", 5000)} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, "/api/settings/initial-upload-lookback", strings.NewReader(body)))
		require.Equal(t, http.StatusBadRequest, rec.Code, body)
		require.NotContains(t, rec.Body.String(), `"reason"`, body)
	}
	require.Equal(t, "1 year", readSettings(t, h)["initial_upload_lookback"])
}

// The full-object PUT /api/settings must keep ignoring the key, so saving
// another field cannot carry a lookback draft (Settings design dependency 2).
func TestFullSettingsPutNeverChangesTheLookback(t *testing.T) {
	ctx := context.Background()
	_, _, routes, history, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()
	require.Equal(t, http.StatusOK, putLookback(t, h, "3 days").Status)
	versions, err := history.List(ctx)
	require.NoError(t, err)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, "/api/settings",
		strings.NewReader(`{"initial_upload_lookback":"9 years","duplicate_threshold":0.5}`)))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	require.Equal(t, "3 days", readSettings(t, h)["initial_upload_lookback"])

	require.Equal(t, "3 days", readSettings(t, NewHandler(NewService(routes, history), nil).Handler())["initial_upload_lookback"])
	after, err := history.List(ctx)
	require.NoError(t, err)
	require.Len(t, after, len(versions)+1, "only the threshold write snapshots; the lookback does not")
}

func TestSavingTheLookbackCreatesNoHistoryOrScanState(t *testing.T) {
	ctx := context.Background()
	db, _, _, history, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()
	versions, err := history.List(ctx)
	require.NoError(t, err)
	_, err = db.ExecContext(ctx, `INSERT INTO channel (channel_id, last_discovered_at) VALUES ('UCscanpoint', '2026-05-01T00:00:00Z')`)
	require.NoError(t, err)

	require.Equal(t, http.StatusOK, putLookback(t, h, "2 years").Status)
	require.Equal(t, http.StatusBadRequest, putLookback(t, h, "x").Status)

	after, err := history.List(ctx)
	require.NoError(t, err)
	require.Equal(t, versions, after, "not routing configuration: no configuration version")
	var runs int
	require.NoError(t, db.QueryRowContext(ctx, `SELECT COUNT(*) FROM run`).Scan(&runs))
	require.Zero(t, runs, "saving starts no run")
	var scanPoint string
	require.NoError(t, db.QueryRowContext(ctx, `SELECT last_discovered_at FROM channel WHERE channel_id = 'UCscanpoint'`).Scan(&scanPoint))
	require.Equal(t, "2026-05-01T00:00:00Z", scanPoint, "saving leaves a channel's saved scan point as it was")
}

func TestDamagedStoredLookbackReadsAsNullNeverAsTheDefault(t *testing.T) {
	ctx := context.Background()
	_, _, _, history, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()

	// An empty or blank row exists, so it is damaged data, not the absent
	// default; a row that is only the default text is a real saved value. A
	// value that parses but could never be applied (a save refuses it as
	// unrepresentable, and a first scan would fail on it) is damaged too:
	// advertising it would claim a value that is not in effect.
	for _, stored := range []string{"garbage", "", "   ", "0 days", "999999 years", "3000 years", "99999999999999999 days"} {
		require.NoError(t, history.SetSetting(ctx, lookback.SettingKey, stored))
		settings := readSettings(t, h)
		value, present := settings["initial_upload_lookback"]
		require.True(t, present, "%q", stored)
		require.Nil(t, value, "a row holding %q reads as unreadable, never as 1 year", stored)
	}

	// Saving a valid value repairs it.
	require.Equal(t, http.StatusOK, putLookback(t, h, "1 year").Status)
	require.Equal(t, "1 year", readSettings(t, h)["initial_upload_lookback"])
}

func TestAbsentLookbackRowIsTheDefaultAndSavingAnEmptyValueNeverCreatesADamagedRow(t *testing.T) {
	ctx := context.Background()
	db, _, _, _, svc, cleanup := setupConfigTest(t)
	defer cleanup()
	h := NewHandler(svc, nil).Handler()

	_, err := db.ExecContext(ctx, `DELETE FROM settings WHERE key = ?`, lookback.SettingKey)
	require.NoError(t, err)
	l, err := svc.InitialUploadLookback(ctx)
	require.NoError(t, err)
	require.Equal(t, lookback.Default, l)

	require.Equal(t, http.StatusBadRequest, putLookback(t, h, "").Status)
	var rows int
	require.NoError(t, db.QueryRowContext(ctx, `SELECT COUNT(*) FROM settings WHERE key = ?`, lookback.SettingKey).Scan(&rows))
	require.Zero(t, rows, "a rejected blank save writes no row")
	require.Equal(t, "1 year", readSettings(t, h)["initial_upload_lookback"])
}
