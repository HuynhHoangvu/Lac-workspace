# ── build ───────────────────────────────────────────
FROM golang:1.23-alpine AS build
WORKDIR /src
RUN apk add --no-cache git
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

# ── goose (migrations) ──────────────────────────────
# Pinned: goose >= 3.24 needs a newer Go toolchain than this base image.
FROM golang:1.23-alpine AS goose
RUN go install github.com/pressly/goose/v3/cmd/goose@v3.22.0

# ── runtime ─────────────────────────────────────────
FROM alpine:3.20
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 app
COPY --from=build /out/api /usr/local/bin/api
COPY --from=goose /go/bin/goose /usr/local/bin/goose
COPY migrations /migrations
USER app
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/api"]
