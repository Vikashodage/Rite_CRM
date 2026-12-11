# Stage 1: install packages. better-sqlite3 is compiled from source, which needs Python and a C++ compiler.
FROM node:22-slim AS deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Stage 2: the app itself, without the compiler. Same base image, so the compiled module fits.
FROM node:22-slim
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NODE_ENV=production \
    PORT=3000 \
    DB_FILE=/data/rite-crm.db
# Mount a persistent volume at /data (Railway: add a volume on the service; Docker: -v rite-data:/data).
# No VOLUME line: Railway refuses it, and it adds nothing when you pass -v yourself.
EXPOSE 3000
# Runs as root on purpose: hosts such as Railway mount the volume owned by root, so a
# non-root user couldn't write the database. On your own Docker host you can add
# "RUN mkdir -p /data && chown node:node /data" and "USER node" above.
CMD ["node", "server.js"]
