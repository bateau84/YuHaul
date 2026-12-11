package discovery

import (
	"context"
	"time"

	"github.com/bateau84/YuHaul/internal/youtube"
)

// persist admits videos as one uploads page of their channel through the
// production page transaction (admitPage). Tests that exercise the page write
// directly use it.
func (e *Engine) persist(ctx context.Context, runID int64, runStart time.Time, videos []*discoveredVideo) error {
	if len(videos) == 0 {
		return nil
	}
	items := make([]youtube.PlaylistItem, 0, len(videos))
	for _, v := range videos {
		items = append(items, youtube.PlaylistItem{VideoID: v.VideoID, ChannelID: v.ChannelID, Title: v.Title,
			PublishedAt: v.PublishedAt, VideoPublishedAt: v.PublishedAt, VideoPublishedAtValid: true, ThumbnailURL: v.ThumbnailURL})
	}
	scan := &channelScan{ch: youtube.Channel{ID: videos[0].ChannelID, Title: videos[0].ChannelName}}
	_, err := e.admitPage(ctx, runID, runStart, scan, items, false)
	return err
}
