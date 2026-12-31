# Lạc Workspace

An all-in-one workplace app for a company: sales, chat, documents, approvals, attendance, calendar, projects and video meetings, with one login.

Each person sees a home page made for their role. A seller sees the customers to call today. A manager sees requests to approve. HR sees who is away.

[![Watch the demo video](.github/assets/demo.webp)](https://youtu.be/xA9aiO_SG1g)

**[Watch the intro on YouTube](https://youtu.be/xA9aiO_SG1g)** (2.5 minutes, in Vietnamese) or the [full demo](https://lac.up.railway.app/demo.mp4) (9 minutes, captions in Vietnamese). The full demo is recorded from the running app: every scene is also an automated check, 75 in total.

**[Open the live demo](https://lac.up.railway.app)**

Pick a role on the sign-in page to enter with one click, or sign in yourself:

| Sign in as | Email |
|---|---|
| Seller | `an.nguyen@alpha-corp.vn` |
| Department head | `nam.pham@alpha-corp.vn` |
| HR | `lan.hoang@alpha-corp.vn` |
| Owner | `owner@lac-demo.vn` |

Password for all: `password123`

The demo is shared and holds sample data only. Settings that could lock out other visitors (accounts, members, security, API keys) are read-only there.

![Home page of a sales team lead](.github/assets/desktop.png)

![Sales board](.github/assets/sales.png)

![Home, assistant, calendar and customers on a phone](.github/assets/mobile.png)

## Features

A new company says what it needs, and only those apps open. The rest can be switched on later.

| Area | What you can do |
|---|---|
| Home | See today's work, based on your role |
| Sales | Track customers and deals on a board, plan the next step, import from Excel, see targets and reports |
| Approvals | Send requests through several approvers, with conditions, deadlines and automatic escalation |
| Attendance | Clock in by GPS or QR code, manage shifts and holidays, view monthly timesheets |
| Calendar | Plan events, book rooms without conflicts, get reminders |
| Video meetings | Up to 6 people, browser to browser: waiting room, listen-only mode, raise hand, co-hosts, screen sharing rules |
| Documents | Edit together in real time, share by folder, restore old versions |
| Chat | Channels, groups, files and mentions, plus a built-in assistant that clocks you in and lists today's work |
| Projects | Kanban boards, sprints, sub-tasks and a "my tasks" view |
| Optional apps | Forms, custom tables, OKRs and the AI assistant. Switched off in the demo company |
| More | Slides, meeting notes, automations |
| Admin | Members, departments, roles, app switches, two-factor sign-in, audit log, API keys, webhooks |

The modules work together. For example, when a leave request is approved, it appears in the timesheet, the team calendar and the HR report.

## Tech stack

| Part | Technology |
|---|---|
| Web | React, TypeScript, Vite, Tailwind CSS, TanStack Query |
| API | Go, chi, PostgreSQL, Redis |
| Real time | WebSocket, Yjs, WebRTC |
| Files | MinIO / S3 |
| Delivery | Docker, GitHub Actions, Railway |

## Architecture

```mermaid
flowchart LR
  Web[React web app] -->|REST + WebSocket| API[Go API]
  Web -->|Document editing| RT[Realtime service]
  Web <-->|Video, browser to browser| Web2[Another browser]
  RT --> API
  API --> PG[(PostgreSQL)]
  API --> RD[(Redis)]
  API --> S3[(File storage)]
```

## Engineering highlights

- **Data isolation:** PostgreSQL row-level security keeps each company's data separate.
- **Reliable events:** chat events are saved with the message, so a crash does not lose them.
- **Ready to scale:** live updates go through Redis and work across several API servers.
- **Permissions on the server:** every rule is enforced by the API, not by hiding buttons.
- **Abuse limits:** sign-in and API calls are rate-limited, and search engines are asked to stay out.
- **Own video calls:** WebRTC straight between browsers, with reconnects and host rights; LiveKit is an option for bigger rooms.
- **Safe bookings:** the same room cannot be booked twice for the same time.
- **Responsive:** every screen is checked on phone, tablet and desktop sizes.

## Run it locally

You only need Docker.

```bash
git clone https://github.com/HuynhHoangvu/Lac-workspace.git
cd Lac-workspace
cp .env.example .env
make up
make migrate
make seed
```

Open http://localhost:5173 and sign in as `owner@lac-demo.vn`.

<details>
<summary>Windows without make</summary>

Run in Git Bash:

```bash
docker compose up -d --build
docker compose exec api sh -c 'goose -dir /migrations postgres "$DATABASE_URL" up'
sed '/goose Down/,$d' services/api/demo/00001_demo_seed.sql | cat - scripts/seed/*.sql \
  | docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

</details>

## Tests

GitHub Actions runs linting, type checks, unit tests and integration tests on every push. The integration tests use a real PostgreSQL and Redis.

```bash
make test                       # API
cd apps/web && pnpm test        # Web
cd services/mcp && pnpm test    # MCP server
```

## Project structure

```text
apps/web             React web app
apps/mobile          Flutter app (early stage)
services/api         Go API, database migrations, tests
services/realtime    Document editing service
services/mcp         MCP server for AI agents
docs/api             OpenAPI specification
```

## Current limits

- Built-in video meetings hold 6 people, and some company networks block direct connections (a TURN server can be added).
- The AI assistant needs an API key, so it is off in the live demo.
- Approval deadlines count calendar hours, not working hours.
- Not yet tested on physical phones.

## License

All rights reserved. You may read the code and run it to evaluate it, but not copy or reuse it. See [LICENSE](LICENSE).

## Author

**Huynh Hoang Vu** · [GitHub](https://github.com/HuynhHoangvu)
