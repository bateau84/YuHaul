// Command retrycounts takes the read-only release counts of ARS-018 §13.8
// (BR-043 AC6–AC7) from a copy of a YuHaul SQLite database.
//
// Usage:
//
//	retrycounts --db=/path/to/copy/yuhaul.db [--immutable]
//
// The database is opened read-only (mode=ro, query_only): no statement can
// change the database contents. Without --immutable, SQLite's normal WAL
// read-only open may create yuhaul.db-shm and an empty yuhaul.db-wal beside
// the copy if they are missing; these are SQLite's coordination files, and
// the database contents stay unchanged. A copy of yuhaul.db with its own -wal
// and -shm files is read as it stands. With --immutable SQLite ignores any
// -wal file, takes no locks and creates no file: use it only on a copy whose
// WAL was checkpointed into the main file. Run it on a copy, never on the live
// production file.
package main

import (
	"context"
	"database/sql"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"sort"

	"github.com/bateau84/YuHaul/internal/config"
	"github.com/bateau84/YuHaul/internal/pipeline"

	_ "modernc.org/sqlite"
)

func main() {
	path := flag.String("db", "", "path to a copy of the YuHaul SQLite database")
	immutable := flag.Bool("immutable", false, "open with immutable=1: creates no file, ignores any -wal (only for a checkpointed copy)")
	flag.Parse()
	if *path == "" {
		flag.Usage()
		os.Exit(2)
	}
	if err := run(context.Background(), *path, *immutable, os.Stdout); err != nil {
		fmt.Fprintf(os.Stderr, "retrycounts: %v\n", err)
		os.Exit(1)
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
	return (&url.URL{Scheme: "file", OmitHost: true, Path: abs, RawQuery: q.Encode()}).String(), nil
}

func run(ctx context.Context, path string, immutable bool, w io.Writer) error {
	dsn, err := readOnlyDSN(path, immutable)
	if err != nil {
		return err
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if err := db.PingContext(ctx); err != nil {
		return fmt.Errorf("open %s read-only: %w", path, err)
	}
	c, err := pipeline.CountRetryRelease(ctx, db, config.NewStore(db))
	if err != nil {
		return err
	}
	fmt.Fprintf(w, "count 1  failed_after_decision with live queue work: %d\n", c.FailedAfterDecisionQueued)
	var unavailable int64
	for _, n := range c.Unavailable {
		unavailable += n
	}
	fmt.Fprintf(w, "count 2  of those, original decision unavailable: %d\n", unavailable)
	for _, k := range sortedKeys(c.Unavailable) {
		fmt.Fprintf(w, "         %s: %d\n", k, c.Unavailable[k])
	}
	var open int64
	for _, n := range c.OpenWithMatchedDecision {
		open += n
	}
	fmt.Fprintf(w, "count 3  open with a matched decision of record and live queue work: %d\n", open)
	for _, k := range sortedKeys(c.OpenWithMatchedDecision) {
		label := k
		if label == "" {
			label = "NULL"
		}
		fmt.Fprintf(w, "         final_outcome=%s: %d\n", label, c.OpenWithMatchedDecision[k])
	}
	fmt.Fprintf(w, "count 4  continuing retries in flight to normalize: %d\n", c.ContinuingInFlight)
	return nil
}

func sortedKeys(m map[string]int64) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
