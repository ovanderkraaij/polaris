# syntax=docker/dockerfile:1
# ---------- build stage: install production deps (compiles native addons) -----
FROM node:24.18.0-bookworm AS build
WORKDIR /app

# better-sqlite3 ships prebuilt binaries for linux/x64-node24, but keep the
# toolchain so a source build still succeeds if the prebuilt is unavailable.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# ---------- runtime stage -----------------------------------------------------
FROM node:24.18.0-bookworm-slim AS prod
ENV NODE_ENV=production
WORKDIR /app

# App + production node_modules (with the compiled better-sqlite3 addon).
COPY --from=build /app /app

# Bake a read-only seed snapshot of the default data tree. docker-entrypoint.sh
# copies it into the (initially empty) persistent volume at /app/data on first
# boot. Drop secrets (users.json comes from a mounted secret) and dev-only
# duplicates / migration helpers that should never reach production.
RUN cp -r /app/data /app/seed \
  && rm -f "/app/seed/json/users.json" \
           "/app/seed/json/roadmaps copy.json" \
           "/app/seed/json/roadmaps.seed-with-epic-104.json" \
  && rm -rf /app/seed/ldap /app/seed/backup \
  && chmod +x /app/docker-entrypoint.sh \
  && chown -R node:node /app

# node:24 base ships an unprivileged `node` user (uid/gid 1000). Align the
# deployment's fsGroup to 1000 so the mounted volume stays group-writable.
USER node
EXPOSE 3000

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "index.js"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/',r=>process.exit(r.statusCode<500?0:1)).on('error',()=>process.exit(1))"
