# Hono backend migration validation

## Baseline

- `npm ci --offline --cache .cache/npm` restored the original locked tree. A live `npm audit --json` reported 8 high and 4 moderate entries, all under Wrangler/Miniflare and the Preact preset's unused prerender dependencies.
- `npm test` passed all 30 existing Node tests at `a85ebca`. With the disposable loopback server enabled, `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npm run test:e2e` passed the 20 existing Chromium and WebKit cases and two new request-based concurrency cases.
- `npx --no-install wrangler deploy --dry-run --outdir .cache/backend-baseline/bundle` packaged 70,406 B of JavaScript (16,824 B gzip using Node zlib).
- `node scripts/benchmark-backend.cjs` used disposable local Wrangler D1, three published fixture entries and one open proposal. It samples 80 requests per endpoint after 20 warmups. Startup includes migration, local server readiness and the first metadata request. The baseline is recorded below. Timings include loopback HTTP, Wrangler and local D1. They do not measure edge CPU.

| Endpoint | Baseline p50 / p95 (ms) | Response (bytes) |
|---|---:|---:|
| Metadata | 2.44 / 4.13 | 113 |
| Sync, three changes | 3.35 / 5.44 | 601 |
| Anonymous account | 2.58 / 4.75 | 71 |
| Editor account | 3.16 / 6.62 | 144 |
| Open proposals | 4.30 / 8.24 | 474 |
| Repeated review denial | 5.87 / 15.55 | 17 |

Baseline startup was 1.37 s with Wrangler 4.45.0. Production Workers Builds confirmed the last successful build ran from `a85ebca` with `npm test` and `npm run deploy:production`.
