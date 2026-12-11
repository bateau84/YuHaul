package youtube

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

type finalized struct {
	category  string
	status    int
	ctxLiveAt bool
}

// stallServer stalls either before writing headers or after a 200 header and
// a partial body, longer than the attempt deadline (ARS-024 §2, T2).
func stallServer(t *testing.T, midBody bool) *httptest.Server {
	t.Helper()
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if midBody {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"items":[`))
			w.(http.Flusher).Flush()
		}
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(func() { close(release); srv.Close() })
	return srv
}

func TestReadAttemptDeadlineIsATransportFaultNotAnInterruption(t *testing.T) {
	for _, tc := range []struct {
		name         string
		midBody      bool
		wantCategory string
		wantStatus   int
	}{
		{"stall before headers", false, "transient", 0},
		{"stall mid-body after 200 headers", true, "success", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := stallServer(t, tc.midBody)
			var got []finalized
			ctx := context.Background()
			c := NewAuthorizedClient(ctx, nil, WithBaseURL(srv.URL), WithQuotaReads(), WithReadAttemptDeadline(150*time.Millisecond),
				WithRequestDispatcher(func(rctx context.Context, req *http.Request, rt http.RoundTripper) (*http.Response, RequestAdmission, error) {
					resp, err := rt.RoundTrip(req)
					return resp, RequestAdmission{AdmittedAt: time.Now(), Finalize: func(fctx context.Context, cat string, status int) error {
						got = append(got, finalized{cat, status, fctx.Err() == nil})
						return nil
					}}, err
				}))
			start := time.Now()
			_, err := c.ListSubscriptions(ctx, "")
			require.Less(t, time.Since(start), 5*time.Second)

			var re *ReadError
			require.False(t, errors.As(err, &re), "an expired attempt is not a ReadError: %v", err)
			var te *ReadTransportError
			require.True(t, errors.As(err, &te), "got %T %v", err, err)
			require.False(t, te.Canceled)
			require.True(t, IsTransientRead(err))
			require.Equal(t, []finalized{{tc.wantCategory, tc.wantStatus, true}}, got, "finalization uses the caller's live context")
		})
	}
}

func TestCallerCancellationDuringStallIsStillAnInterruption(t *testing.T) {
	srv := stallServer(t, false)
	ctx, cancel := context.WithCancel(context.Background())
	c := NewAuthorizedClient(context.Background(), nil, WithBaseURL(srv.URL), WithQuotaReads(), WithReadAttemptDeadline(10*time.Second),
		WithRequestDispatcher(func(rctx context.Context, req *http.Request, rt http.RoundTripper) (*http.Response, RequestAdmission, error) {
			time.AfterFunc(50*time.Millisecond, cancel)
			resp, err := rt.RoundTrip(req)
			return resp, RequestAdmission{AdmittedAt: time.Now(), Finalize: func(context.Context, string, int) error { return nil }}, err
		}))
	start := time.Now()
	_, err := c.ListSubscriptions(ctx, "")
	require.Less(t, time.Since(start), 5*time.Second)
	var te *ReadTransportError
	require.True(t, errors.As(err, &te))
	require.True(t, te.Canceled)
	require.False(t, IsTransientRead(err))
}

func TestIsTransientRead(t *testing.T) {
	for _, tc := range []struct {
		name string
		err  error
		want bool
	}{
		{"transport", &ReadTransportError{}, true},
		{"transport canceled", &ReadTransportError{Canceled: true}, false},
		{"503", &APIError{Status: 503, Reason: "backendError", Reasons: []string{"backendError"}, Complete: true}, true},
		{"500 incomplete", &APIError{Status: 500}, true},
		{"429", &APIError{Status: 429, Reason: "rateLimitExceeded", Reasons: []string{"rateLimitExceeded"}, Complete: true}, true},
		{"403 rate", &APIError{Status: 403, Reason: "userRateLimitExceeded", Reasons: []string{"userRateLimitExceeded"}, Complete: true}, true},
		{"403 rate incomplete", &APIError{Status: 403, Reason: "rateLimitExceeded", Reasons: []string{"rateLimitExceeded"}}, false},
		{"403 quota", &APIError{Status: 403, Reason: "quotaExceeded", Reasons: []string{"quotaExceeded"}, Complete: true}, false},
		{"403 mixed", &APIError{Status: 403, Reason: "rateLimitExceeded", Reasons: []string{"rateLimitExceeded", "forbidden"}, Complete: true}, false},
		{"403 forbidden", &APIError{Status: 403, Reason: "forbidden", Reasons: []string{"forbidden"}, Complete: true}, false},
		{"404", &APIError{Status: 404, Reason: "notFound", Reasons: []string{"notFound"}, Complete: true}, false},
		{"401", &APIError{Status: 401}, false},
		{"invalid", invalidResponseError(nil, "x"), false},
		{"read error wrapping transport", &ReadError{Primary: &ReadTransportError{}, Accounting: errors.New("ledger")}, false},
		{"canceled", context.Canceled, false},
		{"text", errors.New("connection reset by peer"), false},
	} {
		t.Run(tc.name, func(t *testing.T) { require.Equal(t, tc.want, IsTransientRead(tc.err)) })
	}
}
