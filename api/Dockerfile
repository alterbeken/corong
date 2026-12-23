# syntax=docker/dockerfile:1

FROM golang:1.27.5-alpine AS base
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download

# Local development: air rebuilds and restarts the API when a .go file changes.
FROM base AS dev
RUN go install github.com/air-verse/air@v1.68.0
COPY . .
EXPOSE 8080
CMD ["air", "-c", ".air.toml"]

FROM base AS build
COPY . .
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

FROM gcr.io/distroless/static-debian13:nonroot AS runtime
COPY --from=build /out/api /api
EXPOSE 8080
ENTRYPOINT ["/api"]
