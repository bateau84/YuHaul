package store

import "time"

// SetWriterRestoreFault makes every busy_timeout restore of the writer helper
// fail with f's error until the returned function is called.
func SetWriterRestoreFault(f func() error) (reset func()) {
	writerRestoreFault = f
	return func() { writerRestoreFault = nil }
}

// WriterPause returns the helper's pause before attempt i+1 (0-based).
func WriterPause(i int) time.Duration { return writerPause(i) }
