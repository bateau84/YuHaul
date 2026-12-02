package buildinfo

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"
)

func serve(t *testing.T) (*httptest.ResponseRecorder, map[string]string) {
	t.Helper()
	rec := httptest.NewRecorder()
	Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/version", nil))
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body %q: %v", rec.Body.String(), err)
	}
	return rec, body
}

func TestHandlerDefaultsToUnknown(t *testing.T) {
	rec, body := serve(t)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	for _, k := range []string{"version", "commit", "built_at"} {
		if body[k] != "unknown" {
			t.Errorf("%s = %q, want unknown", k, body[k])
		}
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q", got)
	}
}

func TestHandlerReportsInjectedValues(t *testing.T) {
	oldV, oldC, oldB := Version, Commit, BuiltAt
	t.Cleanup(func() { Version, Commit, BuiltAt = oldV, oldC, oldB })
	Version, Commit, BuiltAt = "1.2.3", "abc1234", "2026-01-02T03:04:05Z"

	_, body := serve(t)
	if body["version"] != "1.2.3" || body["commit"] != "abc1234" || body["built_at"] != "2026-01-02T03:04:05Z" {
		t.Fatalf("body = %v", body)
	}
}

// V2: the handler every probe uses cannot reach the database, quota, queue,
// auth, provider or pipeline code, even transitively. A change that makes
// buildinfo import any of them would let a slow database make the probe slow.
func TestHandlerHasNoApplicationDependencies(t *testing.T) {
	out, err := exec.Command("go", "list", "-deps", "-f", "{{.ImportPath}}", ".").Output()
	if err != nil {
		t.Fatalf("go list -deps: %v", err)
	}
	const module = "github.com/bateau84/YuHaul"
	for _, dep := range strings.Fields(string(out)) {
		switch {
		case dep == module+"/internal/buildinfo":
		case strings.HasPrefix(dep, module+"/"):
			t.Errorf("buildinfo depends on application package %s", dep)
		case dep == "database/sql", strings.HasPrefix(dep, "database/sql/"),
			strings.HasPrefix(dep, "modernc.org/"), strings.Contains(dep, "sqlite"):
			t.Errorf("buildinfo depends on database package %s", dep)
		}
	}
}
