# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Polaris** — a roadmap-planning tool for product and engineering teams. Vue 3 + Vite SPA (`frontend/`) talking to a Node.js Express API (`backend/`), with live multi-user collaboration over WebSocket. Issue hierarchy is **Epic → Feature Request → Issue** (no level above Epic).

See `README.md` for run instructions and `docs/SSO.md` for OIDC setup.

## Layout & install

Three independent npm packages, **no workspaces**: root `package.json` (a thin shim), `backend/`, and `frontend/`. Run `npm install` separately inside `backend/` and `frontend/` — installing at the root does not cover them.

## Running

- **Full stack (intended path):** `./start-dev.sh` — Docker Compose, frontend on `:5173`, backend API on `:3000`. (`./start-prod.sh` for the prod compose stack; both rebuild `--no-cache`.)
- **Backend alone:** `cd backend && npm run dev` (nodemon) or `npm start`.
- **Frontend alone:** `cd frontend && npm run dev`.
- Gotcha: `frontend/vite.config.ts` proxies `/api` (and the collab WebSocket) to `http://backend:3000` — the Docker service hostname. Running Vite outside Docker needs a `backend` hosts entry or a proxy-target override, so plain `npm run dev` in two terminals won't reach the API as-is.

## Build & deployment

- **Production frontend is nginx, not Vite.** The frontend Dockerfile `prod` stage builds the SPA and serves it via rootless `nginx-unprivileged` on **:8080**. Dev stays Vite on `:5173`.
- **Docker Compose** (`./start-dev.sh`, `./start-prod.sh`) is the supported local and self-hosted path. Service images are built from `backend/Dockerfile` and `frontend/Dockerfile`.

## Tests

Backend only, using the native Node test runner (no Jest/Vitest). `cd backend && npm test` runs an explicit file list defined in `backend/package.json`. Run a single test file with `cd backend && node --test path/to/file.test.js`. There are no frontend tests. When you add a backend `*.test.js`, also add it to the `test` script list or `npm test` won't pick it up.

## Code style

ESLint 10 (flat config, `eslint.config.mjs`) owns correctness; Prettier owns formatting. Both are installed at the **repo root** — run `npm install` there once, then from the root:
- `npm run lint` / `npm run lint:fix` — ESLint over `backend/` + `frontend/`
- `npm run format` / `npm run format:check` — Prettier

The codebase predates linting, so there's a large existing baseline of warnings/errors — a non-zero lint count is not something you introduced; only fix findings in code you actually touch, and don't bulk-reformat unrelated files. ESLint is 10 (it needs Node ≥20.19); the repo runs Node 24 LTS, pinned in `.nvmrc` and the service Dockerfiles. Backend is plain CommonJS JavaScript (4-space indent); frontend is Vue 3 SFCs with mixed TS/JS (2-space) and Pinia for state. Match the file you're editing.

## Configuration & providers

Config is loaded via `dotenv-flow`. Two runtime switches matter most:
- `TRACKER_PROVIDER` — `mock` (offline JSON in `backend/data/mock-redmine/`, the default) or `easyredmine` (live Easy Redmine REST; needs `REDMINE_URL` + `REDMINE_API_KEY` + custom-field IDs).
- `AUTH_PROVIDER` — `file` (default; users in `backend/data/json/users.json`) or `oidc` (Keycloak, Authorization-Code + PKCE with a server-side httpOnly session via `express-session` + in-memory `memorystore`, single-replica).
  - **Enforcement is coupled to `oidc`.** `requireSession`/`requireRole`, the `originCheck` CSRF guard, WS-upgrade auth on `/api/collab/ws`, and the frontend using `GET /api/me` as its source of truth are **active only when `AUTH_PROVIDER=oidc`**. Under `file` the app is **dormant** — open routes, open WS, no session/cookie, `localStorage` auth, `x-roadmap-role`/`x-user` headers honored. Rolling back to `file` restores that behavior.
  - Under `oidc`, `file` is a **flag + secret gated break-glass** (`AUTH_BREAK_GLASS_FILE=true` **and** the `break-glass-users` secret present; off by default in prod).
  - Full setup, OIDC/session env keys, prod fail-fast + single-replica (`REPLICA_COUNT=1`) guardrails, and cutover/rollback runbook live in **`docs/SSO.md`**.

Local secrets go in `backend/.env.development.local` (not committed); see `backend/.env.example` for the full key list.

## Architecture gotchas

- **`better-sqlite3` is a native addon** compiled at `npm install`. The backend Docker image installs `python3 make g++` for this — if an install fails on the native build, that toolchain is why.
- **Live collaboration is always on**, served at `/api/collab/ws`. The op log lives in SQLite under `backend/data/collab/*.db` (WAL mode, gitignored). Edits flow through an op log + operational transform (`backend/collab/`), not direct state mutation.

## Product context

Before working on roadmap logic or user-facing taxonomy, use `frontend/src/constants/themes.ts` (commercial themes) and `domains.ts` (programs) — don't hard-code names. Sample epic/FR JSON for import scripts lives in `roadmap/sample/`.
