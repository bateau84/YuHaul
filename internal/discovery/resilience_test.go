package discovery

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/youtube"

	"github.com/stretchr/testify/require"
)

// ARS-024 §13 engine-level cases, through RunBound and the real guarded
// client, auth, quota and ledger path against a fault-injecting fake YouTube.
// The fake counts requests independently of the ledger.

// fastPolicy injects the ARS-024 §1 constants at test scale.
var fastPolicy = TransientReadPolicy{AttemptDeadline: 200 * time.Millisecond, RetryDelay: 10 * time.Millisecond, RetryBudget: 20, OutageThreshold: 3}

type fault int

const (
	faultOK fault = iota
	faultResetBeforeHeaders
	faultResetMidBody
	faultStallBeforeHeaders
	faultStallMidBody
	fault503
	fault429
	fault403Quota
	fault403Forbidden
	fault404NotFound
)

// inject applies the next scripted fault for key. It reports whether the
// request was fully answered (or aborted) by the fault.
func (h *isoHarness) inject(w http.ResponseWriter, r *http.Request, key string) bool {
	h.mu.Lock()
	var f fault
	if q := h.faults[key]; len(q) > 0 {
		f, h.faults[key] = q[0], q[1:]
	}
	h.mu.Unlock()
	apiErr := func(status int, reason string) bool {
		w.WriteHeader(status)
		_, _ = fmt.Fprintf(w, `{"error":{"errors":[{"reason":%q}]}}`, reason)
		return true
	}
	stall := func() { <-r.Context().Done() }
	switch f {
	case faultResetBeforeHeaders:
		panic(http.ErrAbortHandler)
	case faultResetMidBody:
		w.Header().Set("Content-Length", "4096")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"items":[`))
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	case faultStallBeforeHeaders:
		stall()
		return true
	case faultStallMidBody:
		w.Header().Set("Content-Length", "4096")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"items":[`))
		w.(http.Flusher).Flush()
		stall()
		return true
	case fault503:
		return apiErr(503, "backendError")
	case fault429:
		return apiErr(429, "rateLimitExceeded")
	case fault403Quota:
		return apiErr(403, "quotaExceeded")
	case fault403Forbidden:
		return apiErr(403, "forbidden")
	case fault404NotFound:
		return apiErr(404, "notFound")
	}
	return false
}

func (h *isoHarness) script(c byte, page int, faults ...fault) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.faults == nil {
		h.faults = map[string][]fault{}
	}
	key := fmt.Sprintf("UU%s:%d", strings.Repeat(string(c), 22), page)
	h.faults[key] = append(h.faults[key], faults...)
}

func (h *isoHarness) fast(t *testing.T) *isoHarness {
	t.Helper()
	h.engine.policy = fastPolicy
	return h
}

type ledgerRow struct {
	Category string
	Status   sql.NullInt64
}

func (h *isoHarness) playlistLedger(t *testing.T, runID int64) []ledgerRow {
	t.Helper()
	rows, err := h.db.Query(`SELECT outcome_category, http_status FROM quota_ledger WHERE run_id = ? AND operation_type = 'playlist_items_list' ORDER BY id`, runID)
	require.NoError(t, err)
	defer rows.Close()
	var out []ledgerRow
	for rows.Next() {
		var r ledgerRow
		require.NoError(t, rows.Scan(&r.Category, &r.Status))
		out = append(out, r)
	}
	require.NoError(t, rows.Err())
	return out
}

func (h *isoHarness) transientRows(t *testing.T, runID int64) []failureRow {
	t.Helper()
	var out []failureRow
	rows, err := h.db.Query(`SELECT id, run_id, channel_id, occurred_at, category, operation, COALESCE(http_status,0), COALESCE(reason,'') FROM discovery_source_failure WHERE run_id = ? AND category = 'transient' ORDER BY id`, runID)
	require.NoError(t, err)
	defer rows.Close()
	for rows.Next() {
		var r failureRow
		require.NoError(t, rows.Scan(&r.ID, &r.RunID, &r.Channel, &r.At, &r.Category, &r.Op, &r.Status, &r.Reason))
		out = append(out, r)
	}
	require.NoError(t, rows.Err())
	return out
}

var ok200 = ledgerRow{"success", sql.NullInt64{Int64: 200, Valid: true}}

// T1: a reset mid-body on page 2 of B is retried and recovered.
func TestT1ResetMidBodyIsRetried(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"}, []string{"vB2"})}, 1000).fast(t)
	h.script('B', 2, faultResetMidBody)
	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 1, res.SourcesCompleted)
	require.Equal(t, 3, h.requests('B'), "page 1, page 2, page 2 retry")
	require.Equal(t, []ledgerRow{ok200, ok200, ok200}, h.playlistLedger(t, h.runID), "a 2xx whose body failed is success/200 (ADR-032 rule 4)")
	require.Empty(t, h.failureRows(t))
	require.Equal(t, 1, h.videoCount(t, "vB2"))
	require.True(t, h.channel(t, chID('B')).floor.Valid)
	require.Contains(t, h.logs.String(), "discovery: read retried")
}

// T2: an attempt that stalls past the deadline is a transport fault, retried;
// the run is not interrupted.
func TestT2StallPastDeadlineIsRetried(t *testing.T) {
	for name, tc := range map[string]struct {
		f     fault
		first ledgerRow
	}{
		"before headers": {faultStallBeforeHeaders, ledgerRow{Category: "transient"}},
		"mid-body":       {faultStallMidBody, ok200},
	} {
		t.Run(name, func(t *testing.T) {
			h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"})}, 1000).fast(t)
			h.script('B', 1, tc.f)
			res, err := h.run()
			require.NoError(t, err)
			require.Equal(t, 1, res.SourcesCompleted)
			require.Equal(t, 2, h.requests('B'))
			require.Equal(t, []ledgerRow{tc.first, ok200}, h.playlistLedger(t, h.runID))
			require.Empty(t, h.failureRows(t))
			require.Equal(t, 1, h.videoCount(t, "vB1"))
		})
	}
}

// T3: B page 2 fails twice: B is skipped with one transient row, page 1 stays
// committed, the floor does not move, later channels are scanned. The next run
// polls B again and does not admit page 1 twice.
func TestT3TransientSkipKeepsPageOneAndPollsAgain(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"}, []string{"vB2"}), okSpec('C', []string{"vC1"})}, 1000).fast(t)
	h.script('B', 2, faultResetBeforeHeaders, faultStallBeforeHeaders)
	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 2, res.SourcesAttempted)
	require.Equal(t, 1, res.SourcesCompleted)
	require.Equal(t, 1, res.SourcesFailedLocal)
	require.Equal(t, 2, res.VideosDiscovered)
	require.Equal(t, 3, h.requests('B'), "no further B request after the retry")
	rows := h.transientRows(t, h.runID)
	require.Len(t, rows, 1)
	require.Equal(t, chID('B'), rows[0].Channel)
	require.Zero(t, rows[0].Status, "transport fault: NULL status")
	require.Equal(t, 1, h.videoCount(t, "vB1"))
	require.False(t, h.channel(t, chID('B')).floor.Valid)
	require.Equal(t, 1, h.videoCount(t, "vC1"))
	outcomeIs(t, h.scanOutcome(t), "completed")
	require.Contains(t, h.logs.String(), "category=transient")

	first := h.runID
	h.runID = h.newRun(t)
	res, err = h.run()
	require.NoError(t, err)
	require.Equal(t, 1, res.VideosDiscovered, "only vB2 is new")
	var origin int64
	require.NoError(t, h.db.QueryRow(`SELECT discovered_in_run_id FROM video WHERE video_id='vB1'`).Scan(&origin))
	require.Equal(t, first, origin)
	require.True(t, h.channel(t, chID('B')).floor.Valid)
}

// T4: provider categories. 503 twice is skipped with status and reason; 429
// then 200 recovers; quota, forbidden and notFound are never retried.
func TestT4ProviderFaultCategories(t *testing.T) {
	t.Run("503 then 503", func(t *testing.T) {
		h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"}), okSpec('C', []string{"vC1"})}, 1000).fast(t)
		h.script('B', 1, fault503, fault503)
		_, err := h.run()
		require.NoError(t, err)
		rows := h.transientRows(t, h.runID)
		require.Len(t, rows, 1)
		require.Equal(t, 503, rows[0].Status)
		require.Equal(t, "backendError", rows[0].Reason)
		led := h.playlistLedger(t, h.runID)
		require.Equal(t, "transient", led[0].Category)
		require.Equal(t, "transient", led[1].Category)
	})
	t.Run("429 then 200", func(t *testing.T) {
		h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"})}, 1000).fast(t)
		h.script('B', 1, fault429)
		res, err := h.run()
		require.NoError(t, err)
		require.Equal(t, 1, res.SourcesCompleted)
		require.Equal(t, 2, h.requests('B'))
	})
	for name, f := range map[string]fault{"403 quotaExceeded": fault403Quota, "403 forbidden": fault403Forbidden, "404 notFound": fault404NotFound} {
		t.Run(name, func(t *testing.T) {
			h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"})}, 1000).fast(t)
			h.script('B', 1, f)
			_, _ = h.run()
			require.Equal(t, 1, h.requests('B'), "never retried")
			require.Empty(t, h.transientRows(t, h.runID))
		})
	}
}

// T5: three consecutive channels failing twice stop the scan with a
// transport diagnostic; cut_short; no enrichment request; the first
// channel's page stays committed. A permanent 404 in between resets the count.
func TestT5OutageStop(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('Z', []string{"vZ1"}), okSpec('A', []string{"vA1"}), okSpec('B', []string{"vB1"}), okSpec('C', []string{"vC1"}), okSpec('D', []string{"vD1"})}, 1000).fast(t)
	for _, c := range []byte("ABC") {
		h.script(c, 1, faultResetBeforeHeaders, faultResetBeforeHeaders)
	}
	_, err := h.run()
	require.ErrorIs(t, err, ErrDiscoveryReadOutage)
	require.Equal(t, "diag:v1 phase=discovery operation=discover code=transport_error", diag.Reason(err, "discovery phase failed"))
	outcomeIs(t, h.scanOutcome(t), "cut_short")
	require.Zero(t, h.videoCalls, "no enrichment after an outage stop")
	require.Equal(t, 0, h.requests('D'))
	require.Equal(t, 1, h.videoCount(t, "vZ1"), "work found before the outage is saved")
	require.Len(t, h.transientRows(t, h.runID), 3)
	require.Contains(t, h.logs.String(), "discovery: read outage, scan stopped")

	t.Run("a permanent 404 resets the count", func(t *testing.T) {
		h := newIsoHarness(t, []srcSpec{okSpec('A', []string{"vA1"}), okSpec('B', []string{"vB1"}), notFoundSpec('P', 1, []string{"vP1"}), okSpec('C', []string{"vC1"}), okSpec('D', []string{"vD1"}), okSpec('E', []string{"vE1"})}, 1000).fast(t)
		for _, c := range []byte("ABCD") {
			h.script(c, 1, fault503, fault503)
		}
		res, err := h.run()
		require.NoError(t, err)
		require.Equal(t, 1, res.SourcesCompleted)
		require.Equal(t, 1, h.videoCount(t, "vE1"))
	})
}

// T7: the retry budget. With 21 channels each failing once, the first 20 are
// retried and the 21st is not.
func TestT7RetryBudget(t *testing.T) {
	var specs []srcSpec
	letters := "ABCDEFGHIJKLMNOPQRSTU"
	for i := range letters {
		specs = append(specs, okSpec(letters[i], []string{"v" + string(letters[i])}))
	}
	h := newIsoHarness(t, specs, 1000).fast(t)
	for i := range letters {
		h.script(letters[i], 1, fault503)
	}
	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 20, res.SourcesCompleted)
	require.Equal(t, 1, res.SourcesFailedLocal)
	total := 0
	for i := range letters {
		total += h.requests(letters[i])
	}
	require.Equal(t, 21+20, total)
	require.Equal(t, 1, h.requests('U'), "the 21st failure is not retried")
	require.Len(t, h.transientRows(t, h.runID), 1)
}

// T8: a retry refused by local quota is a quota stop, not a transient skip.
func TestT8RetryRefusedByQuota(t *testing.T) {
	// subscriptions + channels + B's first attempt = 3 units.
	h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"})}, 3).fast(t)
	h.script('B', 1, fault503)
	res, err := h.run()
	require.NoError(t, err)
	require.True(t, res.ScanStopped)
	require.Equal(t, 1, h.requests('B'))
	require.Empty(t, h.transientRows(t, h.runID))
	outcomeIs(t, h.scanOutcome(t), "cut_short")
}

// T12: AC8 with two channels that both fail transiently twice, after their
// first pages were committed.
func TestT12AllTransientTwoChannelsIsNoSourceScanned(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('A', []string{"vA1"}, []string{"vA2"}), okSpec('B', []string{"vB1"}, []string{"vB2"})}, 1000).fast(t)
	h.script('A', 2, fault503, fault503)
	h.script('B', 2, fault503, fault503)
	_, err := h.run()
	require.ErrorIs(t, err, ErrNoSourceScanned)
	require.Equal(t, 1, h.videoCount(t, "vA1"))
	require.Equal(t, 1, h.videoCount(t, "vB1"))
}

// T19 (§5.5, mandatory): a resumed execution skips channels the run already
// finished, lists the interrupted one again from page 1, and a fresh run
// lists every channel. A channel completed with an undated first-use item is
// not marked.
func TestT19ResumeSkipsFinishedChannels(t *testing.T) {
	now := time.Now().UTC()
	undated := playlistItemJSON("vDdated", "t", chID('D'), now.Add(-time.Hour))
	undatedOnly := playlistItemJSON("vDundated", "t", chID('D'), now.Add(-time.Hour))
	delete(undatedOnly["contentDetails"].(map[string]any), "videoPublishedAt")
	d := srcSpec{id: chID('D'), pageItems: [][]map[string]any{{undated, undatedOnly}}}
	h := newIsoHarness(t, []srcSpec{okSpec('A', []string{"vA1"}), okSpec('B', []string{"vB1"}), d, okSpec('C', []string{"vC1"}, []string{"vC2"})}, 1000).fast(t)
	ctx, cancel := context.WithCancel(context.Background())
	h.script('C', 2, faultStallBeforeHeaders)
	go func() {
		for h.requests('C') < 2 {
			time.Sleep(5 * time.Millisecond)
		}
		cancel() // shutdown while C page 2 is in flight
	}()
	h.engine.policy.AttemptDeadline = 10 * time.Second
	_, err := h.engine.RunBound(ctx, h.runID, h.binding)
	require.Error(t, err)
	require.Error(t, ctx.Err(), "interrupted by the run's context")

	mark := func(c byte) sql.NullInt64 {
		var v sql.NullInt64
		require.NoError(t, h.db.QueryRow(`SELECT last_completed_scan_run_id FROM channel WHERE channel_id = ?`, chID(c)).Scan(&v))
		return v
	}
	require.Equal(t, h.runID, mark('A').Int64)
	require.Equal(t, h.runID, mark('B').Int64)
	require.False(t, mark('C').Valid)
	require.False(t, mark('D').Valid, "an undated item keeps D unmarked")
	floorA, floorB := h.channel(t, chID('A')).floor, h.channel(t, chID('B')).floor
	reqA, reqB, reqC, reqD := h.requests('A'), h.requests('B'), h.requests('C'), h.requests('D')

	res, err := h.engine.RunBound(context.Background(), h.runID, h.binding)
	require.NoError(t, err)
	require.Equal(t, reqA, h.requests('A'), "A is not listed again")
	require.Equal(t, reqB, h.requests('B'))
	require.Equal(t, reqC+2, h.requests('C'), "C is listed again from page 1")
	require.Equal(t, reqD+1, h.requests('D'), "unmarked D is listed again")
	require.Equal(t, 4, res.SourcesAttempted)
	require.Equal(t, 4, res.SourcesCompleted)
	require.Equal(t, floorA, h.channel(t, chID('A')).floor)
	require.Equal(t, floorB, h.channel(t, chID('B')).floor)
	require.Equal(t, 1, h.videoCount(t, "vC2"))

	h.runID = h.newRun(t)
	_, err = h.run()
	require.NoError(t, err)
	require.Equal(t, reqA+1, h.requests('A'), "a fresh run lists A as usual")
	require.Equal(t, reqB+1, h.requests('B'))
}

// T23 (F4): channels that failed transiently in the previous production run
// are neutral for the outage counter.
func TestT23ChronicChannelsDoNotStopTheRun(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('X', []string{"vX1"}), okSpec('Y', []string{"vY1"}), okSpec('Z', []string{"vZ1"}), okSpec('W', []string{"vW1"})}, 1000).fast(t)
	for _, c := range []byte("XYZ") {
		h.script(c, 1, fault503, fault503)
	}
	_, err := h.run()
	require.ErrorIs(t, err, ErrDiscoveryReadOutage, "the first time, three channels are an outage")

	h.runID = h.newRun(t)
	for _, c := range []byte("XYZ") {
		h.script(c, 1, fault503, fault503)
	}
	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 3, res.SourcesFailedLocal)
	require.Equal(t, 1, h.videoCount(t, "vW1"))

	t.Run("new channels still stop it; a chronic one between neither resets nor advances", func(t *testing.T) {
		h := newIsoHarness(t, []srcSpec{okSpec('X', []string{"vX1"}), okSpec('N', []string{"vN1"}), okSpec('O', []string{"vO1"}), okSpec('P', []string{"vP1"}), okSpec('Q', []string{"vQ1"})}, 1000).fast(t)
		prev := h.runID
		_, err := h.db.Exec(`UPDATE run SET discovery_scan_outcome='completed' WHERE id=?`, prev)
		require.NoError(t, err)
		_, err = h.db.Exec(`INSERT INTO discovery_source_failure (run_id, channel_id, occurred_at, category, operation) VALUES (?, ?, '2026-12-01T00:00:00Z', 'transient', 'playlist_items_list')`, prev, chID('X'))
		require.NoError(t, err)
		h.runID = h.newRun(t)
		for _, c := range []byte("NXOP") {
			h.script(c, 1, fault503, fault503)
		}
		_, err = h.run()
		require.ErrorIs(t, err, ErrDiscoveryReadOutage)
		require.Equal(t, 0, h.requests('Q'))
	})
}

// T24 (F5): an existing undated video is known, not unresolved.
func TestT24ExistingUndatedItemIsNotUnresolved(t *testing.T) {
	now := time.Now().UTC()
	existing := playlistItemJSON("vOld", "t", chID('A'), now.Add(-time.Hour))
	delete(existing["contentDetails"].(map[string]any), "videoPublishedAt")
	fresh := playlistItemJSON("vNew", "t", chID('A'), now.Add(-time.Hour))
	delete(fresh["contentDetails"].(map[string]any), "videoPublishedAt")
	h := newIsoHarness(t, []srcSpec{{id: chID('A'), pageItems: [][]map[string]any{{existing, fresh}}}}, 1000).fast(t)
	other := h.newRun(t)
	_, err := h.db.Exec(`INSERT INTO video (video_id, channel_id, discovered_in_run_id, processing_state, final_outcome) VALUES ('vOld', ?, ?, 'not_yet_evaluated', 'not_yet_evaluated')`, chID('A'), other)
	require.NoError(t, err)
	_, err = h.run()
	require.NoError(t, err)
	require.Contains(t, h.logs.String(), "undated_uploads=1")
	var origin int64
	require.NoError(t, h.db.QueryRow(`SELECT discovered_in_run_id FROM video WHERE video_id='vOld'`).Scan(&origin))
	require.Equal(t, other, origin)
	require.Equal(t, 0, h.videoCount(t, "vNew"))
}

// T25 (F6): a page with nothing to write opens no transaction; a completed
// channel's last page opens exactly one; a skipped channel opens none.
func TestT25PageTransactionsOnlyWhenThereIsSomethingToWrite(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('A', []string{"vA1"}, []string{"vA2"}, []string{"vA3"}), notFoundSpec('B', 2, []string{"vB1"}, []string{"vB2"})}, 1000).fast(t)
	future := time.Now().UTC().Add(time.Hour)
	_, err := h.db.Exec(`INSERT INTO channel (channel_id, channel_name, last_discovered_at, total_discovered) VALUES (?, 'A', ?, 3), (?, 'B', ?, 1)`, chID('A'), future, chID('B'), future)
	require.NoError(t, err)
	var begins atomic.Int32
	base := h.engine.beginTx
	h.engine.beginTx = func(ctx context.Context) (*sql.Tx, error) { begins.Add(1); return base(ctx) }
	res, err := h.run()
	require.NoError(t, err)
	require.Zero(t, res.VideosDiscovered)
	require.EqualValues(t, 1, begins.Load(), "only A's last page writes (its completion mark)")
	var mark sql.NullInt64
	require.NoError(t, h.db.QueryRow(`SELECT last_completed_scan_run_id FROM channel WHERE channel_id = ?`, chID('A')).Scan(&mark))
	require.Equal(t, h.runID, mark.Int64)
	require.True(t, h.channel(t, chID('A')).floor.Valid)
}

// T14 (engine part): Stop while a read is stalled ends promptly with the
// run's cancellation, not a timeout, and is never retried.
func TestT14CancellationDuringStallIsNotRetried(t *testing.T) {
	h := newIsoHarness(t, []srcSpec{okSpec('B', []string{"vB1"})}, 1000).fast(t)
	h.engine.policy.AttemptDeadline = 10 * time.Second
	h.script('B', 1, faultStallBeforeHeaders)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// Cancel only once the stub holds the stalled request, so the cancel
	// always lands during the stall rather than before the read starts.
	go func() {
		for h.requests('B') < 1 && ctx.Err() == nil {
			time.Sleep(5 * time.Millisecond)
		}
		cancel()
	}()
	start := time.Now()
	_, err := h.engine.RunBound(ctx, h.runID, h.binding)
	require.Less(t, time.Since(start), 3*time.Second)
	require.Equal(t, 1, h.requests('B'))
	require.Empty(t, h.transientRows(t, h.runID))
	var te *youtube.ReadTransportError
	require.ErrorAs(t, err, &te)
	require.True(t, te.Canceled, "the caller's cancellation, not an attempt timeout")
	require.False(t, youtube.IsTransientRead(err))
}

// §5.2 own in-window item rule: a channel with a stored scan point that
// completes with only a foreign upload and an upload known from another run
// gets its completion mark, but its scan point does not move.
func TestScanPointStaysWithoutAnOwnInWindowItem(t *testing.T) {
	now := time.Now().UTC()
	foreign := playlistItemJSON("vForeign", "t", chID('C'), now.Add(-time.Hour))
	known := playlistItemJSON("vKnownOld", "t", chID('K'), now.Add(-time.Hour))
	h := newIsoHarness(t, []srcSpec{{id: chID('K'), pageItems: [][]map[string]any{{foreign, known}}}}, 1000).fast(t)
	floor := now.Add(-48 * time.Hour).Truncate(time.Second)
	_, err := h.db.Exec(`INSERT INTO channel (channel_id, channel_name, last_discovered_at, total_discovered) VALUES (?, 'K', ?, 1)`, chID('K'), floor)
	require.NoError(t, err)
	other := h.newRun(t)
	_, err = h.db.Exec(`INSERT INTO video (video_id, channel_id, discovered_in_run_id, processing_state, final_outcome) VALUES ('vKnownOld', ?, ?, 'not_yet_evaluated', 'not_yet_evaluated')`, chID('K'), other)
	require.NoError(t, err)

	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 1, res.SourcesCompleted)
	require.Equal(t, 1, res.VideosDiscovered, "only the foreign upload is new")
	row := h.channel(t, chID('K'))
	require.True(t, row.floor.Valid)
	require.True(t, row.floor.Time.Equal(floor), "scan point moved to %v without an own in-window item", row.floor.Time)
	var mark sql.NullInt64
	require.NoError(t, h.db.QueryRow(`SELECT last_completed_scan_run_id FROM channel WHERE channel_id = ?`, chID('K')).Scan(&mark))
	require.Equal(t, h.runID, mark.Int64, "the completed channel is still marked")
}
