package diag

import (
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/bateau84/YuHaul/internal/youtube"
)

// sqliteFault returns a real driver error (SQLITE_CONSTRAINT from a CHECK).
func sqliteFault(t *testing.T) error {
	t.Helper()
	db, err := sql.Open("sqlite", "file:"+filepath.Join(t.TempDir(), "fault.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	_, err = db.Exec(`CREATE TABLE t (x INTEGER CHECK (x > 0)); INSERT INTO t VALUES (0)`)
	if err == nil {
		t.Fatal("expected a sqlite error")
	}
	return err
}

// Production run 109 failed with code=unknown_error in discovery: read
// failures the YouTube adapter sanitises were invisible to the classifier.
func TestClassifyYouTubeReadErrors(t *testing.T) {
	sqliteErr := sqliteFault(t)
	tests := []struct {
		name string
		err  error
		want string
	}{
		{"admitted transport failure",
			&youtube.ReadError{Primary: &youtube.ReadTransportError{}, Accounting: errors.New(markerFreeSecret)},
			"diag:v1 phase=discovery operation=discover code=transport_error"},
		{"bare transport failure, wrapped",
			fmt.Errorf("discovery %s: %w", markerFreeSecret, &youtube.ReadTransportError{}),
			"diag:v1 phase=discovery operation=discover code=transport_error"},
		// Canceled means the caller's context ended; the caller's context
		// error, not this flag, supplies that code.
		{"caller-canceled transport releases no transport code",
			&youtube.ReadError{Primary: &youtube.ReadTransportError{Canceled: true}},
			"diag:v1 phase=discovery operation=discover code=unknown_error"},
		{"accounting-only sqlite fault",
			fmt.Errorf("discovery: %w", &youtube.ReadError{Accounting: fmt.Errorf("quota: record attempt: %w", sqliteErr)}),
			"diag:v1 phase=discovery operation=discover code=sqlite_error sqlite=SQLITE_CONSTRAINT"},
		// ARS-019: a secondary accounting error never overwrites the primary
		// cause; it is reported separately.
		{"primary cause wins over accounting",
			&youtube.ReadError{Primary: &youtube.APIError{Status: 500, Reason: "backendError"}, Accounting: sqliteErr, Status: 500},
			"diag:v1 phase=discovery operation=discover code=provider_error status=500 reason=backendError"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := Encode(tt.err, "discovery", "discover"); got != tt.want {
				t.Fatalf("Encode = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestFingerprintShowsStructureNeverText(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want string
	}{
		{"nil", nil, "nil"},
		{"read error",
			fmt.Errorf("discovery %s: %w", markerFreeSecret, &youtube.ReadError{
				Primary:    errors.New(markerFreeSecret),
				Accounting: errors.Join(errors.New(markerFreeSecret), &youtube.ReadTransportError{Canceled: true}),
				Status:     502,
			}),
			"*fmt.wrapError>*youtube.ReadError{Primary=*errors.errorString,Accounting=*errors.joinError[*errors.errorString,*youtube.ReadTransportError{Canceled=true}],Renewal=nil,Interruption=nil,Status=502}"},
		{"provider error", &youtube.APIError{Status: 403, Reason: markerFreeSecret}, "*youtube.APIError{Status=403}"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Fingerprint(tt.err)
			if got != tt.want {
				t.Fatalf("Fingerprint = %q, want %q", got, tt.want)
			}
			if strings.Contains(got, markerFreeSecret) {
				t.Fatal("fingerprint leaked error text")
			}
		})
	}
}

// stringFieldError carries a sentinel in a string field and in its text.
type stringFieldError struct{ Detail string }

func (e *stringFieldError) Error() string { return "detail: " + e.Detail }

func TestFingerprintNeverReleasesTextOrStringFields(t *testing.T) {
	err := fmt.Errorf("outer %s: %w", markerFreeSecret, &youtube.ReadError{
		Primary: &stringFieldError{Detail: markerFreeSecret},
		Status:  200,
	})
	got := Fingerprint(err)
	if strings.Contains(got, markerFreeSecret) {
		t.Fatalf("fingerprint leaked a sentinel: %q", got)
	}
	if want := "*fmt.wrapError>*youtube.ReadError{Primary=*diag.stringFieldError,Accounting=nil,Renewal=nil,Interruption=nil,Status=200}"; got != want {
		t.Fatalf("Fingerprint = %q, want %q", got, want)
	}
}

func TestFingerprintLongChainEndsInEllipsis(t *testing.T) {
	err := error(&stringFieldError{Detail: markerFreeSecret})
	for range maxFingerprintNodes + 1 {
		err = fmt.Errorf("w: %w", err)
	}
	got := Fingerprint(err)
	if !strings.HasSuffix(got, ">…") || strings.Contains(got, markerFreeSecret) {
		t.Fatalf("Fingerprint = %q", got)
	}
}
