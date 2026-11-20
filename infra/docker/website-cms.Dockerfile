# Local-development container for the website CMS (Fastify + node:sqlite).
# Build context: apps/website. Production keeps running the systemd unit in ops/vps-cms/.
FROM node:24-alpine AS build
WORKDIR /cms
COPY ops/vps-cms/package.json ./
# Compiler and Node types are build-only; they must sit in the project's node_modules for tsc to resolve them.
RUN npm install --no-audit --no-fund --no-package-lock && npm install --no-save --no-audit --no-fund typescript@5.9.3 @types/node@24
COPY ops/vps-cms/tsconfig.json ./
COPY ops/vps-cms/src ./src
RUN npx tsc -p tsconfig.json

FROM node:24-alpine AS deps
WORKDIR /cms
COPY ops/vps-cms/package.json ./
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock

FROM node:24-alpine
WORKDIR /opt/shl-cms
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8765 SHL_CMS_DATA=/data SHL_CMS_BUILD=/usr/local/bin/shl-cms-build
COPY --from=deps /cms/node_modules ./node_modules
COPY --from=build /cms/dist ./dist
COPY ops/vps-cms/package.json ./
COPY content/site-content.json /seed/site-content.json
COPY --chmod=0755 ops/vps-cms/local/cms-build-local.sh /usr/local/bin/shl-cms-build
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8765
# Seed an empty volume with the committed content once; later edits live only in the volume.
CMD ["sh", "-c", "[ -f /data/seed.json ] || cp /seed/site-content.json /data/seed.json; exec node dist/server.js"]
