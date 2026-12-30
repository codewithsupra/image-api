# Working on the code

## Run it locally

You need Node 24, pnpm and Docker.

```sh
pnpm install
cp .env.example .env
docker compose up -d --wait
pnpm dev
```

- Playground: http://localhost:3000
- Dashboard: http://localhost:3000/dashboard
- API health check: http://localhost:4000/health

Create an API key for the local test account, and send it an image:

```sh
KEY=$(pnpm --silent db:key)
curl -H "Authorization: Bearer $KEY" \
  -F file=@photo.jpg -F width=800 -F format=webp "http://localhost:4000/v1/jobs?wait=true"
```

`pnpm db:seed 100` gives that account 100 more credits.

To try sign-in locally, [create a GitHub OAuth app](https://github.com/settings/applications/new) with the callback address `http://localhost:3000/api/auth/github/callback`, and put its ID and secret in `.env`.

Payments and error reports are off until you fill in their settings in `.env`.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test   # uses the real Postgres, Redis and storage from Docker
pnpm build
pnpm exec playwright install chromium   # once, before the browser tests
pnpm test:browser   # tries the website in a real browser at many screen sizes
```
