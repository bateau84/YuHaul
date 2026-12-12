// Command server is the YuHaul application entry point. It wires the storage,
// processing, scheduling, and HTTP layers into a single binary that serves the
// admin SPA and REST API on one port.
package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/buildinfo"
	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/corpusimport"
	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/discovery"
	"github.com/bateau84/YuHaul/internal/duplicate"
	"github.com/bateau84/YuHaul/internal/metadata"
	"github.com/bateau84/YuHaul/internal/migration"
	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/playlists"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/router"
	"github.com/bateau84/YuHaul/internal/scheduler"
	"github.com/bateau84/YuHaul/internal/server"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/stats"
	"github.com/bateau84/YuHaul/internal/store"
	"github.com/bateau84/YuHaul/internal/videosearch"
	"github.com/bateau84/YuHaul/internal/youtube"
	"golang.org/x/oauth2"
)

// appConfig holds runtime configuration sourced from flags and environment
// variables. Flags take precedence over environment variables.
type appConfig struct {
	DBPath     string
	HTTPAddr   string
	WebRoot    string
	LogLevel   string
	DailyQuota int

	OAuthClientID     string
	OAuthClientSecret string
	OAuthRedirectURL  string
	EncryptionKey     string

	YouTubeBaseURL string
	TrustedOrigins string
}

func main() {
	began := time.Now()
	cfg := loadConfig()
	logger := newLogger(cfg.LogLevel)
	startup := newStartupTimer(began, logger)
	// ADR-050: refuse cross-origin state-changing requests. An invalid
	// trusted origin is a configuration error and stops startup.
	crossOriginGuard, err := newCrossOriginGuard(cfg.TrustedOrigins, logger, time.Now)
	if err != nil {
		logger.Error("invalid configuration", "error", err)
		os.Exit(1)
	}
	logger.Info("yuhaul starting", "version", buildinfo.Version, "commit", buildinfo.Commit, "built_at", buildinfo.BuiltAt)

	// Signal handling comes first (ADR-036 §1): SIGINT or SIGTERM cancels ctx,
	// and every later step, run and the scheduler derive from it. Receipt is
	// logged at once, naming the startup stage if one is running.
	ctx, stopSignals := notifySignals(context.Background(),
		func(sig string) { startup.signalled(context.Background(), sig) },
		syscall.SIGINT, syscall.SIGTERM)
	defer stopSignals()

	startup.start(ctx, stageOpenDatabase)
	db, err := store.Open(ctx, cfg.DBPath)
	if err != nil {
		if stageInterrupted(ctx, err) {
			return // interrupted, not failed: the WARN line names the stage; exit 0
		}
		logger.ErrorContext(ctx, "failed to open database", "error", err, "path", cfg.DBPath)
		os.Exit(1)
	}
	defer func() { _ = db.Close() }()
	startup.finished(ctx)

	// Build or repair the title search index before any worker or listener
	// starts, so it is complete before any request (ARS-020 §10.4). A slow
	// reconcile reports progress so scan time and lock waits can be told apart.
	startup.start(ctx, stagePrepareSearchIndex)
	if prep, err := metadata.PrepareSearchIndex(ctx, db, time.Now().UTC(), logReconcileProgress(ctx, logger)); err != nil {
		if stageInterrupted(ctx, err) {
			return // interrupted, not failed: the WARN line names the stage; exit 0
		}
		logger.ErrorContext(ctx, "failed to prepare title search index", "error", err)
		os.Exit(1)
	} else {
		attrs := []any{"recreated", prep.Recreated,
			"orphans_removed", prep.Reconcile.OrphansRemoved, "purged", prep.Reconcile.Purged,
			"added", prep.Reconcile.Added, "batches", prep.Reconcile.Batches,
			"reconcile_longest_hold", prep.Reconcile.LongestHold, "optimized", prep.Optimize != nil}
		level := slog.LevelInfo
		if o := prep.Optimize; o != nil {
			attrs = append(attrs, "optimize_steps", o.Steps, "optimize_complete", o.Complete,
				"optimize_longest", o.Longest, "optimize_total", o.Total)
			if !o.Complete {
				// Removed trigrams stay in the segments until a complete optimize.
				level = slog.LevelWarn
			}
		}
		logger.Log(ctx, level, "title search index ready", attrs...)
		startup.finished(ctx)
	}

	var authSvc *auth.Service
	if cfg.OAuthClientID != "" {
		encKey, err := decodeKey(cfg.EncryptionKey)
		if err != nil {
			logger.ErrorContext(ctx, "invalid encryption key", "error", err)
			os.Exit(1)
		}

		tokenStore, err := auth.NewSQLiteTokenStore(db, encKey)
		if err != nil {
			logger.ErrorContext(ctx, "failed to open token store", "error", err)
			os.Exit(1)
		}

		authSvc, err = auth.NewService(&auth.ServiceConfig{
			ClientID:      cfg.OAuthClientID,
			ClientSecret:  cfg.OAuthClientSecret,
			RedirectURL:   cfg.OAuthRedirectURL,
			EncryptionKey: cfg.EncryptionKey,
		}, tokenStore, auth.NewInMemoryStateStore())
		if err != nil {
			logger.ErrorContext(ctx, "failed to configure auth", "error", err)
			os.Exit(1)
		}
	} else {
		logger.WarnContext(ctx, "youtube oauth is not configured; auth endpoints will report not configured")
		authSvc = auth.NewDisabledService()
	}

	ledger := quota.New(db, quota.WithLogger(logger), quota.WithDefaultLimit(cfg.DailyQuota))

	stateStore, err := state.NewStore(db)
	if err != nil {
		logger.ErrorContext(ctx, "failed to open state store", "error", err)
		os.Exit(1)
	}
	machine := state.NewMachine(stateStore, state.WithLedger(ledger))

	routerStore := router.NewStore(db).WithLogger(logger)
	configStore := config.NewStore(db)
	configSvc := config.NewService(routerStore, configStore)
	routerStore.WithOnChange(configSvc.Snapshot)

	metadataStore := metadata.NewStore(db)
	metaFetcher := &metadataFetcher{auth: authSvc, baseURL: cfg.YouTubeBaseURL, ledger: ledger}
	meta := metadata.NewManager(
		metadataStore,
		metaFetcher,
		ledger,
		metadata.WithLogger(logger),
		metadata.WithBoundFetcher(metaFetcher),
	)

	detector := duplicate.NewDetector(db, duplicate.WithLogger(logger))
	discoveryEngine := discovery.NewEngine(authSvc, machine, ledger, db, discovery.WithLogger(logger), discovery.WithBaseURL(cfg.YouTubeBaseURL))
	executor := pipeline.NewExecutor(db, ledger, authSvc, pipeline.WithExecutorLogger(logger), pipeline.WithYouTubeBaseURL(cfg.YouTubeBaseURL))
	broadcast := pipeline.NewBroadcaster()

	queueStore, err := queue.NewStore(db)
	if err != nil {
		logger.ErrorContext(ctx, "failed to open queue store", "error", err)
		os.Exit(1)
	}
	queueStore.WithLogger(logger)
	queueSvc := queue.NewService(queueStore, nil).WithLogger(logger).WithLocalDisplayReader(meta)

	statsStore := stats.NewStore(db)
	statsSvc := stats.NewService(statsStore, configStore, ledger)

	// Corpus import (ARS-002/ADR-009): process-local job manager over the
	// private staging area and the real bounded importer, plus its HTTP
	// handler registered on the real API below.
	importManager, importHandler, err := newCorpusImport(db, logger)
	if err != nil {
		logger.ErrorContext(ctx, "failed to configure corpus import", "error", err)
		os.Exit(1)
	}

	pl := pipeline.NewPipeline(
		db,
		machine,
		stateStore,
		discoveryEngine,
		detector,
		router.NewEngine(routerStore),
		executor,
		ledger,
		meta,
		authSvc,
		broadcast,
		pipeline.WithLogger(logger),
		pipeline.WithVersioner(configSvc),
		pipeline.WithQueueStore(queueStore),
		pipeline.WithConfigStore(configStore),
	)

	schedulerStore, err := scheduler.NewStore(db)
	if err != nil {
		logger.ErrorContext(ctx, "failed to open scheduler store", "error", err)
		os.Exit(1)
	}

	// The scheduler is built here, before the handlers that report its status;
	// it starts later, once startup recovery is done (ARS-025 §5.1).
	sch := scheduler.NewScheduler(schedulerStore, pl, stateStore,
		append([]scheduler.Option{scheduler.WithLogger(logger), scheduler.WithClock(scheduleClock)}, testSchedulerOptions...)...)

	configHandler := config.NewHandler(configSvc, logger).
		WithScheduleProvider(schedulerStore).
		WithScheduleStatusProvider(sch).
		WithClock(scheduleClock).
		WithQuotaProvider(ledger).
		WithAuthStatusProvider(authSvc)
	// The quota forecast checks the scheduler's next start at the scheduler's
	// clock, the same value Settings shows (ARS-026 §4.7, Q13).
	statsSvc.WithScheduleStatus(sch)
	statsHandler := stats.NewHandler(statsSvc, logger).WithClock(scheduleClock)
	// Saved playlist list (ADR-039): an unservable copy is deleted at startup;
	// a failure is logged and the copy is still never served.
	savedPlaylists := playlists.NewService(db, authSvc,
		&playlistFetcher{auth: authSvc, baseURL: cfg.YouTubeBaseURL, ledger: ledger},
		playlists.WithLogger(logger))
	if err := savedPlaylists.DeleteUnservable(ctx); err != nil {
		logger.ErrorContext(ctx, "delete unservable saved playlist list failed", "error", err)
	}
	overview := &overviewProvider{stateStore: stateStore, ledger: ledger, queueSvc: queueSvc, schedule: sch, now: scheduleClock}
	apiServer := server.NewServer(
		pl,
		broadcast,
		server.WithServerLogger(logger),
		server.WithConfigHandler(configHandler),
		server.WithAnalyticsHandler(statsHandler),
		server.WithQueueHandler(queueSvc),
		server.WithRouteStore(routerStore),
		server.WithRunStore(stateStore),
		server.WithRunVideoStore(stateStore),
		server.WithVideoSearch(videosearch.NewService(db, nil)),
		server.WithMetadataReader(meta),
		server.WithConfigVersionStore(configStore),
		server.WithOverviewProvider(overview),
		server.WithPlaylistList(savedPlaylists),
		server.WithCorpusImportHandler(importHandler),
		server.WithRunContext(ctx),
		withTestServerOptions(),
	)
	// Queue retries run on the application context and join the run drain
	// (ADR-036 §3.4); wire before the listener starts.
	queueSvc.WithRetryCoordinator(apiServer.RetryCoordinator(pl))

	// The deployment must stop the previous owner before this startup boundary.
	// The producer gate closes before classification; classification is the
	// only recovery work done before the listener starts (ADR-036 §1).
	startup.start(ctx, stageStartupClassification)
	recovered, err := pl.BeginStartupRecovery(ctx)
	if err != nil {
		if stageInterrupted(ctx, err) {
			// The classification transaction rolled back or committed; both
			// states are eligible again at the next start (ADR-034 §6).
			logger.InfoContext(ctx, "shutdown during startup classification", "signal", signalName(ctx))
			return
		}
		logger.ErrorContext(ctx, "startup recovery failed", "diagnostic", pipeline.StartupFailureDiagnostic(err))
		os.Exit(1)
	}

	startup.finished(ctx, "recovered_runs", len(recovered))

	openProducers := func() {
		pl.OpenProducers()
		if err := sch.Start(ctx); err != nil {
			logger.ErrorContext(ctx, "failed to start scheduler", "error", err)
			os.Exit(1)
		}
	}

	httpServer := &http.Server{
		Addr:    cfg.HTTPAddr,
		Handler: newRootHandler(apiServer, authSvc, cfg.WebRoot, crossOriginGuard),
	}

	// Listen synchronously so a bind failure is fatal and the listener is up
	// before any recovered run starts.
	listener, err := net.Listen("tcp", cfg.HTTPAddr)
	if err != nil {
		logger.ErrorContext(ctx, "http listen failed", "error", err, "addr", cfg.HTTPAddr)
		os.Exit(1)
	}
	go func() {
		logger.InfoContext(ctx, "starting http server", "addr", listener.Addr().String(), "since_start_ms", startup.sinceStartMS())
		if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.ErrorContext(ctx, "http server failed", "error", err)
			os.Exit(1)
		}
	}()

	// Resume recovered runs in the background, then open the producer gate
	// and start the scheduler (ADR-036 §1 step 5). If ctx ends first, the
	// gate stays closed and the scheduler never starts.
	background := make(chan struct{})
	if len(recovered) == 0 {
		openProducers()
		close(background)
	} else {
		go func() {
			defer close(background)
			if err := pl.ResumeRecovered(ctx, recovered); err != nil {
				logger.InfoContext(ctx, "startup resume stopped before finishing", "diagnostic", diag.Encode(err, "unknown", "load_run"))
				return
			}
			openProducers()
			logger.InfoContext(ctx, "startup recovery finished; production runs enabled")
		}()
	}

	<-ctx.Done()
	stopSignals() // a second signal now terminates immediately
	logger.InfoContext(ctx, "shutting down", "signal", signalName(ctx))

	// Drain order (ADR-036 §3.5): the recovery worker, the scheduler and any
	// active manual run stop first, within 15 s in total. Each interrupted run
	// is marked before this wait ends. A step that overruns is logged and
	// shutdown continues; a kill after that is process loss, which ADR-034
	// recovers.
	drainCtx, cancelDrain := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancelDrain()
	drained := make(chan string, 3)
	go func() { <-background; drained <- "recovery worker" }()
	go func() { sch.Stop(); drained <- "scheduler" }()
	go func() {
		if err := apiServer.WaitRuns(drainCtx); err != nil {
			logger.ErrorContext(ctx, "manual runs did not stop in time", "error", err)
		}
		drained <- "manual runs"
	}()
	for remaining := 3; remaining > 0; remaining-- {
		select {
		case <-drained:
		case <-drainCtx.Done():
			logger.ErrorContext(ctx, "run drain exceeded its budget; continuing shutdown")
			remaining = 0
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		logger.ErrorContext(ctx, "graceful shutdown failed", "error", err)
	}
	// Cancel an active corpus import at its transaction boundary and wait for
	// its staged source to be removed before the deferred db.Close runs
	// (ARS-002 invariant 10, ADR-009). The import gets its own deadline so a
	// slow HTTP drain cannot starve this wait; if it still cannot finish, the
	// error is logged and the process exits without claiming a clean stop.
	importCtx, cancelImport := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancelImport()
	if err := importManager.Shutdown(importCtx); err != nil {
		logger.ErrorContext(ctx, "corpus import shutdown failed", "error", err)
	}
}

// newCorpusImport builds the process-local corpus import manager and its HTTP
// handler (ARS-002). The upload cap defaults to 500 MiB and is overridable via
// YUHAUL_CORPUS_UPLOAD_MAX_BYTES; an invalid override fails server
// configuration instead of silently weakening the cap. Staged uploads live
// under the container's temp directory (not the /data volume) so raw source
// files never reach the durable store or its backups; abandoned staging files
// from an unclean exit are removed at manager construction.
func newCorpusImport(dest *sql.DB, logger *slog.Logger) (*corpusimport.Manager, *corpusimport.Handler, error) {
	maxUploadBytes, err := migration.MaxUploadBytesFromEnv()
	if err != nil {
		return nil, nil, err
	}
	manager, err := corpusimport.NewManager(
		dest,
		filepath.Join(os.TempDir(), "yuhaul-corpus-import-staging"),
		maxUploadBytes,
		corpusimport.WithLogger(logger),
	)
	if err != nil {
		return nil, nil, err
	}
	return manager, corpusimport.NewHandler(manager, logger), nil
}

// newRootHandler is the server's whole HTTP surface: the API, auth and the
// SPA, behind the ADR-050 cross-origin guard, with the ADR-051 frame
// protection outermost so the guard's refusals carry it too.
func newRootHandler(apiServer *server.Server, authSvc *auth.Service, webRoot string, crossOriginGuard func(http.Handler) http.Handler) http.Handler {
	root := http.NewServeMux()
	root.Handle("GET /api/version", buildinfo.Handler())
	root.Handle("/api/", apiServer.Handler())
	root.Handle("/api/auth/", stripPrefix("/api/auth", authSvc.Handler()))
	root.Handle("/api/account", stripPrefix("/api/account", authSvc.AccountHandler()))
	root.Handle("/api/account/", stripPrefix("/api/account", authSvc.AccountHandler()))
	root.Handle("/", spaHandler(webRoot))
	return withFrameProtection(crossOriginGuard(root))
}

// stripPrefix is like http.StripPrefix but guarantees a leading slash on the
// forwarded path so that a request for the prefix itself (e.g. /api/account)
// is routed to the sub-handler's root instead of becoming an empty path that
// triggers a redirect.
func stripPrefix(prefix string, h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, prefix)
		if p == r.URL.Path {
			http.NotFound(w, r)
			return
		}
		if p == "" || p[0] != '/' {
			p = "/" + p
		}
		r2 := new(http.Request)
		*r2 = *r
		r2.URL = new(url.URL)
		*r2.URL = *r.URL
		r2.URL.Path = p
		h.ServeHTTP(w, r2)
	})
}

// loadConfig reads configuration from flags and environment variables.
func loadConfig() appConfig {
	var cfg appConfig
	flag.StringVar(&cfg.DBPath, "db-path", envDefault("YUHAUL_DB_PATH", "/data/yuhaul.db"), "path to the SQLite database file")
	flag.StringVar(&cfg.HTTPAddr, "http-addr", envDefault("YUHAUL_HTTP_ADDR", ":8080"), "HTTP listen address")
	flag.StringVar(&cfg.WebRoot, "web-root", envDefault("YUHAUL_WEB_ROOT", "/app/web"), "directory containing the built SPA")
	flag.StringVar(&cfg.LogLevel, "log-level", envDefault("YUHAUL_LOG_LEVEL", "info"), "log level (debug, info, warn, error)")
	flag.IntVar(&cfg.DailyQuota, "daily-quota", intEnvDefault("YUHAUL_DAILY_QUOTA", quota.DefaultDailyLimit), "YouTube Data API daily quota limit")
	flag.Parse()

	cfg.OAuthClientID = envDefault("YUHAUL_OAUTH_CLIENT_ID", "")
	cfg.OAuthClientSecret = envDefault("YUHAUL_OAUTH_CLIENT_SECRET", "")
	cfg.OAuthRedirectURL = envDefault("YUHAUL_OAUTH_REDIRECT_URL", "")
	cfg.EncryptionKey = envDefault("YUHAUL_ENCRYPTION_KEY", "")
	cfg.YouTubeBaseURL = envDefault("YUHAUL_YOUTUBE_BASE_URL", "")
	cfg.TrustedOrigins = envDefault("YUHAUL_TRUSTED_ORIGINS", "")

	return cfg
}

// newLogger builds a structured JSON logger at the requested level.
func newLogger(level string) *slog.Logger {
	var lvl slog.Level
	switch strings.ToLower(level) {
	case "debug":
		lvl = slog.LevelDebug
	case "info":
		lvl = slog.LevelInfo
	case "warn", "warning":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		lvl = slog.LevelInfo
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: lvl}))
}

// decodeKey accepts a raw 32-byte string or a base64-encoded 32-byte key.
func decodeKey(key string) ([]byte, error) {
	if len(key) == 32 {
		return []byte(key), nil
	}
	decoded, err := base64.StdEncoding.DecodeString(key)
	if err != nil {
		return nil, fmt.Errorf("encryption key must be 32 raw bytes or base64: %w", err)
	}
	if len(decoded) != 32 {
		return nil, fmt.Errorf("encryption key must be 32 bytes, got %d", len(decoded))
	}
	return decoded, nil
}

// testServerOptions are extra server options that only this package's tests
// set, in the child process they re-execute into main(). They let a composition
// test shorten the Run Now time limit while keeping the production code path.
// Production leaves it nil.
var testServerOptions []server.Option

// scheduleClock stamps schedule saves and drives the scheduler; both must
// read the same clock (ARS-025 §5.5). testSchedulerOptions are appended to
// the scheduler's options. Tests that re-execute into main() replace them
// to control time; production keeps time.Now and nil.
var (
	scheduleClock        = time.Now
	testSchedulerOptions []scheduler.Option
)

func withTestServerOptions() server.Option {
	return func(s *server.Server) {
		for _, o := range testServerOptions {
			o(s)
		}
	}
}

// envDefault returns the value of envVar if set, otherwise fallback.
func envDefault(envVar, fallback string) string {
	if v := os.Getenv(envVar); v != "" {
		return v
	}
	return fallback
}

// intEnvDefault parses an integer environment variable, falling back to the
// provided default on parse failure.
func intEnvDefault(envVar string, fallback int) int {
	v := os.Getenv(envVar)
	if v == "" {
		return fallback
	}
	var n int
	if _, err := fmt.Sscanf(v, "%d", &n); err != nil {
		return fallback
	}
	return n
}

// spaHandler returns an http.Handler that serves a single-page application.
// Requests for existing static files are served directly; all other paths fall
// back to index.html so client-side routing can take over.
func spaHandler(root string) http.Handler {
	fsys := spaFS{root: http.Dir(root)}
	return http.FileServer(fsys)
}

// spaFS wraps a http.FileSystem so that missing files fall back to index.html.
type spaFS struct {
	root http.FileSystem
}

func (s spaFS) Open(name string) (http.File, error) {
	// Clean the path to avoid traversal outside the root.
	name = path.Clean("/" + name)
	f, err := s.root.Open(name)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) && isNavigationRoute(name) {
			return s.root.Open("/index.html")
		}
		return nil, err
	}
	return f, nil
}

// isNavigationRoute reports whether a missing path should fall back to
// index.html for client-side routing. Asset-like paths (anything under
// /assets/ or with a file extension) should return a real 404 so a stale
// hashed bundle does not get served as HTML.
func isNavigationRoute(name string) bool {
	base := path.Base(name)
	if strings.HasPrefix(name, "/assets/") {
		return false
	}
	return !strings.Contains(base, ".")
}

// overviewProvider implements server.OverviewProvider from the underlying
// state, quota, and queue services.
type overviewProvider struct {
	stateStore *state.Store
	ledger     *quota.Ledger
	queueSvc   *queue.Service
	// schedule feeds schedule_status, the same object GET /api/settings
	// serves (ARS-025 §2). Nil leaves it null.
	schedule interface {
		Status(ctx context.Context, now time.Time) (scheduler.Status, error)
	}
	now func() time.Time
}

func (o *overviewProvider) Overview(ctx context.Context) (*server.Overview, error) {
	// The timings are diagnostics for the slow-overview log only; they are
	// never serialized (server.Overview.Timings is json:"-").
	var timings server.OverviewTimings

	began := time.Now()
	runs, err := o.stateStore.ListRuns(ctx)
	timings.ListRuns = time.Since(began)
	if err != nil {
		return nil, fmt.Errorf("overview: list runs: %w", err)
	}
	timings.Runs = len(runs)

	var lastRun *state.Run
	var runsToday int
	now := time.Now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	for i, r := range runs {
		if i == 0 {
			run := r
			lastRun = &run
		}
		if r.StartedAt.After(today) || r.StartedAt.Equal(today) {
			runsToday++
		}
	}

	began = time.Now()
	budget, err := o.ledger.Budget(ctx)
	timings.QuotaBudget = time.Since(began)
	if err != nil {
		return nil, fmt.Errorf("overview: quota budget: %w", err)
	}
	began = time.Now()
	activeErrors, err := o.queueSvc.ListActiveErrors(ctx)
	timings.ActiveErrors = time.Since(began)
	if err != nil {
		return nil, fmt.Errorf("overview: list active errors: %w", err)
	}
	timings.ActiveErrorCount = len(activeErrors)

	began = time.Now()
	pendingDeferred, err := o.queueSvc.ListPendingDeferred(ctx)
	timings.PendingDeferred = time.Since(began)
	if err != nil {
		return nil, fmt.Errorf("overview: list pending deferred: %w", err)
	}
	timings.PendingDeferredCount = len(pendingDeferred)

	var scheduleStatus *scheduler.Status
	if o.schedule != nil {
		now := time.Now
		if o.now != nil {
			now = o.now
		}
		st, err := o.schedule.Status(ctx, now())
		if err != nil {
			return nil, fmt.Errorf("overview: schedule status: %w", err)
		}
		scheduleStatus = &st
	}

	return &server.Overview{
		LastRun:        lastRun,
		RunsToday:      runsToday,
		Quota:          budget,
		ErrorCount:     len(activeErrors),
		DeferredCount:  len(pendingDeferred),
		ScheduleStatus: scheduleStatus,
		Timings:        &timings,
	}, nil
}

// playlistFetcher fetches the complete playlist list for a refresh of the
// saved list (ADR-039; POST /api/playlists/refresh is its only caller).
type playlistFetcher struct {
	auth    *auth.Service
	baseURL string
	ledger  *quota.Ledger
}

// FetchPlaylists returns the bound account's complete playlist collection.
// It follows each playlists.list nextPageToken and preserves upstream page and
// item order. Each admitted page is accounted through the bound read path, so
// a failure on a later page keeps the earlier pages' ledger entries while this
// method returns an error and no partial collection (ADR-005, ARS-001).
func (p *playlistFetcher) FetchPlaylists(ctx context.Context, binding auth.AuthorizationBinding) ([]playlists.Playlist, error) {
	if p.ledger == nil {
		return nil, errors.New("playlist fetcher: quota ledger unavailable")
	}
	opts := boundReadOptions(p.auth, binding, p.ledger)
	if p.baseURL != "" {
		opts = append(opts, youtube.WithBaseURL(p.baseURL))
	}
	client := youtube.NewAuthorizedClient(ctx, func(ctx context.Context) (*oauth2.Token, error) {
		return p.auth.Resolve(ctx, binding)
	}, opts...)

	out := []playlists.Playlist{}
	pageToken := ""
	for {
		page, next, err := client.ListPlaylists(ctx, pageToken)
		if err != nil {
			return nil, fmt.Errorf("playlist fetcher: list playlists: %w", err)
		}
		for _, pl := range page {
			out = append(out, playlists.Playlist{PlaylistID: pl.ID, PlaylistName: pl.Title})
		}
		if next == "" {
			return out, nil
		}
		pageToken = next
	}
}

// metadataFetcher adapts the YouTube API client to the metadata.Fetcher
// interface used by the metadata lifecycle manager.
type metadataFetcher struct {
	auth    *auth.Service
	baseURL string
	ledger  *quota.Ledger
}

// FetchMetadata refreshes metadata through the presence-aware by-ID read, so a
// real empty description or zero duration is kept and a field the provider did
// not validly supply is nil (NULL). IDs are deduplicated and sent 50 at a time.
// An item without a usable detail yields no entry. The first failing chunk
// fails the call.
func (f *metadataFetcher) FetchMetadata(ctx context.Context, videoIDs []string) ([]metadata.TransientMetadata, error) {
	unique := make([]string, 0, len(videoIDs))
	seen := make(map[string]bool, len(videoIDs))
	for _, id := range videoIDs {
		if !seen[id] {
			seen[id] = true
			unique = append(unique, id)
		}
	}
	if len(unique) == 0 {
		return []metadata.TransientMetadata{}, nil
	}
	if f.ledger == nil {
		return nil, errors.New("metadata fetcher: quota ledger unavailable")
	}
	binding, err := f.auth.Bind(ctx)
	if err != nil {
		return nil, fmt.Errorf("metadata fetcher: no active token: %w", err)
	}
	out := make([]metadata.TransientMetadata, 0, len(unique))
	for i := 0; i < len(unique); i += 50 {
		res, err := f.FetchMetadataBound(ctx, binding, unique[i:min(i+50, len(unique))])
		if err != nil {
			return nil, err
		}
		out = append(out, res.Details...)
	}
	return out, nil
}

// FetchMetadataBound reads up to 50 distinct video IDs with the caller's
// binding through the shared bound, quota-accounted read. It keeps true field
// presence: a field the response did not supply validly is nil, never a default.
// Errors keep their typed read facts for errors.As.
func (f *metadataFetcher) FetchMetadataBound(ctx context.Context, binding auth.AuthorizationBinding, videoIDs []string) (metadata.FetchResult, error) {
	if f.ledger == nil {
		return metadata.FetchResult{}, errors.New("metadata fetcher: quota ledger unavailable")
	}
	opts := boundReadOptions(f.auth, binding, f.ledger)
	if f.baseURL != "" {
		opts = append(opts, youtube.WithBaseURL(f.baseURL))
	}
	client := youtube.NewAuthorizedClient(ctx, func(ctx context.Context) (*oauth2.Token, error) {
		return f.auth.Resolve(ctx, binding)
	}, opts...)
	details, returned, err := client.GetVideosWithReturnedIDs(ctx, videoIDs)
	if err != nil {
		return metadata.FetchResult{}, fmt.Errorf("metadata fetcher: get videos by id: %w", err)
	}
	out := metadata.FetchResult{Returned: returned.IDs, Complete: returned.Complete, Live: returned.Live, Details: make([]metadata.TransientMetadata, 0, len(details))}
	for _, d := range details {
		m := metadata.TransientMetadata{VideoID: d.ID}
		if d.Present.Title {
			v := d.Title
			m.Title = &v
		}
		if d.Present.ChannelTitle {
			v := d.ChannelTitle
			m.ChannelName = &v
		}
		if d.Present.Description {
			v := d.Description
			m.Description = &v
		}
		if d.Present.Duration {
			v := d.DurationSeconds
			m.DurationSeconds = &v
		}
		if d.ThumbnailURL != "" {
			v := d.ThumbnailURL
			m.ThumbnailURL = &v
		}
		if !d.PublishedAt.IsZero() {
			v := d.PublishedAt
			m.PublishedAt = &v
		}
		out.Details = append(out.Details, m)
	}
	return out, nil
}

// boundReadOptions associates each response with the revision admitted for that
// request. A rejected old revision cannot invalidate a replacement credential.
func boundReadOptions(service *auth.Service, binding auth.AuthorizationBinding, ledger *quota.Ledger) []youtube.Option {
	return []youtube.Option{
		youtube.WithQuotaReads(),
		youtube.WithRequestDispatcher(func(ctx context.Context, req *http.Request, transport http.RoundTripper) (*http.Response, youtube.RequestAdmission, error) {
			op, ok := youtube.ReadOperation(ctx)
			if !ok {
				return nil, youtube.RequestAdmission{}, errors.New("youtube read operation unavailable")
			}
			resp, receipt, hold, err := service.DispatchWithQuota(ctx, binding, req, transport, ledger, quota.Operation(op))
			admission := youtube.RequestAdmission{AuthorizationID: receipt.AuthorizationID, CredentialRevision: receipt.CredentialRevision, AdmittedAt: receipt.AdmittedAt}
			if errors.Is(err, auth.ErrQuotaAccounting) {
				admission.Accounting = auth.ErrQuotaAccounting
				switch {
				case errors.Is(err, context.Canceled):
					err = context.Canceled
				case errors.Is(err, context.DeadlineExceeded):
					err = context.DeadlineExceeded
				case errors.Is(err, auth.ErrAccessExpiredBeforeAdmission):
					err = auth.ErrAccessExpiredBeforeAdmission
				case errors.Is(err, auth.ErrQuotaRefused):
					err = auth.ErrQuotaRefused
				default:
					err = auth.ErrQuotaAccounting
				}
			}
			if hold != nil {
				admission.Finalize = func(ctx context.Context, category string, status int) error {
					return hold.Finalize(ctx, sql.NullInt64{}, quota.OutcomeCategory(category), sql.NullInt64{Int64: int64(status), Valid: status != 0})
				}
			}
			return resp, admission, err
		}),
		youtube.WithRejectionObserver(func(ctx context.Context, admission youtube.RequestAdmission) error {
			return service.ObserveAccessRejection(ctx, binding, auth.AdmissionReceipt{AuthorizationID: admission.AuthorizationID, CredentialRevision: admission.CredentialRevision, AdmittedAt: admission.AdmittedAt})
		}),
	}
}
