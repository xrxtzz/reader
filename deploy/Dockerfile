# Stage 1: Build frontend
FROM node:22-bookworm-slim AS frontend
WORKDIR /app/web
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
COPY web/package.json web/package-lock.json ./
RUN pnpm import && pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm run build

# Stage 2: Build Go server
FROM golang:1.25-alpine AS backend
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=frontend /app/web/dist ./web/dist
RUN CGO_ENABLED=0 go build -o /reader ./cmd/reader

# Stage 3: Runtime
FROM alpine:3.19
RUN apk add --no-cache ca-certificates poppler-utils
COPY --from=backend /reader /usr/local/bin/reader
EXPOSE 8080
VOLUME ["/config", "/data"]
ENTRYPOINT ["reader"]
