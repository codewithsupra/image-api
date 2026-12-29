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

## Use the API

Send an image. You get a job back straight away, and a worker processes it in the background.

```sh
curl -F file=@photo.jpg -F width=800 -F format=webp http://localhost:4000/v1/jobs
curl http://localhost:4000/v1/jobs/<id>
```

When `status` is `completed`, `output.url` is a download link that works for 15 minutes. Check the job again for a fresh one.

| Option            | Values                        | If left out                                   |
| ----------------- | ----------------------------- | --------------------------------------------- |
| `width`, `height` | 1 to 4096                     | original size                                 |
| `fit`             | `inside`, `cover`, `contain`  | `inside`: keeps proportions, without cropping |
| `format`          | `jpeg`, `png`, `webp`, `avif` | same as the original                          |
| `quality`         | 1 to 100                      | 80, or 50 for AVIF. PNG stays lossless        |

- `cover` crops to fill the size and `contain` adds padding. Both need `width` and `height`.
- Any `quality` on a PNG reduces it to 256 colours. The exact value makes little difference.
- Files can be up to 10 MB and 25 megapixels. Images are never enlarged.
- Metadata, including location, is removed. Animated images keep only their first frame.

Errors always look like `{ "error": { "code": "...", "message": "..." } }`.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test   # uses the real Postgres, Redis and storage from Docker
pnpm build
```
