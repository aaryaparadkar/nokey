# nokey API server (apps/server). The web app is deployed separately (Vercel).
FROM oven/bun:1.3-slim
WORKDIR /app

# Every workspace manifest, so the lockfile resolves; only the server's deps install.
COPY package.json bun.lock ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/cli/package.json apps/cli/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile --production --filter @nokey/server --ignore-scripts

COPY packages/shared packages/shared
COPY apps/server apps/server

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER bun
WORKDIR /app/apps/server
CMD ["bun", "src/index.ts"]
