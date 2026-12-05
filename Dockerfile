# Multi-stage Dockerfile for PavelAI Studio (OCI Always Free compatible)
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

# Production runner stage
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    STUDIO_DB_PATH=/app/data/studio.sqlite

# Install runtime python3, sqlite3, and curl for healthchecks
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    sqlite3 \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev

# Copy built frontend bundle and required backend source
COPY --from=builder /app/dist ./dist
COPY server.ts ./
COPY orchestrator ./orchestrator
COPY docs ./docs
COPY src ./src
COPY public ./public
COPY index.html ./
COPY tsconfig.json ./

# Prepare persistent data volume for SQLite storage
RUN mkdir -p /app/data && chown -R node:node /app

USER node
VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3000/api/v6/health || exit 1

CMD ["npm", "start"]
