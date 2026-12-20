# Build the web app, then serve the static bundle with nginx.
# Context is the repo root (see docker-compose).
FROM node:20-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@9.15.0
COPY apps/web/package.json apps/web/pnpm-lock.yaml* ./
RUN pnpm install --no-frozen-lockfile
COPY apps/web/ ./
# Vite inlines these at build time.
ARG VITE_API_BASE_URL=http://localhost:8080
ARG VITE_REALTIME_URL=ws://localhost:1234
ARG VITE_SENTRY_DSN=
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL VITE_REALTIME_URL=$VITE_REALTIME_URL VITE_SENTRY_DSN=$VITE_SENTRY_DSN
RUN pnpm build

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 5173
