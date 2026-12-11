package stats

// Quota insights (ADR-047, ARS-026): everything the Insights · Quota page
// shows for one quota day, grouped from the quota ledger in one read
// transaction. The web formats; it never regroups ledger rows or prices calls.

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/scheduler"
)

// ErrInvalidDate is a requested quota day that is malformed or outside the
// last 14 quota days (ARS-026 §3).
var ErrInvalidDate = errors.New("stats: invalid quota day")

// quotaDays is how many quota days the picker lists, today included.
const quotaDays = 14

// outsideHaulGap is the longest pause between two outside-haul rows of the
// same activity that still belong to one session (ARS-026 §4.4).
const outsideHaulGap = 120

// Estimate bounds (ARS-026 §4.8).
const (
	estimateCandidates = 20
	estimateCounted    = 7
	estimateMinimum    = 3
)

// ScheduleStatusProvider reports the scheduler's state and next start
// (ARS-025 §2); the forecast's next haul is its NextRunAt.
type ScheduleStatusProvider interface {
	Status(ctx context.Context, now time.Time) (scheduler.Status, error)
}

// QuotaInsights is the GET /api/analytics/quota response (ARS-026 §4).
type QuotaInsights struct {
	Budget    *quota.BudgetSnapshot `json:"budget"`
	Breakdown []QuotaBreakdown      `json:"breakdown"`
	Day       QuotaDay              `json:"day"`
	Days      []QuotaDaySummary     `json:"days"`
	Forecast  *QuotaForecast        `json:"forecast"`
}

// QuotaDay is everything about the selected quota day (ARS-026 §4.3).
type QuotaDay struct {
	Date              string           `json:"date"`
	IsToday           bool             `json:"is_today"`
	StartsAt          string           `json:"starts_at"`
	EndsAt            string           `json:"ends_at"`
	ResetZone         string           `json:"reset_zone"`
	Limit             int              `json:"limit"`
	LimitBasis        string           `json:"limit_basis"`
	Units             int              `json:"units"`
	Calls             int              `json:"calls"`
	UnplacedUnits     int              `json:"unplaced_units"`
	FirstQuotaRefusal *QuotaRefusal    `json:"first_quota_refusal"`
	Activities        []ActivityTotal  `json:"activities"`
	Operations        []OperationTotal `json:"operations"`
	Spenders          []QuotaSpender   `json:"spenders"`
	Outcomes          []OutcomeGroup   `json:"outcomes"`
	Hours             []HourBucket     `json:"hours"`

	rows int // ledger rows of the day, for the slow-read WARN only
}

// QuotaRefusal is the day's first provider quota refusal.
type QuotaRefusal struct {
	At    string `json:"at"`
	RunID *int64 `json:"run_id"`
}

// ActivityTotal is units and calls of one activity.
type ActivityTotal struct {
	Activity string `json:"activity"`
	Units    int    `json:"units"`
	Calls    int    `json:"calls"`
}

// ActivityUnits is one activity's units within a spender.
type ActivityUnits struct {
	Activity string `json:"activity"`
	Units    int    `json:"units"`
}

// OperationTotal is one operation type's totals on the day.
type OperationTotal struct {
	OperationType string  `json:"operation_type"`
	Activity      string  `json:"activity"`
	UnitCost      int     `json:"unit_cost"`
	Units         int     `json:"units"`
	Calls         int     `json:"calls"`
	FirstAt       *string `json:"first_at"`
	LastAt        *string `json:"last_at"`
}

// UnitsCalls is a units and calls pair.
type UnitsCalls struct {
	Units int `json:"units"`
	Calls int `json:"calls"`
}

// HaulFields identify the run behind a haul spender. Null run fields mean the
// run row no longer exists.
type HaulFields struct {
	RunID       int64   `json:"run_id"`
	RunType     *string `json:"run_type"`
	InitiatedBy *string `json:"initiated_by"`
	RunStatus   *string `json:"run_status"`
}

// QuotaSpender is a haul, or a session of calls outside any haul (ARS-026 §4.4).
type QuotaSpender struct {
	Kind string `json:"kind"`
	*HaulFields
	Activity    string          `json:"activity,omitempty"`
	FirstAt     *string         `json:"first_at"`
	LastAt      *string         `json:"last_at"`
	Units       int             `json:"units"`
	Calls       int             `json:"calls"`
	Failed      UnitsCalls      `json:"failed"`
	NotRecorded UnitsCalls      `json:"not_recorded"`
	Activities  []ActivityUnits `json:"activities"`

	byActivity map[string]int
	firstEpoch int64
	lastEpoch  int64
}

// OutcomeGroup is one result group of the day's calls.
type OutcomeGroup struct {
	Outcome    string             `json:"outcome"`
	Units      int                `json:"units"`
	Calls      int                `json:"calls"`
	FirstAt    *string            `json:"first_at"`
	LastAt     *string            `json:"last_at"`
	Operations []OutcomeOperation `json:"operations"`
}

// OutcomeOperation is one operation type and HTTP status within a result group.
type OutcomeOperation struct {
	OperationType string `json:"operation_type"`
	HTTPStatus    *int64 `json:"http_status"`
	Units         int    `json:"units"`
	Calls         int    `json:"calls"`
}

// HourBucket is one hour of the quota day from its start (ARS-026 §4.5).
type HourBucket struct {
	StartsAt   string          `json:"starts_at"`
	Activities []ActivityTotal `json:"activities"`
	Operations []HourOperation `json:"operations"`
}

// HourOperation is one operation type's units and calls in an hour.
type HourOperation struct {
	OperationType string `json:"operation_type"`
	Units         int    `json:"units"`
	Calls         int    `json:"calls"`
}

// QuotaDaySummary is one entry of the 14-day picker (ARS-026 §4.6).
type QuotaDaySummary struct {
	Date                string  `json:"date"`
	StartsAt            string  `json:"starts_at"`
	Units               int     `json:"units"`
	Calls               int     `json:"calls"`
	QuotaRefusals       int     `json:"quota_refusals"`
	FirstQuotaRefusalAt *string `json:"first_quota_refusal_at"`
}

// QuotaForecast is the next-haul fit (ARS-026 §4.7); today only.
type QuotaForecast struct {
	State              string        `json:"state"`
	ScheduleState      string        `json:"schedule_state"`
	NextHaulAt         *string       `json:"next_haul_at"`
	NextHaulAfterReset bool          `json:"next_haul_after_reset"`
	ComparedWith       *string       `json:"compared_with"`
	Remaining          int           `json:"remaining"`
	ResetAt            *string       `json:"reset_at"`
	Estimate           *HaulEstimate `json:"estimate"`
}

// HaulEstimate is what recent production hauls cost (ARS-026 §4.8).
type HaulEstimate struct {
	Median  int `json:"median"`
	Min     int `json:"min"`
	Max     int `json:"max"`
	Hauls   int `json:"hauls"`
	LeftOut int `json:"left_out"`
}

// Activities in their display order (ARS-026 §4.2).
const (
	activityDiscovery    = "discovery"
	activityDelivery     = "delivery"
	activityPlaylistList = "playlist_list"
	activityKeeper       = "keeper"
	activityOther        = "other"
)

var activityOrder = []string{activityDiscovery, activityDelivery, activityPlaylistList, activityKeeper, activityOther}

func activityOf(op string) string {
	switch op {
	case "subscriptions_list", "channels_list", "playlist_items_list", "videos_list", "search_list":
		return activityDiscovery
	case "playlist_items_insert":
		return activityDelivery
	case "playlists_list":
		return activityPlaylistList
	case "keeper_playlists_list", "keeper_playlist_items_list":
		return activityKeeper
	}
	return activityOther
}

const outcomeNotRecorded = "not_recorded"

var outcomeOrder = []string{"success", "transient", "permanent", "quota", "auth", outcomeNotRecorded}

func outcomeFailed(o string) bool {
	return o == "quota" || o == "transient" || o == "auth" || o == "permanent"
}

var dateShape = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// QuotaInsights answers GET /api/analytics/quota for date (empty means today)
// at now. An invalid date is ErrInvalidDate.
func (s *Service) QuotaInsights(ctx context.Context, date string, now time.Time) (*QuotaInsights, error) {
	if s.ledger == nil {
		return nil, fmt.Errorf("stats: quota insights require a quota ledger")
	}
	// Read once, before the read transaction: every day below derives from it.
	sched, err := s.ledger.DaySchedule(ctx)
	if err != nil {
		return nil, fmt.Errorf("stats: quota day schedule: %w", err)
	}
	today := sched.At(now)
	if date == "" {
		date = today.Date
	}
	first, err := quotaDayRange(date, today.Date)
	if err != nil {
		return nil, err
	}
	day := today
	if date != today.Date {
		if day, err = sched.On(date); err != nil {
			return nil, fmt.Errorf("stats: quota day %s: %w", date, err)
		}
	}
	limit, err := s.ledger.DailyLimit(ctx)
	if err != nil {
		return nil, fmt.Errorf("stats: daily limit: %w", err)
	}
	nextReset, resetKnown, err := s.ledger.NextReset(ctx, now)
	if err != nil {
		return nil, fmt.Errorf("stats: next reset: %w", err)
	}
	var status scheduler.Status
	if s.schedule != nil {
		if status, err = s.schedule.Status(ctx, now); err != nil {
			return nil, fmt.Errorf("stats: schedule status: %w", err)
		}
	} else {
		status.State = "off"
	}

	tx, err := s.store.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, fmt.Errorf("stats: begin quota read: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	out := &QuotaInsights{}
	if out.Breakdown, err = readBreakdown(ctx, tx, today.Date); err != nil {
		return nil, err
	}
	consumed := 0
	for _, b := range out.Breakdown {
		consumed += b.Units
	}
	remaining := max(limit-consumed, 0)
	out.Budget = &quota.BudgetSnapshot{
		Date: today.Date, DailyLimit: limit, Consumed: consumed, Remaining: remaining,
		NextReset: nextReset, ResetKnown: resetKnown,
	}

	if out.Day, err = readQuotaDay(ctx, tx, day, limit); err != nil {
		return nil, err
	}
	out.Day.IsToday = date == today.Date
	if out.Days, err = readQuotaDays(ctx, tx, sched, first, today.Date); err != nil {
		return nil, err
	}
	if out.Day.IsToday {
		est, err := readEstimate(ctx, tx)
		if err != nil {
			return nil, err
		}
		var resetAt *string
		if resetKnown && !nextReset.IsZero() {
			resetAt = ptr(rfc3339(nextReset))
		}
		out.Forecast = forecastFor(status, remaining, limit, nextReset, resetAt, est)
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("stats: end quota read: %w", err)
	}
	return out, nil
}

// quotaDayRange validates date against today's label and returns the oldest
// listed day's label (ARS-026 §3).
func quotaDayRange(date, today string) (string, error) {
	t, err := time.Parse("2006-01-02", today)
	if err != nil {
		return "", fmt.Errorf("stats: today's quota day %q: %w", today, err)
	}
	first := t.AddDate(0, 0, -(quotaDays - 1)).Format("2006-01-02")
	if !dateShape.MatchString(date) {
		return "", ErrInvalidDate
	}
	if _, err := time.Parse("2006-01-02", date); err != nil {
		return "", ErrInvalidDate
	}
	if date < first || date > today {
		return "", ErrInvalidDate
	}
	return first, nil
}

// placed is the row-time subquery of ARS-026 §4.2: ts is the UTC second when
// recorded_at parses, else NULL; e is its Unix time.
const placed = `CASE WHEN unixepoch(t) IS NOT NULL THEN t END AS ts, unixepoch(t) AS e`

// rowTime is the recorded_at prefix both stored formats share.
const rowTime = `replace(substr(recorded_at, 1, 19), 'T', ' ') AS t`

const qBreakdown = `SELECT date, operation_type, SUM(units_consumed), SUM(call_count)
FROM quota_ledger WHERE date = ? GROUP BY date, operation_type ORDER BY operation_type`

const qDay = `SELECT run_id, operation_type, outcome_category, http_status,
  CASE WHEN e IS NULL OR e < ? OR e >= ? THEN -1 ELSE (e - ?) / 3600 END AS bucket,
  SUM(units_consumed), SUM(call_count), MIN(ts), MAX(ts), MIN(e), MAX(e), COUNT(*)
FROM (SELECT run_id, operation_type, outcome_category, http_status, units_consumed, call_count, ` + placed + `
      FROM (SELECT run_id, operation_type, outcome_category, http_status, units_consumed, call_count, ` + rowTime + `
            FROM quota_ledger WHERE date = ?))
GROUP BY 1, 2, 3, 4, 5`

// qOutside: "+run_id" keeps the planner off idx_quota_ledger_run_id, which
// after ANALYZE it would prefer, visiting every outside-haul row ever written
// instead of one day's rows (ARS-026 §6 bound; Q14 plan check).
const qOutside = `SELECT id, operation_type, outcome_category, ts, e, units_consumed, call_count
FROM (SELECT id, operation_type, outcome_category, units_consumed, call_count, ` + placed + `
      FROM (SELECT id, operation_type, outcome_category, units_consumed, call_count, ` + rowTime + `
            FROM quota_ledger WHERE date = ? AND +run_id IS NULL))
ORDER BY ts, id`

const qRefusal = `SELECT run_id, t FROM (SELECT id, run_id, ` + rowTime + `
  FROM quota_ledger WHERE date = ? AND outcome_category = 'quota')
WHERE unixepoch(t) IS NOT NULL ORDER BY t, id LIMIT 1`

const qDays = `SELECT date, SUM(units_consumed), SUM(call_count),
  COUNT(CASE WHEN outcome_category = 'quota' THEN 1 END),
  MIN(CASE WHEN outcome_category = 'quota' AND unixepoch(t) IS NOT NULL THEN t END)
FROM (SELECT date, units_consumed, call_count, outcome_category, ` + rowTime + `
      FROM quota_ledger WHERE date BETWEEN ? AND ?)
GROUP BY date`

const qCandidates = `SELECT id, status, interrupt_reason, discovery_scan_outcome FROM run
WHERE run_type IN ('scheduled', 'manual') AND COALESCE(initiated_by, '') <> 'queue_retry'
  AND status IN ('completed', 'failed', 'stopped')
ORDER BY id DESC LIMIT ?`

const qRunQuotaRefused = `SELECT EXISTS (SELECT 1 FROM quota_ledger WHERE run_id = ? AND outcome_category = 'quota')`

const qRunDeferredForQuota = `SELECT EXISTS (SELECT 1 FROM run_video_outcome
  WHERE run_id = ? AND final_outcome = 'deferred' AND deferred_reason = 'quota_exhausted')`

const qRunCost = `SELECT COALESCE(SUM(units_consumed), 0) FROM quota_ledger WHERE run_id = ?`

func readBreakdown(ctx context.Context, tx *sql.Tx, date string) ([]QuotaBreakdown, error) {
	rows, err := tx.QueryContext(ctx, qBreakdown, date)
	if err != nil {
		return nil, fmt.Errorf("stats: quota breakdown: %w", err)
	}
	defer rows.Close()
	out := make([]QuotaBreakdown, 0)
	for rows.Next() {
		var q QuotaBreakdown
		if err := rows.Scan(&q.Date, &q.Operation, &q.Units, &q.CallCount); err != nil {
			return nil, fmt.Errorf("stats: scan quota breakdown: %w", err)
		}
		out = append(out, q)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("stats: iterate quota breakdown: %w", err)
	}
	return out, nil
}

type dayGroup struct {
	runID      sql.NullInt64
	op         string
	outcome    string
	status     sql.NullInt64
	bucket     int64
	units      int
	calls      int
	firstTS    sql.NullString
	lastTS     sql.NullString
	firstEpoch sql.NullInt64
	lastEpoch  sql.NullInt64
	rows       int
}

func readQuotaDay(ctx context.Context, tx *sql.Tx, d quota.Day, limit int) (QuotaDay, error) {
	start, end := d.Start.Unix(), d.End.Unix()
	day := QuotaDay{
		Date: d.Date, StartsAt: rfc3339(d.Start), EndsAt: rfc3339(d.End), ResetZone: d.Zone,
		Limit: limit, LimitBasis: "current",
	}
	rows, err := tx.QueryContext(ctx, qDay, start, end, start, d.Date)
	if err != nil {
		return day, fmt.Errorf("stats: quota day rows: %w", err)
	}
	var groups []dayGroup
	for rows.Next() {
		var g dayGroup
		var outcome sql.NullString
		if err := rows.Scan(&g.runID, &g.op, &outcome, &g.status, &g.bucket, &g.units, &g.calls,
			&g.firstTS, &g.lastTS, &g.firstEpoch, &g.lastEpoch, &g.rows); err != nil {
			rows.Close()
			return day, fmt.Errorf("stats: scan quota day row: %w", err)
		}
		g.outcome = outcomeNotRecorded
		if outcome.Valid {
			g.outcome = outcome.String
		}
		groups = append(groups, g)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return day, fmt.Errorf("stats: iterate quota day rows: %w", err)
	}

	hourCount := int((end - start + 3599) / 3600)
	type hourAcc struct {
		act map[string]*ActivityTotal
		ops map[string]*HourOperation
	}
	hours := make([]hourAcc, hourCount)
	activities := map[string]*ActivityTotal{}
	ops := map[string]*OperationTotal{}
	hauls := map[int64]*QuotaSpender{}
	outcomes := map[string]*OutcomeGroup{}
	type ooKey struct {
		outcome, op string
		status      int64
		hasStatus   bool
	}
	outcomeOps := map[ooKey]*OutcomeOperation{}
	hasQuota := false

	for _, g := range groups {
		act := activityOf(g.op)
		day.Units += g.units
		day.Calls += g.calls
		day.rows += g.rows
		if g.bucket < 0 {
			day.UnplacedUnits += g.units
		}
		a := activities[act]
		if a == nil {
			a = &ActivityTotal{Activity: act}
			activities[act] = a
		}
		a.Units += g.units
		a.Calls += g.calls

		o := ops[g.op]
		if o == nil {
			o = &OperationTotal{OperationType: g.op, Activity: act, UnitCost: quota.Operation(g.op).UnitCost()}
			ops[g.op] = o
		}
		o.Units += g.units
		o.Calls += g.calls
		o.FirstAt, o.LastAt = widen(o.FirstAt, o.LastAt, g.firstTS, g.lastTS)

		og := outcomes[g.outcome]
		if og == nil {
			og = &OutcomeGroup{Outcome: g.outcome}
			outcomes[g.outcome] = og
		}
		og.Units += g.units
		og.Calls += g.calls
		og.FirstAt, og.LastAt = widen(og.FirstAt, og.LastAt, g.firstTS, g.lastTS)
		k := ooKey{g.outcome, g.op, g.status.Int64, g.status.Valid}
		oo := outcomeOps[k]
		if oo == nil {
			oo = &OutcomeOperation{OperationType: g.op}
			if g.status.Valid {
				oo.HTTPStatus = ptr(g.status.Int64)
			}
			outcomeOps[k] = oo
		}
		oo.Units += g.units
		oo.Calls += g.calls
		if g.outcome == "quota" {
			hasQuota = true
		}

		if g.bucket >= 0 && int(g.bucket) < hourCount {
			h := &hours[g.bucket]
			if h.act == nil {
				h.act, h.ops = map[string]*ActivityTotal{}, map[string]*HourOperation{}
			}
			ha := h.act[act]
			if ha == nil {
				ha = &ActivityTotal{Activity: act}
				h.act[act] = ha
			}
			ha.Units += g.units
			ha.Calls += g.calls
			ho := h.ops[g.op]
			if ho == nil {
				ho = &HourOperation{OperationType: g.op}
				h.ops[g.op] = ho
			}
			ho.Units += g.units
			ho.Calls += g.calls
		}

		if g.runID.Valid {
			sp := hauls[g.runID.Int64]
			if sp == nil {
				sp = &QuotaSpender{Kind: "haul", HaulFields: &HaulFields{RunID: g.runID.Int64}}
				hauls[g.runID.Int64] = sp
			}
			sp.add(act, g.outcome, g.units, g.calls, g.firstTS, g.lastTS, g.firstEpoch, g.lastEpoch)
		}
	}

	for _, name := range activityOrder {
		if a := activities[name]; a != nil {
			day.Activities = append(day.Activities, *a)
		} else if name != activityKeeper {
			day.Activities = append(day.Activities, ActivityTotal{Activity: name})
		}
	}
	for _, o := range ops {
		day.Operations = append(day.Operations, *o)
	}
	sort.Slice(day.Operations, func(i, j int) bool {
		a, b := day.Operations[i], day.Operations[j]
		if a.Units != b.Units {
			return a.Units > b.Units
		}
		return a.OperationType < b.OperationType
	})
	for _, name := range outcomeOrder {
		og := outcomes[name]
		if og == nil {
			continue
		}
		og.Operations = []OutcomeOperation{}
		for k, oo := range outcomeOps {
			if k.outcome == name {
				og.Operations = append(og.Operations, *oo)
			}
		}
		sort.Slice(og.Operations, func(i, j int) bool {
			a, b := og.Operations[i], og.Operations[j]
			if a.Units != b.Units {
				return a.Units > b.Units
			}
			if a.OperationType != b.OperationType {
				return a.OperationType < b.OperationType
			}
			if (a.HTTPStatus == nil) != (b.HTTPStatus == nil) {
				return a.HTTPStatus == nil
			}
			return a.HTTPStatus != nil && *a.HTTPStatus < *b.HTTPStatus
		})
		day.Outcomes = append(day.Outcomes, *og)
	}
	if day.Outcomes == nil {
		day.Outcomes = []OutcomeGroup{}
	}
	if day.Operations == nil {
		day.Operations = []OperationTotal{}
	}

	day.Hours = make([]HourBucket, hourCount)
	for k := range hours {
		hb := HourBucket{StartsAt: rfc3339(d.Start.Add(time.Duration(k) * time.Hour)), Activities: []ActivityTotal{}, Operations: []HourOperation{}}
		for _, name := range activityOrder {
			if a := hours[k].act[name]; a != nil && a.Units > 0 {
				hb.Activities = append(hb.Activities, *a)
			}
		}
		for _, o := range hours[k].ops {
			if o.Units > 0 {
				hb.Operations = append(hb.Operations, *o)
			}
		}
		sort.Slice(hb.Operations, func(i, j int) bool {
			a, b := hb.Operations[i], hb.Operations[j]
			if a.Units != b.Units {
				return a.Units > b.Units
			}
			return a.OperationType < b.OperationType
		})
		day.Hours[k] = hb
	}

	spenders, err := readOutsideSessions(ctx, tx, d.Date)
	if err != nil {
		return day, err
	}
	if err := joinRuns(ctx, tx, hauls); err != nil {
		return day, err
	}
	for _, sp := range hauls {
		spenders = append(spenders, sp)
	}
	day.Spenders = make([]QuotaSpender, 0, len(spenders))
	for _, sp := range spenders {
		sp.finish()
		day.Spenders = append(day.Spenders, *sp)
	}
	sort.SliceStable(day.Spenders, func(i, j int) bool {
		a, b := day.Spenders[i], day.Spenders[j]
		if (a.FirstAt == nil) != (b.FirstAt == nil) {
			return a.FirstAt != nil
		}
		if a.FirstAt != nil && a.firstEpoch != b.firstEpoch {
			return a.firstEpoch < b.firstEpoch
		}
		return spenderRunID(a) < spenderRunID(b)
	})

	if hasQuota {
		var runID sql.NullInt64
		var ts string
		err := tx.QueryRowContext(ctx, qRefusal, d.Date).Scan(&runID, &ts)
		switch {
		case errors.Is(err, sql.ErrNoRows):
		case err != nil:
			return day, fmt.Errorf("stats: first quota refusal: %w", err)
		default:
			r := &QuotaRefusal{At: tsRFC3339(ts)}
			if runID.Valid {
				r.RunID = ptr(runID.Int64)
			}
			day.FirstQuotaRefusal = r
		}
	}
	return day, nil
}

func spenderRunID(s QuotaSpender) int64 {
	if s.HaulFields == nil {
		return -1
	}
	return s.RunID
}

func (sp *QuotaSpender) add(act, outcome string, units, calls int, firstTS, lastTS sql.NullString, firstEpoch, lastEpoch sql.NullInt64) {
	sp.Units += units
	sp.Calls += calls
	if outcomeFailed(outcome) {
		sp.Failed.Units += units
		sp.Failed.Calls += calls
	} else if outcome == outcomeNotRecorded {
		sp.NotRecorded.Units += units
		sp.NotRecorded.Calls += calls
	}
	if sp.byActivity == nil {
		sp.byActivity = map[string]int{}
	}
	sp.byActivity[act] += units
	if firstTS.Valid && (sp.FirstAt == nil || firstEpoch.Int64 < sp.firstEpoch) {
		sp.FirstAt, sp.firstEpoch = ptr(tsRFC3339(firstTS.String)), firstEpoch.Int64
	}
	if lastTS.Valid && (sp.LastAt == nil || lastEpoch.Int64 > sp.lastEpoch) {
		sp.LastAt, sp.lastEpoch = ptr(tsRFC3339(lastTS.String)), lastEpoch.Int64
	}
}

func (sp *QuotaSpender) finish() {
	sp.Activities = []ActivityUnits{}
	for _, name := range activityOrder {
		if u := sp.byActivity[name]; u > 0 {
			sp.Activities = append(sp.Activities, ActivityUnits{Activity: name, Units: u})
		}
	}
}

// readOutsideSessions groups the day's rows outside any haul into sessions:
// same activity, at most outsideHaulGap seconds after the session's latest
// row (ARS-026 §4.4). Unplaced rows form one session per activity.
func readOutsideSessions(ctx context.Context, tx *sql.Tx, date string) ([]*QuotaSpender, error) {
	rows, err := tx.QueryContext(ctx, qOutside, date)
	if err != nil {
		return nil, fmt.Errorf("stats: outside-haul rows: %w", err)
	}
	defer rows.Close()
	var sessions []*QuotaSpender
	var current *QuotaSpender
	unplaced := map[string]*QuotaSpender{}
	for rows.Next() {
		var id int64
		var op string
		var outcome, ts sql.NullString
		var e sql.NullInt64
		var units, calls int
		if err := rows.Scan(&id, &op, &outcome, &ts, &e, &units, &calls); err != nil {
			return nil, fmt.Errorf("stats: scan outside-haul row: %w", err)
		}
		oc := outcomeNotRecorded
		if outcome.Valid {
			oc = outcome.String
		}
		act := activityOf(op)
		if !ts.Valid {
			sp := unplaced[act]
			if sp == nil {
				sp = &QuotaSpender{Kind: "outside_haul", Activity: act}
				unplaced[act] = sp
			}
			sp.add(act, oc, units, calls, ts, ts, e, e)
			continue
		}
		if current == nil || current.Activity != act || e.Int64-current.lastEpoch > outsideHaulGap {
			current = &QuotaSpender{Kind: "outside_haul", Activity: act}
			sessions = append(sessions, current)
		}
		current.add(act, oc, units, calls, ts, ts, e, e)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("stats: iterate outside-haul rows: %w", err)
	}
	for _, name := range activityOrder {
		if sp := unplaced[name]; sp != nil {
			sessions = append(sessions, sp)
		}
	}
	return sessions, nil
}

func joinRuns(ctx context.Context, tx *sql.Tx, hauls map[int64]*QuotaSpender) error {
	if len(hauls) == 0 {
		return nil
	}
	ids := make([]any, 0, len(hauls))
	for id := range hauls {
		ids = append(ids, id)
	}
	q := `SELECT id, run_type, initiated_by, status FROM run WHERE id IN (?` + strings.Repeat(",?", len(ids)-1) + `)`
	rows, err := tx.QueryContext(ctx, q, ids...)
	if err != nil {
		return fmt.Errorf("stats: quota day runs: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var runType, status string
		var initiatedBy sql.NullString
		if err := rows.Scan(&id, &runType, &initiatedBy, &status); err != nil {
			return fmt.Errorf("stats: scan quota day run: %w", err)
		}
		h := hauls[id].HaulFields
		h.RunType, h.RunStatus = ptr(runType), ptr(status)
		if initiatedBy.Valid {
			h.InitiatedBy = ptr(initiatedBy.String)
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("stats: iterate quota day runs: %w", err)
	}
	return nil
}

func readQuotaDays(ctx context.Context, tx *sql.Tx, sched quota.DaySchedule, first, today string) ([]QuotaDaySummary, error) {
	rows, err := tx.QueryContext(ctx, qDays, first, today)
	if err != nil {
		return nil, fmt.Errorf("stats: quota days: %w", err)
	}
	defer rows.Close()
	found := map[string]QuotaDaySummary{}
	for rows.Next() {
		var d QuotaDaySummary
		var firstRefusal sql.NullString
		if err := rows.Scan(&d.Date, &d.Units, &d.Calls, &d.QuotaRefusals, &firstRefusal); err != nil {
			return nil, fmt.Errorf("stats: scan quota day: %w", err)
		}
		if firstRefusal.Valid {
			d.FirstQuotaRefusalAt = ptr(tsRFC3339(firstRefusal.String))
		}
		found[d.Date] = d
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("stats: iterate quota days: %w", err)
	}
	t0, _ := time.Parse("2006-01-02", first) // validated by quotaDayRange
	out := make([]QuotaDaySummary, 0, quotaDays)
	for i := range quotaDays {
		label := t0.AddDate(0, 0, i).Format("2006-01-02")
		d, err := sched.On(label)
		if err != nil {
			return nil, fmt.Errorf("stats: quota day %s: %w", label, err)
		}
		sum := found[label]
		sum.Date, sum.StartsAt = label, rfc3339(d.Start)
		out = append(out, sum)
	}
	return out, nil
}

// readEstimate examines the newest ended production hauls and counts the
// first 7 that say what a haul needs (ARS-026 §4.8). Nil means fewer than 3.
func readEstimate(ctx context.Context, tx *sql.Tx) (*HaulEstimate, error) {
	rows, err := tx.QueryContext(ctx, qCandidates, estimateCandidates)
	if err != nil {
		return nil, fmt.Errorf("stats: estimate candidates: %w", err)
	}
	type candidate struct {
		id            int64
		status        string
		reason, outcm sql.NullString
	}
	var cands []candidate
	for rows.Next() {
		var c candidate
		if err := rows.Scan(&c.id, &c.status, &c.reason, &c.outcm); err != nil {
			rows.Close()
			return nil, fmt.Errorf("stats: scan estimate candidate: %w", err)
		}
		cands = append(cands, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("stats: iterate estimate candidates: %w", err)
	}

	var costs []int
	leftOut := 0
	for _, c := range cands {
		if len(costs) == estimateCounted {
			break
		}
		counted, cost, err := countedCost(ctx, tx, c.id, c.status, c.reason, c.outcm)
		if err != nil {
			return nil, err
		}
		if !counted {
			leftOut++
			continue
		}
		costs = append(costs, cost)
	}
	if len(costs) < estimateMinimum {
		return nil, nil
	}
	sort.Ints(costs)
	n := len(costs)
	median := costs[n/2]
	if n%2 == 0 {
		median = (costs[n/2-1] + costs[n/2] + 1) / 2
	}
	return &HaulEstimate{Median: median, Min: costs[0], Max: costs[n-1], Hauls: n, LeftOut: leftOut}, nil
}

// countedCost applies the §4.8 exclusions in order of cost: stored run facts
// first, then the per-run index probes.
func countedCost(ctx context.Context, tx *sql.Tx, runID int64, status string, reason, scanOutcome sql.NullString) (bool, int, error) {
	if status == "stopped" {
		return false, 0, nil
	}
	if status == "failed" && endedFromOutside(reason.String) {
		return false, 0, nil
	}
	if scanOutcome.Valid && scanOutcome.String == "cut_short" {
		return false, 0, nil
	}
	for _, q := range []string{qRunQuotaRefused, qRunDeferredForQuota} {
		var exists bool
		if err := tx.QueryRowContext(ctx, q, runID).Scan(&exists); err != nil {
			return false, 0, fmt.Errorf("stats: estimate probe for run %d: %w", runID, err)
		}
		if exists {
			return false, 0, nil
		}
	}
	var cost int
	if err := tx.QueryRowContext(ctx, qRunCost, runID).Scan(&cost); err != nil {
		return false, 0, fmt.Errorf("stats: estimate cost for run %d: %w", runID, err)
	}
	return cost > 0, cost, nil
}

// endedFromOutside reports a discarded run or a legacy run the user ended,
// decoded as Run history decodes interrupt_reason (diag.AdmitStored).
func endedFromOutside(reason string) bool {
	stored, ok := diag.AdmitStored(reason)
	if !ok {
		return false
	}
	for _, part := range strings.Fields(stored) {
		if part == "operation=discard_run" || part == "operation=end_legacy_run" {
			return true
		}
	}
	return false
}

// forecastFor applies the fit-state rules of ARS-026 §4.7 in order.
func forecastFor(st scheduler.Status, remaining, limit int, reset time.Time, resetAt *string, est *HaulEstimate) *QuotaForecast {
	f := &QuotaForecast{ScheduleState: st.State, Remaining: remaining, ResetAt: resetAt, Estimate: est}
	if st.State != scheduler.StateOn || st.NextRunAt == nil {
		f.ScheduleState = st.State
		f.State = "scheduling_off"
		return f
	}
	f.NextHaulAt = st.NextRunAt
	if next, err := time.Parse(time.RFC3339, *st.NextRunAt); err == nil && !reset.IsZero() && !next.Before(reset) {
		f.NextHaulAfterReset = true
	}
	compare := func(left int, basis string) {
		switch {
		case limit <= 0 || left >= est.Max:
			f.State = "fits"
		case left >= est.Min:
			f.State = "tight"
		default:
			f.State = "not_enough"
		}
		f.ComparedWith = ptr(basis)
	}
	switch {
	case f.NextHaulAfterReset:
		if est == nil || limit <= 0 || limit >= est.Max {
			f.State = "after_reset"
			if est != nil {
				f.ComparedWith = ptr("limit")
			}
			return f
		}
		compare(limit, "limit")
	case est == nil:
		f.State = "no_estimate"
	default:
		compare(remaining, "remaining")
	}
	return f
}

// widen extends a first/last pair with a group's placed times.
func widen(first, last *string, firstTS, lastTS sql.NullString) (*string, *string) {
	if firstTS.Valid {
		v := tsRFC3339(firstTS.String)
		if first == nil || v < *first {
			first = &v
		}
	}
	if lastTS.Valid {
		v := tsRFC3339(lastTS.String)
		if last == nil || v > *last {
			last = &v
		}
	}
	return first, last
}

// tsRFC3339 turns a placed "YYYY-MM-DD HH:MM:SS" UTC second into RFC 3339.
func tsRFC3339(ts string) string {
	return strings.Replace(ts, " ", "T", 1) + "Z"
}

func rfc3339(t time.Time) string { return t.UTC().Format(time.RFC3339) }

func ptr[T any](v T) *T { return &v }
