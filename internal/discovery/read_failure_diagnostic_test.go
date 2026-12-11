package discovery

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/bateau84/YuHaul/internal/auth"
	"github.com/bateau84/YuHaul/internal/diag"
	"github.com/bateau84/YuHaul/internal/quota"
	"github.com/bateau84/YuHaul/internal/state"
	"github.com/stretchr/testify/require"
)

// runBoundAgainst runs a real bound discovery against a fake YouTube and
// returns the run-failure reason the pipeline stores for its error
// (failRun stores diag.Reason(err, "discovery phase failed")).
func runBoundAgainst(t *testing.T, handler http.HandlerFunc, prepare func(context.Context, *testing.T, *sql.DB)) string {
	t.Helper()
	ctx := context.Background()
	db := openTestDB(t)
	key := []byte("01234567890123456789012345678901")
	tokenStore, err := auth.NewSQLiteTokenStore(db, key)
	require.NoError(t, err)
	service, err := auth.NewService(&auth.ServiceConfig{ClientID: "client", ClientSecret: "secret", RedirectURL: "http://localhost/callback", EncryptionKey: string(key)}, tokenStore, auth.NewInMemoryStateStore())
	require.NoError(t, err)
	require.NoError(t, tokenStore.Save(ctx, &auth.TokenRecord{Provider: "youtube", AccessToken: "valid", RefreshToken: "refresh", TokenType: "Bearer", Expiry: time.Now().Add(time.Hour), Scopes: auth.DefaultScopes()}))
	binding, err := service.Bind(ctx)
	require.NoError(t, err)
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	st, err := state.NewStore(db)
	require.NoError(t, err)
	runID, err := st.CreateRun(ctx, &state.Run{StartedAt: time.Now().UTC(), RunType: state.RunTypeManual, Status: state.RunStatusRunning})
	require.NoError(t, err)
	if prepare != nil {
		prepare(ctx, t, db)
	}
	engine := NewEngine(service, state.NewMachine(st), quota.New(db), db, WithBaseURL(server.URL))
	_, err = engine.RunBound(ctx, runID, binding)
	require.Error(t, err)
	return diag.Reason(err, "discovery phase failed")
}

// resetMidBody answers 200 with a declared length, writes part of the body
// and drops the connection: a reset in the middle of a subscriptions scan.
func resetMidBody(t *testing.T) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		conn, buf, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Errorf("hijack: %v", err)
			return
		}
		_, _ = fmt.Fprint(buf, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 4096\r\n\r\n{\"items\":[{\"snippet\":")
		_ = buf.Flush()
		_ = conn.Close()
	}
}

// Production run 109: a transport failure during discovery was stored as
// code=unknown_error. It must carry the registered transport code.
func TestDiscoveryReadTransportFailureStoresTransportCode(t *testing.T) {
	t.Run("reset mid-body", func(t *testing.T) {
		require.Equal(t, "diag:v1 phase=discovery operation=discover code=transport_error",
			runBoundAgainst(t, resetMidBody(t), nil))
	})
	t.Run("connection dropped before a response", func(t *testing.T) {
		require.Equal(t, "diag:v1 phase=discovery operation=discover code=transport_error",
			runBoundAgainst(t, func(w http.ResponseWriter, _ *http.Request) {
				if conn, _, err := w.(http.Hijacker).Hijack(); err == nil {
					_ = conn.Close()
				}
			}, nil))
	})
}

// A ledger SQLite fault while accounting an otherwise good read carries the
// registered sqlite code instead of unknown_error.
func TestDiscoveryLedgerSQLiteFaultStoresSQLiteCode(t *testing.T) {
	reason := runBoundAgainst(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = fmt.Fprint(w, `{"items":[]}`)
	}, func(ctx context.Context, t *testing.T, db *sql.DB) {
		_, err := db.ExecContext(ctx, `CREATE TRIGGER reject_attempt BEFORE INSERT ON quota_ledger BEGIN SELECT RAISE(ABORT, 'injected ledger fault'); END`)
		require.NoError(t, err)
	})
	require.Contains(t, reason, "code=sqlite_error sqlite=SQLITE_CONSTRAINT", reason)
}
