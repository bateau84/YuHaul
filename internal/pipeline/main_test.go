package pipeline

import (
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	// A control registered over an ended one is a lifecycle defect: fail
	// loudly in tests instead of replacing it (ARS-013 §2.2.1).
	strictControls = true
	os.Exit(m.Run())
}
