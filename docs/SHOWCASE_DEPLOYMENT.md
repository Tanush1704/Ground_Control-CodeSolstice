# GroundControl showcase setup

**V6.1 CP-06 Preparation** includes a backend entry point for a hosted demonstration. Public deployment and hosted verification are pending. Use synthetic data and demonstration accounts only.

## Prepare the backend

Use Python 3.11 with the pinned dependencies in `requirements.txt`. The host must support ASGI, HTTPS and persistent storage. Check its current limits before provisioning. Run a single backend instance with a private, initially empty directory on persistent storage outside the source tree and web root. Restrict access to the backend service account. Never include local databases, uploaded plans or credentials in a release.

Set the following variables in the backend environment. Use exact HTTPS origins without paths, credentials, wildcards or trailing slashes.

| Variable | Required value |
| --- | --- |
| `GROUNDCONTROL_SHOWCASE_DATA_DIR` | Absolute path to the existing writable private directory |
| `GROUNDCONTROL_ACCOUNT_ORIGIN` | Public frontend origin seen by the browser |
| `GROUNDCONTROL_ACCOUNT_PROXY_ORIGIN` | HTTPS backend origin seen by the app after the trusted proxy forwards the request |

Start Uvicorn with the application factory `server.showcase:create_app` and the `--factory` flag. Use the host's private socket or internal listener. Trust forwarded headers only from the hosting proxy and ensure it communicates the original HTTPS scheme. Check `/api/health` before connecting the frontend.

The factory selects separate SQLite files for accounts, buildings and reports. It enforces `GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY=1` and clears the CORS allowlist. Shared writes are blocked. Account registration, profile updates and journey history still write to private storage. Reuse the same private directory across restarts.

## Connect the frontend

Build the matching public commit with Node.js 22, `npm ci` and `npm run build`. Serve `dist/` over HTTPS. Leave `VITE_API_BASE_URL` and the split-origin build flag `GROUNDCONTROL_CLOUD_BUILD` unset. Keep releases manual.

Forward requests under `/api/` through the frontend origin to the backend, preserving the path, browser Origin, session cookies and CSRF headers. Keep the proxy configuration outside the repository. The account API accepts the configured backend host for forwarded requests and still requires the frontend origin for browser writes.

## Verify before announcing a deployment

- Check the public root and `/?mode=guest` in a fresh browser without a hosting login. Confirm Guest Mode needs no registration and the initial catalog shows only Grandview Mall.
- Register a demonstration account, reload, switch among the five starter profiles and check saved settings across a backend restart. Verify secure session cookies and rejection of foreign origins and missing CSRF tokens on protected writes.
- Verify that imports, saved building edits and shared report submissions return HTTP 403. Test local scanner feedback, route comparisons, walking limits and simulated disruptions.
- Check storage permissions, backup retention and resource limits. Address email ownership verification, recovery, deletion and moderation before accepting real users or reports.
