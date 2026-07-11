# Polaris — Keycloak OIDC SSO setup

## Overview

Polaris adds **`oidc` (Keycloak)** as an alternative `AUTH_PROVIDER` alongside `file`.
It uses the OIDC **Authorization-Code flow + PKCE** (`openid-client` v6) with a **server-side
httpOnly session** (`express-session` + `memorystore`, in-memory, **single-replica**). The
session cookie carries only the sid; the access/refresh/ID tokens live server-side.

**Everything is COUPLED to `AUTH_PROVIDER=oidc`.** When the active provider is `file`
the app behaves **exactly as today**: open data routes, open collab WebSocket, no session, no
cookie, `localStorage`-based frontend auth, and the (spoofable, dev-grade) `x-roadmap-role` /
`x-user` headers still honored. All of the following turn on **together** only under OIDC:

- `requireSession` in front of every data route + the `/api/json` static mount;
- `requireRole` on privileged actions (epic create → `admin|pm|po`; the `x-roadmap-role` header is
  ignored under enforcement);
- `originCheck` (same-origin `Origin`/`Referer` + JSON-only bodies) on all unsafe `/api` methods;
- WebSocket **upgrade** authentication for `/api/collab/ws` (session-cookie + same-origin, server-
  authoritative identity, sockets closed on logout/expiry);
- the frontend using `GET /api/me` as the auth source-of-truth instead of `localStorage`.

Consequence: the code ships **dormant** — deploying it changes nothing until `AUTH_PROVIDER` is
flipped to `oidc`. The cutover flip (not the deploy) is the breaking change; rollback is a flip
back to `file`.

`file` under OIDC is a **flag + secret gated break-glass** (see below), off by default in prod.

### Auth endpoints (all under `/api`)

| Method + path                | Purpose                                                                    |
|------------------------------|----------------------------------------------------------------------------|
| `GET /api/auth/config`       | Public. `{ oidcEnabled, passwordLoginEnabled }` — the frontend learns the mode. |
| `GET /api/auth/login`        | 302 → Keycloak (PKCE+state+nonce). `503` when discovery isn't ready.        |
| `GET /api/auth/callback`     | Code exchange → group→role map → session. On failure 302 `/?authError=1` (or `=denied`). |
| `GET /api/me`                | Auth source-of-truth. `200 {authenticated,user:{username,role,name}}` or `401 {authenticated:false}`. Silently refreshes; `Cache-Control: no-store`. |
| `POST /api/logout`           | Idempotent; destroys the session, clears the cookie, closes the session's WS sockets; returns `{ ok, endSessionUrl? }`. |
| `POST /api/login`            | Password login. file normal path; under OIDC = break-glass only.      |
| `GET /api/`                  | Health (public). Includes `oidc: disabled | degraded | ready` (no secrets). |

> Note: the health field lives on the existing `GET /api/` root, **not** a separate `/api/health`
> path.

## Keycloak client-creation checklist

Example realm **`services`** at `https://oauth2.example.com/realms/services` (adjust to your IdP).

1. **Clients → Create client**
   - Client type: **OpenID Connect**
   - Client ID: **`roadmap-planner`** (or your chosen client id — keep `OIDC_CLIENT_ID` in sync)
   - Next.
2. **Capability config**
   - **Client authentication: ON** (confidential — the code flow needs a client secret).
   - Authentication flow: **Standard flow** only (untick Direct access grants, Implicit,
     Service accounts).
   - Next.
3. **Login settings** — the public host must **exactly** match `APP_BASE_URL` and the registered
   redirect URI (a mismatch silently breaks the exact-match redirect).
   - **Valid redirect URIs:** the **EXACT** callback, no wildcard:
     `https://roadmap.example.com/api/auth/callback`
     (localhost/dev redirect URIs belong on a **separate dev client**, never on the prod client).
   - **Valid post-logout redirect URIs:** `https://roadmap.example.com/`
   - Save.
4. **Groups mapper → the ID TOKEN** (Client scopes → dedicated scope → Add mapper →
   By configuration → **Group Membership**)
   - Name / **Token Claim Name:** `groups`
   - **Full group path: OFF** — the claim value must be the exact `roadmap-planner:admin`, not
     `/parent/roadmap-planner:admin`.
   - **Add to ID token: ON.** Add to access token / userinfo: optional.
   - The mapper lives on the client's **dedicated** scope, which Keycloak ALWAYS applies — so no
     `groups` **client scope** is needed and Polaris does **not** request a `groups` scope
     (`OIDC_SCOPES=openid profile`). Requesting a `groups` scope the realm doesn't define →
     Keycloak rejects the auth request with `invalid_scope`.
   - Polaris reads groups from the **ID token** via `tokens.claims()`, because **openid-client v6
     exposes validated claims only on the ID token** (there is no validated access-token
     `.claims()`), and nonce protection is only meaningful with a validated ID token. The default
     `OIDC_GROUPS_TOKEN=id` reflects this. Getting the mapper on the wrong token → the callback
     sees no `groups` → **fail-closed deny**.
5. **Groups** (Realm → Groups): create `roadmap-planner:admin`, `roadmap-planner:pm`,
   `roadmap-planner:po`, `roadmap-planner:director`, `roadmap-planner:other`; assign users. A user
   with **no** matching group or an **unknown** suffix is **denied** (fail-closed). A user in
   **multiple** valid groups is **denied by default** (`OIDC_MULTI_GROUP=deny`); with
   `OIDC_MULTI_GROUP=highest` they resolve to the **highest-privilege** role
   (`other`+`admin` → `admin`; precedence `admin > pm > po > director > other`), and each such
   mapping is audit-logged.
6. **Client secret** (Clients → Credentials): store securely (e.g. secrets manager / mounted env).

## Environment reference

All keys live in `backend/.env.example`. Only the keys below are OIDC/session-related; the app
reads them via `dotenv-flow`. Local secrets go in `backend/.env.development.local` (gitignored).

| Variable                        | Default                                        | Notes |
|---------------------------------|------------------------------------------------|-------|
| `AUTH_PROVIDER`                 | `file`                                         | `file` \| `oidc`. Flip to `oidc` **last**. |
| `AUTH_BREAK_GLASS_FILE`         | `false`                                        | Enables file break-glass under OIDC (needs the secret too). |
| `APP_BASE_URL`                  | — (empty)                                      | Canonical external URL; drives `redirect_uri` + callback reconstruction. **Prod: must be https.** |
| `TRUST_PROXY_HOPS`              | — (unset → `trust proxy` off)                  | Trusted proxy hops behind the load balancer; typically `1`. **Prod+OIDC: required.** |
| `ENFORCE_SESSION`               | — (follows OIDC)                               | Test-only override (`true`/`false`) for `enforcementActive()`. Do not set in prod. |
| `OIDC_ISSUER_URL`               | — (empty)                                      | e.g. `https://oauth2.example.com/realms/services`. |
| `OIDC_CLIENT_ID`                | — (empty)                                      | e.g. `roadmap-planner`. |
| `OIDC_CLIENT_SECRET`            | — (empty)                                      | **SECRET**. **Prod+OIDC: required.** |
| `OIDC_SCOPES`                   | `openid profile`                               | Must include `openid` (ID token required). No `groups` scope — groups come from the dedicated-scope mapper (step 4). |
| `OIDC_GROUPS_CLAIM`             | `groups`                                       | Claim read for role mapping. |
| `OIDC_GROUPS_TOKEN`             | `id`                                           | Read groups from the validated **ID** token (see checklist step 4). |
| `OIDC_ROLE_PREFIX`              | `roadmap-planner:`                             | Exact-suffix match; suffix must be exactly a valid role. |
| `OIDC_NO_GROUP`                 | `deny`                                         | Fail-closed; value is advisory (always denies). |
| `OIDC_INVALID_GROUP`            | `deny`                                         | Fail-closed; value is advisory (always denies). |
| `OIDC_MULTI_GROUP`              | `deny`                                         | `deny` \| `highest`. `highest` resolves multi-group members to the highest-privilege role by precedence `admin>pm>po>director>other`; each mapping is audit-logged. |
| `OIDC_POST_LOGOUT_REDIRECT_URI` | — (empty)                                      | Server-configured end-session redirect; never frontend-supplied. |
| `OIDC_DISCOVERY_TIMEOUT_MS`     | `10000`                                        | Also bounds the token refresh (wall-clock cap). |
| `SESSION_SECRET`                | — (per-boot random fallback in dev)            | **SECRET**. May be a JSON array `["new","old"]` for signing-key rotation. **Prod+OIDC: each element ≥32 bytes.** |
| `SESSION_TTL_MS`                | `43200000` (12h)                               | Absolute session cap (anchored at login; refresh does not slide it). Also the memorystore TTL + cookie `maxAge`. |
| `SESSION_COOKIE_NAME`           | `polaris_sid`                                    | Dev name; when secure the cookie is `__Host-polaris_sid`. |
| `SESSION_COOKIE_SECURE`         | `false`                                        | **Prod+OIDC: must be `true`.** |
| `BREAK_GLASS_USERS_FILE`        | — (empty)                                      | Path to the **SECRET** `break-glass-users` store (absent by default in prod). |
| `REPLICA_COUNT`                 | — (unset ≈ 1)                                  | Startup **fails under OIDC if `>1`** (in-memory sessions). |

**Prod fail-fast (any of these missing/wrong → the pod refuses to boot when `NODE_ENV=production`
and `AUTH_PROVIDER=oidc`):** `SESSION_COOKIE_SECURE=true`, https `APP_BASE_URL`, `TRUST_PROXY_HOPS`
set, `SESSION_SECRET` ≥32 bytes (each array element), and `OIDC_CLIENT_SECRET` present.
Independently (any env, whenever enforcement is active): `REPLICA_COUNT>1` → refuse to boot.

**Tradeoff of `OIDC_MULTI_GROUP=highest`:** a user mistakenly added to a higher-privilege group
gains that role (rather than being denied); every multi-group resolution is audit-logged so such
memberships are traceable.

## Cutover + rollback runbook

1. **Provision secrets** — `OIDC_CLIENT_SECRET`, `SESSION_SECRET`, and optionally `break-glass-users`.
2. **Deploy with `AUTH_PROVIDER=file`** — OIDC code is dormant until the flip.
3. **Create the Keycloak client + groups** (checklist above).
4. **Verify** reachability and `GET /api/` shows `oidc: ready` (not `degraded`).
5. **Admin/staging smoke through the REAL flow, BEFORE flipping users:** log in via Keycloak →
   `GET /api/me` returns the mapped role → role-gated tabs render correctly → open the board and
   confirm the collab WebSocket upgrades (authenticated) → `POST /api/logout` → confirm rolled back
   to anonymous.
6. **Flip `AUTH_PROVIDER=oidc`** (and keep `AUTH_BREAK_GLASS_FILE=false`) — **LAST**.
7. **Rollback** = set `AUTH_PROVIDER=file` and redeploy. Everything returns to open `file` mode
   immediately.

**Impact note:** sessions are in-memory and single-replica, so **every deploy / pod restart logs
all OIDC users out**. Accepted tradeoff for single-replica in-memory sessions — shorten
`SESSION_TTL_MS` for faster revocation if needed.

## Break-glass (emergency file login while OIDC is active)

Break-glass lets a hashed local account log in via `POST /api/login` while `AUTH_PROVIDER=oidc`
(e.g. Keycloak is down). It is **file-provider only** — and every attempt is audit-logged.

- **Absent by default in prod** — enabling requires:
  1. Provision `break-glass-users`: a JSON array of `{ "username", "passwordHash", "role" }`,
     where `passwordHash` is scrypt in the format `scrypt$N$r$p$saltB64$hashB64`, and point
     `BREAK_GLASS_USERS_FILE` at the mounted secret.
  2. Set `AUTH_BREAK_GLASS_FILE=true`.
- **To disable:** remove the secret and/or set `AUTH_BREAK_GLASS_FILE=false`.

## Pre-cutover verification (do NOT skip)

- **Refresh-token rotation / reuse-detection.** Polaris silently refreshes the access token on
  expiry and de-duplicates concurrent refreshes per session. Confirm the realm's refresh-token
  settings for your client; align `SESSION_TTL_MS` to the realm's SSO/refresh lifetime.
- **Group path shape.** Confirm the Group Membership mapper emits the exact `roadmap-planner:admin`
  (Full group path OFF), in the **ID token**. A path-form or access-token-only claim → fail-closed
  deny at callback.

## Deferred follow-ups (not in this phase)

- **Per-op WS message authz.** The WebSocket is authenticated at **upgrade**; individual collab ops
  are not re-authorized per message.
- **Keycloak-initiated (back/front-channel) logout.** Only app-initiated logout is wired.
- **Multipart / file-upload writes.** `originCheck` requires a JSON body on unsafe methods.
- **Inactivity-timeout UX under OIDC.** The 15-minute inactivity timer POSTs `/api/logout` but does
  not redirect to the Keycloak end-session URL.
- **First-paint RTT.** The SPA blocks mount on `GET /api/auth/config` (bounded to 4s, falls back to
  file mode on timeout).
