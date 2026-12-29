# Ready-to-use image: data (database, settings, secret) in the /data volume, everything else is set in the
# application. An identification model is bundled if present in `models/` at build time (`birds-<id>.onnx`).

FROM node:26-bookworm-slim AS build
WORKDIR /app
# Node 25+ no longer bundles corepack: install it, it then follows `packageManager` in package.json.
RUN npm install -g corepack@0.37 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    OIZO_DB_FILE_NAME=/data/db.sqlite
# ffmpeg burns the overlay into the videos saved from a visit (who is on screen, the time). Without it the video is
# saved as it is.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/.output ./.output
# Applied at startup (`server/plugins/01.migrate.ts`), path relative to the working directory.
COPY --from=build /app/server/database/migrations ./server/database/migrations
COPY --from=build /app/models ./models
# Lost password: `docker compose exec oizo node scripts/reset-password.mjs` (no dependency).
COPY --from=build /app/scripts/reset-password.mjs ./scripts/reset-password.mjs
# A new volume inherits the owner of the folder it is mounted on: the application does not run as root. /media and /cache
# are only used when mounted (see below).
RUN mkdir -p /data /media /cache && chown node:node /data /media /cache
USER node
# Only /data is a declared volume: /media and /cache (`OIZO_MEDIA_DIR`, `OIZO_CACHE_DIR`) can be mounted to separate
# them; otherwise `media/` and `cache/` live in /data.
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
