package quota

import (
	"encoding/json"
	"testing"
	"time"
)

// TestBudgetSnapshotJSON pins the wire shape shared by GET /api/overview and
// GET /api/analytics/quota, including when reset_at is left out.
func TestBudgetSnapshotJSON(t *testing.T) {
	reset := time.Date(2026, 12, 12, 0, 0, 0, 0, time.FixedZone("PST", -8*3600))
	tests := []struct {
		name string
		in   BudgetSnapshot
		want string
	}{
		{
			name: "known reset is RFC 3339 UTC",
			in:   BudgetSnapshot{Date: "2026-12-11", DailyLimit: 100, Consumed: 30, Remaining: 70, NextReset: reset, ResetKnown: true},
			want: `{"daily_limit":100,"consumed_today":30,"remaining":70,"reset_at":"2026-12-12T08:00:00Z"}`,
		},
		{
			name: "zero reset is omitted",
			in:   BudgetSnapshot{DailyLimit: 100, Consumed: 30, Remaining: 70, ResetKnown: true},
			want: `{"daily_limit":100,"consumed_today":30,"remaining":70}`,
		},
		{
			name: "unknown reset is omitted",
			in:   BudgetSnapshot{DailyLimit: 100, Consumed: 30, Remaining: 70, NextReset: reset},
			want: `{"daily_limit":100,"consumed_today":30,"remaining":70}`,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := json.Marshal(tt.in)
			if err != nil {
				t.Fatal(err)
			}
			if string(got) != tt.want {
				t.Errorf("json.Marshal = %s, want %s", got, tt.want)
			}
		})
	}
}
