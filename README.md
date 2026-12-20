# Lạc Workspace

A self-hosted workspace for teams: chat, collaborative documents, no-code databases, automations and video meetings in one app. Go API, React web client, runs with Docker Compose.

![Lạc on a phone: home, chat, projects and a Kanban board](.github/assets/mobile.png)

![Lạc on a desktop](.github/assets/desktop.png)

## What works

Checked end to end on 2026-12-20, with real browsers against the full Docker stack.

| Area | What you can do |
|---|---|
| Accounts | Register, verify, sign in, see and revoke sessions |
| Workspaces | Invite people and set roles. Data is isolated between workspaces |
| Messenger | Direct and group chat over WebSocket, reactions, unread counts |
| Docs | Several people edit one page at once (Yjs), with named cursors and saved versions |
| Base | Tables with 13 field types, shown as a grid, Kanban board or form |
| Automations | Start when a record is created, check conditions, then send a message, call a webhook or create a document |
| Open platform | Scoped API keys, bots, signed webhooks with retries and a delivery log |
| Meetings | Video calls in the browser through LiveKit |
| AI agents | An MCP server that lets an assistant search documents and send messages |
| On a phone | Every page fits screens from 360 px wide, and the app can be added to the home screen |

Two-factor sign-in, departments, scheduled automations and screen sharing are built but were not part of this check. There are also modules for calendar, approvals, attendance, OKRs, projects, slides, forms, files, rooms, webinars and logistics. They store real data but have had less testing.

## Known limitations

This is a portfolio project, not a hosted product. Before using it with real users, fix these:

- **Roles are not enforced everywhere.** Several modules let any member, including guests, change or delete shared content.
- **Removing someone does not close connections they already have open.**
- **API key scopes do not cover every route yet.**
- **No email is sent.** Verification and invitation links are written to the API log.
- **When web and API run on different origins, as in Docker Compose**, automation steps cannot be saved from the web, and text typed in the editor does not reach search. Both work through the API.
- **Not finished:** thread view, joining channels, and filter controls for Base in the web app. AI meeting notes are a fixed template.
- **The Flutter app in `apps/mobile` has not been released or tested end to end.** Use the web app on phones.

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
| API, without a database | `make test` | 23 tests |
| API, on real Postgres and Redis | See the `api-integration` job in [ci.yml](.github/workflows/ci.yml) | 45 tests |
| MCP server | `cd services/mcp && pnpm test` | 49 tests |
| Web | `cd apps/web && pnpm test` | 4 tests |

The integration tests cover tenant isolation, sign-in, chat, documents, webhooks and billing limits. They run as a restricted database role, so row-level security is active. Web coverage is still low.
