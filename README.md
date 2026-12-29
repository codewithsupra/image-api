# Image API

An API for resizing, compressing and converting images, with background processing and usage credits. Work in progress.

## Run it locally

You need Node 24, pnpm and Docker.

```sh
pnpm install
cp .env.example .env
docker compose up -d --wait
pnpm dev
```

- Web: http://localhost:3000
- API health check: http://localhost:4000/health

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test   # uses the real Postgres and Redis from Docker
pnpm build
```
