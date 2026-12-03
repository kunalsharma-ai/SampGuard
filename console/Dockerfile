# syntax=docker/dockerfile:1.7
# SampGuard Admin Console (React + Vite) — multi-stage.
# Stage is selected by compose via APP_ENV: "development" or "production".
# Served by the gateway under /admin/ — vite.config must set base: '/admin/'.
# No build-time secrets: the app calls same-origin /api/... and reads runtime
# settings from /api/v1/public-config.

ARG NODE_VERSION=24

# ── base / deps ──────────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ── development: Vite dev server on :8080 ────────────
FROM deps AS development
ENV NODE_ENV=development
COPY . .
RUN mkdir -p node_modules/.vite && chown -R 1000:1000 node_modules/.vite
USER 1000:1000
EXPOSE 8080
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "8080", "--strictPort"]

# ── build ────────────────────────────────────────────
FROM deps AS build
COPY . .
RUN npm run build

# ── production: static files on unprivileged nginx :8080 ──
FROM nginxinc/nginx-unprivileged:1.28-alpine AS production
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html/admin
EXPOSE 8080
