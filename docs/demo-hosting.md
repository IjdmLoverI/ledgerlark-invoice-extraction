# Hosting the public demo

One container, one port, no external services and no keys. It runs anywhere that runs a Docker image.

## Run it

```bash
docker build -t ledgerlark .
docker run -d --init --restart unless-stopped --memory 1g -p 127.0.0.1:3203:3203 \
  -e DEMO_MODE=true \
  -e APP_URL=https://demo.example.com \
  -e MAX_UPLOAD_MB=5 -e MAX_PAGES_PER_DOCUMENT=5 \
  ledgerlark
```

Put a reverse proxy with HTTPS in front, on the same machine: the port is bound to localhost because a visitor who reaches the app past the proxy can choose the address that the limits below count. Health check: `GET /healthz` answers `200 {"status":"ok"}`, or `503` when the database cannot be read.

| Need   | Value                                                                                                                                                 |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory | 63 MiB idle, 350 MiB after the demo tests (OCR and PDF uploads included), 482 MiB at the peak. Tested with the 1 GB limit above, not with less        |
| CPU    | One core is enough for one visitor at a time: the demo tests pass with the container limited to one. OCR of a scan takes a few seconds                |
| Disk   | 435 MB for the unpacked image, 7.7 MB for each visitor's copy of the samples (about 2.3 GB at the limit of 300 workspaces), plus what visitors upload |
| Ports  | 3203                                                                                                                                                  |

Measured in CI on a GitHub Ubuntu runner in December 2026, with the container from `docker-compose.yml`. The figure for 300 workspaces is calculated from one copy, not tested.

Leave the disk ephemeral. The image already contains the samples in processed form, so every new container starts clean. Restarting the same container keeps its workspaces until they expire.

## Environment

| Variable             | Set it to                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `DEMO_MODE`          | `true`                                                                                                                        |
| `APP_URL`            | The public address, with `https://`. Links and secure cookies depend on it                                                    |
| `DEMO_TTL_HOURS`     | Optional, default `24`: how long a visitor's workspace lives                                                                  |
| `BETTER_AUTH_SECRET` | Optional. Without it the server makes a random one, and a restart signs visitors out. Generate with `openssl rand -base64 48` |
| `TRUSTED_PROXY_HOPS` | The number of proxies in front (CDN + load balancer = `2`). If it is too low, all visitors share one rate limit               |

## What strangers can and cannot do

- **Private copies.** Every visitor gets a separate workspace, also when they use the published login. Nobody sees another visitor's files.
- **Nothing is kept.** A workspace, its files and its jobs are deleted after `DEMO_TTL_HOURS`. Past 300 workspaces the oldest go earlier. The app asks visitors not to upload real documents.
- **No accounts, no email.** Sign-up, sign-in links and the mailbox page are closed, and Better Auth's own routes answer 404. The app stores no visitor's name, email or password. An address typed into an invitation is deleted with the workspace.
- **No bills.** Demo mode forces the rule-based extractor, the simulated checkout and the local mailbox, even if API keys are present in the environment.
- **Limits.** Per address (IPv6: per /64 network): 10 new workspaces per 10 minutes and 20 uploads per hour. For everyone together: 100 new workspaces per hour. Files are capped in size and pages. Webhooks: 5 endpoints per workspace, 20 deliveries per hour for a workspace, 200 for the whole server, only to public https addresses.

Limits are kept in memory, so run a single instance.
