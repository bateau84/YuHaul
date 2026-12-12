---
type: guide
title: Install YuHaul and connect Google
description: Prepare Google OAuth credentials and install the released YuHaul container.
tags: [installation, setup, oauth, kubernetes]
timestamp: 2026-12-12T00:00:00Z
---

# Install YuHaul and connect Google

This guide covers the released **v1.17.0** container. You will create a Google Cloud project and OAuth Web client, put the client credentials into your deployment, then connect your YouTube account in YuHaul. You do not need a source checkout. Google Console labels can change; use its help if a screen differs.

## Before you start

You need a Google account with a YouTube account, and a Google Cloud project you can create and administer. A work or school administrator may need to allow access to YouTube. You also need an HTTPS hostname for your installation and a Kubernetes cluster with `kubectl` access, persistent storage, Traefik v3 and cert-manager configured as described in [Deploying YuHaul](deployment.md#quick-start-with-kubernetes). That guide explains DNS, certificate issuance, BasicAuth and verification; the application has no login of its own. Do not expose it without the documented protection and a trusted certificate.

A plain Docker deployment is also possible; see [Docker run](deployment.md#docker-run-without-kubernetes). It still needs a secure HTTPS access path and the same OAuth values. Kubernetes is the supported target.

Choose your hostname before continuing. For example, if it is `yuhaul.example.com`, your callback is exactly:

```text
https://yuhaul.example.com/api/auth/callback
```

Replace the example hostname with yours everywhere below. Scheme, hostname, port if any, and path must match exactly between Google and YuHaul.

## Create the Google project and client

1. In [Google Cloud Console](https://console.cloud.google.com/projectcreate), create a project and select it. In that project, open the [YouTube Data API v3 page](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and enable the API.
2. In Google Auth Platform, configure the consent screen for your intended account. One option is an **External** app in **Testing**: add the Google account you will connect as a test user. Configure the YouTube Data API scopes `https://www.googleapis.com/auth/youtube.readonly` and `https://www.googleapis.com/auth/youtube` in Data Access. Google Testing-mode authorizations for these YouTube permissions expire after seven days, so reconnect when access expires. A work or school account may require administrator approval.
3. In [Google Auth Platform clients](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Add your exact callback URL as an **Authorized redirect URI**. Download the client JSON from the Console. Creating and downloading the Web client is a Console step.
4. Keep the JSON private. It contains a client ID and client secret. Open it locally in a private editor; under `web`, find `client_id` and `client_secret`. You will copy those two values into your own configuration, not upload the JSON to YuHaul. Do not send credentials to anyone or commit them to Git.

Google also offers Personal mode for a new project. Its use with YuHaul's YouTube permissions and Brand Account channels has not been verified; it is not a required or guaranteed path. If trying it does not work, use the External/Testing setup above in a suitable project instead.

## Configure and deploy

Download and extract the [v1.17.0 source archive](https://github.com/bateau84/YuHaul/archive/refs/tags/v1.17.0.tar.gz) to obtain the `k8s/` templates; a Git checkout or build is not necessary. Work in the extracted directory. The public release image is `ghcr.io/bateau84/yuhaul:v1.17.0`.

1. Create an owner-only `k8s/secret.yaml` from the template using the no-overwrite command in [Quick start with Kubernetes](deployment.md#quick-start-with-kubernetes). If the file already exists, preserve it and restrict its permissions before editing as described there. In that protected copy, set `client-id` to the JSON's `web.client_id`, `client-secret` to `web.client_secret`, and `redirect-url` to your exact callback URL. Generate a separate encryption key into a new private file using the commands below, then copy its value into `encryption-key` using your private editor and securely remove that file. If any command fails, do not use the file; remove it if created and resolve the error before retrying. Keep the key stable for an existing database: replacing it can make stored credentials unreadable. Protect the file and its backups; Kubernetes Secret base64 encoding is not encryption. Never commit the filled file, print it into logs, or share it.
   ```bash
   key_file=$(umask 077; mktemp ./yuhaul-key.XXXXXX) &&
     chmod 600 "$key_file" &&
     openssl rand -base64 32 > "$key_file"
   ```

   The random filename is stored in `key_file`. The file is created and its
   permissions restricted before the key is written; do not print its contents.

2. In your copies of the manifests, set the image to `ghcr.io/bateau84/yuhaul:v1.17.0`, replace the ingress and TLS hostnames, and use your namespace consistently, including middleware references. The included Deployment maps the Secret's four keys to `YUHAUL_OAUTH_CLIENT_ID`, `YUHAUL_OAUTH_CLIENT_SECRET`, `YUHAUL_OAUTH_REDIRECT_URL` and `YUHAUL_ENCRYPTION_KEY`. It does not read the downloaded JSON directly.
3. Follow [Quick start with Kubernetes](deployment.md#quick-start-with-kubernetes) from the Traefik prerequisites onward: apply your OAuth Secret, provision the separate BasicAuth Secret, check the issuer, and apply the remaining manifests in the stated order. Verify DNS, TLS, the HTTP redirect and authentication using the [verification checklist](deployment.md#verification-before-non-local-exposure) before non-local exposure. Restrict Kubernetes Secret access and protect the database volume and backups.
4. Open your protected HTTPS address. In **Settings**, connect your YouTube account and grant the requested YouTube permissions. Then press **Load playlists from YouTube** and create a route. If Google reports a redirect mismatch, compare the entire callback URL in the Web client and Secret. If you correct the Kubernetes Secret, follow the [callback correction steps](deployment.md#oauth-callback-hostname-and-client-secret-provisioning) to apply it and restart the Deployment before retrying in Settings. If access is denied in Testing, check the signed-in account is a test user. Follow Google's prompts or your administrator's guidance for other authorization failures.

For Docker, transfer the same client ID, client secret, callback and encryption key to the environment variables in the [Docker example](deployment.md#docker-run-without-kubernetes), using your own secure secret-handling method. Do not put secrets in command history or expose the unauthenticated container directly to the network.
