package youtube

import (
	"context"
	"errors"
	"fmt"
	"net/http"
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
