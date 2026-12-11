// Package quota implements YuHaul's QuotaLedger: per-operation/day cost tracking,
// pre-flight budget checks, and remaining-capacity reporting.
//
// The quota day follows YouTube's documented reset: midnight America/Los_Angeles.
// A stored reset schedule overrides that default, and an explicit next-reset
// time reported by the API takes precedence while it is in the future.
package quota

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	_ "time/tzdata" // LoadLocation must not depend on the image's zoneinfo.
)

// defaultResetSchedule is the provider's documented reset, used when no
// schedule is stored. YouTube Data API quotas reset at midnight Pacific Time.
var defaultResetSchedule = ResetSchedule{Timezone: "America/Los_Angeles", TimeOfDay: "00:00"}

type runScopeKey struct{}

// DispatchStop is the effective run-scoped stop on run-owned provider
// requests (run-initiation ARS-017 section 6.1.3). The values are in rank
// order; a higher value includes the restrictions of a lower one.
type DispatchStop int

const (
	// StopNone: no stop. Ordinary admission still applies.
	StopNone DispatchStop = iota
	// StopAuthorization: no provider request; local claiming and settlement continue.
	StopAuthorization
	// StopQuota: derived from the run's quota ledger rows in the current bucket.
	// It is never stored.
	StopQuota
	// StopAccountingOrIntegrity: no provider request and no further claims.
	StopAccountingOrIntegrity
)

func (s DispatchStop) String() string {
	switch s {
	case StopNone:
		return "none"
	case StopAuthorization:
		return "authorization"
	case StopQuota:
		return "quota"
	case StopAccountingOrIntegrity:
		return "accounting_or_integrity"
	default:
		return "unknown"
	}
}

// runScope is the value WithRun stores. The latch is the in-memory,
// raise-only stop of this execution. Only the two stored levels can be latched.
type runScope struct {
	id    int64
	latch atomic.Int32
}

// WithRun scopes ctx to run runID so the ledger can apply the run's quota stop
// and attribute holds to the run. A runID <= 0 returns ctx unchanged. If ctx is
// already scoped to the same run, the existing scope (and its latch) is kept.
func WithRun(ctx context.Context, runID int64) context.Context {
	if runID <= 0 {
		return ctx
	}
	if sc, ok := ctx.Value(runScopeKey{}).(*runScope); ok && sc.id == runID {
		return ctx
	}
	return context.WithValue(ctx, runScopeKey{}, &runScope{id: runID})
}

// RunFromContext returns the run scope set by WithRun.
func RunFromContext(ctx context.Context) (int64, bool) {
	sc, ok := ctx.Value(runScopeKey{}).(*runScope)
	if !ok || sc.id <= 0 {
		return 0, false
	}
	return sc.id, true
}

// LatchRunStop raises the in-memory stop of ctx's run scope. It never lowers
// it. Only StopAuthorization and StopAccountingOrIntegrity can be latched:
// the quota level is derived from the ledger and a latched copy would be a
// second fact. An unscoped ctx is a no-op.
func LatchRunStop(ctx context.Context, s DispatchStop) {
	if s != StopAuthorization && s != StopAccountingOrIntegrity {
		return
	}
	if sc, ok := ctx.Value(runScopeKey{}).(*runScope); ok {
		sc.raise(s)
	}
}

// raise lifts the latch to s and never lowers it.
func (sc *runScope) raise(s DispatchStop) {
	for {
		cur := sc.latch.Load()
		if cur >= int32(s) || sc.latch.CompareAndSwap(cur, int32(s)) {
			return
		}
	}
}

// RunDispatchStop returns the effective stop of the run in ctx's run scope:
// the highest of the stored run.dispatch_stop, the in-memory latch and the
// quota level derived from the run's quota ledger rows in the current bucket.
// Without a run scope it returns StopNone. A read error is returned; the caller
// treats it as StopAccountingOrIntegrity. A latched stop is still reported
// with the error, so a failed read never lowers it.
func (l *Ledger) RunDispatchStop(ctx context.Context) (DispatchStop, error) {
	sc, ok := ctx.Value(runScopeKey{}).(*runScope)
	if !ok || sc.id <= 0 {
		return StopNone, nil
	}
	stop := DispatchStop(sc.latch.Load())
	if stop == StopAccountingOrIntegrity {
		return stop, nil
	}

	var stored sql.NullString
	err := l.db.QueryRowContext(ctx, `SELECT dispatch_stop FROM run WHERE id = ?`, sc.id).Scan(&stored)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		// A run row that does not exist has no stored stop. The derived
		// quota level below is independent of it.
	case err != nil:
		return stop, fmt.Errorf("quota: read dispatch stop of run %d: %w", sc.id, err)
	case stored.Valid:
		switch stored.String {
		case "authorization":
			stop = max(stop, StopAuthorization)
		case "accounting_or_integrity":
			return StopAccountingOrIntegrity, nil
		default:
			return StopAccountingOrIntegrity, fmt.Errorf("quota: run %d has unknown dispatch_stop %q", sc.id, stored.String)
		}
	}

	bucket, err := l.bucketCalculator(ctx)
	if err != nil {
		return stop, err
	}
	stopped, err := l.runStopped(ctx, sc.id, bucket(l.now().UTC()))
	if err != nil {
		return stop, err
	}
	if stopped {
		stop = max(stop, StopQuota)
	}
	return stop, nil
}

const (
	causeLocalBudget     = "local_budget"
	causeRunDispatchStop = "run_dispatch_stop"
)

// quotaRefusedUnits is what a provider quota refusal is charged: YouTube's
// documented minimum cost for any request, not the operation's write cost.
const quotaRefusedUnits = 1

func attemptUnits(op Operation, category OutcomeCategory) int {
	if category == OutcomeQuota {
		return quotaRefusedUnits
	}
	return op.UnitCost()
}

// runStopped reports whether run runID has a provider quota refusal recorded in
// quota bucket date. It is read from the ledger so it survives a restart.
func (l *Ledger) runStopped(ctx context.Context, runID int64, date string) (bool, error) {
	var found int
	err := l.db.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM quota_ledger WHERE run_id = ? AND date = ? AND outcome_category = 'quota')`,
		runID, date,
	).Scan(&found)
	if err != nil {
		return false, fmt.Errorf("quota: read run stop for run %d: %w", runID, err)
	}
	return found == 1, nil
}

// DefaultDailyLimit is the default YouTube Data API v3 daily unit budget.
const DefaultDailyLimit = 10_000

// Operation names the categories of external API calls whose costs are tracked.
type Operation string

// OutcomeCategory is the bounded provider response category for an admitted call.
type OutcomeCategory string

const (
	OutcomeSuccess   OutcomeCategory = "success"
	OutcomeQuota     OutcomeCategory = "quota"
	OutcomeTransient OutcomeCategory = "transient"
	OutcomeAuth      OutcomeCategory = "auth"
	OutcomePermanent OutcomeCategory = "permanent"
)

// Known YouTube Data API v3 operations and their unit costs per architecture.
const (
	OpSubscriptionsList   Operation = "subscriptions_list"
	OpChannelsList        Operation = "channels_list"
	OpPlaylistItemsList   Operation = "playlist_items_list"
	OpVideosList          Operation = "videos_list"
	OpPlaylistItemsInsert Operation = "playlist_items_insert"
	OpPlaylistsList       Operation = "playlists_list"
	OpSearchList          Operation = "search_list"
)

// unitCosts maps each operation to its documented unit cost.
var unitCosts = map[Operation]int{
	OpSubscriptionsList:   1,
	OpChannelsList:        1,
	OpPlaylistItemsList:   1,
	OpVideosList:          1,
	OpPlaylistItemsInsert: 50,
	OpPlaylistsList:       1,
	OpSearchList:          100,
}

// UnitCost returns the documented unit cost for op. Unknown operations are
// priced at 1 unit so they are still accounted for rather than silently lost.
func (op Operation) UnitCost() int {
	if c, ok := unitCosts[op]; ok {
		return c
	}
	return 1
}

// Priority orders processing phases when quota is scarce. Lower numeric values
// are processed first; action execution and metadata refresh are deferred first.
type Priority int

const (
	PriorityDiscovery       Priority = 1
	PriorityMetadataFetch   Priority = 2
	PriorityRouting         Priority = 3
	PriorityActionExecution Priority = 4
	PriorityMetadataRefresh Priority = 5
)

// BudgetSnapshot is the remaining quota state for the current bucket.
type BudgetSnapshot struct {
	Date       string    // ISO date (YYYY-MM-DD) of the current quota bucket.
	DailyLimit int       // Configured daily limit in units.
	Consumed   int       // Units already consumed in this bucket.
	Remaining  int       // Units still available in this bucket (>= 0).
	NextReset  time.Time // Estimated next reset time, if known.
	ResetKnown bool      // True when NextReset is based on a configured schedule or API value.
}

// MarshalJSON writes the budget in the web's wire shape, shared by
// GET /api/overview (its quota object) and GET /api/analytics/quota (its
// budget object): daily_limit, consumed_today, remaining, and reset_at in
// RFC 3339 UTC. reset_at is omitted when the next reset is unknown or zero.
func (b BudgetSnapshot) MarshalJSON() ([]byte, error) {
	wire := struct {
		DailyLimit    int    `json:"daily_limit"`
		ConsumedToday int    `json:"consumed_today"`
		Remaining     int    `json:"remaining"`
		ResetAt       string `json:"reset_at,omitempty"`
	}{DailyLimit: b.DailyLimit, ConsumedToday: b.Consumed, Remaining: b.Remaining}
	if b.ResetKnown && !b.NextReset.IsZero() {
		wire.ResetAt = b.NextReset.UTC().Format(time.RFC3339)
	}
	return json.Marshal(wire)
}

// Ledger tracks API quota consumption in SQLite.
type Ledger struct {
	db           *sql.DB
	logger       *slog.Logger
	defaultLimit int
	mu           sync.Mutex
	holds        map[*Hold]struct{}
	now          func() time.Time
}

// Hold is an opaque capacity reservation. Its lifecycle is guarded by Ledger.
type Hold struct {
	ledger *Ledger
	op     Operation
	date   string
	at     time.Time
	runID  int64 // run scope at Acquire, 0 if none
	scope  *runScope
	state  uint8 // 0 provisional, 1 admitted, 2 finished, 3 accounting uncertain, 4 cancelled
}

// latchAccountingFault raises the run's in-memory stop for a hold whose
// attempt row could not be written. The request was admitted (and may have
// been sent) without a ledger row, so the run must make no further request in
// this execution (ARS-017 section 6.1.3, writer W3: latch first). It does not
// depend on which caller later sees the error.
func (h *Hold) latchAccountingFault() {
	if h.scope != nil {
		h.scope.raise(StopAccountingOrIntegrity)
	}
}

// AdmissionTime is the UTC timestamp to use in the authorization receipt.
func (h *Hold) AdmissionTime() time.Time { return h.at }

// Acquire reserves capacity for one operation. A nil hold with nil error is a
// quota refusal. Call under the authority fence after credential resolution.
func (l *Ledger) Acquire(ctx context.Context, op Operation) (*Hold, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	limit, err := l.DailyLimit(ctx)
	if err != nil {
		return nil, err
	}
	bucket, err := l.bucketCalculator(ctx)
	if err != nil {
		return nil, err
	}
	for {
		at := l.now().UTC()
		date := bucket(at)
		consumed, err := l.ConsumedOn(ctx, date)
		if err != nil {
			return nil, err
		}
		// Local reads may cross a reset boundary. Recheck after they finish.
		now := l.now().UTC()
		current := bucket(now)
		if current != date {
			continue
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		// The run's quota stop applies at any daily limit, including unlimited.
		runID, scoped := RunFromContext(ctx)
		if scoped {
			stopped, err := l.runStopped(ctx, runID, date)
			if err != nil {
				return nil, err
			}
			if stopped {
				l.logger.DebugContext(ctx, "quota admission refused",
					"run_id", runID, "operation", string(op), "cause", causeRunDispatchStop)
				return nil, nil
			}
		}
		held := 0
		for h := range l.holds {
			if h.date == date {
				held += h.op.UnitCost()
			}
		}
		if limit > 0 && (consumed+held > limit || op.UnitCost() > limit-consumed-held) {
			l.logger.DebugContext(ctx, "quota admission refused",
				"run_id", runID, "operation", string(op), "cause", causeLocalBudget)
			return nil, nil
		}
		sc, _ := ctx.Value(runScopeKey{}).(*runScope)
		h := &Hold{ledger: l, op: op, date: date, at: now, runID: runID, scope: sc}
		if l.holds == nil {
			l.holds = make(map[*Hold]struct{})
		}
		l.holds[h] = struct{}{}
		return h, nil
	}
}

// Admit commits a provisional hold to an attempt. It must be called under the
// authority fence immediately before sending; after this it cannot be cancelled.
func (h *Hold) Admit(ctx context.Context) error {
	return h.AdmitIf(ctx, nil)
}

// AdmitIf commits a provisional hold only if validate accepts the admission
// time, after all local schedule reads. validate runs under the ledger mutex
// and the caller's authority fence; it must not block, perform I/O, or call
// back into the ledger. An error leaves the hold provisional and cancellable.
// The caller must retain the authority fence through this call and release it
// before sending. A nil validator performs no additional authority check.
func (h *Hold) AdmitIf(ctx context.Context, validate func(time.Time) error) error {
	l := h.ledger
	l.mu.Lock()
	defer l.mu.Unlock()
	if h.state != 0 {
		return fmt.Errorf("quota: hold is not provisional")
	}
	bucket, err := l.bucketCalculator(ctx)
	if err != nil {
		return err
	}
	now := l.now().UTC()
	date := bucket(now)
	if err := ctx.Err(); err != nil {
		return err
	}
	if date != h.date {
		return fmt.Errorf("quota: bucket changed before admission")
	}
	if validate != nil {
		if err := validate(now); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	h.at = now
	h.state = 1
	return nil
}

// AdmissionScope runs transition while it holds a bounded local scope (the
// composition layer's SQLite writer). It must call transition at most once,
// only after the scope is held and its own checks pass, and must release the
// scope before returning. It must not call back into the ledger or auth.
type AdmissionScope func(ctx context.Context, transition func() error) error

// AdmitScoped is AdmitIf with a local scope held across the provisional to
// admitted transition (authorization ARS-021, "Authority at guard preparation
// and POST admission"). The caller holds the authority fence; this takes the
// ledger mutex; scope then takes the SQLite writer. The order is therefore
// auth, quota, writer, and the writer is released before AdmitScoped returns,
// so before transport.
//
// The bucket schedule is read before the scope, because no second connection
// may be used inside the writer. After any wait for the scope, the time, the
// bucket and ctx are sampled again, then validate runs (it must not block or
// perform I/O). An error leaves the hold provisional and cancellable. Once
// the hold is admitted, a failure to release the scope does not retract it.
func (h *Hold) AdmitScoped(ctx context.Context, scope AdmissionScope, validate func(time.Time) error) error {
	l := h.ledger
	l.mu.Lock()
	defer l.mu.Unlock()
	if h.state != 0 {
		return fmt.Errorf("quota: hold is not provisional")
	}
	if scope == nil {
		return fmt.Errorf("quota: scoped admission requires a scope")
	}
	bucket, err := l.bucketCalculator(ctx)
	if err != nil {
		return err
	}
	err = scope(ctx, func() error {
		now := l.now().UTC()
		if err := ctx.Err(); err != nil {
			return err
		}
		if bucket(now) != h.date {
			return fmt.Errorf("quota: bucket changed before admission")
		}
		if validate != nil {
			if err := validate(now); err != nil {
				return err
			}
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		h.at = now
		h.state = 1
		return nil
	})
	if h.state == 1 {
		return nil
	}
	if err == nil {
		return fmt.Errorf("quota: admission scope did not admit")
	}
	return err
}

// Cancel releases only a positively unadmitted hold.
func (h *Hold) Cancel() error {
	l := h.ledger
	l.mu.Lock()
	defer l.mu.Unlock()
	if h.state != 0 {
		return fmt.Errorf("quota: hold is not provisional")
	}
	h.state = 4
	delete(l.holds, h)
	return nil
}

// Finalize records exactly one admitted attempt. An insert error leaves the
// reservation debited and cannot be retried because commit may be unknown.
func (h *Hold) Finalize(ctx context.Context, runID sql.NullInt64, category OutcomeCategory, status sql.NullInt64) error {
	l := h.ledger
	l.mu.Lock()
	defer l.mu.Unlock()
	if h.state != 1 {
		return fmt.Errorf("quota: hold is not an unfinalized admission")
	}
	switch category {
	case OutcomeSuccess, OutcomeQuota, OutcomeTransient, OutcomeAuth, OutcomePermanent:
	default:
		return fmt.Errorf("quota: invalid outcome category")
	}
	// An explicit run wins. Callers that pass none get the run the hold was
	// acquired under, so a bound read's quota refusal still stops its run.
	if !runID.Valid && h.runID > 0 {
		runID = sql.NullInt64{Int64: h.runID, Valid: true}
	}
	_, err := l.db.ExecContext(ctx, `INSERT INTO quota_ledger (date, operation_type, units_consumed, call_count, run_id, recorded_at, outcome_category, http_status) VALUES (?, ?, ?, 1, ?, ?, ?, ?)`, h.date, string(h.op), attemptUnits(h.op, category), runID, h.at, string(category), status)
	if err != nil {
		h.state = 3
		h.latchAccountingFault()
		return fmt.Errorf("quota: record attempt: %w", err)
	}
	l.logQuotaStop(ctx, runID, h.op, status, h.date, category)
	h.state = 2
	delete(l.holds, h)
	return nil
}

// Option configures a Ledger.
type Option func(*Ledger)

// WithLogger sets the structured logger used by the ledger. If nil, the
// default logger is used.
func WithLogger(logger *slog.Logger) Option {
	return func(l *Ledger) {
		if logger != nil {
			l.logger = logger
		}
	}
}

// WithDefaultLimit sets the daily limit used when no setting has been stored.
func WithDefaultLimit(limit int) Option {
	return func(l *Ledger) {
		l.defaultLimit = limit
	}
}

// New returns a Ledger backed by db. The quota tables are owned by the central
// migration system and must already exist.
func New(db *sql.DB, opts ...Option) *Ledger {
	l := &Ledger{
		db:           db,
		logger:       slog.Default(),
		defaultLimit: DefaultDailyLimit,
		now:          time.Now,
	}
	for _, opt := range opts {
		opt(l)
	}
	return l
}

// Record records a single API call in the ledger.
func (l *Ledger) Record(ctx context.Context, runID sql.NullInt64, op Operation) error {
	return l.RecordCalls(ctx, runID, op, 1)
}

// RecordCalls records multiple API calls of the same type in one ledger row.
func (l *Ledger) RecordCalls(ctx context.Context, runID sql.NullInt64, op Operation, callCount int) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if callCount <= 0 {
		return nil
	}
	units := op.UnitCost() * callCount
	date, err := l.bucketDate(ctx, time.Now())
	if err != nil {
		return fmt.Errorf("quota: determine bucket date: %w", err)
	}

	_, err = l.db.ExecContext(ctx,
		`INSERT INTO quota_ledger (date, operation_type, units_consumed, call_count, run_id, recorded_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		date, string(op), units, callCount, runID, time.Now().UTC(),
	)
	if err != nil {
		LatchRunStop(ctx, StopAccountingOrIntegrity)
		return fmt.Errorf("quota: record %s x%d: %w", op, callCount, err)
	}

	l.logger.DebugContext(ctx, "quota recorded",
		"operation", string(op),
		"units", units,
		"call_count", callCount,
		"date", date,
	)
	return nil
}

// RecordAttempt records one admitted API call using its admission time for the
// quota bucket and recorded timestamp. A missing HTTP response has null status.
func (l *Ledger) RecordAttempt(ctx context.Context, runID sql.NullInt64, op Operation, admittedAt time.Time, category OutcomeCategory, httpStatus sql.NullInt64) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if admittedAt.IsZero() {
		return fmt.Errorf("quota: admission time is required")
	}
	switch category {
	case OutcomeSuccess, OutcomeQuota, OutcomeTransient, OutcomeAuth, OutcomePermanent:
	default:
		return fmt.Errorf("quota: invalid outcome category")
	}
	date, err := l.bucketDate(ctx, admittedAt)
	if err != nil {
		return fmt.Errorf("quota: determine bucket date: %w", err)
	}
	_, err = l.db.ExecContext(ctx,
		`INSERT INTO quota_ledger (date, operation_type, units_consumed, call_count, run_id, recorded_at, outcome_category, http_status)
		 VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
		date, string(op), attemptUnits(op, category), runID, admittedAt.UTC(), string(category), httpStatus,
	)
	if err != nil {
		LatchRunStop(ctx, StopAccountingOrIntegrity)
		return fmt.Errorf("quota: record attempt: %w", err)
	}
	l.logQuotaStop(ctx, runID, op, httpStatus, date, category)
	return nil
}

// logQuotaStop announces that a committed quota row closed dispatch for its run.
func (l *Ledger) logQuotaStop(ctx context.Context, runID sql.NullInt64, op Operation, status sql.NullInt64, date string, category OutcomeCategory) {
	if category != OutcomeQuota || !runID.Valid {
		return
	}
	l.logger.WarnContext(ctx, "youtube quota refused; run dispatch stopped",
		"run_id", runID.Int64, "operation", string(op), "http_status", status.Int64, "bucket", date)
}

// ConsumedOn returns the total units consumed for the given bucket date.
func (l *Ledger) ConsumedOn(ctx context.Context, date string) (int, error) {
	var consumed sql.NullInt64
	err := l.db.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(units_consumed), 0) FROM quota_ledger WHERE date = ?`, date,
	).Scan(&consumed)
	if err != nil {
		return 0, fmt.Errorf("quota: sum consumption for %s: %w", date, err)
	}
	return int(consumed.Int64), nil
}

// ConsumedByRun returns the total units consumed on behalf of runID across all
// bucket dates. Runs that pre-date per-run attribution report 0.
func (l *Ledger) ConsumedByRun(ctx context.Context, runID int64) (int, error) {
	var consumed sql.NullInt64
	err := l.db.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(units_consumed), 0) FROM quota_ledger WHERE run_id = ?`, runID,
	).Scan(&consumed)
	if err != nil {
		return 0, fmt.Errorf("quota: sum consumption for run %d: %w", runID, err)
	}
	return int(consumed.Int64), nil
}

// ConsumedToday returns the total units consumed for the current bucket date.
func (l *Ledger) ConsumedToday(ctx context.Context) (int, error) {
	date, err := l.bucketDate(ctx, time.Now())
	if err != nil {
		return 0, err
	}
	return l.ConsumedOn(ctx, date)
}

// Budget returns the remaining quota state for the current bucket.
func (l *Ledger) Budget(ctx context.Context) (*BudgetSnapshot, error) {
	limit, err := l.DailyLimit(ctx)
	if err != nil {
		return nil, fmt.Errorf("quota: read daily limit: %w", err)
	}

	date, err := l.bucketDate(ctx, time.Now())
	if err != nil {
		return nil, fmt.Errorf("quota: determine bucket date: %w", err)
	}

	consumed, err := l.ConsumedOn(ctx, date)
	if err != nil {
		return nil, err
	}

	remaining := limit - consumed
	if remaining < 0 {
		remaining = 0
	}

	nextReset, known, err := l.nextReset(ctx, time.Now())
	if err != nil {
		return nil, fmt.Errorf("quota: compute next reset: %w", err)
	}

	return &BudgetSnapshot{
		Date:       date,
		DailyLimit: limit,
		Consumed:   consumed,
		Remaining:  remaining,
		NextReset:  nextReset,
		ResetKnown: known,
	}, nil
}

// CanAfford reports whether estimate additional units can be spent without
// exceeding the daily limit. It returns the remaining capacity for the current
// bucket. If the limit is unlimited (<= 0), the check always succeeds.
func (l *Ledger) CanAfford(ctx context.Context, estimate int) (bool, int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	budget, err := l.Budget(ctx)
	if err != nil {
		return false, 0, err
	}

	// The run's quota stop applies before any daily-limit logic, so it holds
	// for an unlimited local budget too.
	if runID, scoped := RunFromContext(ctx); scoped {
		stopped, err := l.runStopped(ctx, runID, budget.Date)
		if err != nil {
			return false, 0, err
		}
		if stopped {
			l.logger.WarnContext(ctx, "quota pre-flight check failed",
				"run_id", runID, "cause", causeRunDispatchStop,
				"estimate", estimate, "date", budget.Date)
			return false, 0, nil
		}
	}

	if budget.DailyLimit <= 0 {
		return true, budget.Remaining, nil
	}

	held := 0
	for h := range l.holds {
		if h.date == budget.Date {
			held += h.op.UnitCost()
		}
	}
	ok := budget.Consumed+held+estimate <= budget.DailyLimit
	remaining := budget.Remaining - held
	if remaining < 0 {
		remaining = 0
	}
	if !ok {
		remaining = budget.DailyLimit - budget.Consumed - held - estimate
		if remaining < 0 {
			remaining = 0
		}
	}

	if !ok {
		attrs := []any{"cause", causeLocalBudget}
		if runID, scoped := RunFromContext(ctx); scoped {
			attrs = append(attrs, "run_id", runID)
		}
		l.logger.WarnContext(ctx, "quota pre-flight check failed", append(attrs,
			"estimate", estimate,
			"consumed", budget.Consumed,
			"daily_limit", budget.DailyLimit,
			"date", budget.Date)...,
		)
	}
	return ok, remaining, nil
}

// DailyLimit returns the configured daily limit, falling back to the default.
func (l *Ledger) DailyLimit(ctx context.Context) (int, error) {
	v, ok, err := l.getSetting(ctx, "daily_limit")
	if err != nil {
		return 0, err
	}
	if !ok {
		return l.defaultLimit, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return 0, fmt.Errorf("quota: invalid daily_limit setting %q: %w", v, err)
	}
	return n, nil
}

// SetDailyLimit stores the daily limit.
func (l *Ledger) SetDailyLimit(ctx context.Context, limit int) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.setSetting(ctx, "daily_limit", strconv.Itoa(limit))
}

// ResetSchedule describes when the provider's daily quota bucket resets.
type ResetSchedule struct {
	Timezone  string // IANA timezone name, e.g. "America/Los_Angeles".
	TimeOfDay string // Time of day in "HH:MM" or "HH:MM:SS".
}

// ResetSchedule returns the stored reset schedule, if any.
func (l *Ledger) ResetSchedule(ctx context.Context) (*ResetSchedule, bool, error) {
	tz, okTZ, err := l.getSetting(ctx, "reset_timezone")
	if err != nil {
		return nil, false, err
	}
	tod, okTOD, err := l.getSetting(ctx, "reset_time")
	if err != nil {
		return nil, false, err
	}
	if !okTZ || !okTOD {
		return nil, false, nil
	}
	return &ResetSchedule{Timezone: tz, TimeOfDay: tod}, true, nil
}

// SetResetSchedule stores the daily reset schedule and clears any stale
// API-reported next-reset value.
func (l *Ledger) SetResetSchedule(ctx context.Context, tz, timeOfDay string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if _, err := time.LoadLocation(tz); err != nil {
		return fmt.Errorf("quota: invalid timezone %q: %w", tz, err)
	}
	if _, err := parseTimeOfDay(timeOfDay); err != nil {
		return fmt.Errorf("quota: invalid time_of_day %q: %w", timeOfDay, err)
	}

	tx, err := l.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("quota: begin schedule transaction: %w", err)
	}
	defer tx.Rollback()

	if err := l.setSettingTx(ctx, tx, "reset_timezone", tz); err != nil {
		return err
	}
	if err := l.setSettingTx(ctx, tx, "reset_time", timeOfDay); err != nil {
		return err
	}
	// Clear a previously-recorded absolute reset time because the schedule changed.
	if _, err := tx.ExecContext(ctx, `DELETE FROM quota_settings WHERE key = 'reset_next_at'`); err != nil {
		return fmt.Errorf("quota: clear reset_next_at: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("quota: commit schedule transaction: %w", err)
	}
	return nil
}

// RecordAPIReset records an explicit next-reset time reported by the provider.
// This takes precedence over the configured schedule until the time passes.
func (l *Ledger) RecordAPIReset(ctx context.Context, resetTime time.Time) error {
	return l.setSetting(ctx, "reset_next_at", resetTime.UTC().Format(time.RFC3339))
}

// settings helpers.

func (l *Ledger) getSetting(ctx context.Context, key string) (string, bool, error) {
	var value string
	err := l.db.QueryRowContext(ctx,
		`SELECT value FROM quota_settings WHERE key = ?`, key,
	).Scan(&value)
	if err != nil {
		if err == sql.ErrNoRows {
			return "", false, nil
		}
		return "", false, fmt.Errorf("quota: read setting %q: %w", key, err)
	}
	return value, true, nil
}

func (l *Ledger) setSetting(ctx context.Context, key, value string) error {
	_, err := l.db.ExecContext(ctx,
		`INSERT INTO quota_settings (key, value) VALUES (?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, value,
	)
	if err != nil {
		return fmt.Errorf("quota: write setting %q: %w", key, err)
	}
	return nil
}

func (l *Ledger) setSettingTx(ctx context.Context, tx *sql.Tx, key, value string) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO quota_settings (key, value) VALUES (?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, value,
	)
	if err != nil {
		return fmt.Errorf("quota: write setting %q: %w", key, err)
	}
	return nil
}

// effectiveSchedule is the stored schedule, or the provider's documented reset.
func (l *Ledger) effectiveSchedule(ctx context.Context) (*ResetSchedule, error) {
	sch, ok, err := l.ResetSchedule(ctx)
	if err != nil {
		return nil, err
	}
	if !ok {
		d := defaultResetSchedule
		return &d, nil
	}
	return sch, nil
}

// bucketDate returns the ISO date of the quota bucket containing now.
func (l *Ledger) bucketDate(ctx context.Context, now time.Time) (string, error) {
	bucket, err := l.bucketCalculator(ctx)
	if err != nil {
		return "", err
	}
	return bucket(now), nil
}

// bucketCalculator loads the schedule before the caller samples its clock.
func (l *Ledger) bucketCalculator(ctx context.Context) (func(time.Time) string, error) {
	sch, err := l.effectiveSchedule(ctx)
	if err != nil {
		return nil, err
	}

	loc, err := time.LoadLocation(sch.Timezone)
	if err != nil {
		return nil, fmt.Errorf("quota: load timezone %q: %w", sch.Timezone, err)
	}
	offset, err := parseTimeOfDay(sch.TimeOfDay)
	if err != nil {
		return nil, fmt.Errorf("quota: parse time of day %q: %w", sch.TimeOfDay, err)
	}

	return func(now time.Time) string { return bucketDateFor(now, loc, offset) }, nil
}

// nextReset returns the next reset time, if one can be determined.
func (l *Ledger) nextReset(ctx context.Context, now time.Time) (time.Time, bool, error) {
	// A provider-reported absolute reset time takes precedence while it is still
	// in the future. This is a read path (dashboard and stats GETs reach it), so
	// it never writes: an expired value is simply ignored in favour of the
	// schedule, and it is replaced or cleared by the writers (RecordAPIReset,
	// SetResetSchedule). An empty value is the "cleared" marker earlier builds
	// wrote when they dropped an expired value on read; treat it as absent
	// rather than as a parse error. Any other unparsable value is a real error.
	v, ok, err := l.getSetting(ctx, "reset_next_at")
	if err != nil {
		return time.Time{}, false, err
	}
	if ok && v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return time.Time{}, false, fmt.Errorf("quota: parse reset_next_at: %w", err)
		}
		if t.After(now) {
			return t, true, nil
		}
	}

	sch, err := l.effectiveSchedule(ctx)
	if err != nil {
		return time.Time{}, false, err
	}

	loc, err := time.LoadLocation(sch.Timezone)
	if err != nil {
		return time.Time{}, false, fmt.Errorf("quota: load timezone %q: %w", sch.Timezone, err)
	}
	offset, err := parseTimeOfDay(sch.TimeOfDay)
	if err != nil {
		return time.Time{}, false, fmt.Errorf("quota: parse time of day %q: %w", sch.TimeOfDay, err)
	}
	return nextResetAfter(now, loc, offset), true, nil
}

// Day is one quota day under the current effective reset schedule: its label
// (the ledger's date) and the interval from its reset to the next. The
// interval is 23, 24 or 25 hours long across daylight-saving changes.
type Day struct {
	Date  string
	Start time.Time
	End   time.Time
	Zone  string // IANA name of the reset schedule's zone.
}

// DaySchedule is the current effective reset schedule, read once, from which
// any quota day's label and interval follow without another settings read.
type DaySchedule struct {
	loc    *time.Location
	offset time.Duration
}

// DaySchedule reads the effective reset schedule (stored, else midnight
// America/Los_Angeles).
func (l *Ledger) DaySchedule(ctx context.Context) (DaySchedule, error) {
	loc, offset, err := l.scheduleLocation(ctx)
	if err != nil {
		return DaySchedule{}, err
	}
	return DaySchedule{loc: loc, offset: offset}, nil
}

// At returns the quota day containing now. A provider-reported
// reset_next_at does not move the interval (ARS-026 §4.3).
func (s DaySchedule) At(now time.Time) Day {
	d, _ := dayFor(bucketDateFor(now, s.loc, s.offset), s.loc, s.offset) // bucketDateFor yields a valid label
	return d
}

// On returns the quota day labelled date (YYYY-MM-DD).
func (s DaySchedule) On(date string) (Day, error) {
	return dayFor(date, s.loc, s.offset)
}

// NextReset returns the next reset after now, honouring a provider-reported
// reset_next_at while it lies in the future; known is false when no reset
// can be determined.
func (l *Ledger) NextReset(ctx context.Context, now time.Time) (time.Time, bool, error) {
	return l.nextReset(ctx, now)
}

func (l *Ledger) scheduleLocation(ctx context.Context) (*time.Location, time.Duration, error) {
	sch, err := l.effectiveSchedule(ctx)
	if err != nil {
		return nil, 0, err
	}
	loc, err := time.LoadLocation(sch.Timezone)
	if err != nil {
		return nil, 0, fmt.Errorf("quota: load timezone %q: %w", sch.Timezone, err)
	}
	offset, err := parseTimeOfDay(sch.TimeOfDay)
	if err != nil {
		return nil, 0, fmt.Errorf("quota: parse time of day %q: %w", sch.TimeOfDay, err)
	}
	return loc, offset, nil
}

// dayFor uses the same reset instant as bucketDateFor: the label's local
// midnight plus the schedule's time of day.
func dayFor(date string, loc *time.Location, offset time.Duration) (Day, error) {
	d, err := time.ParseInLocation("2006-01-02", date, loc)
	if err != nil {
		return Day{}, fmt.Errorf("quota: parse quota day %q: %w", date, err)
	}
	y, m, dd := d.Date()
	return Day{
		Date:  date,
		Start: time.Date(y, m, dd, 0, 0, 0, 0, loc).Add(offset).UTC(),
		End:   time.Date(y, m, dd+1, 0, 0, 0, 0, loc).Add(offset).UTC(),
		Zone:  loc.String(),
	}, nil
}

// time helpers.

func parseTimeOfDay(s string) (time.Duration, error) {
	parts := strings.Split(s, ":")
	if len(parts) < 2 || len(parts) > 3 {
		return 0, fmt.Errorf("expected HH:MM or HH:MM:SS")
	}
	h, err := strconv.Atoi(parts[0])
	if err != nil {
		return 0, fmt.Errorf("invalid hour: %w", err)
	}
	m, err := strconv.Atoi(parts[1])
	if err != nil {
		return 0, fmt.Errorf("invalid minute: %w", err)
	}
	sec := 0
	if len(parts) == 3 {
		sec, err = strconv.Atoi(parts[2])
		if err != nil {
			return 0, fmt.Errorf("invalid second: %w", err)
		}
	}
	if h < 0 || h > 23 || m < 0 || m > 59 || sec < 0 || sec > 59 {
		return 0, fmt.Errorf("time out of range")
	}
	return time.Duration(h)*time.Hour + time.Duration(m)*time.Minute + time.Duration(sec)*time.Second, nil
}

// nextResetAfter returns the next reset at or after now for the given schedule.
func nextResetAfter(now time.Time, loc *time.Location, offset time.Duration) time.Time {
	t := now.In(loc)
	year, month, day := t.Date()
	todayReset := time.Date(year, month, day, 0, 0, 0, 0, loc).Add(offset)
	if todayReset.Equal(now) || todayReset.After(now) {
		return todayReset.UTC()
	}
	return todayReset.Add(24 * time.Hour).UTC()
}

// bucketDateFor returns the ISO date (in loc) of the bucket containing now.
func bucketDateFor(now time.Time, loc *time.Location, offset time.Duration) string {
	t := now.In(loc)
	year, month, day := t.Date()
	todayReset := time.Date(year, month, day, 0, 0, 0, 0, loc).Add(offset)
	if now.Equal(todayReset) || now.After(todayReset) {
		return time.Date(year, month, day, 0, 0, 0, 0, loc).Format("2006-01-02")
	}
	return time.Date(year, month, day, 0, 0, 0, 0, loc).Add(-24 * time.Hour).Format("2006-01-02")
}
