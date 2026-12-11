package store

// SetWriterRestoreFault makes every busy_timeout restore of the writer helper
// fail with f's error until the returned function is called.
func SetWriterRestoreFault(f func() error) (reset func()) {
	writerRestoreFault = f
	return func() { writerRestoreFault = nil }
}
