# Hono RPC migration validation

## Approved Stage 1 baseline

- Baseline `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f` was copied from Git into a disposable source snapshot. `npm test` passed its 42 Node tests. The frontend and service worker type check took 0.94 s elapsed. The live npm audit reported zero advisories.
- The initial browser JavaScript was 52,036 B raw and 17,867 B gzip. The application shell without the separate dictionary seed was 84,326 B raw and 42,415 B gzip across individual compressed files. The Worker bundle was 118,006 B raw and 30,047 B gzip.
- A local isolated Wrangler benchmark used the same representative dictionary, sync, account and proposal requests as Stage 1. Baseline p50/p95 in milliseconds were 3.00/3.87 for metadata, 3.30/4.30 for synchronization, 2.70/3.72 for anonymous account, 3.92/5.35 for editor account, 4.60/6.20 for open proposals, and 6.02/7.68 for review.
- Seven cold Chromium Pixel 5 profiles at 4× CPU slowdown gave medians of 1,176 ms cold, 419 ms warm, and 433 ms offline. Cold/warm/offline runs used 17/3/0 server requests and 2/2/0 API requests. Offline search, the separate dictionary seed and cached app shell worked.
