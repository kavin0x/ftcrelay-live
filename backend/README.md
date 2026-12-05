# FTCRelay GraphQL backend

Bun + GraphQL Yoga + Pothos + SQLite.

## Run

```bash
cd backend
bun install
bun start
```

GraphQL endpoint: `http://localhost:4000/graphql` (override with `PORT`).

**Production:** `NODE_ENV=production` requires `ADMIN_PASSWORD` (≥16 chars, not blocklisted). The server refuses to start without it.

**Development/test default admin:** `admin@ftcrelay.local` / set `ADMIN_PASSWORD` (tests use `test-admin-password-16chars`).

## Test

```bash
bun test
```

## Env

| Variable | Default |
|----------|---------|
| `PORT` | `4000` |
| `SQLITE_PATH` | `./data/app.sqlite` |
| `RECORDINGS_DIR` | `./data/recordings` |
| `ADMIN_EMAIL` | `admin@ftcrelay.local` |
| `ADMIN_NAME` | `Platform Admin` |
| `ADMIN_PASSWORD` | required in production; dev default only when `NODE_ENV` is not `production` |
| `DEMO_MENTEE_EMAIL` | `demo-mentee@ftcrelay.local` |
| `DEMO_MENTOR_EMAIL` | `demo-mentor@ftcrelay.local` |
| `DEMO_MENTEE_PASSWORD` | `MenteeDemo1` |
| `DEMO_MENTOR_PASSWORD` | `MentorDemo1` |
| `NODE_ENV` | `production` enables strict boot checks, masked errors, introspection off |
| `MAX_UPLOAD_BYTES` | `536870912` (512 MiB) |
| `MIN_BYTES_PER_RECORDING_SECOND` | `400` (anti-fake-recording floor) |
| `LOGIN_RATE_LIMIT` / `SIGNUP_RATE_LIMIT` / `UPLOAD_RATE_LIMIT` | Per-IP GraphQL limits per minute |
| `GLOBAL_RATE_LIMIT` | `300` requests/min/IP |

Each deployment owns one database; configure `ADMIN_*` and `DEMO_*` per team instance.