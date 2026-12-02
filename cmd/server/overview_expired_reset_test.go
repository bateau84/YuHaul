package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/pipeline"
	"github.com/bateau84/YuHaul/internal/queue"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/server"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/bateau84/YuHaul/internal/store"
)

// GET /api/overview over the real overviewProvider, ledger and database must
// reflect an expired provider-reported reset without writing, on every read,
// including while another connection holds the database write lock.
func TestOverviewWithExpiredAPIResetReadsOnly(t *testing.T) {
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "overview.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	stateStore, err := state.NewStore(db)
	if err != nil {
		t.Fatalf("state store: %v", err)
	}
	queueStore, err := queue.NewStore(db)
	if err != nil {
		t.Fatalf("queue store: %v", err)
	}
	ledger := quota.New(db)
	if err := ledger.SetResetSchedule(ctx, "UTC", "00:00"); err != nil {
		t.Fatalf("set schedule: %v", err)
	}
	expired := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	if err := ledger.RecordAPIReset(ctx, expired); err != nil {
		t.Fatalf("record api reset: %v", err)
	}

	srv := server.NewServer(
		&fakePipeline{},
		pipeline.NewBroadcaster(),
		server.WithServerLogger(testLogger(t)),
		server.WithOverviewProvider(&overviewProvider{
			stateStore: stateStore,
			ledger:     ledger,
			queueSvc:   queue.NewService(queueStore, nil),
		}),
	)

	stored := func() string {
		var v string
		if err := db.QueryRow(`SELECT value FROM quota_settings WHERE key = 'reset_next_at'`).Scan(&v); err != nil {
			t.Fatalf("read reset_next_at: %v", err)
		}
		return v
	}
	get := func(label string) map[string]any {
		t.Helper()
		rec := httptest.NewRecorder()
		reqCtx, cancel := context.WithTimeout(ctx, time.Second)
		defer cancel()
		start := time.Now()
		srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/overview", nil).WithContext(reqCtx))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: GET /api/overview = %d after %s, want 200; body %s", label, rec.Code, time.Since(start), rec.Body.String())
		}
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("%s: decode overview: %v", label, err)
		}
		return body
	}
	checkReset := func(label string, body map[string]any) {
		t.Helper()
		q, ok := body["quota"].(map[string]any)
		if !ok {
			t.Fatalf("%s: overview has no quota object: %v", label, body)
		}
		raw, ok := q["reset_at"].(string)
		if !ok {
			t.Fatalf("%s: quota.reset_at missing: %v", label, q)
		}
		at, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			t.Fatalf("%s: quota.reset_at %q: %v", label, raw, err)
		}
		if !at.After(time.Now().Add(-time.Second)) || !at.After(expired) {
			t.Fatalf("%s: quota.reset_at %s should be the schedule's next reset, not the expired override %s", label, at, expired)
		}
		if got := stored(); got != expired.Format(time.RFC3339) {
			t.Fatalf("%s: the read changed reset_next_at to %q", label, got)
		}
	}

	for i := 0; i < 3; i++ {
		checkReset("repeat read", get("repeat read"))
	}

	// Hold the database write lock on another connection for the rest of the test.
	writer, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatalf("begin writer: %v", err)
	}
	t.Cleanup(func() { _ = writer.Rollback() })
	if _, err := writer.Exec(`INSERT INTO quota_settings (key, value) VALUES ('writer_probe', '1')`); err != nil {
		t.Fatalf("hold write lock: %v", err)
	}
	for i := 0; i < 3; i++ {
		checkReset("read under writer contention", get("read under writer contention"))
	}
}
