---
type: guide
title: Deploying YuHaul
description: Deploy YuHaul on Kubernetes with operator-provided login and TLS, persistent storage, and YouTube authorization.
tags: [operations, deployment, kubernetes, traefik, release]
timestamp: 2026-12-12T00:00:00Z
---

# Deploying YuHaul

YuHaul runs as one container and stores its state in SQLite on a persistent
volume. The container serves both the web interface and the API.

**You must provide login protection before making YuHaul accessible to other
people or networks.** YuHaul itself does not authenticate incoming users.
TLS encrypts traffic but does not provide login. Protect every route to the
web interface, API, OAuth callback and event streams, and prevent alternate
routes from bypassing that protection. An authenticated user has full
administrative access.

This login is separate from **connecting a YouTube account**. The latter
authorizes YuHaul to use YouTube; it does not protect YuHaul from other users.
Traefik is optional: the supplied ingress files show one way to provide login
with Traefik BasicAuth and HTTPS. An operator can instead use another
authentication gateway or reverse proxy with equivalent protection and
trusted HTTPS. The repository does not supply or verify configurations for
those alternatives; validate the whole path yourself.

## Before you begin

You need:

- A Kubernetes cluster, `kubectl` configured for it, and a storage class able
  to provide a 5 GiB ReadWriteOnce volume. The manifests use `default` and
  storage class `standard`; change those in your copies if needed.
- A hostname and DNS, a trusted HTTPS certificate, and an operator-controlled
  login boundary. Keep access restricted until the boundary is verified.
- Google OAuth client credentials with the YouTube Data API enabled and an
  authorized redirect URI of `https://YOUR-HOST/api/auth/callback`. Keep the
  client secret and the encryption key private.
- An image reachable by the cluster. A published release such as
  `ghcr.io/bateau84/yuhaul:v1.16.3` is public. Published images target
  `linux/amd64`. Choose a release appropriate for your deployment and read
  the [upgrade notes](upgrade-notes.md).

The steps below use the repository root and the `default` namespace. Work on
private copies of the manifests: they contain the maintainer's hostname and
image. If using another namespace, change every manifest and the namespace
prefix in the Traefik middleware references. Reapplying unedited files would
reset the image or create resources in `default`.

## Deploy on Kubernetes

1. **Choose the image and storage.** Set `image` in your copy of
   `k8s/deployment.yaml`, and `storageClassName` in `k8s/pvc.yaml` if needed.
   Use a unique image tag or digest: `IfNotPresent` does not pull a rebuilt
   tag already on a node. To build instead, run `docker build -t
   YOUR-REGISTRY/yuhaul:YOUR-TAG .` and push it or load it into the cluster.
   Build arguments `VERSION`, `COMMIT`, and `BUILT_AT` supply the identity
   returned by `/api/version`.

2. **Create the YouTube credentials Secret.** For Google setup and the
   credential values, follow [Installation and Google setup](installation.md).
   From the extracted release directory, create a private copy without
   overwriting an existing file:

   ```bash
   (umask 077; set -C; cat k8s/secret.example.yaml > k8s/secret.yaml) &&
     chmod 600 k8s/secret.yaml
   ```

   If it already exists, preserve its contents, ensure you own it and run
   `chmod 600 k8s/secret.yaml`. Do not enter credentials unless permission
   restriction succeeded; check inherited ACLs and directory access too.
   Replace all values and set `metadata.namespace` to the Deployment's
   namespace, then apply it with `kubectl apply -f k8s/secret.yaml`. Register
   the exact same redirect URL in Google. Do not commit or print the file.
   Kubernetes Secret base64 encoding is not encryption; restrict Secret
   access and configure encryption at rest as appropriate. Preserve the
   encryption key safely: losing or changing it can make credentials unreadable.

3. **Start the application without a public route.** Apply your edited copies
   of `k8s/pvc.yaml`, `k8s/deployment.yaml`, and `k8s/service.yaml`, in that
   order. The Service is `ClusterIP`; do not turn it into a public
   LoadBalancer or NodePort.

   ```bash
   kubectl -n default get pvc yuhaul-data
   kubectl -n default rollout status deployment/yuhaul
   kubectl -n default get pods -l app=yuhaul
   ```

   The PVC should be Bound and the rollout should complete. Startup can take
   several minutes while the search index is prepared. For troubleshooting,
   use `kubectl -n default logs deployment/yuhaul`. The `/api/version` probes
   check that the process serves requests, not database or YouTube health.

4. **Install and verify your login and HTTPS route.** For the supplied
   example, follow [Traefik example](#traefik-example). For another gateway,
   configure it before creating any non-local route to the Service; require
   login for every path and method, prevent plaintext traffic from reaching
   the application, and restrict direct Service/Pod access using your cluster
   controls. A gateway, VPN, or identity-aware proxy is an operator choice,
   not a bundled or tested integration.

5. **Verify before relying on access.** Complete the
   [pre-exposure checklist](#pre-exposure-checklist) from the intended
   client network. If any check fails, restrict access and fix the boundary
   before use.

6. **Connect YouTube.** Open the protected HTTPS URL, sign in through your
   gateway, then connect the YouTube account in YuHaul. Check that Google
   returns to the registered callback and that YuHaul shows the account as
   connected. A gateway login alone does not grant YouTube access.

## Pre-exposure checklist

Keep the application restricted during these checks. Use a controlled,
non-production test route with the same gateway policy and an instrumented,
harmless backend for write-method tests; do not send state-changing test
requests to a live YuHaul. Compare gateway and backend evidence so a response
is not mistaken for protection:

- Verify HTTPS serves a client-trusted certificate for the intended hostname.
  Never send credentials over HTTP. Check that HTTP cannot dispatch to YuHaul
  or issue a credential challenge.
- Without login, exercise representative UI and API reads (`/` and
  `/api/routes`), a write method such as `POST /api/routes` on the controlled
  test route, the OAuth callback (`/api/auth/callback`, without completing an
  authorization), and an event stream (`/api/runs/<id>/stream`). Each must
  receive the gateway's documented unauthenticated response, which can
  differ by path (for example, a JSON `401` for an API). Use backend logs or
  equivalent instrumentation to verify none reaches YuHaul. A callback's
  backend `400` or redirect, an arbitrary `404`, or any other backend status
  is not proof of login.
- Check interactive sign-in separately: confirm invalid credentials cannot
  pass the gateway, and that valid login lets a read reach YuHaul and loads
  the expected UI. For a login-redirect gateway, also verify an unauthenticated
  session is redirected to its actual identity provider, not merely to an
  arbitrary URL.
- Inventory all Ingresses, Gateways, Services, ports, load balancers and
  other routes to YuHaul. Check each non-local route enforces login and
  HTTPS. From networks and workloads that must not bypass login, test that
  direct Service and Pod addresses are unreachable; inspect applicable
  network policy, firewall and RBAC as well. A ClusterIP alone does not
  prevent in-cluster access.

The write-method test must exercise the same gateway rules as the real route;
if that cannot be established, the live write boundary remains unverified.
These checks do not authorize opening access until all intended paths pass.

## Traefik example

The files `k8s/ingress.yaml`, `middleware.yaml`, and `sink.yaml` implement a
Traefik v3 example, not a requirement to use Traefik. Before applying them,
your cluster needs the Ingress and CRD providers, Middleware CRD, an
IngressClass named `traefik`, `web` and `websecure` entrypoints, and access
to Services, EndpointSlices, Middlewares and Secrets. The Ingress provider
needs `allowEmptyServices: true`; the CRD provider uses `safeNaming: false`
for the supplied middleware references. Review the effect of
`allowEmptyServices` on other routes on a shared controller. TLS must reach
Traefik without upstream termination for this example.

The HTTPS route applies BasicAuth to `/` and explicitly enables router TLS.
The separate HTTP route redirects to HTTPS and points only at an empty sink;
it must never point at YuHaul or gain endpoints. The repository does not
install Traefik, cert-manager, or a ClusterIssuer. For the complete
configuration, failure cases, controller settings, certificate challenge,
and verification, see the [Traefik Kubernetes contract](../architecture/spec/ars-003-traefik-basic-auth-kubernetes-contract.md).

1. In your copies, replace the hostname in **both** Ingress rules and the TLS
   hosts list. Set the `cert-manager.io/cluster-issuer` annotation to your
   installed issuer. The example uses cert-manager's `yuhaul-tls` Secret;
   do not edit it by hand while cert-manager owns it. HTTP-01 needs public
   port 80 for the validator; otherwise configure a working DNS-01 solver.
   `kubectl get clusterissuer YOUR-ISSUER` should show it Ready.
2. Create an operator-owned `yuhaul-basic-auth` Secret in the same namespace.
   It must contain exactly one key, `users`, with bcrypt htpasswd records.
   For example, use Apache `htpasswd` with bcrypt. The password is prompted
   for, not passed as an argument:

   ```bash
   ( umask 077
     file=$(mktemp) || exit 1
     trap 'rm -f "$file"' EXIT
     htpasswd -nB YOUR-USERNAME > "$file" &&
       kubectl -n default create secret generic yuhaul-basic-auth --from-file=users="$file"
   )
   ```

   Store temporary files on a suitably protected filesystem; removal does not
   guarantee erasure on all storage. Do not put the password in shell
   history, or repository. To rotate it, replace the Secret with a newly
   generated record and verify both old and new credentials.
3. Apply your copies of `sink.yaml` and `middleware.yaml` before `ingress.yaml`.
   Keep outside access restricted until the certificate and tests below
   succeed. `kubectl -n default get certificate yuhaul-tls` should show
   Ready; verify the certificate from the client as well.
4. Check `kubectl -n default get endpointslices -l
   kubernetes.io/service-name=yuhaul-http-sink` and ensure no sink endpoint
   points to a workload. Inspect both Ingresses: HTTP targets only the sink;
   HTTPS targets `yuhaul`, has TLS enabled and attaches `yuhaul-auth`.
   With this BasicAuth example, unauthenticated and invalid-credential HTTPS
   requests receive `401` and a Basic challenge before the backend; a valid
   login reaches YuHaul. HTTP returns an HTTPS redirect without a Basic
   challenge or backend hit. A `404` is not a successful challenge.
   The [contract's verification section](../architecture/spec/ars-003-traefik-basic-auth-kubernetes-contract.md#verification)
   covers representative reads, writes, callback, event streams, HTTP and
   failure cases. A 404 can be fail-closed but is not a working login.
   Never repair it by removing authentication or routing HTTP to YuHaul.

BasicAuth is a shared credential, not individual authorization or rate
limiting. It protects only traffic through the configured route. Service,
Pod and port-forward access bypass it; restrict those paths with network
controls and Kubernetes RBAC. Do not send credentials to an HTTP URL, even
if it redirects: the first request would already expose them.

## Local operator access

For troubleshooting only, an authorized operator can run
`kubectl -n default port-forward service/yuhaul 8080:80` and open
`http://127.0.0.1:8080/`. This intentionally bypasses ingress login and TLS.
Keep it on loopback, never a shared interface, and stop it when finished.
It does not demonstrate that remote access is protected.

## Data, upgrades and rollback

The `yuhaul-data` PVC holds the SQLite database. Run exactly one writer:
the manifest uses one replica and `Recreate` so the old Pod stops before the
new one starts. Expect brief downtime; do not change to overlapping writers.
The image runs as UID 1000; mounted storage must permit it to write the
database directory and SQLite WAL and shared-memory files.

Before upgrading, identify the current and target versions and follow the
[upgrade notes](upgrade-notes.md), including the applicable preflight and
backup instructions. Preserve the previous image, encryption key and a
consistent backup of the database and any required `-wal` and `-shm` files.
Database migrations may not be reversible by switching images: follow the
version-specific restore procedure for rollback. Do not assume a successful
image rollout proves the migration or recovery path.

## Configuration

The Deployment sets `YUHAUL_DB_PATH` (`/data/yuhaul.db`),
`YUHAUL_HTTP_ADDR` (`:8080`), `YUHAUL_WEB_ROOT` (`/app/web`) and
`YUHAUL_DAILY_QUOTA` (`10000`). It obtains `YUHAUL_OAUTH_CLIENT_ID`,
`YUHAUL_OAUTH_CLIENT_SECRET`, `YUHAUL_OAUTH_REDIRECT_URL` and
`YUHAUL_ENCRYPTION_KEY` from `yuhaul-oauth`. `YUHAUL_YOUTUBE_BASE_URL`
is an optional YouTube API override for testing.

For a proxy that rewrites `Host`, set `YUHAUL_TRUSTED_ORIGINS` to a
comma-separated list of exact public origins whose cross-origin state-changing
requests should be accepted. Use lowercase and omit default ports, for
example `https://yuhaul.example.com`. Invalid entries stop startup. Other
browser cross-origin mutations are refused; requests with neither `Origin`
nor `Sec-Fetch-Site` pass this check. This guard is not login and does not
replace the gateway. See [ADR-050](../architecture/decisions/adr-050-same-origin-rule-for-state-changing-requests.md).

## OAuth callback hostname and client-secret provisioning

For project creation, Google consent and client setup without a source checkout, see [Installation and Google setup](installation.md).

The YouTube OAuth2 flow requires a registered redirect URI. The value of
`YUHAUL_OAUTH_REDIRECT_URL` must match one of the **Authorized redirect URIs**
configured in the Google Cloud Console exactly, including scheme, hostname, and
path. The application exposes the callback handler at `/api/auth/callback`.

For the Kubernetes ingress hostname `<your-host>`, set:

```text
https://${YUHAUL_HOST}/api/auth/callback
```

Provision the client secret by editing the protected `k8s/secret.yaml` copy
and applying it with `kubectl apply`. The client secret is provided to the
container as an environment variable and used for both the authorization code
exchange and ongoing token refresh. Keep it available and private.

If you correct a callback mismatch after deployment, update the authorized URI
in Google and `redirect-url` in your protected Secret file. Confirm its
`metadata.namespace` is the namespace containing Deployment `yuhaul`; the
released manifests use `default`. Apply the file, then restart the Deployment:
Secret-backed environment variables do not change in an existing container.
For the default namespace (replace `default` if you changed it):

```bash
kubectl -n default apply -f k8s/secret.yaml &&
  kubectl -n default rollout restart deployment/yuhaul &&
  kubectl -n default rollout status deployment/yuhaul
```

If any command fails, resolve that failure and repeat the sequence; retry the
connection in Settings only after the entire sequence succeeds.
The `Recreate` rollout causes brief downtime. Do not replace the encryption
key when correcting the callback.

## Docker run (without Kubernetes)

The following uses the public v1.17.0 release image and requires Docker Engine
28.0.0 or later; no source checkout or build is needed. Older Engine releases
can expose localhost-published ports to hosts on the same network segment.
Use a trusted host and prevent other routes, including direct container
network access. Set the environment variables from your protected values first,
including `YUHAUL_HOST`.

This local-only example has no authentication or TLS. The loopback port alone
cannot serve the registered HTTPS OAuth callback. For the callback and remote
access, configure a trusted HTTPS gateway that also requires login; loopback
publishing does not replace that protection. Do not publish the container
directly to the network.

```bash
docker run -d \
  --name yuhaul \
  -p 127.0.0.1:8080:8080 \
  -v yuhaul-data:/data \
  -e YUHAUL_OAUTH_CLIENT_ID \
  -e YUHAUL_OAUTH_CLIENT_SECRET \
  -e YUHAUL_OAUTH_REDIRECT_URL=https://${YUHAUL_HOST}/api/auth/callback \
  -e YUHAUL_ENCRYPTION_KEY \
  ghcr.io/bateau84/yuhaul:v1.17.0
```

The SPA is built into the container image during `docker build`; no external
volume for static assets is required.

The image runs as UID 1000 and owns its `/data` directory, so new Docker named
or anonymous volumes can initialize the default `/data/yuhaul.db` without root.
Existing volumes and bind mounts must already permit UID 1000 to write the
database directory and files (including SQLite WAL/shm files); the entrypoint
does not change mounted-data ownership. Kubernetes uses the existing
`runAsUser`, `runAsGroup`, and `fsGroup: 1000` deployment settings; the storage
driver must support that volume permission contract. Image ownership does not
override a mounted PVC's permissions.

If you have a source checkout and build your own image, repeat the release image smoke check locally after building:

```sh
docker build -t yuhaul-smoke:verify .
sh scripts/smoke-image.sh yuhaul-smoke:verify
# For Podman: CONTAINER_RUNTIME=podman sh scripts/smoke-image.sh IMAGE
```

The check runs the unchanged default entrypoint/CMD, verifies UID 1000, database
creation, API/SPA readiness, fresh anonymous/named volumes and database restart,
then removes its containers and volumes. It does not verify a Kubernetes PVC.

## Releases and published images

Release images are published as `ghcr.io/bateau84/yuhaul:vX.Y.Z`, not a
moving `latest` tag. Prefer a digest for exact artifact identity. The release
pipeline does not update your deployment; choose and apply the image yourself.
For publication, failure recovery and release mechanics, see
[ADR-016](../architecture/decisions/adr-016-semantic-release-image-publication.md).
