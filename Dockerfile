# Gateway and workspace. Runtime contains compiled application code and pinned production dependencies.
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY apps/agent/package.json apps/agent/package-lock.json ./apps/agent/
RUN npm ci --prefix apps/agent
COPY tsconfig.build.json tsconfig.agent.json ./
COPY apps/gateway/src apps/gateway/src
COPY apps/agent/src apps/agent/src
COPY packages/middleware/src packages/middleware/src
COPY packages/client/src packages/client/src
COPY docs/qusdc-activity.service.json docs/
RUN npx tsc -p tsconfig.build.json && npm run build:agent

FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --legacy-peer-deps && npm cache clean --force
COPY apps/agent/package.json apps/agent/package-lock.json ./apps/agent/
RUN npm ci --prefix apps/agent --omit=dev && npm cache clean --force

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production DB_PATH=/data/turnspike.sqlite PORT=8080
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/agent/node_modules ./dist-agent/apps/agent/node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-agent ./dist-agent
COPY scripts/hosted-backend.cjs ./scripts/
VOLUME /data
EXPOSE 8080
CMD ["node", "scripts/hosted-backend.cjs"]
