# ── Stage 1: build shared + client ────────────────────────────────────────────
FROM node:22-alpine AS client-build

WORKDIR /app

# Copy workspace manifests
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY client/package.json ./client/
COPY server/package.json ./server/

# Install all workspace deps (needed for vite to resolve goon-shared)
RUN npm ci --ignore-scripts

# Copy source
COPY tsconfig.base.json ./
COPY shared/ ./shared/
COPY client/ ./client/

# Build Vite client to client/dist
RUN npm run build -w client

# ── Stage 2: build server ──────────────────────────────────────────────────────
FROM node:22-alpine AS server-build

WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --ignore-scripts

COPY tsconfig.base.json ./
COPY shared/ ./shared/
COPY server/ ./server/

RUN npm run build -w server

# ── Stage 3: production image ──────────────────────────────────────────────────
FROM node:22-alpine AS production

WORKDIR /app

# Only production deps for server
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm ci --omit=dev --ignore-scripts

# Compiled server
COPY --from=server-build /app/server/build ./server/build

# Compiled client (served by nginx separately, but also available here)
COPY --from=client-build /app/client/dist ./client/dist

# Shared source (ts-node-free; server build already compiled)
COPY --from=server-build /app/shared ./shared

EXPOSE 2567

CMD ["node", "server/build/index.js"]
