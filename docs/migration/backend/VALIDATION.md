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

## Preview deployment

- Cloudflare authenticated upload targeted only the existing `kogui-dictionary-preview` Worker. The final Worker resource metadata records commit `8e3bf7f71e60ea91209479139aef49ccd6e13500` on `feature/backend-hono-migration`. The locally packaged Worker SHA-256 is `ca9e1734bcd4ebd92ac855c9d75ffe1c040026345a08d007cd07daebe950f5bc`.
- The first code-only upload with `keep_assets` retained the asset files and routing but omitted the static security and cache header rules. The live CSP check failed on version `0d6fe36d-c1a8-4e6b-bdeb-1eeebbd9fdc6`. The replacement used the same Worker bundle, a manifest of the same 12 asset hashes and an explicit `assets.config._headers` from the unchanged build output. Cloudflare reused all asset files. Its reported raw and parsed headers matched the build. Binding names and values, routing, runtime settings and preview isolation matched the existing preview. [Cloudflare direct uploads](https://developers.cloudflare.com/workers/static-assets/direct-upload/).
- Deployment `c5071c62-0499-448d-aa31-ebd4cd8561f3` serves version `35e66d2c-1142-456a-8d54-662e28a341e1` at 100% on the verified [preview URL](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev). HTTPS smoke tests matched built HTML and asset bytes, security and service worker headers, the manifest, anonymous account and dictionary metadata, a fixed-head synchronization response and JSON 404s. The local QA endpoint returned 404. Chromium desktop and WebKit iPhone emulation verified anonymous search, service worker activation, offline reload and offline search. The online browser runs emitted no page or console errors.
- Cloudflare still showed production deployment `81c9f83f-f465-4075-b7b7-ea1a26e1ef31` and version `3f4e7524-3b67-4de5-a79d-5c4f1f8825c1` after the preview rollout. Remote verification used public read-only requests. The maintainer then confirmed that manual QA passed and approved the deployed preview commit for production.

## Production preflight

- GitHub `main` remained at `a85ebca`. The Stage 1 feature tree matched the approved preview commit for all files outside `docs/migration/`.
- Cloudflare confirmed the approved preview version was still active. A read-only production D1 query returned `0001_initial.sql`, which is the only checked-in migration. No migration is pending. The existing production trigger still runs `npm test` and `npm run deploy:production` on `main`.

## Production release

- Before merging, reran the locked install, `npm test` (42 tests), and `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npm run test:e2e` (22 cases). Wrangler's production dry run produced the same Worker SHA-256 as preview. GitHub reported [PR #6](https://github.com/jalejomg/kaugian/pull/6) mergeable with no required checks outstanding.
- The release PR merged into `main` at `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f`. Git verified that the merged application tree matches approved preview commit `8e3bf7f71e60ea91209479139aef49ccd6e13500`.
- Automatic Cloudflare Builds run `ed9661d9-f832-4a7e-924a-8b94989fe89e` for that exact `main` commit passed 42 CI tests and reported no pending migrations. Deployment `21abd1e0-ef38-49eb-833a-04f0daf072c2` activated version `a7244e3d-fcc9-461a-8b81-eb0b1a67d259` at 100% of traffic on 2026-12-23 at 00:02:45 UTC. Cloudflare's reported Worker version matches the build output.
- Cloudflare readback verified the custom domain, binding values, compatibility settings, asset routing and independent preview deployment. The production migration ledger still contains only `0001_initial.sql`.
- Read-only checks on [kaugian.com](https://kaugian.com) matched the generated HTML, JavaScript, CSS, manifest, icons, seed, and service worker. Security and service worker cache headers matched. Dictionary metadata, a public entry, anonymous account, fixed-head synchronization, protected-route rejection, API 404 and QA isolation checks passed.
- Fresh Chromium desktop and WebKit iPhone-emulated profiles searched online, registered the service worker, reloaded offline and searched again. Both reported the Cloudflare Web Analytics beacon blocked by CSP, as documented in the [prior production release](https://github.com/jalejomg/kaugian/blob/36ea291/docs/migration/frontend/VALIDATION.md#production-release). No application page errors or other online console errors occurred. The verification sent no production mutations or OAuth requests.
- The maintainer confirmed production QA passed and approved `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f` in the migration conversation. The production Worker version and deployment were read back as the active Stage 1 baseline before beginning Stage 2.
