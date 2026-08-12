# black-api

Production-ready backend for the BLACK claim flow. Node.js + Express + PostgreSQL (raw `pg`, no ORM).

## Setup

```bash
cd apps/black-api
npm install
cp .env.example .env   # fill in DATABASE_URL, ADMIN_API_KEY, ALLOWED_ORIGINS
npm run migrate        # applies migrations/*.sql, tracked in schema_migrations
npm run dev            # http://localhost:4001
```

### Local database

Two options, matching what's already in this repo:

- **Docker**: `docker compose up -d black-postgres` (see root `docker-compose.yml`), then `DATABASE_URL=postgresql://postgres:black_dev_pw@localhost:5433/black`.
- **No Docker**: reuse the portable Postgres already used by the `rango` app — start it with `./scripts/db-start.ps1`, then create a second database on that same instance: `.pgtmp/pgsql/bin/psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c "CREATE DATABASE black;"`, and use `DATABASE_URL=postgresql://postgres@127.0.0.1:5432/black` (trust auth locally, no password).

## Endpoints

| Method | Path                       | Auth              | Description                              |
| ------ | -------------------------- | ----------------- | ----------------------------------------- |
| GET    | `/api/health`               | none               | DB connectivity check                     |
| POST   | `/api/submit`               | rate-limited       | `{ walletAddress, followedX }` -> insert  |
| GET    | `/api/tasks`                 | none               | Active claim-flow tasks, ordered by position |
| GET    | `/api/admin/wallets`        | `x-admin-key`      | JSON list (`?limit=&offset=`)             |
| GET    | `/api/admin/export`         | `x-admin-key`      | CSV download                              |
| GET    | `/api/admin/tasks`           | `x-admin-key`      | All tasks (active + inactive)             |
| POST   | `/api/admin/tasks`           | `x-admin-key`      | Create a task                             |
| PATCH  | `/api/admin/tasks/:id`       | `x-admin-key`      | Edit a task                               |
| DELETE | `/api/admin/tasks/:id`       | `x-admin-key`      | Delete a task                             |
| POST   | `/api/admin/tasks/reorder`   | `x-admin-key`      | `{ order: [id, id, ...] }` -> reposition  |

### Task system

The claim flow is data-driven: `tasks` (migration `002_tasks.sql`) holds every step, and the frontend fetches
`GET /api/tasks` instead of hardcoding steps. Supported `type`s: `follow_x`, `like_x`, `comment_x`, `repost_x`,
`visit_url`, `wallet_submission`. Only `follow_x` (self-reported) and `wallet_submission` (real server-side
validation) have working task-specific logic today — the others render generically (title, optional description,
a link button, a self-reported continue button) so they can be added and configured from the admin panel without
a frontend deploy, per the "extensible, not yet activated" requirement they were built under.

`wallet_submission` is structurally protected at the route level: it can't be deleted, deactivated, or retyped,
and a partial unique index (`idx_tasks_unique_wallet_submission`) guarantees at most one exists. Every mutation
(`create`/`update`/`delete`/`reorder`) re-normalizes positions so it's always last, regardless of what a client
requests — the final step in the flow can't be knocked out of place by a reorder call.

## Security

- `helmet` security headers, `cors` restricted to `ALLOWED_ORIGINS`
- `express-rate-limit`: global limiter + a strict 5-req/15min limiter on `/api/submit` + admin limiter
- Wallet address validated by regex (`^0x[a-fA-F0-9]{40}$`) and normalized to lowercase
- DB-level `UNIQUE` + `CHECK` constraints on `wallet_address` — duplicate/malformed inserts are rejected even under concurrent requests
- Admin routes require a constant-time-compared `x-admin-key` header (`ADMIN_API_KEY` env var)
- No secrets in source; everything comes from `DATABASE_URL` / env vars

### Rate limiting behind Render's proxy chain

Render fronts every service with Cloudflare, then its own internal proxy, before reaching the container —
confirmed directly against production traffic: `X-Forwarded-For: <real client>, <cloudflare/render hop>, <render internal address>`.
`trust proxy` must be set to `3` (not `1`) for Express to resolve `req.ip` to the real client through that chain;
at `1`, every request resolved to Render's own shared internal address, which meant the `/api/submit` rate limiter
(5 per 15 min) was bucketing **all** users together globally instead of per-visitor — a handful of real submissions
anywhere would lock out everyone else with "Too many submission attempts." The rate limiters additionally key on
`cf-connecting-ip` (Cloudflare's own verified, unspoofable client-IP header) with `req.ip` as fallback, so correctness
doesn't depend on getting Render's exact hop count right if their infra topology ever changes.

## Production readiness

- Graceful shutdown: `SIGTERM`/`SIGINT` drain the HTTP server and close the PG pool cleanly (`src/server.js`) — required for zero-downtime redeploys.
- `DATABASE_SSL=true` enables `ssl: { rejectUnauthorized: false }` on the pool — turn this on for every managed Postgres (Render, Railway, Neon, Supabase, RDS); leave `false` only for local/Docker Postgres without SSL.
- `engines.node >= 20` pinned in `package.json`.
- `Procfile` included (`release: npm run migrate`, `web: npm start`) for Heroku-style platforms; Render/Railway use the equivalent dashboard fields (see below).
- No ORM, no build step — `npm start` runs `src/server.js` directly.

## Deploying

### Easiest: Render Blueprint (`render.yaml`)

The repo root has `render.yaml`, which provisions the Postgres database **and** this web service together in one step:

1. Push the repo to GitHub.
2. Render dashboard → **New** → **Blueprint** → pick the repo. Render reads `render.yaml` and shows a plan: 1 database (`black-postgres`) + 1 web service (`black-api`).
3. Click **Apply**. `DATABASE_URL`, `DATABASE_SSL`, `TRUST_PROXY`, and a random `ADMIN_API_KEY` are all filled in automatically.
4. You'll be prompted for `ALLOWED_ORIGINS` (the one var the blueprint can't guess — it's your frontend's URL, not known yet). Set it once you have the Vercel URL from `apps/black-web`; you can leave it blank and set it after the first deploy in **Environment**.
5. First deploy: open the service's **Shell** tab and run `npm run migrate` once (Render's free plan doesn't run a pre-deploy command; this is the one manual step). Every deploy after that just needs `npm start`, which the blueprint already sets.
6. Confirm with `curl https://<your-service>.onrender.com/api/health`.

### Manual (Render, or any other Node host — Railway, Fly.io, a VPS)

Express + a pooled `pg` connection wants a persistent process, not a serverless function.

1. **Database**: create a Postgres instance, copy its connection string.
2. **Web service**: connect this repo, set **Root Directory** to `apps/black-api`, Build Command `npm install`, Start Command `npm start`.
3. **Environment variables** (from `.env.example`): `DATABASE_URL`, `DATABASE_SSL=true`, `ADMIN_API_KEY` (`openssl rand -hex 32`), `ALLOWED_ORIGINS` (your frontend origin), `TRUST_PROXY=true`. Leave `PORT` unset — the host injects it.
4. Run `npm run migrate` once (pre-deploy hook if the host supports one, otherwise a one-off shell command), then `npm start`.
5. Confirm with `curl https://<your-host>/api/health`.

## Custom domain (backend)

1. In your host's dashboard, add a custom domain, e.g. `api.yourdomain.com`.
2. At your DNS provider, add the `CNAME` record the host gives you (points `api` → `<your-service>.onrender.com` or equivalent).
3. Wait for TLS to provision (automatic on Render/Railway/Fly).
4. Update `ALLOWED_ORIGINS` if the frontend domain also changed, and update the frontend's `NEXT_PUBLIC_API_BASE_URL` to `https://api.yourdomain.com`, then redeploy the frontend (see `apps/black-web/README.md`).
