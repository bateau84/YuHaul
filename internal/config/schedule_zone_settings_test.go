package config

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/scheduler"
	"github.com/bateau84/YuHaul/internal/state"
)

// BR-016 AC7–AC7.8, ARS-025 §2–§4: the schedule zone over HTTP.

type memQuota struct {
	mu    sync.Mutex
	limit int
}

func (q *memQuota) DailyLimit(context.Context) (int, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.limit, nil
}

func (q *memQuota) SetDailyLimit(_ context.Context, n int) error {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.limit = n
	return nil
}

type noRuns struct{}

func (noRuns) ProductionRunActivity(context.Context) (state.ProductionRunActivity, error) {
	return state.ProductionRunActivity{}, nil
}

type zoneEnv struct {
	t     *testing.T
	db    *sql.DB
	store *scheduler.Store
	quota *memQuota
	h     http.Handler
	mu    sync.Mutex
	now   time.Time
}

func (e *zoneEnv) clock() time.Time {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.now
}

func newZoneEnv(t *testing.T, now string) *zoneEnv {
	t.Helper()
	db, _, _, _, svc, cleanup := setupConfigTest(t)
	t.Cleanup(cleanup)
	st, err := scheduler.NewStore(db)
	require.NoError(t, err)
	e := &zoneEnv{t: t, db: db, store: st, quota: &memQuota{limit: 10000}}
	e.now, err = time.Parse(time.RFC3339, now)
	require.NoError(t, err)
	sch := scheduler.NewScheduler(st, nil, noRuns{}, scheduler.WithClock(e.clock), scheduler.WithServerLocation(time.UTC))
	e.h = NewHandler(svc, nil).
		WithScheduleProvider(st).
		WithScheduleStatusProvider(sch).
		WithQuotaProvider(e.quota).
		WithClock(e.clock).
		Handler()
	return e
}

func (e *zoneEnv) setting(key string) (string, bool) {
	e.t.Helper()
	var v string
	err := e.db.QueryRow(`SELECT value FROM scheduler_settings WHERE key = ?`, key).Scan(&v)
	if err == sql.ErrNoRows {
		return "", false
	}
	require.NoError(e.t, err)
	return v, true
}

func (e *zoneEnv) get(path string) (int, map[string]any) {
	e.t.Helper()
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	var body map[string]any
	require.NoError(e.t, json.Unmarshal(rec.Body.Bytes(), &body), rec.Body.String())
	return rec.Code, body
}

// ARS-025 §9 test 15.
func TestSettingsPut_ScheduleZone(t *testing.T) {
	t.Run("zone saved and reported", func(t *testing.T) {
		e := newZoneEnv(t, "2027-01-11T05:30:00Z")
		code, body := putSettings(t, e.h, `{"schedule":"0 */6 * * *"}`)
		require.Equal(t, http.StatusOK, code, body)
		code, body = putSettings(t, e.h, `{"schedule_zone":"Europe/Oslo"}`)
		require.Equal(t, http.StatusOK, code, body)
		zone, ok := e.setting("schedule_zone")
		assert.True(t, ok)
		assert.Equal(t, "Europe/Oslo", zone)
		mark, _ := e.setting("schedule_saved_at")
		assert.Equal(t, "2027-01-11T05:30:00Z", mark)
		st := body["schedule_status"].(map[string]any)
		assert.Equal(t, "on", st["state"])
		assert.Equal(t, "2027-01-11T12:00:00+01:00", st["next_run_at"])
		assert.Equal(t, map[string]any{"source": "saved", "name": "Europe/Oslo", "utc_offset_seconds": float64(3600)}, st["zone"])
		_, hasZoneKey := body["schedule_zone"]
		assert.False(t, hasZoneKey, "responses never carry a top-level schedule_zone")
	})
	t.Run("expression from any browser leaves the zone alone", func(t *testing.T) {
		e := newZoneEnv(t, "2027-01-11T05:30:00Z")
		_, err := e.store.SaveSchedule(context.Background(), scheduler.ScheduleUpdate{Zone: strp("Europe/Oslo")}, e.clock)
		require.NoError(t, err)
		code, _ := putSettings(t, e.h, `{"schedule":"0 6 * * *"}`)
		require.Equal(t, http.StatusOK, code)
		zone, _ := e.setting("schedule_zone")
		assert.Equal(t, "Europe/Oslo", zone)
		expr, _ := e.setting("schedule_expression")
		assert.Equal(t, "0 6 * * *", expr)
	})
	for _, bad := range []string{"Mars/Olympus", "Local", "", "posix/Europe/Oslo", "/etc/localtime", "Europe//Oslo"} {
		t.Run("refused zone "+bad, func(t *testing.T) {
			e := newZoneEnv(t, "2027-01-11T05:30:00Z")
			code, body := putSettings(t, e.h, `{"schedule_zone":"`+bad+`","quota_limit":5000,"schedule":"0 7 * * *"}`)
			require.Equal(t, http.StatusBadRequest, code)
			assert.Equal(t, map[string]any{"error": "invalid_setting", "field": "schedule_zone", "reason": "unknown_time_zone"}, body)
			_, has := e.setting("schedule_zone")
			assert.False(t, has)
			_, has = e.setting("schedule_expression")
			assert.False(t, has, "schedule unchanged")
			assert.Equal(t, 10000, e.quota.limit, "quota unchanged")
		})
	}
	t.Run("negative quota refuses before the schedule is written", func(t *testing.T) {
		e := newZoneEnv(t, "2027-01-11T05:30:00Z")
		_, err := e.store.SaveSchedule(context.Background(), scheduler.ScheduleUpdate{Expression: strp("0 6 * * *")}, e.clock)
		require.NoError(t, err)
		markBefore, _ := e.setting("schedule_saved_at")
		code, body := putSettings(t, e.h, `{"schedule":"0 7 * * *","quota_limit":-1}`)
		require.Equal(t, http.StatusBadRequest, code)
		assert.Equal(t, map[string]any{"error": "quota_limit must be non-negative"}, body)
		expr, _ := e.setting("schedule_expression")
		assert.Equal(t, "0 6 * * *", expr)
		mark, _ := e.setting("schedule_saved_at")
		assert.Equal(t, markBefore, mark)
		assert.Equal(t, 10000, e.quota.limit)
	})
	t.Run("non-string zone is an invalid body", func(t *testing.T) {
		e := newZoneEnv(t, "2027-01-11T05:30:00Z")
		code, _ := putSettings(t, e.h, `{"schedule_zone":42}`)
		assert.Equal(t, http.StatusBadRequest, code)
	})
}

// ARS-025 §9 test 16: the web resends the whole GET body on every save.
func TestSettingsPut_UnchangedResendMovesNothing(t *testing.T) {
	e := newZoneEnv(t, "2027-01-11T05:30:00Z")
	_, err := e.store.SaveSchedule(context.Background(), scheduler.ScheduleUpdate{Expression: strp("0 6 * * *"), Zone: strp("Europe/Oslo")}, e.clock)
	require.NoError(t, err)
	mark, _ := e.setting("schedule_saved_at")

	e.mu.Lock()
	e.now = e.now.Add(time.Hour)
	e.mu.Unlock()
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/settings", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var got map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &got))
	_, hasZoneKey := got["schedule_zone"]
	assert.False(t, hasZoneKey)

	code, body := putSettings(t, e.h, rec.Body.String())
	require.Equal(t, http.StatusOK, code, body)
	zone, _ := e.setting("schedule_zone")
	assert.Equal(t, "Europe/Oslo", zone)
	after, _ := e.setting("schedule_saved_at")
	assert.Equal(t, mark, after, "an unchanged resend does not move the save mark")
}

// ARS-025 §9 test 17.
func TestScheduleZoneCheck(t *testing.T) {
	check := func(e *zoneEnv, zone string) map[string]any {
		code, body := e.get("/api/settings/schedule-zone-check?zone=" + zone)
		require.Equal(t, http.StatusOK, code, body)
		return body
	}
	e := newZoneEnv(t, "2027-01-11T05:30:00Z")
	assert.Equal(t, map[string]any{"zone": "Europe/Oslo", "recognised": true, "utc_offset_seconds": float64(3600), "equivalent_to_schedule_zone": false}, check(e, "Europe%2FOslo"))
	assert.Equal(t, true, check(e, "Etc%2FUTC")["equivalent_to_schedule_zone"], "server zone UTC in use")
	for _, bad := range []string{"Etc%2FUnknown", "Europe%2F%2FOslo"} {
		body := check(e, bad)
		assert.Equal(t, false, body["recognised"], bad)
		assert.Nil(t, body["utc_offset_seconds"], bad)
		assert.Nil(t, body["equivalent_to_schedule_zone"], bad)
	}
	code, body := e.get("/api/settings/schedule-zone-check")
	assert.Equal(t, http.StatusBadRequest, code)
	assert.Equal(t, map[string]any{"error": "invalid_setting", "field": "zone", "reason": "missing"}, body)

	_, err := e.store.SaveSchedule(context.Background(), scheduler.ScheduleUpdate{Zone: strp("Asia/Kolkata")}, e.clock)
	require.NoError(t, err)
	assert.Equal(t, true, check(e, "Asia%2FCalcutta")["equivalent_to_schedule_zone"])

	_, err = e.store.SaveSchedule(context.Background(), scheduler.ScheduleUpdate{Zone: strp("Europe/Oslo")}, e.clock)
	require.NoError(t, err)
	assert.Equal(t, false, check(e, "Europe%2FLondon")["equivalent_to_schedule_zone"])
	assert.Equal(t, true, check(e, "Europe%2FBerlin")["equivalent_to_schedule_zone"])

	_, err = e.db.Exec(`UPDATE scheduler_settings SET value = 'Mars/Olympus' WHERE key = 'schedule_zone'`)
	require.NoError(t, err)
	assert.Nil(t, check(e, "Europe%2FBerlin")["equivalent_to_schedule_zone"], "saved zone cannot be loaded")
}

// ARS-025 §9 test 18 (settings half) and test 13 over HTTP.
func TestSettingsGet_ScheduleStatusStates(t *testing.T) {
	e := newZoneEnv(t, "2027-01-11T05:30:00Z")
	_, body := e.get("/api/settings")
	st := body["schedule_status"].(map[string]any)
	assert.Equal(t, "off", st["state"])
	assert.Equal(t, false, st["enabled"])
	assert.Nil(t, st["next_run_at"])
	assert.Equal(t, map[string]any{"source": "server", "name": "UTC", "utc_offset_seconds": float64(0)}, st["zone"])

	_, err := e.store.SaveSchedule(context.Background(), scheduler.ScheduleUpdate{Expression: strp("0 */6 * * *")}, e.clock)
	require.NoError(t, err)
	_, err = e.db.Exec(`INSERT INTO scheduler_settings (key, value) VALUES ('schedule_zone', 'Mars/Olympus')`)
	require.NoError(t, err)
	_, body = e.get("/api/settings")
	assert.Equal(t, map[string]any{"state": "zone_unavailable", "enabled": true, "next_run_at": nil,
		"zone": map[string]any{"source": "saved", "name": "Mars/Olympus", "utc_offset_seconds": nil}}, body["schedule_status"])
}

func strp(s string) *string { return &s }
