package youtube

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// ReadTransportError.Canceled means the caller's context ended (ARS-024 §2.2,
// §2.5). A deadline that belongs to the attempt alone, while the caller is
// still live, is a transport failure, not a cancellation.
func TestReadTransportCanceledFollowsCallerContext(t *testing.T) {
	attemptExpired := fmt.Errorf("round trip: %w", context.DeadlineExceeded)
	for _, tc := range []struct {
		name         string
		cancelCaller bool
		want         bool
	}{
		{"attempt deadline, caller live", false, false},
		{"caller canceled", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			c := NewAuthorizedClient(context.Background(), nil, WithBaseURL("http://youtube.invalid"), WithQuotaReads(),
				WithRequestDispatcher(func(context.Context, *http.Request, http.RoundTripper) (*http.Response, RequestAdmission, error) {
					if tc.cancelCaller {
						cancel()
					}
					return nil, RequestAdmission{AdmittedAt: time.Now(), Finalize: func(context.Context, string, int) error { return nil }}, attemptExpired
				}))

			_, err := c.ListSubscriptions(ctx, "")

			var te *ReadTransportError
			require.True(t, errors.As(err, &te), "got %T", err)
			require.Equal(t, tc.want, te.Canceled)
		})
	}
}

// Reviewer MINOR-4: the 2xx body-read path and the no-response branch also
// set Canceled from the caller's context only.
func TestReadTransportCanceledOnBodyAndNoResponsePaths(t *testing.T) {
	admitted := func() RequestAdmission {
		return RequestAdmission{AdmittedAt: time.Now(), Finalize: func(context.Context, string, int) error { return nil }}
	}
	for _, tc := range []struct {
		name         string
		resp         func() *http.Response
		cancelCaller bool
		want         bool
	}{
		{"body read fails, caller live", failingBody, false, false},
		{"body read fails, caller canceled", failingBody, true, true},
		// Defensive branch: net/http never returns (nil, nil), so it is unreachable
		// in production; only a custom dispatcher can produce it.
		{"dispatcher returns neither response nor error", func() *http.Response { return nil }, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			c := NewAuthorizedClient(context.Background(), nil, WithBaseURL("http://youtube.invalid"), WithQuotaReads(),
				WithRequestDispatcher(func(context.Context, *http.Request, http.RoundTripper) (*http.Response, RequestAdmission, error) {
					if tc.cancelCaller {
						cancel()
					}
					return tc.resp(), admitted(), nil
				}))

			_, err := c.ListSubscriptions(ctx, "")

			var te *ReadTransportError
			require.True(t, errors.As(err, &te), "got %T", err)
			require.Equal(t, tc.want, te.Canceled)
		})
	}
}

// failingBody is a 200 whose body fails with a plain I/O error mid-read.
func failingBody() *http.Response {
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(io.MultiReader(strings.NewReader(`{"items":[`), errReader{}))}
}

type errReader struct{}

func (errReader) Read([]byte) (int, error) { return 0, errors.New("connection reset by peer") }
