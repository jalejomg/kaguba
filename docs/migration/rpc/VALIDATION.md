# Hono RPC migration validation

## Approved Stage 1 baseline

- Baseline `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f` was copied from Git into a disposable source snapshot. `npm test` passed its 42 Node tests. The frontend and service worker type check took 0.94 s elapsed. The live npm audit reported zero advisories.
- The initial browser JavaScript was 52,036 B raw and 17,867 B gzip. The application shell without the separate dictionary seed was 84,326 B raw and 42,415 B gzip across individual compressed files. The Worker bundle was 118,006 B raw and 30,047 B gzip.
- A local isolated Wrangler benchmark used the same representative dictionary, sync, account and proposal requests as Stage 1. Baseline p50/p95 in milliseconds were 3.00/3.87 for metadata, 3.30/4.30 for synchronization, 2.70/3.72 for anonymous account, 3.92/5.35 for editor account, 4.60/6.20 for open proposals, and 6.02/7.68 for review.
- Seven cold Chromium Pixel 5 profiles at 4× CPU slowdown gave medians of 1,176 ms cold, 419 ms warm, and 433 ms offline. Cold/warm/offline runs used 17/3/0 server requests and 2/2/0 API requests. Offline search, the separate dictionary seed and cached app shell worked.

## Contract and independent reviews

- `tests/types/rpc.test.ts` runs with strict frontend type checking. It asserts inferred success and error bodies, literal response statuses, and query and path parameters. It rejects missing identifiers, invalid revisions, unsupported operations and methods, absent proposal versions, invalid decisions and administrator assignment. Login's rate-limit response is typed as text. Contribution limits are typed as JSON.
- The runtime suite compares all 17 facade call cases by URL, verb, exact serialized request body, headers, cookies policy, no-store and number of Fetch calls. It checks caller cancellation, both exact deadlines, invalid response shapes, and existing Spanish errors.
- An independent local differential compared the Stage 1 and final RPC Workers with separate copies of the same SQLite fixture. All 39 HTTP statuses, headers and response bodies matched byte for byte, including the text login and JSON contribution rate limits. All 148 D1 operations matched in order and batch boundaries. Final roles, audits, sessions, rate buckets, flows, proposals, reviews, entries and revision state matched.
- The server kept its existing body reader and exact Origin and raw path guards. The validator uses the prepared result after input checks. Proposals consume the rate limit before parsing. Reviews consume it after validation. Member role writes parse before the admin and role checks. Database migrations, QA authentication, the seed and Wrangler configuration were verified against the baseline.

## Browser performance and update

Seven alternating Chromium 161 profiles per build used Pixel 5 emulation, 4× CPU slowdown, identical loopback fixtures and the full dictionary seed. Startup measures time to the dictionary-ready state. Resource Timing figures are local observations.

| Metric | Stage 1 | Stage 2 |
|---|---:|---:|
| Cold / warm / offline startup (ms) | 1,139 / 420 / 431 | 1,152 / 426 / 419 |
| Cold / warm / offline server requests | 17 / 3 / 0 | 17 / 3 / 0 |
| Cold / warm / offline API requests | 2 / 2 / 0 | 2 / 2 / 0 |
| Cold / warm / offline seed requests | 1 / 0 / 0 | 1 / 0 / 0 |
| Cold `/me` / `/changes` (ms) | 0.6 / 0.9 | 0.5 / 0.8 |
| Warm `/me` / `/changes` (ms) | 0.7 / 0.9 | 0.7 / 0.9 |
| Initial JavaScript raw / gzip (B) | 52,036 / 17,867 | 57,560 / 19,933 |
| Shell excluding seed raw / gzip (B) | 84,326 / 42,415 | 89,850 / 44,484 |

- Vite/Rollup module inspection attributed 8,768 pre-minification rendered characters to three Hono client and utility modules. The emitted bundle excluded executable application backend, JOSE, SQL, Worker environment and QA modules. The browser's net initial JavaScript increase was 5,524 B raw and 2,066 B gzip.
- Six desktop and mobile-equivalent screenshots of idle, accented results and dark results matched byte for byte.
- The direct Stage 1 service worker upgrade passed in Chromium Pixel 5 and WebKit iPhone 13 on the same disposable origin. The new worker waited behind an open form and activated after the old tab closed. The draft, theme, revision-1 IndexedDB data and unrelated cache survived. Offline reload and search passed. The build marker moved from `a7b62004ecb2ab05` to `3250f426ece1881f`.
- Reproduction artifacts for the paired timing, Rollup inspection, screenshots and upgrade are in ignored workspace directory `.cache/rpc-perf/`.

## Final local validation

- A clean locked install and final `npm test` passed all 45 tests, including the pre-existing tests, the new request parity and runtime validation cases, and strict backend, frontend, service worker and RPC contract checking.
- `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npm run test:e2e` passed 22 cases in 52.4 s. The suite covers disposable Wrangler D1, simultaneous reviews and edits, OAuth-compatible session handling through QA accounts, role workflows and PWA lifecycle in Chromium and WebKit.
- Both live `npm audit --json` and `npm audit --omit=dev --json` reported zero advisories. The lockfile and Hono 5.0.5 dependency remained the same as Stage 1.
- Wrangler's production-compatible dry run packaged 120,563 B raw and 30,582 B gzip, up from 118,006 B and 30,047 B. The Worker SHA-256 is `6ac3e839e32cf62c89b4630fa2f3962e87ce54602e9492016ba61d192d0d7219`. Local QA is a separate entry point.
- The comparable local D1 benchmark used 80 measured calls per endpoint after 20 warmups with a disposable database. Response lengths and statement counts matched. Timings include loopback HTTP and local D1. They do not measure Cloudflare edge CPU.

| Endpoint | Stage 1 p50 / p95 (ms) | Stage 2 p50 / p95 (ms) |
|---|---:|---:|
| Metadata | 3.00 / 3.87 | 3.51 / 4.93 |
| Synchronization | 3.30 / 4.30 | 3.69 / 4.94 |
| Anonymous account | 2.70 / 3.72 | 3.33 / 5.08 |
| Editor account | 3.92 / 5.35 | 4.51 / 5.66 |
| Open proposals | 4.60 / 6.20 | 4.88 / 6.36 |
| Review | 6.02 / 7.68 | 6.22 / 7.83 |

Local disposable startup was 3.13 s for the baseline and 1.35 s for the candidate. Single-run startup includes tooling and socket readiness. Frontend and service worker type checking took approximately 1.3 s with the new contract checks.

## Preview deployment

- The existing preview Worker received the verified Worker bundle and complete 12-file asset manifest through the Cloudflare connector. The RPC JavaScript, HTML and service worker were uploaded. Cloudflare reused nine assets. The new version retained the preview binding values, compatibility, routing and explicit static header rules.
- At the verified [preview URL](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev), deployment `5fa7b4ae-437b-4bb2-b37d-b3910ec23b03` serves version `dd2b3a89-eee0-4188-a9fc-747cc599b69e` at 100%. Cloudflare metadata names source commit `641eb1d0d6f0ddc2ba96cfb237b38010bee6b3bf` on `feature/hono-rpc-integration`.
- Live HTML and assets matched build marker `3250f426ece1881f` and the local bytes. CSP and service worker caching headers, manifest, icons, public API, fixed-head synchronization, protected-route rejection and QA isolation passed. Chromium and WebKit observed successful requests on the existing account and synchronization endpoints from the new frontend, registered the service worker and searched online and after offline reload. No application errors, OAuth calls or data mutations occurred during the smoke checks.
- Production deployment `21abd1e0-ef38-49eb-833a-04f0daf072c2` and GitHub `main` were verified after the preview rollout. The maintainer then confirmed that manual QA passed and explicitly approved the deployed preview commit for production.

## Production preflight

- Verified the live preview version and source commit against the approval, and confirmed that remote `main` remained at the approved Stage 1 baseline. The proposed application tree matched preview. Only files under `docs/migration/` differed.
- The existing preview and production D1 bindings matched their Stage 1 configuration. A read-only production D1 query returned `0001_initial.sql`, the sole checked-in migration. The unchanged Cloudflare Builds trigger deploys `main` after `npm test`.

## Production release

- Before merging, reran the locked install, `npm test` (45 tests) and the full Chromium/WebKit Playwright suite (22 cases). Wrangler's production dry run produced the same Worker bytes and generated static assets as the approved preview. GitHub reported [PR #7](https://github.com/jalejomg/kaugian/pull/7) mergeable with no required checks outstanding.
- The GitHub merge commit on `main` is `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc`. Git verified that its application tree matches approved preview commit `641eb1d0d6f0ddc2ba96cfb237b38010bee6b3bf`.
- Automatic Cloudflare Builds run `538b5da8-7213-4f66-8a58-998af0a2a16f` for that exact `main` commit passed 45 CI tests and reported no migrations to apply. Deployment `419360f2-55a4-49c1-89f9-c8c183d31b4f` activated version `4b7d25d9-6e19-44d9-bda8-075b3f4f06c4` at 100% on 2026-12-23 at 04:06:08 UTC. The build output names the same active version.
- Cloudflare readback verified the existing custom domain, binding values, runtime and static asset settings. The approved preview remained isolated and active on its own Worker. The production migration ledger still contains only `0001_initial.sql`.
- The read-only [production](https://kaugian.com) smoke verified build marker `3250f426ece1881f` and the exact locally generated HTML, JavaScript, CSS, manifest, icons, seed and service worker. Header checks, dictionary metadata and entries, anonymous account, fixed-head synchronization, protected-route rejection and QA isolation passed.
- Fresh Chromium and WebKit iPhone-emulated profiles observed the existing `/me` and `/changes?since=0` requests from the RPC frontend, searched online, registered the service worker and searched after offline reload. The existing CSP warning for the Cloudflare Web Analytics beacon was recorded. No application page errors, other online console errors, OAuth calls or production mutation requests were observed.
- The maintainer confirmed production QA passed and approved commit `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc` in the migration conversation. Closeout verified both successful production builds, all four deployment IDs and Worker versions, the active Stage 2 production deployment at 100%, and the sole applied D1 migration. The public HTTPS and browser smoke checks passed again with build marker `3250f426ece1881f`. Both live npm audits again reported zero advisories.
