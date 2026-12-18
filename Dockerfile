# Build stage for React frontend
FROM node:20-alpine AS frontend-build

WORKDIR /app/web

COPY web/package*.json ./
# Use npm ci for faster, more reliable installs in CI/CD
RUN npm ci --prefer-offline --no-audit

COPY web/ ./
RUN npm run build

# Build stage for Go backend
FROM golang:1.26-alpine AS backend-build

# SQLite/CGO is retained only for the one-time import-sqlite binary.
RUN apk add --no-cache gcc musl-dev sqlite-dev

WORKDIR /app

COPY go.mod go.sum ./
# Cache Go modules
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download

COPY cmd/ ./cmd/
COPY api/ ./api/
COPY internal/ ./internal/
COPY config/ ./config/
COPY constants/ ./constants/
COPY repo/ ./repo/
COPY templates/ ./templates/
COPY .env .

# Build the server, explicit schema migrator, and SQLite backup importer.
# Use build cache and compile optimizations
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=1 GOOS=linux go build -v -p 4 -ldflags="-s -w" -o server ./cmd/main && \
    CGO_ENABLED=1 GOOS=linux go build -ldflags="-s -w" -o migrate ./cmd/migrate && \
    CGO_ENABLED=1 GOOS=linux go build -ldflags="-s -w" -o migrate-images ./cmd/migrate-images && \
    CGO_ENABLED=1 GOOS=linux go build -ldflags="-s -w" -o migrate-chapters ./cmd/migrate-chapters && \
    CGO_ENABLED=1 GOOS=linux go build -ldflags="-s -w" -o import-sqlite ./cmd/import-sqlite

# Final stage
FROM alpine:latest

# Runtime certificates, PDF extraction and recovery, and local English OCR.
RUN apk --no-cache add ca-certificates sqlite-libs poppler-utils mupdf-tools tesseract-ocr tesseract-ocr-data-eng ffmpeg

WORKDIR /root/

COPY --from=backend-build /app/server .
COPY --from=backend-build /app/migrate .
COPY --from=backend-build /app/migrate-images .
COPY --from=backend-build /app/migrate-chapters .
COPY --from=backend-build /app/import-sqlite .
COPY --from=backend-build /app/.env .
COPY --from=backend-build /app/templates ./templates
COPY --from=frontend-build /app/web/dist ./web/dist

EXPOSE 8014

CMD ["./server"]