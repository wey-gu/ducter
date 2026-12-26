package store

import (
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1165: a task on another computer shows that computer's account, beside the home's.
func TestAccountUsageByComputer(t *testing.T) {
	s := New()
	s.Apply(protocol.ServerFrame{T: "account_usage", Harness: "codex", Why: "unsupported"})
	s.Apply(protocol.ServerFrame{T: "account_usage", Harness: "codex", Device: "w1", Why: "signed_out"})
	if a, b := s.AccountUsage[UsageKey("codex", "local")].Why, s.AccountUsage[UsageKey("codex", "w1")].Why; a != "unsupported" || b != "signed_out" {
		t.Fatalf("home %q, w1 %q", a, b)
	}
}
