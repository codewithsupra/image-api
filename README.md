# Image API

An API for resizing, compressing and converting images, with background processing and usage credits. Work in progress.

**[Try it live](https://image-api-playground.vercel.app)**, no account needed. It runs on free hosting that sleeps when nobody is using it, so the first visit can take about a minute.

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

## Use the API

Every request needs an API key. This creates one for the local test account:

```sh
KEY=$(pnpm --silent db:key)
```

Send an image. You get a job back straight away, and a worker processes it in the background.

```sh
curl -H "Authorization: Bearer $KEY" \
  -F file=@photo.jpg -F width=800 -F format=webp http://localhost:4000/v1/jobs
curl -H "Authorization: Bearer $KEY" http://localhost:4000/v1/jobs/<id>
```

Or send its web address instead of a file:

```sh
curl http://localhost:4000/v1/jobs \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{ "url": "https://example.com/photo.jpg", "width": 800, "format": "webp" }'
```

When `status` is `completed`, `output.url` is a download link that works for 15 minutes. Check the job again for a fresh one.

For small images, add `?wait=true` to get the finished job in one request. If it takes over 10 seconds, you get the usual `202` and can check back.

Originals are deleted after 24 hours and results after 7 days.

| Option            | Values                        | If left out                                   |
| ----------------- | ----------------------------- | --------------------------------------------- |
| `width`, `height` | 1 to 4096                     | original size                                 |
| `fit`             | `inside`, `cover`, `contain`  | `inside`: keeps proportions, without cropping |
| `format`          | `jpeg`, `png`, `webp`, `avif` | same as the original                          |
| `quality`         | 1 to 100                      | 80, or 50 for AVIF. PNG stays lossless        |

- `cover` crops to fill the size and `contain` adds padding. Both need `width` and `height`.
- Any `quality` on a PNG reduces it to 256 colours. The exact value makes little difference.
- Files can be up to 10 MB and 25 megapixels. Images are never enlarged.
- AVIF can be up to 6 megapixels, both in and out, because it needs far more memory. Without this limit, one large image could stop the 512 MB server.
- Metadata, including location, is removed. Animated images keep only their first frame.

### Credits

Each job costs one credit, refunded if the job fails. With none left, you get `402 Payment Required`. Each account can send 60 images a minute.

```sh
curl -H "Authorization: Bearer $KEY" http://localhost:4000/v1/account   # see what is left
pnpm db:seed 100   # add 100 credits to the test account
```

To resend a request safely, for example after a lost connection, give it a unique `Idempotency-Key` header. Sending the same request with the same key returns the original job without charging again. If that job failed, use a new key to try again.

Errors always look like `{ "error": { "code": "...", "message": "..." } }`.

## How jobs survive crashes

Postgres is the source of truth and Redis only passes work along, so losing Redis never loses a job.

| What goes wrong                              | What happens                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| The API crashes before queueing a job        | The job is already saved. A check every 10 seconds queues it                           |
| Redis is down or loses its data              | New images are still accepted, and waiting jobs are queued again                       |
| A worker dies while processing               | Its 90-second lease runs out and the job gets another attempt                          |
| Storage has a brief problem                  | The job is tried up to 3 times, with a pause between attempts                          |
| An image crashes the worker every time       | The job fails after 3 attempts                                                         |
| A slow worker finishes after it was replaced | Its result is ignored, because attempts are numbered and only the current one can save |

**Why there is no outbox table:** the outbox pattern stops messages being lost between a database and a queue. Here every message means "run this job", so the `jobs` row can be its own outbox: an empty `queued_at` means it still has to be queued. That gives the same guarantee with one table fewer, and the same check also repairs a wiped Redis.

The tests in [`reliability.test.ts`](apps/worker/src/reliability.test.ts) reproduce these failures, including force-stopping a real worker process.

## How credits stay correct

Every credit change is a row in `credit_entries`, which is only ever added to. Each account also stores its balance, a running total of those rows.

- **One renewal per period:** the database allows each account one renewal per month or paid period, so repeated messages from Stripe add nothing.
- **Stripe is the source of truth:** a message only means "something changed". The API then asks Stripe for the current plan, so late and reordered messages do no harm.
- **No overspending:** checking and subtracting happen in one SQL statement, so 50 simultaneous requests with 10 credits left create exactly 10 jobs.
- **No half-finished changes:** a job is saved and charged in one transaction, and failed and refunded in another.
- **No double refunds:** a unique constraint allows one charge and one refund per job, even if several workers give up on it at once.
- **No double charges:** another unique constraint makes simultaneous requests with the same `Idempotency-Key` share one job.

After every test file, the suite checks that all balances match the ledger and that each job cost exactly what it should.

## How much it can handle

`pnpm load-test` runs the real server image in Docker with the free plan's 512 MB of memory, sends it a fixed mix of JPEG, PNG, WebP and AVIF work, and checks that no image is lost and every credit adds up. Results for a burst of images, as the median of three runs on an Apple M4 laptop:

| Processor                      | Version | Images a minute | Typical time to convert one | Peak memory |
| ------------------------------ | ------- | --------------- | --------------------------- | ----------- |
| 1 CPU                          | Before  | 459             | 117 ms                      | 209 MB      |
| 1 CPU                          | After   | **591**         | **75 ms**                   | 211 MB      |
| 0.1 CPU, like the free hosting | Before  | 15              | 3.9 s                       | 175 MB      |
| 0.1 CPU, like the free hosting | After   | **17**          | **2.5 s**                   | 172 MB      |

- **The bottleneck was the processor,** at 100% during a burst. Most of it went into writing WebP files.
- **The fix:** a lower WebP effort setting. Files are 1 to 6% larger, and structural similarity (SSIM) to the original changes by less than 0.004.
- **What didn't help:** converting two images at once was about 12% slower, because one image already keeps the processor busy. The worker still handles one at a time.
- **These are laptop numbers,** with the database and storage on the same machine. The live server also waits for the network. Its own times are on the [Status page](https://image-api-playground.vercel.app/status).

## How accounts stay safe

- **API keys:** 256 random bits, shown once. The database keeps only a SHA-256 hash, so a leaked copy contains no working keys. Passwords need a slow hash because people choose guessable ones; random keys don't.
- **Signing in with GitHub:** the app asks for no permissions and keeps only the person's GitHub ID and username. A `state` value ties each sign-in to the browser that started it, and PKCE makes a stolen code useless.
- **Sessions:** a random token in a cookie that scripts can't read. It is also stored as a hash, so signing out ends the session on the server at once. That is why it isn't a JWT.
- **Forged requests:** cookies are `SameSite=Lax`, and changes are refused unless the browser says they come from the website.
- **One address:** the browser reaches these endpoints through the website (`/api/auth`, `/api/dashboard`), because browsers block cookies from other domains.
- **Limits:** 5 active keys and 60 images a minute per account, whichever key is used. The key limit holds even when requests arrive at the same moment.

To try sign-in locally, [create a GitHub OAuth app](https://github.com/settings/applications/new) with the callback address `http://localhost:3000/api/auth/github/callback`, and put its ID and secret in `.env`.

## The playground

The website lets anyone try the API without an account. It has its own endpoints under `/playground`, so its limits never affect API customers.

- **Per visitor:** 10 images an hour, counted by IP address. IPv6 visitors are counted by /64 block, because one person usually controls the whole block.
- **For everyone together:** 100 images a day, paid from a shared playground account that refills on the first visit after midnight UTC. This still holds if Redis is down and the hourly limit can't be checked.
- **Small images:** files up to 5 MB and results up to 1600 × 2400, to fit the free server's memory. It doesn't fetch web addresses.

Sample images: _The Great Wave_ and _Wheat Field with Cypresses_ from The Met's Open Access collection, and a space station photo from NASA. All are in the public domain.

## How image addresses are fetched safely

Fetching an address chosen by a user is risky. The server can reach places outsiders can't, such as its own Redis or the hosting provider's internal pages. This attack is called server-side request forgery (SSRF).

- **Only public addresses:** the domain is looked up and every address it returns must be public. This checks the final numeric address, so disguises such as `http://2130706433` don't work.
- **No second lookup:** the connection goes to exactly the addresses that were checked, so a domain can't pass the check and then switch to an internal one (DNS rebinding).
- **Redirects get the full check again,** up to 3 of them.
- **Limits:** only `http` and `https` on standard ports, 10 MB counted as it arrives, 10 seconds in total, and 5 downloads at a time.
- **One answer for everything unreachable:** blocked, unknown and unresponsive addresses give the same error, so nobody can use it to map the internal network. The real reason is only logged.

The download happens before the job is created, so a bad address costs nothing.

## How it is hosted

| Part                     | Where                                                        |
| ------------------------ | ------------------------------------------------------------ |
| Website                  | Vercel                                                       |
| API and worker, Redis    | Render, described in `render.yaml` and built by `Dockerfile` |
| Postgres and image files | Neon                                                         |

The API and worker share a server with 512 MB of memory and a tenth of a processor. Bundling the code cut startup under those limits from over 75 seconds to about 10, and a lower AVIF effort setting made encoding about 20 times faster at the same file size. The API goes live only after CI passes.

At most 30 MB of uploads are held in memory at once. Beyond that the API answers `503`, because running out of memory would stop it for everyone.

### When something breaks

Whatever the API or worker logs as an error is also sent to Sentry, if `SENTRY_DSN` is set. Problems with someone's image are not errors.

- **Private details stay here:** each report is built from a short list of allowed fields. Keys, email addresses, IP addresses, links and database values are removed from messages.
- **An outage can't use up the free plan:** the same problem is sent at most once an hour, and each program sends at most six an hour.
- **The cost:** about 14 MB of memory, measured with `pnpm load-test`.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test   # uses the real Postgres, Redis and storage from Docker
pnpm build
pnpm exec playwright install chromium   # once, before the browser tests
pnpm test:browser   # tries the website in a real browser at many screen sizes
```
