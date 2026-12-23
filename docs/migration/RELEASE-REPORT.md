# Kaugian Hono migration release report

**Status `COMPLETE`.** Kaugian's Worker API migrated to Hono, then the existing frontend API facade adopted Hono RPC in a separate release. Both releases passed automated validation and manual QA in preview and production. The Stage 2 release is active at [kaugian.com](https://kaugian.com).

## Baseline, releases and approvals

The initial `main` baseline was `a85ebcac3295151db3a5ed1c8fa0d75ad062a34c`. It used a single manual Worker router, a Preact PWA with a native Fetch facade and Cloudflare D1. Stage 2 branched from the approved Stage 1 production commit. Both preview releases used the existing `kogui-dictionary-preview` Worker and both production releases used Cloudflare Builds from `main`.

| Stage | Feature branch | Released `main` commit | Production build |
|---|---|---|---|
| 1. Hono backend | `feature/backend-hono-migration` | `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f` | `ed9661d9-f832-4a7e-924a-8b94989fe89e`, successful after [PR #6](https://github.com/jalejomg/kaugian/pull/6) |
| 2. Hono RPC | `feature/hono-rpc-integration` | `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc` | `538b5da8-7213-4f66-8a58-998af0a2a16f`, successful after [PR #7](https://github.com/jalejomg/kaugian/pull/7) |

The maintainer explicitly confirmed that manual QA passed at each gate and approved the listed commit in the migration conversation. Cloudflare readback confirmed each deployment and version.

| Approval | Commit | Worker version | Deployment |
|---|---|---|---|
| 1. Stage 1 preview | `8e3bf7f71e60ea91209479139aef49ccd6e13500` | `35e66d2c-1142-456a-8d54-662e28a341e1` | `c5071c62-0499-448d-aa31-ebd4cd8561f3` |
| 2. Stage 1 production | `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f` | `a7244e3d-fcc9-461a-8b81-eb0b1a67d259` | `21abd1e0-ef38-49eb-833a-04f0daf072c2` |
| 3. Stage 2 preview | `641eb1d0d6f0ddc2ba96cfb237b38010bee6b3bf` | `dd2b3a89-eee0-4188-a9fc-747cc599b69e` | `5fa7b4ae-437b-4bb2-b37d-b3910ec23b03` |
| 4. Stage 2 production | `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc` | `4b7d25d9-6e19-44d9-bda8-075b3f4f06c4` | `419360f2-55a4-49c1-89f9-c8c183d31b4f` |

## Architecture and compatibility

- `backend/worker.ts` delegates API traffic to `backend/app.ts` and keeps Workers Static Assets at the boundary. Hono composes feature routes for authentication, dictionaries, contributions and members. Middleware handles shared HTTP checks and validation. Feature services own prepared SQL and existing D1 batches.
- `src/infrastructure/api.ts` uses a same-origin Hono client behind the existing facade. A type-only `AppType` import supplies paths, parameters, request payloads, and success and error responses. The existing runtime validators, abort signals and 12-second API and 10-second sync deadlines still apply. Browser bundle inspection found three Hono client and utility modules. Server execution stays in the Worker.
- The migration kept Google OpenID Connect, opaque sessions, cookie attributes, Origin validation, dictionary scope, role checks and rate-limit order. Mocked OAuth tests exercised PKCE, state and nonce handling, token validation, session rotation and expiry, logout, and separate cookies. HEAD handling prevents OAuth side effects.
- The schema, migration files, seed, bindings, OAuth settings and Cloudflare deployment path match the baseline. Tests verified fixed-head sync, stale versions, revoked approvals, rollback, and exactly-once publication under concurrent reviews or edits. The production migration ledger still contains only `0001_initial.sql`. Automated mutation tests ran in disposable local fixtures. Remote smoke tests used public reads.

## Tests and dependency changes

| Evidence | Stage 1 | Stage 2 |
|---|---|---|
| Node tests before release and in Cloudflare Builds | 42 passed in each run | 45 passed in each run |
| Local Chromium and WebKit cases | 22 passed | 22 passed |
| Independent HTTP comparison | 1,952 requests matched statuses, headers and non-HEAD bodies | 39 requests matched statuses, headers and bodies byte for byte |
| Data checks | Unchanged batches and triggers, fixed-head pages and dictionary isolation | 148 ordered D1 operations and final fixture state matched Stage 1 |
| Type checking and deploy packaging | Strict TypeScript and Wrangler dry run passed | Strict TypeScript, positive and negative RPC contract checks, and Wrangler dry run passed |

Stage 1 introduced Hono 5.0.5, upgraded JOSE from 5.2.3 to 6.3.1 and Wrangler from 4.45.0 to 4.177.0. Vite's JSX transform and Preact Fast Refresh replaced the preset and its unused prerender dependencies. The initial application audit reported eight high and four moderate advisories. Both full and runtime-only audits reported zero after remediation and again at closeout. Stage 2 kept the same lockfile.

Preview and production checks verified the deployed assets, headers, public API, and online and offline search. Stage 1 frontend assets were byte-identical to the initial baseline. Stage 2 preserved the appearance in six byte-identical screenshots. The direct Stage 1 PWA upgrade preserved the open form workflow, saved draft, theme, IndexedDB revision and unrelated cache in Chromium and WebKit. [Stage 1 validation](backend/VALIDATION.md) · [Stage 2 validation](rpc/VALIDATION.md)

## Performance

| Comparison | Before | After |
|---|---:|---:|
| Stage 1 Worker bundle, raw / gzip | 70,406 / 16,824 B | 118,006 / 30,047 B |
| Stage 1 sync query count and local p95 | 3 D1 statements, 5.44 ms | 2 D1 statements, 3.80 ms |
| Stage 2 Worker bundle, raw / gzip | 118,006 / 30,047 B | 120,563 / 30,582 B |
| Stage 2 initial JS, raw / gzip | 52,036 / 17,867 B | 57,560 / 19,933 B |
| Stage 2 browser cold / warm / offline median | 1,139 / 420 / 431 ms | 1,152 / 426 / 419 ms |
| Stage 2 API requests, cold / warm / offline | 2 / 2 / 0 | 2 / 2 / 0 |

The browser comparison alternated seven Pixel 5 emulation runs per build under 4× CPU slowdown. Backend timings are local Wrangler/D1 measurements. Detailed per-endpoint comparisons are in the validation records.

## Release decisions and known limits

- The first Stage 1 preview upload reused the asset manifest and dropped the header rules. The corrected deployment resubmitted the same assets and supplied the existing `_headers` explicitly. The live checks verified CSP and service worker caching before Approval 1. Stage 2 used the corrected upload process.
- Both production browser engines report that the existing CSP blocks Cloudflare's injected Web Analytics beacon. The public application and offline checks pass. Real Google and physical-device QA rely on the maintainer's manual sign-off.
- The closeout records live on the RPC feature branch. The local development baseline is the approved production commit on `main`, so publishing the report does not create an additional production deployment.

## Development and testing

Use Node.js 22.19 or later and Python 3. Run `npm ci` followed by `npm test` for strict type checking, builds, and local API and D1 fixture tests. Install Chromium and WebKit with `npx playwright install chromium webkit`, then run `npm run test:e2e`. Use `npm run qa` to exercise account and role workflows with the loopback-only QA Worker. Route, validator and RPC facade conventions are in the [README](../../README.md).
