# One container: web bundle + API (+ /collab proxy). Build context = repo root.
FROM node:20-alpine AS web
WORKDIR /app
RUN npm install -g pnpm@9.15.0
COPY apps/web/package.json apps/web/pnpm-lock.yaml* ./
RUN pnpm install --no-frozen-lockfile
COPY apps/web/ ./
# The demo video is too big for the Railway upload, so it comes from the public repo; without it the app still builds.
RUN [ -f public/demo.mp4 ] || wget -qO public/demo.mp4 https://raw.githubusercontent.com/HuynhHoangvu/Lac-workspace/main/apps/web/public/demo.mp4 || rm -f public/demo.mp4
ENV VITE_API_BASE_URL= VITE_REALTIME_URL=
RUN pnpm build

FROM golang:1.23-alpine AS build
WORKDIR /src
COPY services/api/go.mod services/api/go.sum* ./
RUN go mod download
COPY services/api/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

FROM golang:1.23-alpine AS goose
RUN go install github.com/pressly/goose/v3/cmd/goose@v3.22.0

FROM alpine:3.20
RUN apk add --no-cache ca-certificates postgresql16-client && adduser -D -u 10001 app
COPY --from=build /out/api /usr/local/bin/api
COPY --from=goose /go/bin/goose /usr/local/bin/goose
COPY services/api/migrations /migrations
COPY services/api/demo /demo
COPY services/api/start.sh /usr/local/bin/start.sh
RUN chmod +x /usr/local/bin/start.sh
COPY --from=web /app/dist /app/web
ENV STATIC_DIR=/app/web
USER app
EXPOSE 8080
# start.sh: migrate (owner URL), optional demo seed, set app-role password, run API (app-role URL).
ENTRYPOINT ["/usr/local/bin/start.sh"]
