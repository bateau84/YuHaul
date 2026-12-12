// Package playlists owns YuHaul's saved copy of the connected account's
// YouTube playlist list (ADR-039, ARS-001 §GET /api/playlists and
// §POST /api/playlists/refresh).
//
// Reading the saved copy (Saved) uses only local state and never calls
// YouTube. Refresh is the only operation that fetches the list; it replaces
// the copy only when the whole fetch succeeded. A copy belongs to the
// authorization it was fetched under and is served for at most 30 days.
package playlists

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/youtube"
)

// MaxAge is how long a saved copy may be served after it was fetched
// (ARD-002's 30-day limit for Authorized Data).
const MaxAge = 30 * 24 * time.Hour

// Status is the state of the saved list for the current account.
type Status string

const (
	StatusLoaded       Status = "loaded"
	StatusNotLoaded    Status = "not_loaded"
	StatusNotConnected Status = "not_connected"
)

// Playlist is one entry of the saved list.
type Playlist struct {
	PlaylistID   string `json:"playlist_id"`
	PlaylistName string `json:"playlist_name"`
}

// List is the saved list as served to a client. Playlists is never nil.
// FetchedAt is set exactly when Status is StatusLoaded.
type List struct {
	Status    Status
	FetchedAt *time.Time
	Playlists []Playlist
}

// Refresh failure classes. Every error returned by Refresh matches exactly one.
var (
	// ErrNotConnected: no connected account, or authorization not configured.
	ErrNotConnected = errors.New("playlists: not connected")
	// ErrQuotaExhausted: YuHaul's admission refused a page before sending, or
	// YouTube answered quotaExceeded / dailyLimitExceeded.
	ErrQuotaExhausted = errors.New("playlists: quota exhausted")
	// ErrUpstream: any other page, network, authorization or response failure.
	ErrUpstream = errors.New("playlists: upstream failure")
	// ErrLocal: quota accounting, authorization store or saved-copy failure.
	ErrLocal = errors.New("playlists: local failure")
)

// Binder captures the current authorization without a network call.
type Binder interface {
	Bind(ctx context.Context) (auth.AuthorizationBinding, error)
	WithBinding(ctx context.Context, fn func(auth.AuthorizationBinding, error) error) error
}

// Fetcher fetches the complete playlist list under binding, every page, in
// upstream order. It returns an error and no list if any page failed.
type Fetcher interface {
	FetchPlaylists(ctx context.Context, binding auth.AuthorizationBinding) ([]Playlist, error)
}

// Service serves and refreshes the saved list.
type Service struct {
	db      *sql.DB
	binder  Binder
	fetcher Fetcher
	now     func() time.Time
	logger  *slog.Logger

	// refreshSlot admits one refresh sequence at a time; waiting is
	// cancellable through the request context.
	refreshSlot chan struct{}
	mu          sync.Mutex
	successSeq  uint64 // incremented on each successful refresh
	lastSuccess saved  // the copy saved by the latest successful refresh
}

// Option configures a Service.
type Option func(*Service)

// WithClock replaces the wall clock (tests).
func WithClock(now func() time.Time) Option { return func(s *Service) { s.now = now } }

// WithLogger sets the logger used for faults Saved cannot return.
func WithLogger(l *slog.Logger) Option { return func(s *Service) { s.logger = l } }

// NewService returns a Service over db (migrated by internal/store).
func NewService(db *sql.DB, binder Binder, fetcher Fetcher, opts ...Option) *Service {
	s := &Service{db: db, binder: binder, fetcher: fetcher, now: time.Now, logger: slog.Default(), refreshSlot: make(chan struct{}, 1)}
	for _, opt := range opts {
		opt(s)
	}
	return s
}

type saved struct {
	authorizationID                     string
	fetchedAt                           time.Time
	rawFetchedAt                        string
	rawPlaylists                        string
	rawAuthorization, rawTime, rawItems any
	identity                            [3]sqlIdentity
	playlists                           []Playlist
}

type sqlIdentity struct {
	class string
	value any
}

func (c saved) list() List {
	at := c.fetchedAt
	return List{Status: StatusLoaded, FetchedAt: &at, Playlists: c.playlists}
}

func emptyList(status Status) List { return List{Status: status, Playlists: []Playlist{}} }

// Saved returns the saved list for the current account. It never calls the
// fetcher. An unservable copy it finds is deleted; a deletion failure is
// logged and does not change the answer. Its only error is a local read
// failure.
func (s *Service) Saved(ctx context.Context) (List, error) {
	return s.observe(ctx, true)
}

// DeleteUnservable deletes a saved copy that is expired or belongs to an
// authorization other than the current one (process startup).
func (s *Service) DeleteUnservable(ctx context.Context) error {
	_, err := s.observe(ctx, false)
	return err
}

// Refresh fetches the whole list from YouTube and, when every page
// succeeded, atomically replaces the saved copy. On failure the previous copy
// is unchanged. One refresh sequence runs at a time; a refresh that waited for
// a successful one returns that copy without fetching.
func (s *Service) Refresh(ctx context.Context) (List, error) {
	s.mu.Lock()
	startSeq := s.successSeq
	s.mu.Unlock()

	select {
	case s.refreshSlot <- struct{}{}:
	case <-ctx.Done():
		return List{}, fmt.Errorf("%w: waiting for refresh: %w", ErrUpstream, ctx.Err())
	}
	defer func() { <-s.refreshSlot }()

	var binding auth.AuthorizationBinding
	for {
		var err error
		binding, err = s.binder.Bind(ctx)
		if err == nil {
			break
		}
		if !notConnected(err) {
			return List{}, fmt.Errorf("%w: bind authorization: %w", ErrLocal, err)
		}
		list, err := s.observe(ctx, false)
		if err != nil {
			return List{}, err
		}
		if list.Status == StatusNotConnected {
			return List{}, ErrNotConnected
		}
	}
	identity, err := auth.BindingIdentity(binding)
	if err != nil {
		return List{}, fmt.Errorf("%w: binding identity: %w", ErrUpstream, err)
	}

	s.mu.Lock()
	if s.successSeq != startSeq && s.lastSuccess.authorizationID == identity {
		shared := s.lastSuccess
		s.mu.Unlock()
		return shared.list(), nil
	}
	s.mu.Unlock()

	items, err := s.fetcher.FetchPlaylists(ctx, binding)
	if err != nil {
		return List{}, classifyFetch(err)
	}
	if items == nil {
		items = []Playlist{}
	}
	fetchedAt := s.now().UTC()
	cur := saved{authorizationID: identity, fetchedAt: fetchedAt, rawFetchedAt: fetchedAt.Format(time.RFC3339Nano), playlists: items}
	if err := s.write(ctx, cur); err != nil {
		return List{}, err
	}
	s.mu.Lock()
	s.successSeq++
	s.lastSuccess = cur
	s.mu.Unlock()
	return cur.list(), nil
}

// classifyFetch maps a fetch failure to its ARS-001 class. Accounting faults
// are checked first: they are local even when the attempt was also refused.
func classifyFetch(err error) error {
	var readErr *youtube.ReadError
	if errors.Is(err, auth.ErrQuotaAccounting) || (errors.As(err, &readErr) && readErr.Accounting != nil) {
		return fmt.Errorf("%w: quota accounting: %w", ErrLocal, err)
	}
	if errors.Is(err, auth.ErrQuotaRefused) {
		return fmt.Errorf("%w: %w", ErrQuotaExhausted, err)
	}
	var apiErr *youtube.APIError
	if errors.As(err, &apiErr) && (apiErr.Reason == "quotaExceeded" || apiErr.Reason == "dailyLimitExceeded") {
		return fmt.Errorf("%w: %w", ErrQuotaExhausted, err)
	}
	return fmt.Errorf("%w: %w", ErrUpstream, err)
}

func notConnected(err error) bool {
	return errors.Is(err, auth.ErrNoConnectedAccount) || errors.Is(err, auth.ErrNotConfigured)
}

// observe holds auth authority before accessing SQLite, and re-reads if a
// concurrent refresh replaced the row before the conditional deletion.
func (s *Service) observe(ctx context.Context, logDelete bool) (result List, err error) {
	var deleteErr error
	err = s.binder.WithBinding(ctx, func(binding auth.AuthorizationBinding, bindErr error) error {
		connected := bindErr == nil
		var identity string
		if bindErr != nil && !notConnected(bindErr) {
			return fmt.Errorf("%w: bind authorization: %w", ErrLocal, bindErr)
		}
		if connected {
			var err error
			identity, err = auth.BindingIdentity(binding)
			if err != nil {
				return fmt.Errorf("%w: binding identity: %w", ErrLocal, err)
			}
			result = emptyList(StatusNotLoaded)
		} else {
			result = emptyList(StatusNotConnected)
		}
		var previous *saved
		for {
			cur, found, err := s.read(ctx, connected)
			if err != nil || !found {
				return err
			}
			if previous != nil && previous.identity == cur.identity {
				err := fmt.Errorf("%w: unchanged saved playlist list was not deleted", ErrLocal)
				if logDelete {
					deleteErr = err
					return nil
				}
				return err
			}
			if connected && s.servable(cur, identity) {
				result = cur.list()
				return nil
			}
			deleted, err := s.deleteExact(ctx, cur)
			if err != nil {
				if logDelete {
					deleteErr = err
					return nil
				}
				return err
			}
			if deleted {
				return nil
			}
			previous = &cur
		}
	})
	if deleteErr != nil {
		s.logger.ErrorContext(ctx, "delete unservable saved playlist list failed", "error", deleteErr)
	}
	return result, err
}

func (s *Service) servable(c saved, identity string) bool {
	return c.authorizationID == identity && s.now().Before(c.fetchedAt.Add(MaxAge))
}

func (s *Service) read(ctx context.Context, decode bool) (saved, bool, error) {
	var c saved
	err := s.db.QueryRowContext(ctx,
		`SELECT authorization_id, fetched_at, playlists,
		 typeof(authorization_id), CASE WHEN typeof(authorization_id) IN ('text', 'blob') THEN hex(authorization_id) ELSE authorization_id END,
		 typeof(fetched_at), CASE WHEN typeof(fetched_at) IN ('text', 'blob') THEN hex(fetched_at) ELSE fetched_at END,
		 typeof(playlists), CASE WHEN typeof(playlists) IN ('text', 'blob') THEN hex(playlists) ELSE playlists END
		 FROM saved_playlist_list WHERE id = 1`,
	).Scan(&c.rawAuthorization, &c.rawTime, &c.rawItems,
		&c.identity[0].class, &c.identity[0].value,
		&c.identity[1].class, &c.identity[1].value,
		&c.identity[2].class, &c.identity[2].value)
	if errors.Is(err, sql.ErrNoRows) {
		return saved{}, false, nil
	}
	if err != nil {
		return saved{}, false, fmt.Errorf("%w: read saved playlist list: %w", ErrLocal, err)
	}
	// Identity is captured separately from the values used for decoding.
	c.authorizationID = rawString(c.rawAuthorization)
	c.rawFetchedAt = rawString(c.rawTime)
	c.rawPlaylists = rawString(c.rawItems)
	// Without a binding the row is unservable regardless of its contents. Keep
	// its raw fields for the exact conditional delete, even if decoding fails.
	if !decode {
		return c, true, nil
	}
	if c.fetchedAt, err = time.Parse(time.RFC3339Nano, c.rawFetchedAt); err != nil {
		return saved{}, false, fmt.Errorf("%w: parse saved fetched_at: %w", ErrLocal, err)
	}
	if err := json.Unmarshal([]byte(c.rawPlaylists), &c.playlists); err != nil {
		return saved{}, false, fmt.Errorf("%w: decode saved playlists: %w", ErrLocal, err)
	}
	if c.playlists == nil {
		c.playlists = []Playlist{}
	}
	return c, true, nil
}

func rawString(v any) string {
	if b, ok := v.([]byte); ok {
		return string(b)
	}
	return fmt.Sprint(v)
}

// write replaces the saved copy in one statement (atomic).
func (s *Service) write(ctx context.Context, c saved) error {
	raw, err := json.Marshal(c.playlists)
	if err != nil {
		return fmt.Errorf("%w: encode playlists: %w", ErrLocal, err)
	}
	_, err = s.db.ExecContext(ctx,
		`INSERT INTO saved_playlist_list (id, authorization_id, fetched_at, playlists) VALUES (1, ?, ?, ?)
		 ON CONFLICT (id) DO UPDATE SET authorization_id = excluded.authorization_id,
		   fetched_at = excluded.fetched_at, playlists = excluded.playlists`,
		c.authorizationID, c.rawFetchedAt, string(raw))
	if err != nil {
		return fmt.Errorf("%w: save playlist list: %w", ErrLocal, err)
	}
	return nil
}

// deleteExact deletes only the row observed under the authority lock.
func (s *Service) deleteExact(ctx context.Context, c saved) (bool, error) {
	res, err := s.db.ExecContext(ctx,
		`DELETE FROM saved_playlist_list
		 WHERE id = 1
		 AND typeof(authorization_id) = ? AND (CASE WHEN typeof(authorization_id) IN ('text', 'blob') THEN hex(authorization_id) ELSE authorization_id END) IS ?
		 AND typeof(fetched_at) = ? AND (CASE WHEN typeof(fetched_at) IN ('text', 'blob') THEN hex(fetched_at) ELSE fetched_at END) IS ?
		 AND typeof(playlists) = ? AND (CASE WHEN typeof(playlists) IN ('text', 'blob') THEN hex(playlists) ELSE playlists END) IS ?`,
		c.identity[0].class, c.identity[0].value,
		c.identity[1].class, c.identity[1].value,
		c.identity[2].class, c.identity[2].value)
	if err != nil {
		return false, fmt.Errorf("%w: delete saved playlist list: %w", ErrLocal, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("%w: count deleted saved playlist list: %w", ErrLocal, err)
	}
	return n != 0, nil
}
