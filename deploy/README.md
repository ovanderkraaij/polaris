# Deployment

Polaris ships as Docker Compose stacks for local development and production-style runs. There is no vendor-specific CI or cluster wiring in this repository — wire your own pipeline and secrets store.

## Quick start (development)

From the repository root:

```bash
./start-dev.sh
```

- Frontend (Vite): http://localhost:5173  
- Backend API: http://localhost:3000  
- Default auth: `file` (`backend/data/json/users.json` — see `users.json.example`)

## Configuration

Copy and edit environment files from the examples in each package:

| File | Purpose |
|------|---------|
| `backend/.env.example` | Backend runtime (`TRACKER_PROVIDER`, Redmine, OIDC, OpenAI, …) |
| `backend/.env.development.local` | Local overrides (gitignored — create from `.env.example`) |
| `frontend/.env.example` | Vite build-time vars (`VITE_TRACKER_URL`, branding, optional SharePoint base) |

### Tracker modes

| `TRACKER_PROVIDER` | Use case |
|--------------------|----------|
| `mock` (default) | Offline demo using `backend/data/mock-redmine/` and seed `roadmaps.json` |
| `easyredmine` | Live [Easy Redmine](https://www.easyredmine.com/) / Redmine Portfolio sync |

For production with Easy Redmine, mount secrets (API key, session secret, OIDC client secret) via your platform — **never commit real values**.

### Frontend build args

When building the production frontend image (`frontend/Dockerfile`), pass build args for tracker links baked into the SPA:

```bash
docker build -f frontend/Dockerfile \
  --build-arg VITE_TRACKER_URL=https://redmine.example.com \
  --target prod \
  -t polaris-frontend .
```

Optional: `VITE_SHAREPOINT_SITES_BASE` for pitch / business-case links in epic detail (omit to hide external links).

### Production compose

```bash
./start-prod.sh
```

See `docker-compose.prod.yml` for service layout. Backend expects `.env.production` on the container (mount or inject at deploy time).

## Seed data

Generic fictional roadmap data lives in `backend/data/json/roadmaps.json`. Replace with your own file or rebuild from live Redmine (`backend/scripts/rebuild-roadmaps-from-redmine.js`). Authoring templates for new epics/FRs: `roadmap/sample/`.

## OIDC (optional)

With `AUTH_PROVIDER=oidc`, enable session enforcement, CSRF origin checks, and WebSocket auth. See `docs/SSO.md` and `backend/.env.example`. Default `file` auth keeps the app open for local evaluation.
