package pipeline

// A control registered over an ended one is a lifecycle defect: fail loudly in
// tests instead of replacing it (ARS-013 §2.2.1). An init, not a TestMain,
// because the integration build has its own TestMain.
func init() { strictControls = true }
