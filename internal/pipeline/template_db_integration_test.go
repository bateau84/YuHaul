//go:build integration

package pipeline

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/bateau84/YuHaul/internal/store"
)

// migratedTemplate is one fully migrated database built once per test binary.
// Race tests build a fresh environment per iteration (raceIterations, ARS-015
// §7.5); running every migration for each of those dominated their runtime and
// made them time out under load. Each environment now gets its own copy of
// this file, opened through store.Open, whose migrations then find nothing to
// apply.
var migratedTemplate struct {
	once sync.Once
	dir  string
	path string
	err  error
}

func TestMain(m *testing.M) {
	code := m.Run()
	if migratedTemplate.dir != "" {
		if err := os.RemoveAll(migratedTemplate.dir); err != nil {
			fmt.Fprintf(os.Stderr, "removing template database: %v\n", err)
		}
	}
	os.Exit(code)
}

// openMigratedCopy opens path as a private copy of the migrated template.
func openMigratedCopy(ctx context.Context, path string) (*sql.DB, error) {
	t := &migratedTemplate
	t.once.Do(func() { t.dir, t.path, t.err = buildMigratedTemplate(ctx) })
	if t.err != nil {
		return nil, t.err
	}
	if err := copyFile(t.path, path); err != nil {
		return nil, err
	}
	return store.Open(ctx, path)
}

func buildMigratedTemplate(ctx context.Context) (dir, path string, err error) {
	dir, err = os.MkdirTemp("", "yuhaul-pipeline-template-")
	if err != nil {
		return "", "", err
	}
	db, err := store.Open(ctx, filepath.Join(dir, "source.db"))
	if err != nil {
		return dir, "", fmt.Errorf("migrating template: %w", err)
	}
	defer db.Close()
	path = filepath.Join(dir, "template.db")
	// VACUUM INTO writes one self-contained file, with nothing left in a WAL.
	if _, err := db.ExecContext(ctx, `VACUUM INTO ?`, path); err != nil {
		return dir, "", fmt.Errorf("writing template: %w", err)
	}
	return dir, path, nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}
