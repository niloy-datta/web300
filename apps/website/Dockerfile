# Static corporate website: Next.js static export served by Nginx.
# Build args are PUBLIC values only (they are embedded in browser JavaScript).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_SITE_URL=http://127.0.0.1:8081/
ARG NEXT_PUBLIC_STAFF_PORTAL_URL=http://127.0.0.1:3000/login
ARG NEXT_PUBLIC_LEAD_API=
ARG NEXT_PUBLIC_LEAD_DELIVERY=
ENV NEXT_PUBLIC_BASE_PATH= \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_STAFF_PORTAL_URL=$NEXT_PUBLIC_STAFF_PORTAL_URL \
    NEXT_PUBLIC_LEAD_API=$NEXT_PUBLIC_LEAD_API \
    NEXT_PUBLIC_LEAD_DELIVERY=$NEXT_PUBLIC_LEAD_DELIVERY
RUN npm run build && test -s out/index.html && test -s out/admin/index.html

FROM nginx:1.27-alpine
COPY --from=build /app/out /usr/share/nginx/html
COPY --from=build /app/ops/local-nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
