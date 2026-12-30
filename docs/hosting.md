# Hosting and limits

| Part                     | Where                                                        |
| ------------------------ | ------------------------------------------------------------ |
| Website                  | Vercel                                                       |
| API and worker, Redis    | Render, described in `render.yaml` and built by `Dockerfile` |
| Postgres and image files | Neon                                                         |

The API and worker share a server with 512 MB of memory and a tenth of a processor. Bundling the code cut startup under those limits from over 75 seconds to about 10, and a lower AVIF effort setting made encoding about 20 times faster at the same file size. The API goes live only after CI passes.

At most 30 MB of uploads are held in memory at once. Beyond that the API answers `503`, because running out of memory would stop it for everyone.

## When something breaks

Whatever the API or worker logs as an error is also sent to Sentry, if `SENTRY_DSN` is set. Problems with someone's image are not errors.

- **Private details stay here:** each report is built from a short list of allowed fields. Keys, email addresses, IP addresses, links and database values are removed from messages.
- **An outage can't use up the free plan:** the same problem is sent at most once an hour, and each program sends at most six an hour.
- **The cost:** about 14 MB of memory, measured with `pnpm load-test`.

## The playground

The website lets anyone try the API without an account. It has its own endpoints under `/playground`, so its limits never affect API customers.

- **Per visitor:** 10 images an hour, counted by IP address. IPv6 visitors are counted by /64 block, because one person usually controls the whole block.
- **For everyone together:** 100 images a day, paid from a shared playground account that refills on the first visit after midnight UTC. This still holds if Redis is down and the hourly limit can't be checked.
- **Small images:** files up to 5 MB and results up to 1600 × 2400, to fit the free server's memory. It doesn't fetch web addresses.
