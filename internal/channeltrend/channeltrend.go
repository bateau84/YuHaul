// Package channeltrend owns the owner-set lengths of the two periods the
// Insights channel trend compares (BR-045 AC7, ARS-022 §2.3, §5.4). Only the
// owner changes them (BR-031); YuHaul never adjusts them by itself.
package channeltrend

import (
	"context"
	"fmt"
	"strconv"
)

// Settings keys. An absent row means the default.
const (
	RecentKey  = "channel_trend_recent_days"
	EarlierKey = "channel_trend_earlier_days"
)

// Defaults and inclusive bounds, in days.
const (
	DefaultRecent  = 30
	DefaultEarlier = 90
	MaxRecent      = 365
	MaxEarlier     = 730
)

// Reader reads a setting; an absent key reads as "".
type Reader interface {
	GetSetting(ctx context.Context, key string) (string, error)
}

// Days returns the effective recent and earlier lengths. A saved value that is
// not a whole number within its bounds is an error, never silently replaced by
// the default: only a validated save writes these keys.
func Days(ctx context.Context, r Reader) (recent, earlier int, err error) {
	if recent, err = read(ctx, r, RecentKey, DefaultRecent, MaxRecent); err != nil {
		return 0, 0, err
	}
	if earlier, err = read(ctx, r, EarlierKey, DefaultEarlier, MaxEarlier); err != nil {
		return 0, 0, err
	}
	return recent, earlier, nil
}

func read(ctx context.Context, r Reader, key string, def, maxDays int) (int, error) {
	v, err := r.GetSetting(ctx, key)
	if err != nil {
		return 0, fmt.Errorf("channeltrend: read %s: %w", key, err)
	}
	if v == "" {
		return def, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || !Valid(key, n) {
		return 0, fmt.Errorf("channeltrend: saved %s is not a whole number from 1 to %d", key, maxDays)
	}
	return n, nil
}

// Valid reports whether n is an allowed value for key.
func Valid(key string, n int) bool {
	switch key {
	case RecentKey:
		return n >= 1 && n <= MaxRecent
	case EarlierKey:
		return n >= 1 && n <= MaxEarlier
	}
	return false
}
