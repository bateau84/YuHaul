// Command figurestiming times the Insights channel figures endpoints on a copy
// of a YuHaul SQLite database: the release gate of ARS-022 §6.4. It serves
// GET /api/analytics/channels (all time, the saved trend windows) and one
// channel's GET /api/analytics/channels/{id} through the real HTTP handlers,
// each --runs times, and prints the median and the slowest.
//
// Usage:
//
//	figurestiming --db=/path/to/copy/yuhaul.db [--runs=10] [--channel=UC…] [--immutable]
//
// Without --channel the detail is timed for the channel with the most videos,
// the most expensive one. The output names that channel's ID; it is not
// otherwise logged.
//
// The database is opened read-only (mode=ro, query_only): no statement can
// change the database contents, and no migration is applied, so it works on a
// backup taken before or after the "retire channel advisories" migration.
// Without --immutable, SQLite's normal WAL read-only open may create
// yuhaul.db-shm and an empty yuhaul.db-wal beside the copy if they are missing;
// the database contents stay unchanged. With --immutable SQLite ignores any
// -wal file and creates no file: use it only on a checkpointed copy. Run it on
// a copy, never on the live production file.
//
// Exit status: 0 when the slowest table request is under 2 s (PASS), 3 when
// it is not (FAIL, printed as the last line), 1 when the timing could not run.
package main

import (
	"context"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/stats"

	_ "modernc.org/sqlite"
)

func main() {
	path := flag.String("db", "", "path to a copy of the YuHaul SQLite database")
	runs := flag.Int("runs", 10, "requests per endpoint")
	channel := flag.String("channel", "", "channel ID for the detail timing (default: the channel with the most videos)")
	immutable := flag.Bool("immutable", false, "open with immutable=1: creates no file, ignores any -wal (only for a checkpointed copy)")
	flag.Parse()
	if *path == "" || *runs < 1 {
		flag.Usage()
		os.Exit(2)
	}
	err := run(context.Background(), *path, *immutable, *runs, *channel, os.Stdout)
	if err != nil && !errors.Is(err, errGateFailed) {
		fmt.Fprintf(os.Stderr, "figurestiming: %v\n", err)
	}
	os.Exit(exitCode(err))
}

// errGateFailed reports that the timings were taken and the slowest table
// request was 2 s or more. The FAIL line has already been printed.
var errGateFailed = errors.New("release gate failed")

// exitCode is 0 for PASS, 3 for a failed release gate and 1 for any error
// that kept the timing from running.
func exitCode(err error) int {
	switch {
	case err == nil:
		return 0
	case errors.Is(err, errGateFailed):
		return 3
	default:
		return 1
	}
}

// readOnlyDSN builds a SQLite URI that cannot write: mode=ro, plus
// query_only so even a statement that tried to write would fail.
func readOnlyDSN(path string, immutable bool) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(abs); err != nil {
		return "", err
	}
	q := url.Values{}
	q.Set("mode", "ro")
	if immutable {
		q.Set("immutable", "1")
	}
	q.Add("_pragma", "query_only(1)")
	q.Add("_pragma", "busy_timeout(5000)")
	return (&url.URL{Scheme: "file", OmitHost: true, Path: abs, RawQuery: q.Encode()}).String(), nil
}

func run(ctx context.Context, path string, immutable bool, runs int, channel string, w io.Writer) error {
	dsn, err := readOnlyDSN(path, immutable)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("no database at %s", path)
		}
		return err
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return err
	}
	defer db.Close()
	if err := db.PingContext(ctx); err != nil {
		return err
	}

	var videos, channels int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*), COUNT(DISTINCT channel_id) FROM video`).Scan(&videos, &channels); err != nil {
		return fmt.Errorf("count videos: %w", err)
	}
	if channel == "" {
		err := db.QueryRowContext(ctx,
			`SELECT channel_id FROM video GROUP BY channel_id ORDER BY COUNT(*) DESC, channel_id LIMIT 1`).Scan(&channel)
		if errors.Is(err, sql.ErrNoRows) {
			return errors.New("the database has no videos to time")
		}
		if err != nil {
			return fmt.Errorf("pick channel: %w", err)
		}
	}

	// The slow-read WARN goes to stderr, as on the server.
	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))
	handler := stats.NewHandler(stats.NewService(stats.NewStore(db), config.NewStore(db), nil), logger).Handler()

	fmt.Fprintf(w, "database: %d videos from %d channels\n", videos, channels)
	var tableSlowest time.Duration
	for i, target := range []struct{ name, path string }{
		{"table (all time)", "/api/analytics/channels"},
		{"detail " + channel, "/api/analytics/channels/" + url.PathEscape(channel)},
	} {
		times := make([]time.Duration, 0, runs)
		for range runs {
			start := time.Now()
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, httptest.NewRequestWithContext(ctx, http.MethodGet, target.path, nil))
			times = append(times, time.Since(start))
			if rec.Code != http.StatusOK {
				return fmt.Errorf("%s: HTTP %d: %s", target.name, rec.Code, rec.Body.String())
			}
		}
		slices.Sort(times)
		if i == 0 {
			tableSlowest = times[len(times)-1]
		}
		fmt.Fprintf(w, "%s: %d requests, median %s, slowest %s\n", target.name, runs,
			median(times).Round(time.Millisecond), times[len(times)-1].Round(time.Millisecond))
	}
	fmt.Fprintln(w, gateVerdict(tableSlowest))
	if tableSlowest >= releaseGate {
		return errGateFailed
	}
	return nil
}

// releaseGate is the ARS-022 §6.4 limit for the slowest table request.
// A variable only so tests can force a FAIL.
var releaseGate = 2 * time.Second

// gateVerdict states whether the slowest table request meets the release gate.
func gateVerdict(slowest time.Duration) string {
	d := slowest.Round(time.Millisecond)
	if slowest < releaseGate {
		return fmt.Sprintf("release gate (ARS-022 §6.4): PASS: the slowest table request, %s, is under %s", d, releaseGate)
	}
	return fmt.Sprintf("release gate (ARS-022 §6.4): FAIL: the slowest table request, %s, is not under %s; do not release (see ARS-022 §6.4 for the next remedy)", d, releaseGate)
}

func median(sorted []time.Duration) time.Duration {
	n := len(sorted)
	if n%2 == 1 {
		return sorted[n/2]
	}
	return (sorted[n/2-1] + sorted[n/2]) / 2
}
