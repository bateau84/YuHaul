package quota

import (
	"context"
	"database/sql"
	"strings"
	"testing"
	"time"
)

// The overview and stats GETs reach Ledger.Budget, which reads the next reset.
// A read must never write: an expired provider-reported reset used to be
// overwritten with "" on read, and the next read then failed to parse it.

func storedResetNextAt(t *testing.T, db *sql.DB) (string, bool) {
	t.Helper()
	var v string
	err := db.QueryRow(`SELECT value FROM quota_settings WHERE key = 'reset_next_at'`).Scan(&v)
	if err == sql.ErrNoRows {
		return "", false
	}
	if err != nil {
		t.Fatalf("read reset_next_at: %v", err)
	}
	return v, true
}

func TestExpiredAPIResetReadsFallBackToScheduleWithoutWriting(t *testing.T) {
	ctx := context.Background()
	l, db := newTestLedger(t)

	if err := l.SetResetSchedule(ctx, "UTC", "00:00"); err != nil {
		t.Fatalf("set schedule: %v", err)
	}
	expired := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	if err := l.RecordAPIReset(ctx, expired); err != nil {
		t.Fatalf("record api reset: %v", err)
	}
	want := expired.Format(time.RFC3339)

	wantNext := nextResetAfter(time.Now(), time.UTC, 0)
	for i := 0; i < 3; i++ {
		b, err := l.Budget(ctx)
		if err != nil {
			t.Fatalf("Budget read %d: %v", i, err)
		}
		if !b.ResetKnown {
			t.Fatalf("read %d: reset should be known from the schedule", i)
		}
		// The schedule's next reset is midnight UTC; allow a day rollover
		// between the expectation and the read.
		if !b.NextReset.Equal(wantNext) && !b.NextReset.Equal(wantNext.Add(24*time.Hour)) {
			t.Fatalf("read %d: NextReset = %s, want schedule reset %s", i, b.NextReset, wantNext)
		}
		if !b.NextReset.After(time.Now().Add(-time.Second)) {
			t.Fatalf("read %d: NextReset %s is not in the future", i, b.NextReset)
		}
		if got, ok := storedResetNextAt(t, db); !ok || got != want {
			t.Fatalf("read %d wrote reset_next_at: got %q (present=%v), want it untouched at %q", i, got, ok, want)
		}
	}

	// Admission-side bucketing is untouched by the expired override.
	date, err := l.bucketDate(ctx, time.Now())
	if err != nil {
		t.Fatalf("bucketDate: %v", err)
	}
	if want := time.Now().UTC().Format("2006-01-02"); date != want {
		t.Errorf("bucketDate = %q, want %q", date, want)
	}
	if ok, _, err := l.CanAfford(ctx, 1); err != nil || !ok {
		t.Errorf("CanAfford with an expired override = %v, %v; want true, nil", ok, err)
	}
}

// A row blanked by an earlier build must not keep the read path failing.
func TestBlankResetNextAtIsTreatedAsAbsent(t *testing.T) {
	ctx := context.Background()
	l, db := newTestLedger(t)
	if _, err := db.Exec(`INSERT INTO quota_settings (key, value) VALUES ('reset_next_at', '')`); err != nil {
		t.Fatalf("seed blank reset_next_at: %v", err)
	}
	for i := 0; i < 2; i++ {
		b, err := l.Budget(ctx)
		if err != nil {
			t.Fatalf("Budget read %d with blank reset_next_at: %v", i, err)
		}
		if !b.ResetKnown || b.NextReset.IsZero() {
			t.Fatalf("read %d: want the default schedule's reset, got %+v", i, b)
		}
	}
	if got, ok := storedResetNextAt(t, db); !ok || got != "" {
		t.Errorf("reads changed the blank row: %q present=%v", got, ok)
	}
}

// Only the expired/blank cases are tolerated; real corruption still surfaces.
func TestMalformedResetNextAtIsStillAnError(t *testing.T) {
	ctx := context.Background()
	l, db := newTestLedger(t)
	if _, err := db.Exec(`INSERT INTO quota_settings (key, value) VALUES ('reset_next_at', 'not-a-time')`); err != nil {
		t.Fatalf("seed: %v", err)
	}
	_, err := l.Budget(ctx)
	if err == nil || !strings.Contains(err.Error(), "parse reset_next_at") {
		t.Fatalf("Budget error = %v, want a parse reset_next_at error", err)
	}
	if got, _ := storedResetNextAt(t, db); got != "not-a-time" {
		t.Errorf("read rewrote the malformed value to %q", got)
	}
}

// A future provider-reported reset still takes precedence and stays stored.
func TestFutureAPIResetStillWinsOnRead(t *testing.T) {
	ctx := context.Background()
	l, db := newTestLedger(t)
	future := time.Now().UTC().Add(3 * time.Hour).Truncate(time.Second)
	if err := l.RecordAPIReset(ctx, future); err != nil {
		t.Fatal(err)
	}
	b, err := l.Budget(ctx)
	if err != nil || !b.ResetKnown || !b.NextReset.Equal(future) {
		t.Fatalf("Budget = %+v, %v; want next reset %s", b, err, future)
	}
	if got, _ := storedResetNextAt(t, db); got != future.Format(time.RFC3339) {
		t.Errorf("stored reset_next_at = %q", got)
	}
}

// With the write lock held by another connection, a read of an expired
// override must still answer promptly: it must not queue for a write.
func TestExpiredAPIResetReadDoesNotWaitForWriter(t *testing.T) {
	l, db := newTestLedger(t)
	setup := context.Background()
	if err := l.RecordAPIReset(setup, time.Now().UTC().Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}

	writer, err := db.BeginTx(setup, nil)
	if err != nil {
		t.Fatalf("begin writer: %v", err)
	}
	t.Cleanup(func() { _ = writer.Rollback() })
	// Take the database write lock and hold it for the whole read.
	if _, err := writer.Exec(`INSERT INTO quota_settings (key, value) VALUES ('writer_probe', '1')`); err != nil {
		t.Fatalf("hold write lock: %v", err)
	}

	for i := 0; i < 3; i++ {
		ctx, cancel := context.WithTimeout(setup, time.Second)
		start := time.Now()
		b, err := l.Budget(ctx)
		cancel()
		if err != nil {
			t.Fatalf("Budget read %d under writer contention after %s: %v", i, time.Since(start), err)
		}
		if !b.ResetKnown {
			t.Fatalf("read %d: reset not known", i)
		}
	}
}
