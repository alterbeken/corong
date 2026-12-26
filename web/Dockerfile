# syntax=docker/dockerfile:1

FROM node:26.15.1-alpine AS base
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci

# Local development: the Vite dev server with hot reload.
FROM base AS dev
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--strictPort"]

FROM base AS build
COPY . .
# Part of the pages, so they are not secret and cannot be changed later.
ARG VITE_REGISTRATION VITE_DEMO_EMAIL VITE_DEMO_PASSWORD VITE_EXPORT_MAX_ROWS
RUN npm run build

# Serves the bundle and forwards /api to API_UPSTREAM, so the browser only
# sees one origin, as it does in dev.
FROM caddy:2.11.9-alpine AS runtime
ENV XDG_CONFIG_HOME=/tmp/config XDG_DATA_HOME=/tmp/data
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/dist /srv
USER 65534:65534
EXPOSE 8080
