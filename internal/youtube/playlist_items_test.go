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
