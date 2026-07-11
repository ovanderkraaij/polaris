# Polaris

> **Frozen MIT snapshot — not maintained.**  
> This repository exists as a clean, licensed export for internal use. It is not promoted or supported as a public product. Active development stays in private repositories.

Polaris is a roadmap planning application for product and engineering teams. Plan releases, prioritize feature requests under epics, track capacity and effort, and optionally sync with [Easy Redmine](https://www.easyredmine.com/) (or Redmine).

**Issue hierarchy:** Epic → Feature Request → Issue (no level above Epic).

## Features

- Release-scoped roadmap board with drag-and-drop prioritization
- Theme and program taxonomy for portfolio views
- Resource capacity and effort tracking
- Live multi-user collaboration over WebSocket (operational transform on a shared op log)
- Optional Easy Redmine integration for import, sync, and tracker links
- Optional OIDC (Keycloak) authentication with role-based access
- Tools tab: feature-request intake assistant, market-value calculator, document templates

## Quick start (Docker)

Requires [Docker](https://docs.docker.com/get-docker/) and Docker Compose.

```bash
./start-dev.sh
```

- **Frontend:** http://localhost:5173  
- **Backend API:** http://localhost:3000/api  

Default auth is **file-based** (`backend/data/json/users.json` — demo user `john` / `polaris`). Default tracker is **mock** (offline JSON under `backend/data/mock-redmine/`).

## Local development (without Docker)

Three independent npm packages — install at the root (lint/format), then in `backend/` and `frontend/`:

```bash
npm install          # root — ESLint + Prettier only
cd backend && npm install
cd ../frontend && npm install
```

**Backend:**

```bash
cd backend
cp .env.example .env.development.local   # optional overrides
npm run dev                              # nodemon on :3000
```

**Frontend** (needs the API reachable — easiest path is Docker for the backend, or add a `backend` hosts entry matching `vite.config.ts` proxy target):

```bash
cd frontend
npm run dev                              # Vite on :5173
```

## Configuration

Copy examples and adjust for your environment:

| File | Purpose |
|------|---------|
| `backend/.env.example` | Backend providers, Redmine, OIDC, OpenAI |
| `frontend/.env.example` | Tracker URL, accent color, optional SharePoint base |

Key switches:

- `TRACKER_PROVIDER` — `mock` (default) or `easyredmine`
- `AUTH_PROVIDER` — `file` (default) or `oidc` (see [docs/SSO.md](docs/SSO.md))

Secrets belong in gitignored files (`backend/.env.development.local`, cluster mounts in production). Never commit API keys.

## Tests and build

```bash
cd backend && npm test
cd frontend && npm run build
```

From the repo root (after `npm install`):

```bash
npm run lint
npm run format:check
```

## Project layout

```
.
├── backend/           # Node.js Express API, collab engine, tracker adapters
├── frontend/          # Vue 3 + Vite SPA
├── roadmap/sample/    # Example epic/FR JSON for Redmine import scripts
├── deploy/            # Generic deployment notes
├── docker-compose.yml
└── start-dev.sh
```

Local development uses Docker Compose above. For production-style runs, see `deploy/README.md` and `./start-prod.sh`.

## Sample roadmap data

The OSS demo ships a fictional **automotive** portfolio: two epics with two feature requests each, release **2026.1**, under `backend/data/json/roadmaps.json` and `backend/data/mock-redmine/`. Regenerate from `roadmap/sample/` with:

```bash
node backend/scripts/build-generic-roadmaps-seed.js
```

Replace with your own data or point `TRACKER_PROVIDER=easyredmine` at a live instance.

Structured epic/FR authoring examples live in `roadmap/sample/` — validate with `cd backend && npm run roadmap:validate`.

## License

MIT — see [LICENSE](LICENSE). Attribution notes in [NOTICE](NOTICE).
