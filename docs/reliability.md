# How jobs survive crashes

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

The tests in [`reliability.test.ts`](../apps/worker/src/reliability.test.ts) reproduce these failures, including force-stopping a real worker process.
