# syntax=docker/dockerfile:1.7
# SampGuard server — multi-stage.
# Stage is selected by compose via APP_ENV: "development" or "production".
#
# Expects in package.json:
#   "dev":   live-reload server (e.g. tsx watch src/server.ts)
#   "build": compile TypeScript to dist/ (entry: dist/server.js)

ARG NODE_VERSION=24

# ── base ─────────────────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
# express-web-tools creates a log file at import time ($logpath, default ./logs).
# /app is not writable by the non-root user and a failed write crashes the
# process, so the file goes to /tmp.
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    logpath=/tmp/express-web-tools.log

# ── deps: all dependencies (incl. dev) ────────────────
FROM base AS deps
# Toolchain for native modules (e.g. argon2) when no prebuilt binary matches
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ── development ──────────────────────────────────────
FROM deps AS development
ENV NODE_ENV=development
COPY . .
USER 1000:1000
EXPOSE 4000
CMD ["npm", "run", "dev"]

# ── build: compile, then strip dev dependencies ──────
FROM deps AS build
COPY . .
RUN npm run build \
 && npm prune --omit=dev

# ── production: minimal runtime, non-root ────────────
FROM node:${NODE_VERSION}-alpine AS production
WORKDIR /app
ENV NODE_ENV=production \
    logpath=/tmp/express-web-tools.log
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER 1000:1000
EXPOSE 4000
CMD ["node", "dist/server.js"]
