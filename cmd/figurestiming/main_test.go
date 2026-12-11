package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"os"
	"path/filepath"
	"regexp"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/store"
)

// The timing command reads a database copy without changing it and prints
// one line per endpoint.
func TestRunTimesBothEndpointsReadOnly(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "copy.db")
	db, err := store.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		`INSERT INTO run (id, started_at, run_type, status) VALUES (1, '2026-12-01T00:00:00.000000000Z', 'scheduled', 'completed')`,
		`INSERT INTO video (video_id, channel_id, discovered_in_run_id, processing_state, final_outcome) VALUES ('a','UCbig',1,'completed','rejected'),('b','UCbig',1,'completed','rejected'),('c','UCsmall',1,'completed','rejected')`,
		`PRAGMA wal_checkpoint(TRUNCATE)`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	before := digest(t, path)

	var out bytes.Buffer
	if err := run(ctx, path, true, 3, "", &out); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`database: 3 videos from 2 channels`,
		`table \(all time\): 3 requests, median \S+, slowest \S+`,
		`detail UCbig: 3 requests, median \S+, slowest \S+`,
		`release gate \(ARS-022 §6\.4\): PASS: the slowest table request, \S+, is under 2s`,
	} {
		if !regexp.MustCompile(want).MatchString(out.String()) {
			t.Fatalf("output lacks %q:\n%s", want, out.String())
		}
	}
	if digest(t, path) != before {
		t.Fatal("the database copy changed")
	}
	if err := run(ctx, filepath.Join(t.TempDir(), "missing.db"), true, 1, "", &out); err == nil {
		t.Fatal("a missing database must be an error")
	}
}

func TestGateVerdict(t *testing.T) {
	for _, tc := range []struct {
		slowest time.Duration
		want    string
	}{
		{1999 * time.Millisecond, "release gate (ARS-022 §6.4): PASS: the slowest table request, 1.999s, is under 2s"},
		{2 * time.Second, "release gate (ARS-022 §6.4): FAIL: the slowest table request, 2s, is not under 2s; do not release (see ARS-022 §6.4 for the next remedy)"},
	} {
		if got := gateVerdict(tc.slowest); got != tc.want {
			t.Errorf("gateVerdict(%s) = %q, want %q", tc.slowest, got, tc.want)
		}
	}
}

func digest(t *testing.T, path string) [32]byte {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return sha256.Sum256(b)
}
