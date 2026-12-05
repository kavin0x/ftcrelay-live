# FTCRelay

FTC mentoring with recorded sessions and verified volunteer hours. **Any FTC team** can run their own deployment; the app ships without a single-team lock-in.

## Quick start

```bash
./test.sh
```

- GraphQL: `http://127.0.0.1:4000/graphql`
- Frontend: `http://localhost:5173`
- Default admin: `admin@ftcrelay.local` / `admin-change-me` (override with `ADMIN_EMAIL` / `ADMIN_PASSWORD`)

The seeded admin is `admin@ftcrelay.local` / `admin-change-me` outside production. There are no demo user accounts.

## Tests

```bash
bun run test
# or: cd backend && bun test && cd ../frontend && bun run test
```

## Deploy on Vercel

1. Connect this repo; leave **root directory** at the repository root (`vercel.json` wires the SPA + API).
2. Provision Postgres from the Vercel Marketplace so `DATABASE_URL` is injected. Set:
   - `BLOB_READ_WRITE_TOKEN` (private Vercel Blob for recordings and files)
   - `NODE_ENV=production`
   - `ADMIN_PASSWORD` (≥16 characters, not a blocklisted default)
   - `CRON_SECRET` (Vercel Cron calls `/api/cron` once a day for in-app reminders. Hobby plans reject anything more frequent.)
   - Optional: `ADMIN_EMAIL`, `ALLOWED_ORIGINS`, `HOUR_GOAL`, `MIN_SESSION_MINUTES`
3. `vercel.ts` builds the SPA and the GraphQL function, sets headers, and schedules the cron.
4. Health check: `GET /api/health`.

Local development does not need Postgres or Blob. `./test.sh` uses an embedded Postgres-compatible database and disk recordings. Add a Vercel Firewall rate limit and BotID on `/graphql` in the project dashboard. Password reset is an admin-issued code on the admin page. Nothing is emailed.

In-person hours need a two-sided check-in code plus an evidence file. Online hours need a recording whose duration matches the check-in clock. Admins sign off verified hours and can download a CSV.

## Global vs white-label

| Model | How |
|-------|-----|
| **Public / global** | Deploy with no `VITE_TEAM_*` vars. Marketing copy says “Built for FTC teams worldwide.” |
| **One team per instance** | Set `VITE_TEAM_NAME`, `VITE_TEAM_NUMBER`, and optionally `VITE_TEAM_URL` on the frontend build. Set matching `ADMIN_*` and `DEMO_*` on the backend for seeds. |

Each production deployment is an **isolated instance** (its own database and recording storage). Multi-tenant SaaS on one shared database is not implemented yet.

### Backend env

| Variable | Default |
|----------|---------|
| `ADMIN_EMAIL` | `admin@ftcrelay.local` |
| `ADMIN_NAME` | `Platform Admin` |
| `ADMIN_PASSWORD` | required in production |
| `DEMO_MENTEE_EMAIL` / `DEMO_MENTOR_EMAIL` | `demo-*@ftcrelay.local` |
| `DEMO_MENTEE_PASSWORD` / `DEMO_MENTOR_PASSWORD` | `MenteeDemo1` / `MentorDemo1` |

See `backend/README.md` for the full list.

### Frontend env (`frontend/.env`)

| Variable | Purpose |
|----------|---------|
| `VITE_TEAM_NAME` | Optional team name on home, footer |
| `VITE_TEAM_NUMBER` | Optional FTC team number |
| `VITE_TEAM_URL` | Optional link to team site |
| `VITE_SITE_CREDIT_NAME` / `VITE_SITE_CREDIT_URL` | Optional footer credit when team vars are unset |
| `VITE_DEMO_MENTEE_EMAIL` / `VITE_DEMO_MENTOR_EMAIL` | Must match backend demo seeds |

## Docs

- [AGENTS.md](./AGENTS.md) — what is enforced in tests vs judgment calls
- [PRODUCT.md](./PRODUCT.md) / [DESIGN.md](./DESIGN.md) — impeccable schema stubs (contracts live in tests)