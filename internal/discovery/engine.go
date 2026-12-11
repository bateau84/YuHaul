// Package discovery implements YuHaul's Phase 1 discovery engine.
//
// It lists the authenticated user's YouTube subscriptions, fetches each
// channel's recent uploads via its cached uploads playlist, filters to videos
// published since the last per-channel watermark, persists new videos as
// not_yet_evaluated, pre-fetches full metadata via videos.list, and records
// every API call's quota cost.
package discovery

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/duplicate"
	"github.com/bateau84/YuHaul/internal/lookback"
	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/titlekey"
	"github.com/bateau84/YuHaul/internal/youtube"

	"golang.org/x/oauth2"
)

// TokenProvider returns the active OAuth2 token for the YouTube account.
type TokenProvider interface {
	ActiveToken(ctx context.Context) (*oauth2.Token, error)
}

// ClientFactory creates a YouTube API client for a run. The factory receives
// the current OAuth2 token and a cost recorder so the client can report quota
// consumption for every API call.
type ClientFactory func(ctx context.Context, token *oauth2.Token, recorder youtube.CostRecorder) *youtube.Client

// Engine orchestrates discovery.
type Engine struct {
	auth      TokenProvider
	factory   ClientFactory
	machine   *state.Machine
	ledger    *quota.Ledger
	db        *sql.DB
	logger    *slog.Logger
	batchSize int
	baseURL   string
	// now is the run clock. A run's start time is the origin of the first-use
	// lookback bound and of every scan point it saves.
	now func() time.Time
	// policy holds the transient read constants (ARS-024 §1).
	policy TransientReadPolicy
	// beginTx opens every discovery writer transaction. Tests count it.
	beginTx func(context.Context) (*sql.Tx, error)
}

// Option configures an Engine.
type Option func(*Engine)

// WithLogger sets the structured logger. If nil, the default logger is used.
func WithLogger(l *slog.Logger) Option {
	return func(e *Engine) {
		if l != nil {
			e.logger = l
		}
	}
}

// WithClientFactory replaces the legacy Run client factory. RunBound always
// constructs its own fenced client and ignores this option.
func WithClientFactory(f ClientFactory) Option {
	return func(e *Engine) {
		e.factory = f
	}
}

// WithBaseURL overrides the default production YouTube Data API base URL for
// this engine. Empty value keeps the production default.
func WithBaseURL(u string) Option {
	return func(e *Engine) {
		e.baseURL = u
	}
}

// WithBatchSize sets the maximum number of video IDs requested per videos.list
// call. YouTube allows up to 50; the default is 50.
func WithBatchSize(n int) Option {
	return func(e *Engine) {
		if n > 0 {
			e.batchSize = n
		}
	}
}

// NewEngine constructs a discovery Engine. The caller retains ownership of db.
func NewEngine(auth TokenProvider, machine *state.Machine, ledger *quota.Ledger, db *sql.DB, opts ...Option) *Engine {
	e := &Engine{
		auth:      auth,
		machine:   machine,
		ledger:    ledger,
		db:        db,
		logger:    slog.Default(),
		batchSize: 50,
		now:       time.Now,
		policy:    DefaultTransientReadPolicy,
	}
	e.beginTx = e.beginWriteTx
	for _, opt := range opts {
		opt(e)
	}
	if e.factory == nil {
		e.factory = e.defaultClientFactory
	}
	return e
}

// beginWriteTx opens a writer transaction and takes SQLite's write lock with
// its first statement. A page transaction reads (the authoritative existence
// check) before it writes; under WAL a deferred transaction that reads first
// and then upgrades fails with SQLITE_BUSY at once when another writer
// commits in between, without waiting for busy_timeout (ARS-020 §10.5, R9).
// A no-op UPDATE acquires the lock up front, so busy_timeout applies.
func (e *Engine) beginWriteTx(ctx context.Context) (*sql.Tx, error) {
	tx, err := e.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE channel SET total_discovered = total_discovered WHERE 0;`); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func (e *Engine) defaultClientFactory(ctx context.Context, token *oauth2.Token, recorder youtube.CostRecorder) *youtube.Client {
	opts := []youtube.Option{youtube.WithRecorder(recorder)}
	if e.baseURL != "" {
		opts = append(opts, youtube.WithBaseURL(e.baseURL))
	}
	return youtube.NewClient(ctx, token, opts...)
}

// Result summarizes a discovery run.
type Result struct {
	SubscriptionsFetched int
	ChannelsFetched      int
	VideosDiscovered     int
	QuotaCost            int
	Deferred             bool
	DeferredReason       string

	// SourcesAttempted counts channels for which at least one uploads
	// request was made. SourcesCompleted counts those whose pagination
	// finished (including channels with no new uploads). SourcesFailedLocal
	// counts those skipped under the source-local rule (see isSourceLocal).
	SourcesAttempted   int
	SourcesCompleted   int
	SourcesFailedLocal int
	// ScanStopped is set when the uploads scan stopped early because of a
	// budget or admission refusal.
	ScanStopped bool
}

// ErrNoSourceScanned ends a run in which every attempted uploads source failed
// locally and nothing stopped the scan (BR-002 AC8). It carries the registered
// diagnostic code no_source_scanned.
var ErrNoSourceScanned = diag.WithCode(errors.New("discovery: no channel was scanned successfully"), "no_source_scanned")

// Run discovers new videos and persists them as not_yet_evaluated. It returns
// a summary of what was found and how much quota was consumed.
//
// The engine creates a fresh YouTube client per invocation and does not keep
// any persistent connection between runs.
func (e *Engine) Run(ctx context.Context, runID int64) (*Result, error) {
	token, err := e.auth.ActiveToken(ctx)
	if err != nil {
		return nil, fmt.Errorf("discovery: no active token: %w", err)
	}

	recorder := func(ctx context.Context, op youtube.Operation, calls int) error {
		return e.ledger.RecordCalls(ctx, sql.NullInt64{Int64: runID, Valid: true}, quota.Operation(op), calls)
	}
	client := e.factory(ctx, token, recorder)
	// The unguarded client cannot use the by-ID read, so this legacy path (no
	// production caller; the pipeline uses RunBound whenever it has a binding)
	// cannot learn true field presence.
	return e.runWithClient(ctx, runID, client, false, false)
}

// runWithClient runs one discovery. byID selects the guarded by-ID metadata
// read; isolateSources enables source isolation (permanent and transient
// skips, the outage stop and the AC10 handoff). They are independent: neither
// is derived from the other.
//
// Every uploads page is committed before the next provider request (ARS-024
// §5): a video found is saved as a not_yet_evaluated member of this run as
// soon as its page is read, so a later failure never loses it.
func (e *Engine) runWithClient(ctx context.Context, runID int64, client *youtube.Client, byID, isolateSources bool) (*Result, error) {
	result := &Result{}
	runStart := e.now().UTC()
	rt := &readRetrier{e: e, runID: runID, left: e.policy.RetryBudget}

	// Saved native members from an earlier, interrupted execution of this run
	// (ARS-024 §7). Read before any provider request.
	var saved []savedMember
	if isolateSources {
		var err error
		if saved, err = e.savedNativeMembers(ctx, runID); err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
	}

	subChannelIDs, err := e.fetchSubscriptions(ctx, client, result, rt)
	if err != nil {
		return e.preScanOutcome(ctx, runID, result, quota.OpSubscriptionsList, err)
	}

	channels, err := e.fetchChannels(ctx, client, subChannelIDs, result, rt)
	if err != nil {
		return e.preScanOutcome(ctx, runID, result, quota.OpChannelsList, err)
	}

	admitted, err := e.fetchNewVideos(ctx, runID, runStart, client, channels, result, isolateSources, rt)
	if err != nil {
		return nil, err
	}
	if result.SourcesAttempted >= 1 && result.SourcesCompleted == 0 &&
		result.SourcesFailedLocal == result.SourcesAttempted && !result.ScanStopped {
		// A canceled run is interrupted, not "nothing scanned".
		if err := ctx.Err(); err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
		return nil, fmt.Errorf("discovery: %w", ErrNoSourceScanned)
	}

	if len(saved) > 0 {
		if err := e.handOffUnsubscribed(ctx, runID, saved, subChannelIDs); err != nil {
			return nil, err
		}
	}

	if err := e.enrich(ctx, runID, runStart, client, admitted, byID, rt); err != nil {
		return nil, err
	}
	result.VideosDiscovered = len(admitted)

	e.logDiscoveryComplete(ctx, runID, result)

	return result, nil
}

// TransientReadPolicy holds the constants of ARS-024 §1. They are not user
// settings; tests inject shorter values.
type TransientReadPolicy struct {
	// AttemptDeadline bounds one read attempt, dispatch to end of body.
	AttemptDeadline time.Duration
	// RetryDelay is the wait before the one retry of a transient read.
	RetryDelay time.Duration
	// RetryBudget is the number of retries one discovery execution may make.
	RetryBudget int
	// OutageThreshold is the number of consecutive non-chronic channels
	// ending in a transient skip that stop the scan.
	OutageThreshold int
}

// DefaultTransientReadPolicy is the production policy.
var DefaultTransientReadPolicy = TransientReadPolicy{
	AttemptDeadline: youtube.ReadAttemptDeadline,
	RetryDelay:      3 * time.Second,
	RetryBudget:     20,
	OutageThreshold: 3,
}

// WithTransientReadPolicy overrides DefaultTransientReadPolicy. Intended for
// tests and the fault-injection acceptance run.
func WithTransientReadPolicy(p TransientReadPolicy) Option {
	return func(e *Engine) { e.policy = p }
}

// ErrDiscoveryReadOutage stops the uploads scan after OutageThreshold
// consecutive channels failed transiently (ARS-024 §4.3). It is always joined
// with the last transient error, so the stored diagnostic carries its
// transport or provider code.
var ErrDiscoveryReadOutage = errors.New("YouTube reads kept failing; scan stopped")

// readRetrier is the one discovery retry rule (ARS-024 §3): a transient read
// is asked once more after RetryDelay, within the execution's retry budget.
type readRetrier struct {
	e     *Engine
	runID int64
	left  int
}

func (r *readRetrier) do(ctx context.Context, op quota.Operation, call func() error) error {
	err := call()
	if err == nil || ctx.Err() != nil || !youtube.IsTransientRead(err) || r.left <= 0 {
		return err
	}
	r.left--
	r.e.logger.WarnContext(ctx, "discovery: read retried",
		"run_id", r.runID, "operation", string(op),
		"diagnostic", diag.Encode(err, "discovery", string(op)), "retries_left", r.left)
	timer := time.NewTimer(r.e.policy.RetryDelay)
	select {
	case <-ctx.Done():
		timer.Stop()
		// Callers wrap it with their own "discovery: ..." context.
		return ctx.Err()
	case <-timer.C:
	}
	if err := r.e.requireBudget(ctx, op, 1); err != nil {
		return err
	}
	return call()
}

func (e *Engine) logDiscoveryComplete(ctx context.Context, runID int64, result *Result) {
	e.logger.InfoContext(ctx, "discovery complete",
		"run_id", runID,
		"subscriptions", result.SubscriptionsFetched,
		"channels", result.ChannelsFetched,
		"videos", result.VideosDiscovered,
		"scan_outcome", scanOutcomeName(result),
	)
}

func scanOutcomeName(r *Result) string {
	if r.ScanStopped {
		return string(state.ScanOutcomeCutShort)
	}
	return string(state.ScanOutcomeCompleted)
}

// preScanQuotaDeferredReason is the fixed text for a quota stop before the
// channel scan. It carries no provider data.
const preScanQuotaDeferredReason = "discovery stopped: the daily YouTube quota was used up"

// preScanOutcome decides how discovery ends when subscriptions or channels
// could not be listed. A quota stop is not an error: the scan outcome is
// cut_short and discovery returns no videos (ARS-012 section 4.2). Any other
// error is returned unchanged.
//
// The terminal status for this case (completed + cut_short) is the dispatcher's
// assumption, pending the user's decision (ARS-012 Q-1). To change it, change
// only this function's return value and the Run Detail condition.
func (e *Engine) preScanOutcome(ctx context.Context, runID int64, result *Result, op quota.Operation, err error) (*Result, error) {
	if !quotaStop(err) {
		return nil, err
	}
	if serr := e.machine.SetDiscoveryScanOutcome(ctx, runID, state.ScanOutcomeCutShort); serr != nil {
		return nil, fmt.Errorf("discovery: %w", serr)
	}
	result.ScanStopped = true
	result.Deferred = true
	result.DeferredReason = preScanQuotaDeferredReason
	refusal := "provider"
	if errors.Is(err, auth.ErrQuotaRefused) {
		refusal = "admission"
	}
	e.logger.WarnContext(ctx, "discovery skipped: daily quota used up",
		"run_id", runID, "operation", string(op), "refusal", refusal)
	e.logDiscoveryComplete(ctx, runID, result)
	return result, nil
}

// quotaStop reports whether err means the daily quota is used up: a local
// admission or budget refusal, or an admitted provider error whose reason is
// quotaExceeded or dailyLimitExceeded (the single reasons youtube maps to the
// quota category). It uses typed fields only, never error text. A budget-check
// storage fault is not a quota stop.
func quotaStop(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, auth.ErrQuotaRefused) {
		return true
	}
	var api *youtube.APIError
	return errors.As(err, &api) && (api.Reason == "quotaExceeded" || api.Reason == "dailyLimitExceeded")
}

// RunBound performs production discovery using the caller's invocation binding.
// The binding is shared with subsequent production calls and is never renewed
// into a different authorization identity.
func (e *Engine) RunBound(ctx context.Context, runID int64, binding auth.AuthorizationBinding) (*Result, error) {
	resolver, ok := e.auth.(interface {
		Resolve(context.Context, auth.AuthorizationBinding) (*oauth2.Token, error)
	})
	if !ok {
		return nil, fmt.Errorf("discovery: authorization resolver unavailable")
	}
	resolve := func(ctx context.Context) (*oauth2.Token, error) { return resolver.Resolve(ctx, binding) }
	{
		dispatcher, dispatchOK := e.auth.(interface {
			DispatchWithQuota(context.Context, auth.AuthorizationBinding, *http.Request, http.RoundTripper, *quota.Ledger, quota.Operation) (*http.Response, auth.AdmissionReceipt, *quota.Hold, error)
			ObserveAccessRejection(context.Context, auth.AuthorizationBinding, auth.AdmissionReceipt) error
		})
		if !dispatchOK {
			return nil, fmt.Errorf("discovery: authorization dispatcher unavailable")
		}
		opts := []youtube.Option{
			youtube.WithQuotaReads(),
			youtube.WithReadAttemptDeadline(e.policy.AttemptDeadline),
			youtube.WithRequestDispatcher(func(ctx context.Context, req *http.Request, transport http.RoundTripper) (*http.Response, youtube.RequestAdmission, error) {
				op, ok := youtube.ReadOperation(ctx)
				if !ok {
					return nil, youtube.RequestAdmission{}, fmt.Errorf("discovery: youtube read operation unavailable")
				}
				resp, receipt, hold, err := dispatcher.DispatchWithQuota(ctx, binding, req, transport, e.ledger, quota.Operation(op))
				admission := youtube.RequestAdmission{AuthorizationID: receipt.AuthorizationID, CredentialRevision: receipt.CredentialRevision, AdmittedAt: receipt.AdmittedAt}
				if hold != nil {
					admission.Finalize = func(ctx context.Context, category string, status int) error {
						return hold.Finalize(ctx, sql.NullInt64{Int64: runID, Valid: true}, quota.OutcomeCategory(category), sql.NullInt64{Int64: int64(status), Valid: status != 0})
					}
				}
				return resp, admission, err
			}),
			youtube.WithRejectionObserver(func(ctx context.Context, admission youtube.RequestAdmission) error {
				return dispatcher.ObserveAccessRejection(ctx, binding, auth.AdmissionReceipt{AuthorizationID: admission.AuthorizationID, CredentialRevision: admission.CredentialRevision, AdmittedAt: admission.AdmittedAt})
			}),
		}
		if e.baseURL != "" {
			opts = append(opts, youtube.WithBaseURL(e.baseURL))
		}
		client := youtube.NewAuthorizedClient(ctx, resolve, opts...)
		return e.runWithClient(ctx, runID, client, true, true)
	}
}

func (e *Engine) fetchSubscriptions(ctx context.Context, client *youtube.Client, result *Result, rt *readRetrier) ([]string, error) {
	if err := e.requireBudget(ctx, quota.OpSubscriptionsList, 1); err != nil {
		return nil, err
	}

	var all []string
	var pageToken string
	for {
		var resp *youtube.SubscriptionList
		err := rt.do(ctx, quota.OpSubscriptionsList, func() error {
			var err error
			resp, err = client.ListSubscriptions(ctx, pageToken)
			return err
		})
		if err != nil {
			return nil, fmt.Errorf("discovery: list subscriptions: %w", err)
		}
		for _, s := range resp.Items {
			all = append(all, s.ChannelID)
		}
		result.SubscriptionsFetched += len(resp.Items)

		pageToken = resp.NextPageToken
		if pageToken == "" {
			break
		}
		// A refusal on any page ends discovery: the next call would be
		// refused too, and a partial subscription list is not a scan.
		if err := e.requireBudget(ctx, quota.OpSubscriptionsList, 1); err != nil {
			return nil, err
		}
	}
	return all, nil
}

func (e *Engine) fetchChannels(ctx context.Context, client *youtube.Client, channelIDs []string, result *Result, rt *readRetrier) ([]youtube.Channel, error) {
	var all []youtube.Channel
	for i := 0; i < len(channelIDs); i += e.batchSize {
		end := i + e.batchSize
		if end > len(channelIDs) {
			end = len(channelIDs)
		}
		if err := e.requireBudget(ctx, quota.OpChannelsList, 1); err != nil {
			return nil, err
		}
		var batch []youtube.Channel
		err := rt.do(ctx, quota.OpChannelsList, func() error {
			var err error
			batch, err = client.GetChannels(ctx, channelIDs[i:end])
			return err
		})
		if err != nil {
			return nil, fmt.Errorf("discovery: get channels: %w", err)
		}
		all = append(all, batch...)
	}
	result.ChannelsFetched = len(all)
	return all, nil
}

// discoveredVideo captures the data known about a video admitted from an
// uploads page. Metadata is populated when enrichment's videos.list succeeds.
type discoveredVideo struct {
	VideoID   string
	ChannelID string
	// SourceChannelID is the scanned channel whose uploads list returned this
	// video. The floor advances only when it equals ChannelID.
	SourceChannelID string
	ChannelName     string
	Title           string
	PublishedAt     time.Time
	ThumbnailURL    string
	Metadata        *youtube.VideoDetail
}

// isSourceLocal reports whether a ListPlaylistItems error is a complete 404
// whose every provider reason is playlistNotFound (ADR-020 D1, as corrected by
// review). It classifies only by typed fields, never by error text.
//
// The guarded client returns a bare *APIError for a clean, accounted 404. A
// *ReadError exists only when accounting, renewal or interruption failed, so
// any ReadError is not source-local and fails the run as it always has.
func isSourceLocal(ctx context.Context, err error) bool {
	if ctx.Err() != nil {
		return false
	}
	var re *youtube.ReadError
	if errors.As(err, &re) {
		return false
	}
	var api *youtube.APIError
	if !errors.As(err, &api) || api.Status != http.StatusNotFound || !api.Complete || len(api.Reasons) == 0 {
		return false
	}
	for _, r := range api.Reasons {
		if r != "playlistNotFound" {
			return false
		}
	}
	return true
}

// recordSourceFailure commits the durable incident row for channelID in its own
// short transaction (ARS-010 section 2), with no network I/O inside it. A nil
// transientErr records the permanent 404 playlistNotFound row; otherwise a
// transient row with the provider status and single vetted reason, if any
// (ARS-024 §4.2).
func (e *Engine) recordSourceFailure(ctx context.Context, runID int64, channelID string, transientErr error) error {
	tx, err := e.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin source failure transaction: %w", err)
	}
	if transientErr == nil {
		err = state.RecordUploadsSourceFailureTx(ctx, tx, runID, channelID, time.Now())
	} else {
		var status *int
		reason := ""
		var api *youtube.APIError
		if errors.As(transientErr, &api) {
			status = &api.Status
			if len(api.Reasons) == 1 {
				reason = api.Reasons[0]
			}
		}
		err = state.RecordTransientSourceFailureTx(ctx, tx, runID, channelID, time.Now(), status, reason)
	}
	if err != nil {
		_ = tx.Rollback()
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit source failure: %w", err)
	}
	return nil
}

// logSourceSkipped records the one WARN per skipped source (ADR-020 D7), after
// its incident row has committed. It never logs err text, the uploads playlist
// ID, a page token, the channel title or a URL. Pages read before the skip are
// already committed (ARS-024 §5).
func (e *Engine) logSourceSkipped(ctx context.Context, runID int64, ch youtube.Channel, err error, category string, pagesRead int) {
	attrs := []any{
		"run_id", runID,
		"category", category,
		"diagnostic", diag.Encode(err, "discovery", "playlist_items_list"),
		"pages_committed", pagesRead,
	}
	// The validated channel ID may appear in this one server-log record (G3,
	// accepted). Only a valid ID is ever isolated, so only a valid ID is logged.
	attrs = append(attrs, "source_channel_id", ch.ID)
	var ref int64
	if qerr := e.db.QueryRowContext(ctx, `SELECT id FROM channel WHERE channel_id = ?;`, ch.ID).Scan(&ref); qerr == nil {
		attrs = append(attrs, "source_channel_ref", ref)
	}
	e.logger.WarnContext(ctx, "discovery: uploads source skipped", attrs...)
}

// firstUseBound returns the earliest video publication time a first-use channel
// scan imports, counted back from runStart by the saved initial upload lookback
// (BR-002 AC12 and AC13). A saved value that is unreadable is an error and is
// never replaced by the default, so a damaged setting cannot silently widen or
// shorten a first scan.
func (e *Engine) firstUseBound(ctx context.Context, runStart time.Time) (time.Time, error) {
	v, present, err := config.NewStore(e.db).LookupSetting(ctx, lookback.SettingKey)
	if err != nil {
		return time.Time{}, fmt.Errorf("discovery: read initial upload lookback: %w", err)
	}
	l, err := lookback.Resolve(v, present)
	if err != nil {
		return time.Time{}, fmt.Errorf("discovery: %w", err)
	}
	bound, err := l.Bound(runStart)
	if err != nil {
		return time.Time{}, fmt.Errorf("discovery: initial upload lookback: %w", err)
	}
	return bound, nil
}

// fetchNewVideos scans each channel's uploads and commits every page that has
// something to save before the next provider request (ARS-024 §5). It returns
// the videos this execution admitted, for best-effort enrichment.
//
// isolate is set only on the guarded RunBound path. With it, a channel whose
// uploads read fails permanently (404 playlistNotFound) or transiently (after
// its one retry) is skipped with a durable source row and the scan goes on;
// OutageThreshold consecutive transient skips stop the scan with
// ErrDiscoveryReadOutage. The legacy unguarded Run never isolates a source.
//
// A channel with a watermark is scanned by the playlist-insertion rule alone.
// A channel with none is on its first use: only an upload whose own publication
// date is at or after the lookback bound from runStart is imported. The bound
// is not saved, so an interrupted or unresolved first scan recomputes it from
// the next run's start.
func (e *Engine) fetchNewVideos(ctx context.Context, runID int64, runStart time.Time, client *youtube.Client, channels []youtube.Channel, result *Result, isolate bool, rt *readRetrier) ([]*discoveredVideo, error) {
	// Written first, so every non-normal ending (error, stop, crash) leaves
	// cut_short with no per-error path (ARS-010 section 4.5).
	if err := e.machine.SetDiscoveryScanOutcome(ctx, runID, state.ScanOutcomeCutShort); err != nil {
		return nil, fmt.Errorf("discovery: %w", err)
	}
	// A resumed run repeats discovery. A source already recorded as failed in
	// this run is not asked again and counts as attempted and failed locally.
	// A channel this run already finished is not listed again (§5.5).
	var recorded, chronic map[string]bool
	if isolate {
		var err error
		if recorded, err = state.PermanentSourceFailureChannels(ctx, e.db, runID); err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
		if chronic, err = e.chronicChannels(ctx, runID); err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
	}
	finished, err := e.channelsFinishedInRun(ctx, runID)
	if err != nil {
		return nil, fmt.Errorf("discovery: %w", err)
	}
	// Watermarks are read, and the lookback resolved, before the first uploads
	// request, so an unusable setting stops a run that needs it before any
	// quota is spent. A run whose channels all have a watermark never reads it.
	watermarks := make(map[string]*time.Time, len(channels))
	firstUse := false
	for _, ch := range channels {
		if ch.UploadsPlaylistID == "" || recorded[ch.ID] || finished[ch.ID] {
			continue
		}
		w, err := e.channelWatermark(ctx, ch.ID)
		if err != nil {
			return nil, fmt.Errorf("discovery: load watermark for %s: %w", ch.ID, err)
		}
		watermarks[ch.ID] = w
		firstUse = firstUse || w == nil
	}
	var lowerBound time.Time
	if firstUse {
		if lowerBound, err = e.firstUseBound(ctx, runStart); err != nil {
			return nil, err
		}
	}

	var admitted []*discoveredVideo
	// consecutiveTransient counts channels ending in a transient skip, in scan
	// order. A completed or permanently skipped channel resets it; a chronic
	// channel neither advances nor resets it (§4.3).
	consecutiveTransient := 0
	for _, ch := range channels {
		if ch.UploadsPlaylistID == "" {
			e.logger.DebugContext(ctx, "discovery: channel has no uploads playlist")
			continue
		}
		if recorded[ch.ID] {
			result.SourcesAttempted++
			result.SourcesFailedLocal++
			continue
		}
		if finished[ch.ID] {
			result.SourcesAttempted++
			result.SourcesCompleted++
			if !chronic[ch.ID] {
				consecutiveTransient = 0
			}
			continue
		}
		scan := channelScan{ch: ch, watermark: watermarks[ch.ID], lowerBound: lowerBound}
		var pageToken string
		attempted := false
	pages:
		for {
			if err := e.requireBudget(ctx, quota.OpPlaylistItemsList, 1); err != nil {
				if !quotaStop(err) {
					return nil, err
				}
				e.logger.WarnContext(ctx, "discovery: insufficient quota for playlist items",
					"diagnostic", diag.Encode(err, "discovery", "playlist_items_list"))
				result.ScanStopped = true
				break
			}
			if !attempted {
				attempted = true
				result.SourcesAttempted++
			}
			var items []youtube.PlaylistItem
			var next string
			err := rt.do(ctx, quota.OpPlaylistItemsList, func() error {
				var err error
				items, next, err = client.ListPlaylistItems(ctx, ch.UploadsPlaylistID, pageToken)
				return err
			})
			if err != nil {
				switch {
				case quotaStop(err):
					result.ScanStopped = true
					break pages
				// A skip that cannot be recorded must not happen: an invalid
				// channel ID is not isolated, and a failed insert fails the
				// run (ARS-010 section 2).
				case isolate && isSourceLocal(ctx, err) && state.ValidSourceChannelID(ch.ID):
					if rerr := e.recordSourceFailure(ctx, runID, ch.ID, nil); rerr != nil {
						return nil, fmt.Errorf("discovery: record source failure for %s: %w", ch.ID, rerr)
					}
					result.SourcesFailedLocal++
					e.logSourceSkipped(ctx, runID, ch, err, state.SourceFailurePermanent, scan.pages)
					if !chronic[ch.ID] {
						consecutiveTransient = 0
					}
					break pages
				case isolate && ctx.Err() == nil && youtube.IsTransientRead(err) && state.ValidSourceChannelID(ch.ID):
					if rerr := e.recordSourceFailure(ctx, runID, ch.ID, err); rerr != nil {
						return nil, fmt.Errorf("discovery: record source failure for %s: %w", ch.ID, rerr)
					}
					result.SourcesFailedLocal++
					e.logSourceSkipped(ctx, runID, ch, err, state.SourceFailureTransient, scan.pages)
					if chronic[ch.ID] {
						break pages
					}
					consecutiveTransient++
					if consecutiveTransient >= e.policy.OutageThreshold {
						e.logger.WarnContext(ctx, "discovery: read outage, scan stopped",
							"run_id", runID, "consecutive_channels", consecutiveTransient,
							"diagnostic", diag.Encode(err, "discovery", "playlist_items_list"))
						return nil, fmt.Errorf("discovery: %w", errors.Join(ErrDiscoveryReadOutage, err))
					}
					break pages
				}
				return nil, fmt.Errorf("discovery: list playlist items for %s: %w", ch.ID, err)
			}
			scan.pages++
			last := next == ""
			videos, err := e.admitPage(ctx, runID, runStart, &scan, items, last)
			if err != nil {
				return nil, err
			}
			admitted = append(admitted, videos...)
			if last {
				result.SourcesCompleted++
				if !chronic[ch.ID] {
					consecutiveTransient = 0
				}
				if scan.unresolved > 0 {
					e.logger.WarnContext(ctx, "discovery: uploads without a publication date were not imported and the channel's scan point was not saved",
						"run_id", runID, "undated_uploads", scan.unresolved)
				}
				break
			}
			pageToken = next
		}
	}
	// The loop visited every in-scope channel with no budget or refusal break.
	if !result.ScanStopped {
		if err := e.machine.SetDiscoveryScanOutcome(ctx, runID, state.ScanOutcomeCompleted); err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
	}
	return admitted, nil
}

// channelScan is the state of one channel's uploads scan in one execution.
type channelScan struct {
	ch         youtube.Channel
	watermark  *time.Time
	lowerBound time.Time
	pages      int
	// unresolved counts first-use items whose publication date is missing or
	// unusable and that are not yet known. They cannot be admitted or ruled
	// out, so the channel is neither marked complete nor given a scan point.
	unresolved int
	// ownSeen: this execution saw at least one own in-window item that was
	// admitted now or is already a member of this run (§5.2).
	ownSeen bool
}

// admitPage classifies one decoded uploads page (window, existence, undated
// first use; ARS-024 §5.1) and, when there is something to write, commits it
// in one writer transaction with no network I/O. The last page of a channel
// whose pagination completed with no unresolved item also writes the §5.5
// completion mark and, where §5.2 allows, the scan point.
func (e *Engine) admitPage(ctx context.Context, runID int64, runStart time.Time, scan *channelScan, items []youtube.PlaylistItem, last bool) ([]*discoveredVideo, error) {
	ch := scan.ch
	var candidates []*discoveredVideo
	inPage := make(map[string]bool)
	for _, it := range items {
		// 1. Window, before any database read.
		switch {
		case scan.watermark != nil:
			if !it.PublishedAt.After(*scan.watermark) {
				continue
			}
		case it.VideoPublishedAtValid && it.VideoPublishedAt.Before(scan.lowerBound):
			continue
		}
		if inPage[it.VideoID] {
			continue
		}
		inPage[it.VideoID] = true
		// 2. Existence: a known video is never written again.
		known, ownInRun, err := e.knownVideo(ctx, e.db, runID, it.VideoID)
		if err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
		if known {
			if ownInRun && it.ChannelID == ch.ID {
				scan.ownSeen = true
			}
			continue
		}
		// 3. Undated first use: neither admitted nor ruled out.
		if scan.watermark == nil && !it.VideoPublishedAtValid {
			scan.unresolved++
			continue
		}
		candidates = append(candidates, &discoveredVideo{
			VideoID:         it.VideoID,
			ChannelID:       it.ChannelID,
			SourceChannelID: ch.ID,
			ChannelName:     ch.Title,
			Title:           it.Title,
			PublishedAt:     it.PublishedAt,
			ThumbnailURL:    it.ThumbnailURL,
		})
	}
	complete := last && scan.unresolved == 0
	if len(candidates) == 0 && !complete {
		return nil, nil
	}

	tx, err := e.beginTx(ctx)
	if err != nil {
		return nil, fmt.Errorf("discovery: begin page transaction: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	var admitted []*discoveredVideo
	for _, v := range candidates {
		// The read above was advisory; this one, inside the writer
		// transaction, is authoritative.
		known, ownInRun, err := e.knownVideo(ctx, tx, runID, v.VideoID)
		if err != nil {
			return nil, fmt.Errorf("discovery: %w", err)
		}
		if known {
			if ownInRun && v.ChannelID == ch.ID {
				scan.ownSeen = true
			}
			continue
		}
		if _, err := e.machine.DiscoverVideoTx(ctx, tx, runID, v.VideoID, v.ChannelID); err != nil {
			return nil, fmt.Errorf("discovery: persist video %s: %w", v.VideoID, err)
		}
		if v.Title != "" {
			if err := e.storeMetadata(ctx, tx, v, runStart); err != nil {
				return nil, err
			}
		}
		var name *string
		if v.ChannelID == ch.ID && ch.Title != "" {
			name = &ch.Title
		}
		if err := e.upsertChannel(ctx, tx, v.ChannelID, name, runStart); err != nil {
			return nil, fmt.Errorf("discovery: update channel %s: %w", v.ChannelID, err)
		}
		if v.ChannelID == ch.ID {
			scan.ownSeen = true
		}
		admitted = append(admitted, v)
	}
	if complete {
		if _, err := tx.ExecContext(ctx, `UPDATE channel SET last_completed_scan_run_id = ? WHERE channel_id = ?;`, runID, ch.ID); err != nil {
			return nil, fmt.Errorf("discovery: mark channel %s complete: %w", ch.ID, err)
		}
		if scan.ownSeen {
			if err := advanceScanPointTx(ctx, tx, ch.ID, runStart); err != nil {
				return nil, fmt.Errorf("discovery: save scan point for %s: %w", ch.ID, err)
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("discovery: commit page: %w", err)
	}
	return admitted, nil
}

// advanceScanPointTx sets the channel's scan point to at unless the stored
// one is later: a scan point never moves backward (§5.2).
func advanceScanPointTx(ctx context.Context, tx *sql.Tx, channelID string, at time.Time) error {
	var stored sql.NullTime
	err := tx.QueryRowContext(ctx, `SELECT last_discovered_at FROM channel WHERE channel_id = ?;`, channelID).Scan(&stored)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if stored.Valid && !at.After(stored.Time) {
		return nil
	}
	_, err = tx.ExecContext(ctx, `UPDATE channel SET last_discovered_at = ? WHERE channel_id = ?;`, at.UTC(), channelID)
	return err
}

type rowQueryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// knownVideo reports whether videoID exists and whether this run discovered
// it.
func (e *Engine) knownVideo(ctx context.Context, q rowQueryer, runID int64, videoID string) (known, ownInRun bool, err error) {
	var origin sql.NullInt64
	err = q.QueryRowContext(ctx, `SELECT discovered_in_run_id FROM video WHERE video_id = ?;`, videoID).Scan(&origin)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	return true, origin.Valid && origin.Int64 == runID, nil
}

// chronicChannels returns the channels that failed transiently in the most
// recent earlier production run that reached the uploads scan (§4.3).
func (e *Engine) chronicChannels(ctx context.Context, runID int64) (map[string]bool, error) {
	return e.channelSet(ctx, `SELECT DISTINCT channel_id FROM discovery_source_failure
		WHERE category = 'transient'
		  AND run_id = (SELECT MAX(id) FROM run
		                WHERE id < ?1 AND run_type IN ('manual','scheduled')
		                  AND discovery_scan_outcome IS NOT NULL);`, runID)
}

// channelsFinishedInRun returns the channels whose uploads scan this run
// already completed in an earlier execution (§5.5). A fresh run gets none.
func (e *Engine) channelsFinishedInRun(ctx context.Context, runID int64) (map[string]bool, error) {
	return e.channelSet(ctx, `SELECT channel_id FROM channel WHERE last_completed_scan_run_id = ?1;`, runID)
}

func (e *Engine) channelSet(ctx context.Context, query string, runID int64) (map[string]bool, error) {
	rows, err := e.db.QueryContext(ctx, query, runID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// savedMember is a native member of this run still waiting for evaluation.
type savedMember struct {
	id        int64
	channelID string
}

// savedNativeMembers returns this run's own discoveries that are still
// not_yet_evaluated with no route decision: work an earlier, interrupted
// execution saved.
func (e *Engine) savedNativeMembers(ctx context.Context, runID int64) ([]savedMember, error) {
	rows, err := e.db.QueryContext(ctx, `SELECT v.id, v.channel_id FROM video v
		JOIN run_video_outcome o ON o.run_id = ?1 AND o.video_id = v.id
		WHERE v.discovered_in_run_id = ?1 AND o.final_outcome = 'not_yet_evaluated'
		  AND NOT EXISTS (SELECT 1 FROM route_decision r WHERE r.run_id = ?1 AND r.video_id = v.id)
		ORDER BY v.id;`, runID)
	if err != nil {
		return nil, fmt.Errorf("list saved discoveries: %w", err)
	}
	defer rows.Close()
	var out []savedMember
	for rows.Next() {
		var m savedMember
		if err := rows.Scan(&m.id, &m.channelID); err != nil {
			return nil, fmt.Errorf("scan saved discovery: %w", err)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// handOffUnsubscribed hands saved videos whose channel is no longer
// subscribed to the Deferred queue (BR-002 AC10, ARS-024 §7). They are not
// polled, not routed by this run, and keep not_yet_evaluated.
func (e *Engine) handOffUnsubscribed(ctx context.Context, runID int64, saved []savedMember, subscribed []string) error {
	subs := make(map[string]bool, len(subscribed))
	for _, id := range subscribed {
		subs[id] = true
	}
	var ids []int64
	for _, m := range saved {
		if !subs[m.channelID] {
			ids = append(ids, m.id)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	qs, err := queue.NewStore(e.db)
	if err != nil {
		return fmt.Errorf("discovery: %w", err)
	}
	tx, err := e.beginTx(ctx)
	if err != nil {
		return fmt.Errorf("discovery: begin handoff: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	created, err := qs.HandOffDiscoveredTx(ctx, tx, runID, queue.DeferredReasonDiscoveryProcessingPending, ids)
	if err != nil {
		return fmt.Errorf("discovery: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("discovery: commit handoff: %w", err)
	}
	e.logger.InfoContext(ctx, "discovery: saved videos of unsubscribed channels queued", "run_id", runID, "videos", created)
	return nil
}

// enrich fetches details for the videos this execution admitted and updates
// their Store A rows (ARS-024 §6). It is best effort: a quota refusal or a
// transient failure that survived its retry stops it without an error, and
// readiness before evaluation (§8) fetches whatever is still missing. A video
// whose batch was refused, skipped or unusable keeps its listing values.
//
// With byID the read keeps true field presence. Without it (the legacy
// unguarded client) only a non-empty string or non-zero duration counts as
// supplied.
func (e *Engine) enrich(ctx context.Context, runID int64, runStart time.Time, client *youtube.Client, videos []*discoveredVideo, byID bool, rt *readRetrier) error {
	batchSize := e.batchSize
	if byID && batchSize > 50 {
		batchSize = 50
	}
	stop := func(reason string, unenriched int) {
		e.logger.WarnContext(ctx, "discovery: enrichment stopped", "run_id", runID, "reason", reason, "unenriched", unenriched)
	}
	for i := 0; i < len(videos); i += batchSize {
		end := min(i+batchSize, len(videos))
		ids := make([]string, 0, end-i)
		for _, v := range videos[i:end] {
			ids = append(ids, v.VideoID)
		}
		if err := e.requireBudget(ctx, quota.OpVideosList, 1); err != nil {
			if !quotaStop(err) {
				return err
			}
			stop("quota", len(videos)-i)
			return nil
		}
		var batch []youtube.VideoDetail
		unusable := false
		err := rt.do(ctx, quota.OpVideosList, func() error {
			var err error
			if byID {
				var returned youtube.VideoIDs
				batch, returned, err = client.GetVideosWithReturnedIDs(ctx, ids)
				// Receiving may use the identified peers of a response with
				// an anonymous element (ARS-017 §6.1, D7). Discovery keeps its
				// rule that an unusable response supplies nothing.
				unusable = err == nil && !returned.Complete
				return err
			}
			batch, err = client.GetVideos(ctx, ids)
			for j := range batch {
				d := &batch[j]
				d.Present = youtube.VideoDetailPresence{
					Title: d.Title != "", ChannelTitle: d.ChannelTitle != "",
					Description: d.Description != "", Duration: d.DurationSeconds != 0,
				}
			}
			return err
		})
		if err != nil {
			var readErr *youtube.ReadError
			var invalid *youtube.InvalidResponseError
			switch {
			case quotaStop(err):
				stop("quota", len(videos)-i)
				return nil
			case byID && !errors.As(err, &readErr) && errors.As(err, &invalid):
				e.logger.WarnContext(ctx, "discovery: metadata response unusable", "count", end-i)
				continue
			case ctx.Err() == nil && youtube.IsTransientRead(err):
				stop("transient", len(videos)-i)
				return nil
			}
			return fmt.Errorf("discovery: get videos metadata: %w", err)
		}
		if unusable {
			e.logger.WarnContext(ctx, "discovery: metadata response unusable", "count", end-i)
			continue
		}
		byVideo := make(map[string]youtube.VideoDetail, len(batch))
		for _, d := range batch {
			byVideo[d.ID] = d
		}
		tx, err := e.beginTx(ctx)
		if err != nil {
			return fmt.Errorf("discovery: begin enrichment: %w", err)
		}
		for _, v := range videos[i:end] {
			d, ok := byVideo[v.VideoID]
			if !ok {
				continue
			}
			v.Metadata = &d
			if err := e.storeMetadata(ctx, tx, v, runStart); err != nil {
				_ = tx.Rollback()
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("discovery: commit enrichment: %w", err)
		}
	}
	return nil
}

// storeMetadata writes the video's title fingerprint and Store A row from
// the listing, merged with its details when present: the playlist snippet
// supplies title, channel name, thumbnail and published time when there are
// no details or the details lack that field; description and duration come
// only from details whose Present flag is set, otherwise they are NULL. The
// fingerprint is written only when a title is known; ADR-013's eligibility
// rule is kept by its upsert.
func (e *Engine) storeMetadata(ctx context.Context, tx *sql.Tx, v *discoveredVideo, runStart time.Time) error {
	title := v.Title
	channelName := v.ChannelName
	// storedChannelName is nil (NULL) unless a name was supplied. A name the
	// by-ID response supplied as "" is a real value and stays "".
	var storedChannelName *string
	if channelName != "" {
		storedChannelName = &channelName
	}
	publishedAt := v.PublishedAt
	thumbnail := v.ThumbnailURL
	var description *string
	var duration *int
	titleKnown := v.Title != ""
	if d := v.Metadata; d != nil {
		if d.Present.Title {
			title = d.Title
			titleKnown = true
		}
		if d.Present.ChannelTitle {
			storedChannelName = &d.ChannelTitle
		}
		if d.Present.Description {
			description = &d.Description
		}
		if d.Present.Duration {
			duration = &d.DurationSeconds
		}
		publishedAt = d.PublishedAt
		if d.ThumbnailURL != "" {
			thumbnail = d.ThumbnailURL
		}
	}
	if !titleKnown {
		return nil
	}
	if _, err := duplicate.SaveFingerprint(ctx, tx, v.VideoID, v.ChannelID, "api_discovery", title, false, nil); err != nil {
		return fmt.Errorf("discovery: save fingerprint for %s: %w", v.VideoID, err)
	}
	if err := e.upsertTransientMetadata(ctx, tx, v.VideoID, title, storedChannelName, description, duration, thumbnail, publishedAt, runStart); err != nil {
		return fmt.Errorf("discovery: save metadata for %s: %w", v.VideoID, err)
	}
	return nil
}

func (e *Engine) requireBudget(ctx context.Context, op quota.Operation, calls int) error {
	ok, _, err := e.ledger.CanAfford(ctx, op.UnitCost()*calls)
	if err != nil {
		return fmt.Errorf("discovery: budget check failed: %w", err)
	}
	if !ok {
		return fmt.Errorf("discovery: insufficient quota for %s x%d: %w", op, calls, auth.ErrQuotaRefused)
	}
	return nil
}

func (e *Engine) channelWatermark(ctx context.Context, channelID string) (*time.Time, error) {
	var t sql.NullTime
	err := e.db.QueryRowContext(ctx,
		`SELECT last_discovered_at FROM channel WHERE channel_id = ?;`, channelID).Scan(&t)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	if t.Valid {
		return &t.Time, nil
	}
	return nil, nil
}

// upsertTransientMetadata stores the Store A row. A nil channel name,
// description or duration is written as NULL ("not validly supplied"); a
// non-nil one is a real value, including "" and 0. Blank title and thumbnail
// are NULL too.
// It also rewrites the video's title search entry in tx.
func (e *Engine) upsertTransientMetadata(ctx context.Context, tx *sql.Tx, videoID, title string, channelName *string, description *string,
	duration *int, thumbnailURL string, publishedAt, fetchedAt time.Time) error {

	nullString := func(v string) any {
		if v == "" {
			return nil
		}
		return v
	}
	var channelNameArg, descriptionArg, durationArg any
	if channelName != nil {
		channelNameArg = *channelName
	}
	if description != nil {
		descriptionArg = *description
	}
	if duration != nil {
		durationArg = *duration
	}
	expiresAt := fetchedAt.Add(30 * 24 * time.Hour)
	_, err := tx.ExecContext(ctx,
		`INSERT INTO transient_metadata
		 (video_id, title, channel_name, description, published_at, duration_seconds,
		  thumbnail_url, fetched_at, refreshed_at, expires_at, is_active)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(video_id) DO UPDATE SET
		  title = excluded.title,
		  channel_name = excluded.channel_name,
		  description = excluded.description,
		  published_at = excluded.published_at,
		  duration_seconds = excluded.duration_seconds,
		  thumbnail_url = excluded.thumbnail_url,
		  fetched_at = excluded.fetched_at,
		  refreshed_at = excluded.refreshed_at,
		  expires_at = excluded.expires_at,
		  is_active = excluded.is_active;`,
		videoID, nullString(title), channelNameArg, descriptionArg, publishedAt.UTC(), durationArg,
		nullString(thumbnailURL), fetchedAt.UTC(), fetchedAt.UTC(), expiresAt.UTC(), true,
	)
	if err != nil {
		return err
	}
	// Same transaction (ARS-020 §10.3): the index entry follows the stored row,
	// so a kept expired_at or a blank title leaves no entry.
	return metadata.IndexTitleTx(ctx, tx, titlekey.NewFolder(), videoID, fetchedAt.UTC())
}

// upsertChannel records one more discovered video for channelID. A nil name
// keeps the stored one. It never sets the scan point: only a channel's last
// page does (ARS-024 §5.2).
func (e *Engine) upsertChannel(ctx context.Context, tx *sql.Tx, channelID string, name *string, discoveredAt time.Time) error {
	var nameArg any
	if name != nil {
		nameArg = *name
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO channel (channel_id, channel_name, first_discovered_at, total_discovered)
		 VALUES (?, ?, ?, 1)
		 ON CONFLICT(channel_id) DO UPDATE SET
		  channel_name = COALESCE(excluded.channel_name, channel.channel_name),
		  total_discovered = channel.total_discovered + 1;`,
		channelID, nameArg, discoveredAt.UTC(),
	)
	return err
}

// compile-time interface checks.
var (
	_ TokenProvider = (*auth.Service)(nil)
)
