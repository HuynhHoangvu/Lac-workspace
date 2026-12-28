# Lạc Workspace

An internal workspace for a Vietnamese company, built so that each person opens the home page and sees their own work: approvals waiting for them, today's calendar, tasks, who is away. Chat, documents, approvals, attendance, projects and video meetings share one login, one org chart and one real-time layer. Go API, React web client, runs with Docker Compose.

**Live demo:** https://lac.up.railway.app (sign in as `an.nguyen@alpha-corp.vn` employee, `nam.pham@alpha-corp.vn` head of department, `lan.hoang@alpha-corp.vn` HR, or `owner@lac-demo.vn`; password `password123`). It is demo data and may be reset. Video meetings and the AI assistant are off on the demo because they need paid API keys.

![Lạc on a phone: home, chat, projects and a Kanban board](.github/assets/mobile.png)

![Lạc on a desktop](.github/assets/desktop.png)

## What I built

- **Home page by role.** One `GET /home` request builds the page from the modules' own scoped reads, counts included, so an employee, a head of department and HR each see different blocks and never someone else's data. Open screens update through WebSocket without polling.
- **Org chart and approvals.** Departments with heads, an HR flag, multi-step approval templates (manager, department head, HR, admin, named people), conditions such as "over 5 million needs the admin", stand-ins while someone is away, a processing deadline per template with an overdue reminder, then escalation to the approver's own leaders, and a processing-time report.
- **Leave from request to timesheet.** An approved leave request lands in the monthly sheet, in the team's away calendar (names and dates only, never the reason) and in HR's report by department. Approved leave can be cancelled or moved, and every view follows.
- **Attendance.** GPS zones, shifts and holidays, automatic clock-in when the app opens near the office, a rotating signed QR code for the office wall, review of out-of-zone check-ins by heads and HR.
- **Real-time layer.** One WebSocket per user (over Redis, so it works across API replicas) carries chat and "something changed" topics for approvals, attendance, calendar, projects and automations. Web Push for people who closed the tab.
- **Meetings inside the calendar.** A meeting is a calendar event with a video room: only invitees get a room token, there is a waiting screen, and the host can mute, remove or end for everyone. Booking a meeting room moves with the event and refuses overlaps.
- **One place for documents.** Folders, documents and uploaded files in one tree with four sharing levels inherited from folders, trash with restore, version history and whole-folder drag and drop.
- **Collaboration.** Chat with threads and reactions, documents edited by several people at once (Yjs), projects with sub-tasks and a personal "my tasks" view, Base (no-code tables as grid, Kanban or form), OKRs, forms linked to Base, automations with dry run and templates.
- **Security.** Row-level security on every table (a test fails if a new table lacks it), scoped API keys, signed webhooks that cannot reach internal addresses, two-factor sign-in, audit log.

## Status

Checked on 2026-12-28 with real browsers against the production container image running locally with storage and LiveKit: 73 acceptance checks across all modules pass with nine accounts, and every screen opens on desktop and at 390 px without page or API errors. The checks cover the refusals too (a colleague cannot see the reason for leave, an outsider cannot open a private folder, an employee cannot reach the admin APIs). The Go integration tests run on real Postgres and Redis in CI.

Not checked: the interface on a physical phone (only a 390 px emulator), camera QR scan, Web Push delivery to a real device, and the Flutter app in `apps/mobile` (early stage, use the web app on phones).

## Known limitations

This is a portfolio project, not a hosted product.

- **Video meetings need a LiveKit account** and the AI assistant needs an Anthropic key. Without them those two modules answer "not configured".
- **Email is written to the log** unless you configure SMTP, so verification and invitation links appear in the API log.
- **Approval deadlines count calendar hours**, not working hours, so a request sent on Friday evening can be overdue on Monday.
- **Web test coverage is low** (10 unit tests). The API is better covered.

## Quick start

You need Docker with Compose. Go and Node are not required. The first build takes a few minutes.

```bash
git clone https://github.com/HuynhHoangvu/Lac-workspace.git
cd Lac-workspace
cp .env.example .env
make up
make migrate
make seed      # optional: demo accounts and sample data
```

Open http://localhost:5173.

| Demo account | Role |
|---|---|
| `owner@lac-demo.vn` | Owner |
| `member@lac-demo.vn` | Member |

The password for both is `password123`. Never run `make seed` on a public server.

<details>
<summary>On Windows without <code>make</code></summary>

Run these in Git Bash:

```bash
docker compose up -d --build
docker compose exec api sh -c 'goose -dir /migrations postgres "$DATABASE_URL" up'
sed '/goose Down/,$d' services/api/demo/00001_demo_seed.sql | cat - scripts/seed/*.sql \
  | docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

</details>

If port 5432 or 6379 is already in use, change `POSTGRES_HOST_PORT` or `REDIS_HOST_PORT` in `.env`.

## Architecture

```mermaid
flowchart LR
  Web[Web app<br/>React] -->|REST, WebSocket| API[API<br/>Go]
  Web -->|Yjs| RT[Realtime<br/>Hocuspocus]
  Web -->|WebRTC| LK[LiveKit]
  Agent[AI agent] --> MCP[MCP server] --> API
  RT --> API
  API --> PG[(PostgreSQL)]
  API --> RD[(Redis)]
  API --> S3[(MinIO / S3)]
```

The API is a modular monolith: one binary, with one package per feature under `services/api/internal`. Some choices worth knowing:

- **Only the API reads and writes the database.** The realtime and MCP services go through it, so permissions are checked in one place.
- **Chat works across several API replicas.** Messages are passed between them through Redis.
- **Chat events use an outbox.** They are saved in the same transaction as the message, so a crash does not lose them.
- **Base records are stored as JSONB**, so adding a field needs no migration.
- **Webhooks cannot reach internal addresses.** The target is checked when the connection is made.

## Project layout

| Path | Contents |
|---|---|
| `services/api` | Go API, SQL migrations and integration tests |
| `services/realtime` | Document collaboration server |
| `services/mcp` | MCP server for AI agents |
| `services/minio`, `services/livekit` | Storage image and video configuration |
| `apps/web` | React web app |
| `apps/mobile` | Flutter app, early stage |
| `deploy/prometheus` | Metrics and alert rules |
| `scripts` | Backup, restore and demo data |
| `docs/api` | [OpenAPI specification](docs/api/openapi.yaml) |

## Tests

| Suite | Command | Size |
|---|---|---|
| API, on real Postgres and Redis | See the `api-integration` job in [ci.yml](.github/workflows/ci.yml) | about 65 integration tests |
| API, without a database | `make test` | the rest of about 95 Go tests |
| MCP server | `cd services/mcp && pnpm test` | server and adversarial tests |
| Web | `cd apps/web && pnpm test` | 8 tests |

The integration tests cover tenant isolation, sign-in, chat, documents, webhooks, billing limits, approvals with deadlines and escalation, attendance sheets, the role-based home page and live updates. They run as a restricted database role, so row-level security is active.
