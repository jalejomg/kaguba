# Hono backend migration validation

## Baseline

- `npm ci --offline --cache .cache/npm` restored the original locked tree. A live `npm audit --json` reported 8 high and 4 moderate entries, all under Wrangler/Miniflare and the Preact preset's unused prerender dependencies.
- `npm test` passed all 30 existing Node tests at `a85ebca`. With the disposable loopback server enabled, `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npm run test:e2e` passed the 20 existing Chromium and WebKit cases and two new request-based concurrency cases.
- `npx --no-install wrangler deploy --dry-run --outdir .cache/backend-baseline/bundle` packaged 70,406 B of JavaScript (16,824 B gzip using Node zlib).
- `node scripts/benchmark-backend.cjs` used disposable local Wrangler D1, three published fixture entries and one open proposal. It samples 80 requests per endpoint after 20 warmups. Startup includes migration, local server readiness and the first metadata request. The baseline is recorded below. Timings include loopback HTTP, Wrangler and local D1. They do not measure edge CPU.

| Endpoint | Baseline p50 / p95 (ms) | Hono p50 / p95 (ms) | Response (bytes) | Baseline → Hono D1 statements |
|---|---:|---:|---:|---:|
| Metadata | 2.44 / 4.13 | 2.91 / 4.11 | 113 | 1 → 1 |
| Sync, three changes | 3.35 / 5.44 | 3.06 / 3.80 | 601 | 3 → 2 |
| Anonymous account | 2.58 / 4.75 | 2.57 / 3.38 | 71 | 1 → 1 |
| Editor account | 3.16 / 6.62 | 3.72 / 5.33 | 144 | 5 → 5 |
| Open proposals | 4.30 / 8.24 | 4.24 / 5.75 | 474 | 6 → 6 |
| Repeated review denial | 5.87 / 15.55 | 5.30 / 6.80 | 17 | 10 → 10 |

Startup moved from 1.37 s on Wrangler 4.45.0 to 2.08 s on Wrangler 4.177.0. Timings are single-run local samples and include the toolchain change. A review uses one two-statement batch in both builds. Production Workers Builds confirmed the last successful build ran from `a85ebca` with `npm test` and `npm run deploy:production`.

## Integrated validation

- A clean `npm ci --offline --cache .cache/npm` and `npm test` passed strict frontend, service worker and backend builds and all 42 Node tests. The suite exercises API shapes and errors, authorization and rate-limit ordering, streaming body limits, OAuth with mocked Google responses, existing sessions, and SQLite rollback.
- `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npm run test:e2e` passed all 22 cases in 52.2 s. Chromium desktop and WebKit iPhone emulation covered account and role workflows, all four change operations, offline startup, reconnect and service worker upgrade. The concurrency spec verified single publication for parallel approvals and competing direct edits in disposable Wrangler D1.
- The live `npm audit --json` and `npm audit --omit=dev --json` each reported zero known advisories in the application dependency tree. Hono 5.0.5 and JOSE 6.3.1 use ESM and web APIs. Wrangler 4.177.0 addresses the local toolchain findings and requires Node.js 22.19 or later. Vite's built-in JSX transform and the existing Preact Fast Refresh dependency replace the preset and its unused prerender chain. The local E2E launcher resolves Wrangler's executable through the package manifest because the CLI file subpath is no longer exported. [Hono releases](https://github.com/honojs/hono/releases/tag/v5.0.5), [JOSE releases](https://github.com/panva/jose/releases/tag/v6.3.1).
- Wrangler dry-run packaging passed with the normal Worker entry point. It emitted 118,006 B of JavaScript (30,047 B gzip). The bundle excludes local QA authentication. Every generated public asset, including the shell, service worker, frontend JavaScript, styles and dictionary, matched the baseline SHA-256.
- Independent architecture and functional review compared 1,952 baseline and Hono requests with equivalent local D1 fixtures. Statuses, headers and non-HEAD bodies matched. HEAD returns an empty body and cannot invoke OAuth. The API retains literal `count` precedence, its existing Spanish errors and dynamic cache headers.
- Independent security review verified exact Origin checks, cookie and session compatibility, server-side role checks and route/validation order. Independent data review verified bound SQL parameters, atomic batches, and unchanged D1 triggers. In a fixture with 205 published revisions and a second dictionary, the 200-row page, fixed-head continuation and empty page matched byte-for-byte. Each sync request used two D1 statements, down from three. The other dictionary retained an independent revision history.
- Git comparison verified the existing frontend source, auth implementation, QA entry point, D1 migrations, seed and both Wrangler configurations match the baseline. Real Google sign-in and physical-device PWA installation require manual preview QA.
