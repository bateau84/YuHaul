package youtube

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"golang.org/x/oauth2"
)

// A first-use discovery scan decides by the video's own publication time, so
// the parser must report it apart from the playlist insertion time, say when it
// is not usable, and keep costing one unit per page.
func TestListPlaylistItemsReportsVideoPublicationTimeApartFromInsertionTime(t *testing.T) {
	const body = `{"items":[
	 {"snippet":{"publishedAt":"2026-12-01T10:00:00Z","resourceId":{"videoId":"dated"}},"contentDetails":{"videoId":"dated","videoPublishedAt":"2020-01-02T03:04:05.678Z"}},
	 {"snippet":{"publishedAt":"2026-12-01T10:00:00Z","resourceId":{"videoId":"absent"}},"contentDetails":{"videoId":"absent"}},
	 {"snippet":{"publishedAt":"2026-12-01T10:00:00Z","resourceId":{"videoId":"no-details"}}},
	 {"snippet":{"publishedAt":"2026-12-01T10:00:00Z","resourceId":{"videoId":"garbled"}},"contentDetails":{"videoPublishedAt":"yesterday"}},
	 {"snippet":{"publishedAt":"2026-12-01T10:00:00Z","resourceId":{"videoId":"empty"}},"contentDetails":{"videoPublishedAt":""}}
	],"nextPageToken":"next"}`

	var query map[string][]string
	var cost []int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		query = r.URL.Query()
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	c := NewClient(context.Background(), &oauth2.Token{AccessToken: "test"},
		WithBaseURL(srv.URL), WithHTTPClient(srv.Client()),
		WithRecorder(func(_ context.Context, op Operation, calls int) error {
			require.Equal(t, OpPlaylistItemsList, op)
			cost = append(cost, calls)
			return nil
		}))

	items, next, err := c.ListPlaylistItems(context.Background(), "UUx", "")
	require.NoError(t, err)
	require.Equal(t, "next", next)
	require.Len(t, items, 5)

	require.Equal(t, []string{"snippet,contentDetails"}, query["part"], "one request carries both parts")
	require.Equal(t, []int{1}, cost, "adding contentDetails costs the same single unit")

	insertion := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	for _, it := range items {
		require.True(t, it.PublishedAt.Equal(insertion), "%s: PublishedAt stays the insertion time", it.VideoID)
	}
	require.True(t, items[0].VideoPublishedAtValid)
	require.True(t, items[0].VideoPublishedAt.Equal(time.Date(2020, 1, 2, 3, 4, 5, 678000000, time.UTC)))
	for _, it := range items[1:] {
		require.False(t, it.VideoPublishedAtValid, "%s: no usable publication time", it.VideoID)
		require.True(t, it.VideoPublishedAt.IsZero(), "%s: the insertion time is never substituted", it.VideoID)
	}
}

// contentDetails is optional evidence. However it is malformed, the page must
// decode exactly as the snippet alone would have decoded it, every item keeps
// its legacy fields, and the item simply has no usable publication time. A
// publication time is trusted only when contentDetails does not contradict the
// item's own video.
func TestListPlaylistItemsOptionalContentDetailsNeverChangesTheLegacyItem(t *testing.T) {
	const (
		insertion = `"publishedAt":"2026-12-01T10:00:00Z"`
		old       = `"videoPublishedAt":"2001-02-03T04:05:06Z"`
	)
	cases := []struct {
		name, details string
		valid         bool
	}{
		{"absent", ``, false},
		{"null", `"contentDetails":null`, false},
		{"string", `"contentDetails":"x"`, false},
		{"number", `"contentDetails":7`, false},
		{"array", `"contentDetails":[1]`, false},
		{"empty object", `"contentDetails":{}`, false},
		{"numeric date", `"contentDetails":{"videoPublishedAt":1700000000}`, false},
		{"object date", `"contentDetails":{"videoPublishedAt":{"a":1}}`, false},
		{"null date", `"contentDetails":{"videoPublishedAt":null}`, false},
		{"bool date", `"contentDetails":{"videoPublishedAt":true}`, false},
		{"unparseable date", `"contentDetails":{"videoPublishedAt":"soon"}`, false},
		{"numeric video id", `"contentDetails":{"videoId":5,` + old + `}`, false},
		{"null video id", `"contentDetails":{"videoId":null,` + old + `}`, false},
		{"empty video id", `"contentDetails":{"videoId":"",` + old + `}`, false},
		{"conflicting video id", `"contentDetails":{"videoId":"other",` + old + `}`, false},
		{"repeated date key", `"contentDetails":{"videoPublishedAt":"2001-02-03T04:05:06Z","videoPublishedAt":"2030-01-01T00:00:00Z"}`, false},
		{"repeated id key", `"contentDetails":{"videoId":"subject","videoId":"subject",` + old + `}`, false},
		{"repeated contentDetails, last matches", `"contentDetails":{"videoId":"other","videoPublishedAt":"2001-02-03T04:05:06Z"},"contentDetails":{"videoId":"subject","videoPublishedAt":"2001-02-03T04:05:06Z"}`, false},
		{"repeated contentDetails, both agree", `"contentDetails":{` + old + `},"contentDetails":{` + old + `}`, false},
		{"contentDetails repeated in another case", `"contentDetails":{` + old + `},"ContentDetails":{"videoPublishedAt":"2030-01-01T00:00:00Z"}`, false},
		{"contentDetails only in another case", `"contentdetails":{` + old + `}`, false},
		{"date repeated in another case", `"contentDetails":{` + old + `,"VideoPublishedAt":"2030-01-01T00:00:00Z"}`, false},
		{"date only in another case", `"contentDetails":{"videopublishedat":"2001-02-03T04:05:06Z"}`, false},
		{"matching video id", `"contentDetails":{"videoId":"subject",` + old + `}`, true},
		{"no video id", `"contentDetails":{` + old + `}`, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			details := ""
			if tc.details != "" {
				details = "," + tc.details
			}
			// The same response carries a well-formed peer on each side.
			body := `{"items":[
			 {"snippet":{` + insertion + `,"title":"first","resourceId":{"videoId":"before"}},"contentDetails":{"videoPublishedAt":"2020-01-01T00:00:00Z"}},
			 {"snippet":{` + insertion + `,"title":"subject","channelId":"UCx","resourceId":{"videoId":"subject"}}` + details + `},
			 {"snippet":{` + insertion + `,"title":"last","resourceId":{"videoId":"after"}},"contentDetails":{"videoPublishedAt":"2021-01-01T00:00:00Z"}}
			],"nextPageToken":"more"}`
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(body)) }))
			t.Cleanup(srv.Close)
			c := NewClient(context.Background(), &oauth2.Token{AccessToken: "test"}, WithBaseURL(srv.URL), WithHTTPClient(srv.Client()))

			items, next, err := c.ListPlaylistItems(context.Background(), "UUx", "")
			require.NoError(t, err, "optional evidence must never fail the page")
			require.Equal(t, "more", next)
			require.Len(t, items, 3)
			require.Equal(t, []string{"before", "subject", "after"}, []string{items[0].VideoID, items[1].VideoID, items[2].VideoID})

			insertionTime := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
			for _, it := range items {
				require.True(t, it.PublishedAt.Equal(insertionTime), "%s: legacy insertion time unchanged", it.VideoID)
			}
			require.Equal(t, "subject", items[1].Title)
			require.Equal(t, "UCx", items[1].ChannelID)
			require.True(t, items[0].VideoPublishedAtValid && items[2].VideoPublishedAtValid, "valid peers keep their dates")
			require.Equal(t, tc.valid, items[1].VideoPublishedAtValid)
			if !tc.valid {
				require.True(t, items[1].VideoPublishedAt.IsZero(), "no substituted time")
			}
		})
	}
}
