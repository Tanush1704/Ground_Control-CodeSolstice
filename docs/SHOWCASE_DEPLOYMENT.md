# GroundControl showcase setup

[Open the showcase](https://groundcontrol-v61.vercel.app/) · [Guest Mode](https://groundcontrol-v61.vercel.app/?mode=guest) · [Frontend health check](https://groundcontrol-v61.vercel.app/api/health) · [Backend health check](https://tanush172008.pythonanywhere.com/api/health)

Use synthetic demonstration accounts only. The hosted showcase uses a free frontend plan and one PythonAnywhere ASGI worker with persistent SQLite storage. The free web app requires monthly renewal. Storage and CPU are limited, and a restart may briefly return HTTP 502. Wait for both health checks to return HTTP 200 and `{"status":"ok"}` before resuming verification.

### Hosted account requests

Use the frontend URL for sign-in. Direct account requests to the backend return HTTP 403 by design. A signed-out session check through the frontend returns HTTP 401.

On this host the application receives HTTP on a private socket after TLS termination. A deployment-only gateway forwards account requests over HTTPS to the fixed backend. Its private adapter verifies the gateway credential before marking the account request as HTTPS. The application still enforces the exact host, browser origin, secure cookie and CSRF requirements. Keep the gateway credential server-side and its verifier, startup adapter and hosting rules outside the public repository. A generic rewrite alone is insufficient when the hosting proxy loses the original scheme.

## Prepare the backend

Use Python 3.11 with the pinned dependencies in `requirements.txt`. The host must support ASGI, HTTPS and persistent storage. Check its current limits before provisioning. Run a single backend instance with a private, initially empty directory on persistent storage outside the source tree and web root. Restrict access to the backend service account. Never include local databases, uploaded plans or credentials in a release.

Set the following variables in the backend environment. Use exact HTTPS origins without paths, credentials, wildcards or trailing slashes.

| Variable | Required value |
| --- | --- |
| `GROUNDCONTROL_SHOWCASE_DATA_DIR` | Absolute path to the existing writable private directory |
| `GROUNDCONTROL_ACCOUNT_ORIGIN` | Public frontend origin seen by the browser |
| `GROUNDCONTROL_ACCOUNT_PROXY_ORIGIN` | HTTPS backend origin seen by the app after the trusted proxy forwards the request |

On a host that reliably forwards the HTTPS scheme, start Uvicorn with the application factory `server.showcase:create_app` and the `--factory` flag. Use the host's private socket or internal listener. Trust forwarded headers only from the hosting proxy and ensure it communicates the original HTTPS scheme. Check `/api/health` before connecting the frontend.

The factory selects separate SQLite files for accounts, buildings and reports. It enforces `GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY=1` and clears the CORS allowlist. Shared writes are blocked. Account registration, profile updates and journey history still write to private storage. Reuse the same private directory across restarts.

## Connect the frontend

Build the matching public commit with Node.js 22, `npm ci` and `npm run build`. Serve `dist/` over HTTPS. Leave `VITE_API_BASE_URL` and the split-origin build flag `GROUNDCONTROL_CLOUD_BUILD` unset. Keep releases manual.

Forward requests under `/api/` through the frontend origin to the backend, preserving the path, browser Origin, session cookies and CSRF headers. Keep the proxy configuration outside the repository. The account API accepts the configured backend host for forwarded requests and still requires the frontend origin for browser writes.

## Verify a release

- Check the public root and `/?mode=guest` in a fresh browser without a hosting login. Confirm Guest Mode needs no registration and the initial catalog shows only Grandview Mall.
- Register a demonstration account, reload, switch among the five starter profiles and check saved settings across a backend restart. Verify secure session cookies and rejection of foreign origins and missing CSRF tokens on protected writes.
- Verify that imports, saved building edits and shared report submissions return HTTP 403. Test local scanner feedback, route comparisons, walking limits and simulated disruptions.
- Check storage permissions, backup retention and resource limits. Address email ownership verification, recovery, deletion and moderation before accepting real users or reports.
