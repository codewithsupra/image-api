# Image API

Resize, compress and convert images with one API call. Behind it: background jobs that survive crashes, credits that always add up, and a server that runs for free.

**[Try it live](https://image-api-playground.vercel.app)** (no account needed) · [Status page](https://image-api-playground.vercel.app/status) · [API guide](https://image-api-playground.vercel.app/docs)

![The live site turns a 3.7 MB painting into a 210 KB file that looks the same, then compares the two](docs/demo.gif)

It runs on free hosting that sleeps when nobody is using it, so the first visit can take about a minute.

## How it works

```mermaid
flowchart TD
  user["Website or your code"] -->|"1. Send an image"| api["API (Fastify)"]
  api -->|"2. Save image"| files[("File storage")]
  api -->|"3. Save job, take a credit"| db[("Postgres")]
  api -->|"4. Pass on job"| queue["Queue (Redis)"]
  queue --> worker["Worker (sharp)"]
  worker -->|"5. Save result"| files
  worker -->|"6. Mark done"| db
```

You get a job number straight away, and a download link when it is done.

## What I'm most proud of

- **Jobs survive crashes.** Postgres remembers every job and Redis only passes them along. If a worker dies halfway or Redis loses everything, the job still finishes, or fails with a refund. The tests force-stop a real worker to prove it. [How it works](docs/reliability.md)
- **Nobody is charged twice.** Every credit is a row in a ledger, and the database itself blocks double charges, double refunds and overspending. Repeated or late messages from Stripe change nothing. [How it works](docs/credits.md)
- **Measured, then made faster.** A load test showed that writing WebP files was the bottleneck. One setting made it 29% faster on a full processor, for files 1 to 6% larger. [Method and numbers](docs/performance.md)

It also [blocks attacks through image addresses, and keeps only hashes of API keys](docs/security.md), and [reports its own errors without private details](docs/hosting.md#when-something-breaks).

## Choices and what they cost

| Choice                                      | Why                                        | What it costs                                                                   |
| ------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- |
| Work in the background                      | A slow image never holds up the API        | You check back for the result, or wait up to 10 seconds                         |
| Postgres decides, Redis only passes on work | Losing Redis never loses a job             | A check every 10 seconds to find jobs that were missed                          |
| API and worker on one small server          | It's free, and they can move apart later   | They share a tenth of a processor, so about 17 images a minute in the load test |
| One image at a time                         | Two at once was about 12% slower           | A burst of images waits in line                                                 |
| Payments in Stripe's test mode              | It's a portfolio project, so no real money | You can try upgrading only with a test card                                     |

## Built with

TypeScript, Fastify, BullMQ, Postgres with Drizzle, Redis, sharp, Next.js, React, Tailwind CSS and Stripe. Tested with Vitest and Playwright, and hosted on Vercel, Render and Neon.

## Run it yourself

You need Node 24, pnpm and Docker.

```sh
pnpm install
cp .env.example .env
docker compose up -d --wait
pnpm dev
```

Then open http://localhost:3000. More in [Working on the code](docs/development.md).

The code is available under the [MIT licence](LICENSE).

Sample images: _The Great Wave_ and _Wheat Field with Cypresses_ from The Met's Open Access collection, and a space station photo from NASA. All are in the public domain.
