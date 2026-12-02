package main

import (
	"os"
	"regexp"
	"strconv"
	"testing"

	"github.com/stretchr/testify/require"
)

// The probe block the Deployment must carry (authorization ADR-008). All
// three probes use the DB-free GET /api/version; the startup probe's
// 60 failures x 5 s period is the 300 s pre-listen allowance. 300 s is the
// configured Kubernetes budget, not a guarantee of the exact earliest kill.
const probeBlock = `          startupProbe:
            httpGet:
              path: /api/version
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 60
          livenessProbe:
            httpGet:
              path: /api/version
              port: http
            periodSeconds: 30
            timeoutSeconds: 5
            failureThreshold: 3
          readinessProbe:
            httpGet:
              path: /api/version
              port: http
            periodSeconds: 10
            timeoutSeconds: 5
            failureThreshold: 3
`

func readManifest(t *testing.T) string {
	t.Helper()
	raw, err := os.ReadFile("../../k8s/deployment.yaml")
	require.NoError(t, err)
	return string(raw)
}

// ADR-007 required test 9 (shutdown part, unchanged by ADR-008): the
// Deployment gives the in-process shutdown budget (15 s run drain + 10 s HTTP
// + 15 s import = 40 s) room before SIGKILL, and keeps the single-replica
// Recreate strategy that ADR-005's single-owner premise needs.
func TestDeploymentManifestShutdownContract(t *testing.T) {
	manifest := readManifest(t)

	grace := regexp.MustCompile(`(?m)^      terminationGracePeriodSeconds: (\d+)\s*$`).FindStringSubmatch(manifest)
	require.NotNil(t, grace, "spec.template.spec.terminationGracePeriodSeconds must be set")
	seconds, err := strconv.Atoi(grace[1])
	require.NoError(t, err)
	require.GreaterOrEqual(t, seconds, 60)

	require.Regexp(t, `(?m)^  strategy:\n    type: Recreate\n`, manifest)
	require.Regexp(t, `(?m)^  replicas: 1\s*$`, manifest, "one replica: ADR-005 assumes a single writer")
}

// V1: the probes are exactly the ADR-008 block, none of them depends on
// /api/overview (database, quota, queue), and the startup probe allows at
// least 300 s before the container is restarted.
func TestDeploymentManifestProbeContract(t *testing.T) {
	manifest := readManifest(t)

	require.Contains(t, manifest, probeBlock, "the probes are the ADR-008 block, exactly")

	probes := regexp.MustCompile(`(?m)^          (?:startup|liveness|readiness)Probe:\n(?:            .*\n)+`).FindAllString(manifest, -1)
	require.Len(t, probes, 3, "exactly one startup, one liveness and one readiness probe")
	for _, p := range probes {
		require.NotContains(t, p, "/api/overview", "a probe must not depend on the database-backed overview:\n%s", p)
		require.Contains(t, p, "path: /api/version\n")
	}
	require.NotContains(t, manifest, "initialDelaySeconds", "the startup probe, not a fixed delay, protects the pre-listen work")
	require.NotContains(t, manifest, "exec:", "no probe may run a command")

	startup := regexp.MustCompile(`(?m)^          startupProbe:\n(?:            .*\n)+`).FindString(manifest)
	period := intField(t, startup, "periodSeconds")
	failures := intField(t, startup, "failureThreshold")
	require.GreaterOrEqual(t, period*failures, 300, "the startup window must cover the pre-listen index work")
}

func intField(t *testing.T, block, name string) int {
	t.Helper()
	m := regexp.MustCompile(`(?m)^\s+` + name + `: (\d+)\s*$`).FindStringSubmatch(block)
	require.NotNil(t, m, "%s in:\n%s", name, block)
	n, err := strconv.Atoi(m[1])
	require.NoError(t, err)
	return n
}
