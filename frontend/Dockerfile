# ---------- Base build stage ----------
FROM node:24.18.0 AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .

# ---------- Development stage ----------
FROM base AS dev
EXPOSE 5173
CMD ["npm", "run", "dev"]

# ---------- Production build stage ----------
# Vite bakes env at build time (.env* is excluded from the image context).
# Override via: docker build --build-arg VITE_TRACKER_URL=https://…
FROM base AS build
ARG VITE_TRACKER_URL=https://redmine.example.com
ARG VITE_APP_COLOR=#172788
ARG VITE_SHAREPOINT_SITES_BASE=
ENV VITE_TRACKER_URL=$VITE_TRACKER_URL
ENV VITE_APP_COLOR=$VITE_APP_COLOR
ENV VITE_SHAREPOINT_SITES_BASE=$VITE_SHAREPOINT_SITES_BASE
RUN npm run build

# ---------- Production runtime stage ----------
# Rootless nginx (runs as uid 101, listens on 8080): the platform's
# base-aws-deployment chart enforces podSecurityContext.runAsNonRoot=true, which
# stock nginx:alpine (root) violates. The unprivileged image ships writable
# temp/pid dirs and a high port so it needs no root and no NET_BIND capability.
FROM nginxinc/nginx-unprivileged:alpine AS prod
USER root
# SPA server config (history fallback, asset caching, gzip). Replaces the
# stock default.conf so client-side routes and deep links resolve correctly.
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
