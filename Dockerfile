FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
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
