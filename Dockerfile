# LOS production image (built on the server by deploy/docker-compose.prod.yml; Hostinger VPS).
#
# Three stages: deps (npm ci) -> build (next build, output: "standalone") -> runner (server.js + static files only,
# no dev dependencies, no source). No env file is ever copied in: .dockerignore drops .env*, and any .env the build
# saw is deleted from the standalone folder. All settings come from deploy/prod/los.env at runtime.

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build \
 && rm -f .next/standalone/.env .next/standalone/.env.*
# Installable app: every image gets a new service-worker version, so open tabs see "New version available".
# (public/ is copied into the runner below; the standalone server serves public/sw.js at /sw.js.)
RUN sed -i "s/__PWA_VERSION__/$(date -u +%Y%m%d%H%M%S)/" public/sw.js

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# server.js and the traced node_modules (mongoose, nodemailer, next), then the files server.js serves itself.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# One-off maintenance scripts (node scripts/backfillOrgUid.mjs), run with `docker compose exec`.
COPY --from=build --chown=node:node /app/scripts ./scripts

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1

CMD ["node", "server.js"]
