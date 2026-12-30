# How credits stay correct

Every credit change is a row in `credit_entries`, which is only ever added to. Each account also stores its balance, a running total of those rows.

- **One renewal per period:** the database allows each account one renewal per month or paid period, so repeated messages from Stripe add nothing.
- **Stripe is the source of truth:** a message only means "something changed". The API then asks Stripe for the current plan, so late and reordered messages do no harm.
- **No overspending:** checking and subtracting happen in one SQL statement, so 50 simultaneous requests with 10 credits left create exactly 10 jobs.
- **No half-finished changes:** a job is saved and charged in one transaction, and failed and refunded in another.
- **No double refunds:** a unique constraint allows one charge and one refund per job, even if several workers give up on it at once.
- **No double charges:** another unique constraint makes simultaneous requests with the same `Idempotency-Key` share one job.

After every test file, the suite checks that all balances match the ledger and that each job cost exactly what it should.
