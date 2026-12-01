package discovery

import (
	"context"
	"database/sql"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/bateau84/YuHaul/internal/lookback"
)

// Tests for the initial upload lookback applied to a channel's first scan
// (BR-002 AC12 and AC13). They run the production RunBound path against a fake
// YouTube API with a fixed run clock, so the bound is exact.

// lbClock is the fake run start. The engine reads it once per run.
type lbClock struct{ at time.Time }

func newLookbackHarness(t *testing.T, setting string, limit int, specs ...srcSpec) (*isoHarness, *lbClock) {
	t.Helper()
	h := newIsoHarness(t, specs, limit)
	clock := &lbClock{at: time.Now().UTC().Truncate(time.Second)}
	h.engine.now = func() time.Time { return clock.at }
	if setting != "" {
		saveLookbackRow(t, h.db, setting)
	}
	return h, clock
}

func saveLookbackRow(t *testing.T, db *sql.DB, value string) {
	t.Helper()
	_, err := db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, lookback.SettingKey, value)
	require.NoError(t, err)
}

func seedWatermark(t *testing.T, db *sql.DB, channelID string, at time.Time) {
	t.Helper()
	_, err := db.Exec(`INSERT INTO channel (channel_id, channel_name, first_discovered_at, last_discovered_at, total_discovered) VALUES (?, 'seeded', ?, ?, 1)`,
		channelID, at.UTC(), at.UTC())
	require.NoError(t, err)
}

// item is one uploads-playlist item: when it was added to the playlist and when
// the video was published. pub "" omits contentDetails.videoPublishedAt.
func item(channel byte, id string, added time.Time, pub time.Time) map[string]any {
	return playlistItemWithTimes(id, "Title "+id, chID(channel), added, pub)
}

func undatedItem(channel byte, id string, added time.Time) map[string]any {
	it := item(channel, id, added, added)
	it["contentDetails"] = map[string]any{"videoId": id}
	return it
}

func garbledItem(channel byte, id string, added time.Time) map[string]any {
	it := item(channel, id, added, added)
	it["contentDetails"] = map[string]any{"videoId": id, "videoPublishedAt": "last tuesday"}
	return it
}

func itemSpec(c byte, pages ...[]map[string]any) srcSpec {
	return srcSpec{id: chID(c), pageItems: pages}
}

func (h *isoHarness) setItems(c byte, pages ...[]map[string]any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.specs["UU"+strings.Repeat(string(c), 22)]
	s.pageItems = pages
	h.specs[s.playlist()] = s
}

func (h *isoHarness) imported(t *testing.T) []string {
	t.Helper()
	rows, err := h.db.Query(`SELECT video_id FROM video ORDER BY video_id`)
	require.NoError(t, err)
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		require.NoError(t, rows.Scan(&id))
		out = append(out, id)
	}
	require.NoError(t, rows.Err())
	sort.Strings(out)
	return out
}

func bound(t *testing.T, setting string, at time.Time) time.Time {
	t.Helper()
	l := lookback.Default
	if setting != "" {
		var err error
		l, err = lookback.Parse(setting)
		require.NoError(t, err)
	}
	b, err := l.Bound(at)
	require.NoError(t, err)
	return b
}

func TestFirstScanImportsByVideoPublicationTimeAtAndAfterTheBound(t *testing.T) {
	for name, setting := range map[string]string{
		"default one year":     "",
		"saved 36 hours":       "36 hours",
		"30 days and 24 hours": "30 days and 24 hours",
	} {
		t.Run(name, func(t *testing.T) {
			h, clock := newLookbackHarness(t, setting, 1000, srcSpec{id: chID('A')})
			b := bound(t, setting, clock.at)
			recent := clock.at.Add(-time.Minute)
			ancient := clock.at.AddDate(-30, 0, 0)
			h.setItems('A',
				// Page 1 holds only out-of-window publications, yet page 2 is still read.
				[]map[string]any{
					item('A', "before-bound", recent, b.Add(-time.Nanosecond)),
					item('A', "old-publication-new-insertion", recent, ancient),
				},
				[]map[string]any{
					item('A', "at-bound", ancient, b),
					item('A', "new-publication-old-insertion", ancient, recent),
					item('A', "after-bound", recent, b.Add(time.Nanosecond)),
				})

			res, err := h.run()
			require.NoError(t, err)
			require.False(t, res.ScanStopped)
			require.Equal(t, 2, h.requests('A'), "every page is read; the lookback limits imports, not pages")
			require.Equal(t, []string{"after-bound", "at-bound", "new-publication-old-insertion"}, h.imported(t))
			require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at), "a complete first scan saves the run start")
		})
	}
}

func TestEstablishedChannelKeepsTheInsertionRuleAndIgnoresTheLookback(t *testing.T) {
	h, clock := newLookbackHarness(t, "garbage", 1000, srcSpec{id: chID('A')})
	// An unreadable setting must not stop a run in which no channel is first-use.
	w := clock.at.Add(-2 * time.Hour)
	seedWatermark(t, h.db, chID('A'), w)
	ancient := clock.at.AddDate(-5, 0, 0)
	h.setItems('A', []map[string]any{
		item('A', "added-after-watermark-published-long-ago", clock.at.Add(-time.Hour), ancient),
		undatedItem('A', "added-after-watermark-undated", clock.at.Add(-time.Hour)),
		item('A', "added-at-watermark", w, clock.at.Add(-time.Minute)),
		item('A', "added-before-watermark-published-recently", w.Add(-time.Second), clock.at.Add(-time.Minute)),
	})

	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 1, res.SourcesCompleted)
	require.Equal(t, []string{"added-after-watermark-published-long-ago", "added-after-watermark-undated"}, h.imported(t))
	require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at), "an established channel advances as before")
}

func TestOneRunAppliesTheBoundOnlyToFirstUseChannels(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')}, srcSpec{id: chID('B')})
	seedWatermark(t, h.db, chID('A'), clock.at.Add(-2*time.Hour))
	ancient := clock.at.AddDate(-5, 0, 0)
	h.setItems('A', []map[string]any{item('A', "a-established", clock.at.Add(-time.Hour), ancient)})
	h.setItems('B', []map[string]any{item('B', "b-first-use", clock.at.Add(-time.Hour), ancient)})

	_, err := h.run()
	require.NoError(t, err)
	require.Equal(t, []string{"a-established"}, h.imported(t))
	require.False(t, h.channel(t, chID('B')).exists, "an all-old first scan saves no scan point")
}

func TestUndatedFirstScanUploadKeepsTheScanPointUntilItIsDated(t *testing.T) {
	for name, undated := range map[string]func(byte, string, time.Time) map[string]any{
		"missing date":  undatedItem,
		"unusable date": garbledItem,
	} {
		t.Run(name, func(t *testing.T) {
			h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
			added := clock.at.Add(-time.Hour)
			h.setItems('A', []map[string]any{
				item('A', "dated", added, clock.at.AddDate(0, -1, 0)),
				undated('A', "undated", added),
			})

			res, err := h.run()
			require.NoError(t, err)
			require.Equal(t, 1, res.SourcesCompleted)
			require.Equal(t, []string{"dated"}, h.imported(t), "the insertion time is never used in place of a publication date")
			row := h.channel(t, chID('A'))
			require.True(t, row.exists)
			require.False(t, row.floor.Valid, "a complete scan must not save a scan point past an undated upload")
			out := h.logs.String()
			require.Contains(t, out, "undated_uploads=1")
			require.NotContains(t, out, chID('A'))
			require.NotContains(t, out, "undated\"", "no video ID in the log")

			// YouTube dates the upload; the next run imports it and saves the point.
			clock.at = clock.at.Add(time.Hour)
			h.runID = h.newRun(t)
			h.setItems('A', []map[string]any{
				item('A', "dated", added, clock.at.AddDate(0, -1, 0)),
				item('A', "undated", added, clock.at.AddDate(0, -2, 0)),
			})
			_, err = h.run()
			require.NoError(t, err)
			require.Equal(t, []string{"dated", "undated"}, h.imported(t))
			require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at))
		})
	}
}

func TestUndatedUploadThatIsAlreadyKnownDoesNotBlockTheScanPoint(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
	added := clock.at.Add(-time.Hour)
	// Run 1 leaves "known" imported and the channel without a scan point.
	h.setItems('A', []map[string]any{
		item('A', "known", added, clock.at.AddDate(0, -1, 0)),
		undatedItem('A', "stuck", added),
	})
	_, err := h.run()
	require.NoError(t, err)
	require.False(t, h.channel(t, chID('A')).floor.Valid)

	// Run 2: "known" now arrives undated, but it is already imported, so only
	// "stuck" (still undated, unknown) keeps the point back.
	h.runID = h.newRun(t)
	h.setItems('A', []map[string]any{
		undatedItem('A', "known", added),
		item('A', "fresh", added, clock.at.Add(-time.Minute)),
		undatedItem('A', "stuck", added),
	})
	_, err = h.run()
	require.NoError(t, err)
	require.Equal(t, []string{"fresh", "known"}, h.imported(t))
	require.False(t, h.channel(t, chID('A')).floor.Valid, "an unknown undated upload still withholds the point")

	// Run 3: "stuck" is gone from the playlist; "known" alone does not block.
	h.runID = h.newRun(t)
	h.setItems('A', []map[string]any{
		undatedItem('A', "known", added),
		item('A', "newer", added, clock.at.Add(-time.Second)),
	})
	_, err = h.run()
	require.NoError(t, err)
	require.Equal(t, []string{"fresh", "known", "newer"}, h.imported(t))
	require.True(t, h.channel(t, chID('A')).floor.Valid, "a known undated upload is not unseen evidence")
}

func TestCompleteFirstScanWithNothingEligibleSavesNoScanPoint(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
	h.setItems('A', []map[string]any{item('A', "old", clock.at.Add(-time.Hour), clock.at.AddDate(-2, 0, 0))})

	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 1, res.SourcesCompleted)
	require.Empty(t, h.imported(t))
	require.False(t, h.channel(t, chID('A')).exists, "no checkpoint is written for a scan that imports nothing")
	outcomeIs(t, h.scanOutcome(t), "completed")
}

// The user accepted this narrow loss (BR-002 AC16 is not met in this release):
// the first-use bound is not saved, so a first scan that did not finish
// recomputes it from the next run's start, and an upload published in the
// stretch the window moved past, and not yet imported, is not imported.
func TestInterruptedFirstScanRecomputesItsWindowFromTheNextRunStart(t *testing.T) {
	// subscriptions + channels + page 1 = 3 units: page 2 is refused.
	h, clock := newLookbackHarness(t, "", 3, srcSpec{id: chID('A')})
	t0 := clock.at
	added := t0.Add(-time.Hour)
	h.setItems('A',
		[]map[string]any{item('A', "newest", added, t0.AddDate(0, 0, -10))},
		[]map[string]any{
			item('A', "oldest-tail", added, t0.AddDate(-1, 0, 2)), // inside the window at t0 only
			item('A', "inside-both", added, t0.AddDate(0, -6, 0)),
		})

	res, err := h.run()
	require.NoError(t, err)
	require.True(t, res.ScanStopped)
	require.Equal(t, []string{"newest"}, h.imported(t))
	require.False(t, h.channel(t, chID('A')).floor.Valid, "a stopped scan saves no scan point")
	outcomeIs(t, h.scanOutcome(t), "cut_short")

	// Three days later the retry counts back from its own start.
	clock.at = t0.AddDate(0, 0, 3)
	require.NoError(t, h.ledger.SetDailyLimit(context.Background(), 1000))
	h.runID = h.newRun(t)
	res, err = h.run()
	require.NoError(t, err)
	require.False(t, res.ScanStopped)
	require.Equal(t, []string{"inside-both", "newest"}, h.imported(t), "oldest-tail fell out of the moved window")
	require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at))
}

func TestQuotaStopOnAFirstScanKeepsOnlyInWindowItemsAndNoScanPoint(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 3, srcSpec{id: chID('A')})
	added := clock.at.Add(-time.Hour)
	h.setItems('A',
		[]map[string]any{
			item('A', "in-window", added, clock.at.AddDate(0, -1, 0)),
			item('A', "out-of-window", added, clock.at.AddDate(-2, 0, 0)),
		},
		[]map[string]any{item('A', "never-read", added, clock.at.AddDate(0, -1, 0))})

	res, err := h.run()
	require.NoError(t, err)
	require.True(t, res.ScanStopped)
	require.Equal(t, []string{"in-window"}, h.imported(t))
	require.False(t, h.channel(t, chID('A')).floor.Valid)
}

func TestUnusableLookbackSettingStopsAFirstUseRunBeforeAnyUploadsRequest(t *testing.T) {
	for name, stored := range map[string]string{
		"unparseable":     "banana",
		"empty":           "",
		"blank":           "   ",
		"unrepresentable": "9999999 years",
	} {
		t.Run(name, func(t *testing.T) {
			h, clock := newLookbackHarness(t, "placeholder", 1000, srcSpec{id: chID('A')})
			saveLookbackRow(t, h.db, stored)
			h.setItems('A', []map[string]any{item('A', "v", clock.at.Add(-time.Hour), clock.at.Add(-time.Hour))})

			_, err := h.run()
			require.Error(t, err)
			if strings.TrimSpace(stored) != "" {
				require.NotContains(t, err.Error(), stored, "the saved text is never echoed")
			}
			require.Zero(t, h.requests('A'), "no uploads request, so no quota is spent on a scan that cannot be bounded")
			require.Empty(t, h.imported(t), "the default is never substituted for a damaged setting")
			outcomeIs(t, h.scanOutcome(t), "cut_short")
		})
	}
}

// withDetails replaces an item's contentDetails with an arbitrary JSON value.
func withDetails(it map[string]any, details any) map[string]any {
	it["contentDetails"] = details
	return it
}

// malformedEvidence builds three items whose optional publication evidence is
// unusable in different ways, none of which touches the snippet.
func malformedEvidence(channel byte, added time.Time) []map[string]any {
	return []map[string]any{
		// A publication time of the wrong JSON type.
		withDetails(item(channel, "numeric-date", added, added), map[string]any{"videoId": "numeric-date", "videoPublishedAt": 1700000000}),
		// contentDetails of the wrong JSON type altogether.
		withDetails(item(channel, "string-details", added, added), "not an object"),
		// A date for a different video: the item's own video is not dated.
		withDetails(item(channel, "conflicting-id", added, added), map[string]any{"videoId": "someone-else", "videoPublishedAt": "2001-02-03T04:05:06Z"}),
	}
}

// Same response, legacy channel: optional publication evidence, however
// malformed, neither aborts the page nor changes what the insertion rule admits.
func TestMalformedPublicationEvidenceDoesNotChangeAnEstablishedChannelsPage(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
	w := clock.at.Add(-2 * time.Hour)
	seedWatermark(t, h.db, chID('A'), w)
	added := clock.at.Add(-time.Hour)
	page := append(malformedEvidence('A', added),
		item('A', "valid-peer", added, clock.at.AddDate(-3, 0, 0)),
		withDetails(item('A', "at-watermark", w, clock.at), map[string]any{"videoPublishedAt": []int{1}}),
	)
	h.setItems('A', page)

	res, err := h.run()
	require.NoError(t, err, "optional evidence must not fail the page")
	require.Equal(t, 1, res.SourcesCompleted)
	require.Equal(t, []string{"conflicting-id", "numeric-date", "string-details", "valid-peer"}, h.imported(t),
		"every item the insertion rule admits is admitted; the strict tie is unchanged")
	require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at))
}

// First use: malformed or contradictory evidence makes only that item's date
// unresolved. The valid peer is imported, the scan point is not saved, and a
// corrected retry still imports the item the old date would have hidden.
func TestUnresolvedFirstUseEvidenceKeepsPeersAndTheScanPointUntilCorrected(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
	earlier := clock.at.Add(-48 * time.Hour)
	h.setItems('A', append(malformedEvidence('A', earlier),
		item('A', "valid-peer", clock.at.Add(-time.Hour), clock.at.AddDate(0, -1, 0))))

	res, err := h.run()
	require.NoError(t, err)
	require.Equal(t, 1, res.SourcesCompleted)
	require.Equal(t, []string{"valid-peer"}, h.imported(t), "the peer is preserved; nothing is imported on a bad date")
	row := h.channel(t, chID('A'))
	require.True(t, row.exists)
	require.False(t, row.floor.Valid, "a peer's import must not advance the scan point past unresolved items")
	require.Contains(t, h.logs.String(), "undated_uploads=3")

	// YouTube corrects the evidence. The items' insertion times are older than
	// the peer's, so a scan point saved by the first run would have hidden them.
	clock.at = clock.at.Add(time.Hour)
	h.runID = h.newRun(t)
	corrected := func(id string) map[string]any { return item('A', id, earlier, clock.at.AddDate(0, -2, 0)) }
	h.setItems('A', []map[string]any{
		corrected("numeric-date"), corrected("string-details"), corrected("conflicting-id"),
		item('A', "valid-peer", clock.at.Add(-2*time.Hour), clock.at.AddDate(0, -1, 0)),
	})
	_, err = h.run()
	require.NoError(t, err)
	require.Equal(t, []string{"conflicting-id", "numeric-date", "string-details", "valid-peer"}, h.imported(t))
	require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at), "the scan point is saved once nothing is unresolved")
}

func (h *isoHarness) setRawItems(c byte, pages ...string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.specs["UU"+strings.Repeat(string(c), 22)]
	s.rawPages = pages
	h.specs[s.playlist()] = s
}

// rawItem is one playlist item written by hand, so a member can be repeated.
// details is the exact text of the item's contentDetails members (zero, one or
// several "contentDetails":{...} pairs, comma separated).
func rawItem(videoID string, added time.Time, details string) string {
	if details != "" {
		details = "," + details
	}
	return `{"snippet":{"title":"Title ` + videoID + `","channelId":"` + chID('A') + `","publishedAt":"` + added.Format(time.RFC3339Nano) +
		`","resourceId":{"videoId":"` + videoID + `"}}` + details + `}`
}

func detailsFor(videoID string, published time.Time) string {
	return `"contentDetails":{"videoId":"` + videoID + `","videoPublishedAt":"` + published.Format(time.RFC3339Nano) + `"}`
}

// A repeated outer contentDetails member is ambiguous optional evidence: a
// struct decode would keep the last one and import or skip on it silently. Only
// that item's date is unresolved; the valid peer is kept, the scan point is
// withheld, and a corrected retry still imports the item.
func TestRepeatedContentDetailsMemberIsUnresolvedAndRetries(t *testing.T) {
	for name, variant := range map[string]func(string, time.Time, time.Time) string{
		// First names another video, last names this one with a date outside
		// the lookback: trusting the last would call the upload reliably old.
		"first conflicts, last is old": func(id string, added, _ time.Time) string {
			return rawItem(id, added, detailsFor("someone-else", added)+","+detailsFor(id, added.AddDate(-5, 0, 0)))
		},
		"both agree": func(id string, added, inWindow time.Time) string {
			return rawItem(id, added, detailsFor(id, inWindow)+","+detailsFor(id, inWindow))
		},
		"other letter case repeats it": func(id string, added, inWindow time.Time) string {
			return rawItem(id, added, detailsFor(id, inWindow)+","+strings.Replace(detailsFor(id, added.AddDate(-5, 0, 0)), "contentDetails", "ContentDetails", 1))
		},
		"only another letter case": func(id string, added, inWindow time.Time) string {
			return rawItem(id, added, strings.Replace(detailsFor(id, inWindow), "contentDetails", "contentdetails", 1))
		},
	} {
		t.Run(name, func(t *testing.T) {
			h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
			earlier := clock.at.Add(-48 * time.Hour)
			peerAdded := clock.at.Add(-time.Hour)
			inWindow := clock.at.AddDate(0, -2, 0)
			h.setRawItems('A', "["+variant("ambiguous", earlier, inWindow)+","+rawItem("valid-peer", peerAdded, detailsFor("valid-peer", clock.at.AddDate(0, -1, 0)))+"]")

			res, err := h.run()
			require.NoError(t, err, "optional evidence must not fail the page")
			require.Equal(t, 1, res.SourcesCompleted)
			require.Equal(t, []string{"valid-peer"}, h.imported(t))
			require.False(t, h.channel(t, chID('A')).floor.Valid, "the peer must not advance the scan point past the ambiguous item")
			require.Contains(t, h.logs.String(), "undated_uploads=1")

			// Corrected: one contentDetails, in the window. Its insertion time is
			// older than the peer's, so a scan point saved above would hide it.
			clock.at = clock.at.Add(time.Hour)
			h.runID = h.newRun(t)
			h.setRawItems('A', "["+rawItem("ambiguous", earlier, detailsFor("ambiguous", clock.at.AddDate(0, -2, 0)))+","+
				rawItem("valid-peer", peerAdded, detailsFor("valid-peer", clock.at.AddDate(0, -1, 0)))+"]")
			_, err = h.run()
			require.NoError(t, err)
			require.Equal(t, []string{"ambiguous", "valid-peer"}, h.imported(t))
			require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at))
		})
	}
}

// Same response, legacy channel: a repeated contentDetails member changes
// nothing about what the insertion rule admits.
func TestRepeatedContentDetailsMemberDoesNotChangeAnEstablishedChannelsPage(t *testing.T) {
	h, clock := newLookbackHarness(t, "", 1000, srcSpec{id: chID('A')})
	w := clock.at.Add(-2 * time.Hour)
	seedWatermark(t, h.db, chID('A'), w)
	added := clock.at.Add(-time.Hour)
	h.setRawItems('A', "["+
		rawItem("repeated", added, detailsFor("x", added)+","+detailsFor("repeated", added.AddDate(-5, 0, 0)))+","+
		rawItem("at-watermark", w, detailsFor("at-watermark", clock.at))+"]")

	_, err := h.run()
	require.NoError(t, err)
	require.Equal(t, []string{"repeated"}, h.imported(t))
	require.True(t, h.channel(t, chID('A')).floor.Time.Equal(clock.at))
}
