# Hosting the public demo

One container, one port, no external services and no keys. It runs anywhere that runs a Docker image.

## Run it

```bash
docker build -t ledgerlark .
docker run -d --init --memory 1g -p 3203:3203 \
  -e DEMO_MODE=true \
  -e APP_URL=https://demo.example.com \
  -e MAX_UPLOAD_MB=5 -e MAX_PAGES_PER_DOCUMENT=5 \
  ledgerlark
```

Put a reverse proxy with HTTPS in front. Health check: `GET /healthz` answers `200 {"status":"ok"}`, or `503` when the database cannot be read.

| Need   | Value                                                 |
| ------ | ----------------------------------------------------- |
| Memory | MEMORY_PLACEHOLDER                                    |
| CPU    | One core is enough; OCR of a scan takes a few seconds |
| Disk   | DISK_PLACEHOLDER                                      |
| Ports  | 3203                                                  |

Leave the disk ephemeral. The image already contains the samples in processed form, and a restart returns the demo to that state.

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
- **Limits.** Per address: 10 new workspaces per 10 minutes and 20 uploads per hour. Files are capped in size and pages. Webhooks: 20 per hour for a workspace, 200 for the whole server, only to public https addresses.

Limits are kept in memory, so run a single instance.
