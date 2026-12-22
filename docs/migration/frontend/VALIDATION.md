# Frontend migration validation

## Baseline

- `npm ci --offline --cache .cache/npm` restored the locked dependency tree after populating the workspace cache. `npm test` rebuilt the frontend and backend and passed 14 tests. The tested commit is `5b5b58f07f59efa3095087f0af3b8af1febaf271`.
- The original application JavaScript totals 34,749 B raw and 10,641 B gzip. CSS is 9,120 B raw and 2,487 B gzip. HTML is 6,430 B raw and 2,019 B gzip. Total HTML, CSS and application JavaScript is 50,299 B raw and 15,147 B gzip. Figures sum individual asset sizes using Node 26.13.1 zlib gzip.
- Separate seed is 2,147,705 B raw and 236,848 B gzip. It holds 26,010 entries.
- The original scan and sort on Node 26.13.1, using the actual seed and median of ten samples after five warmups, took approximately 7.14 ms for `a`, 4.75 ms for `madre`, 5.11 ms for `árbol` and 4.51 ms for `zzyxyz`. These samples exclude debounce, DOM and network.
- The production deployment ID before any migration deployment was `c97695e6-27be-40eb-8954-f95fb5769f27`. The previous preview used its separate D1 binding and the normal backend Worker.

## Migrated validation

- Final validation used `npm ci --offline --cache .cache/npm`, `npm test`, and `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npx --no-install playwright test`. The clean install and all 30 Node tests passed, including strict frontend and service worker types, Vite production output, unchanged backend compilation, seed integrity, API contracts, existing theme and draft compatibility, and permission and proposal rules. `wrangler deploy --dry-run` packaged the unchanged backend with the generated static directory without deploying it.
- `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright-browsers npm run test:e2e` passed 20 browser cases across Chromium desktop and WebKit iPhone 13 emulation. Coverage included all four contribution operations, a stale entry and reference refresh, draft restoration, versioned proposals and reversible decisions, dual editor approval, administrator approval and closure, permission grant and revoke, pending-count badge and pagination, and server-side authorization. The runner used a per-run temporary local D1 database.
- PWA tests rebuilt the actual original commit and updated the same browser origin to the Vite build. Fresh install, offline restart, reconnect and sync, waiting behind an open form, failed install and recovery, theme and draft survival, unrelated cache preservation and API/QA cache exclusion were exercised in both engines. Storage tests independently verified existing version 1 records, atomic rollback, two-tab revision conflicts and in-memory fallback when IndexedDB is unavailable.
- Independent visual review found zero differing pixels in 11 screenshot pairs in Chromium 161 at 320px and 1280px with equivalent local fixtures. Images cover loading, idle, results, empty search, guest menu, contribution dialog, and dark-mode results, admin menu, members, proposals and review. The full shipped dictionary produced equivalent count and ordering for four representative queries. Combining marks stay inside the highlighted letter. Search emitted zero additional API requests.
- Independent security review found no migration-introduced critical or high-severity issues in the inspected application. Content is rendered as Preact text. Client code and storage contain no authentication secrets or tokens. The build retains the exact security headers, manifest, icons and seed. Production and preview use the regular backend; the isolated test service runs `backend/qa-worker.ts` on loopback only. The existing backend code, D1 migrations, Wrangler files, seed, source CSS and QA script were verified unchanged.
- `npm audit --json` reported six pre-existing high-severity findings in the Wrangler development dependency tree, and five new moderate entries through the Preact preset’s development-only prerender dependency chain (`vite-prerender-plugin`, `node-html-parser`, `css-select` and `css-what`). Prerendering is unused. The audit reported zero critical findings or new high-severity entries. Unrelated toolchain upgrades are outside the migration scope.

## Performance

Seven alternating runs per build used Playwright 1.66.1, Chromium 161.0.8219.4, Pixel 5 emulation, 4× renderer CPU throttling, local static routes with the existing CSP, and the complete shipped dictionary. Startup is navigation to the dictionary ready status. Search timings include debounce, DOM commit and a layout read. Memory is retained JavaScript heap after forced collection. Network counts are server requests, including service worker installation.

| Metric | Original | Migrated |
|---|---:|---:|
| Initial JS gzip | 10,641 B | 18,147 B |
| HTML + JS + CSS gzip | 15,134 B | 20,932 B |
| CSS gzip | 2,487 B | 2,301 B |
| Seed gzip | 236,848 B | 236,848 B |
| Cold / warm / offline ready | 1,157 / 436 / 423 ms | 1,152 / 450 / 444 ms |
| Cold / warm / offline renderer tasks | 803 / 122 / 110 ms | 799 / 126 / 118 ms |
| Cold / warm / offline server requests | 23 / 3 / 0 | 17 / 3 / 0 |
| Cold / warm / offline API requests | 2 / 2 / 0 | 2 / 2 / 0 |
| First broad search / narrow / repeated broad | 138 / 104 / 119 ms | 140 / 91 / 112 ms |
| Cold heap before / after searching | 4.16 / 4.25 MiB | 4.23 / 6.31 MiB |

The normalized search index allocates on the first nonempty query. It uses about 2 MiB of additional retained heap after searching and remains available for the current snapshot. The separate seed transfers once on fresh startup and zero times on warm or offline startup.

## Preview verification

- The feature branch was pushed at `6d4c8dc0190539afd19661a71c27f5f34356a316`. The Cloudflare plugin uploaded the five changed static assets and reused the seven existing assets. Preview Worker version `662ad6ae-59a5-42ec-a687-7b420c8072a4` carries the full commit tag. Deployment `3f5a5cb5-c6e8-42dc-93f4-3da532fc92dd` serves that version at 100% of traffic as of 2026-12-22 20:11 UTC.
- The preview backend script fingerprint, bindings, compatibility date and asset routing matched the previous preview version before activation. The production deployment remained `c97695e6-27be-40eb-8954-f95fb5769f27`, and `main` remained at the baseline. The deployment made no D1, identity, permissions, OAuth or other infrastructure changes.
- Verified the live [preview application](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev) against the exact generated HTML and referenced assets. The manifest, icons, JavaScript, CSS, `/dictionary.json` and `/sw.js` matched the local build. The build marker was `a7b62004ecb2ab05`. CSP and the service worker no-cache header were present. Anonymous `/me` and dictionary change reads succeeded. `/qa` returned 404.
- Fresh Chromium and WebKit iPhone-emulated contexts verified anonymous dictionary initialization, accent-insensitive local search, service worker registration, offline reload and offline search. The smoke tests issued no remote mutation requests. Real OAuth and authenticated writes remain manual QA checks.
- The usual local `npm run qa` launcher served the unchanged role chooser and `/styles.css` with the final frontend on `http://localhost:8787`.

## Manual QA

Physical Android/iPhone installation, standalone appearance, keyboard behavior and real Google OAuth require manual testing on the deployed preview. The automated browser emulation covers the same UI surfaces and upgrade mechanism on desktop engines.

- Install fresh from the preview in Android Chrome and iPhone Safari. Launch from the home screen. Where an old installation exists, verify upgrade, theme preference and saved drafts.
- On a narrow phone screen, check loading, accent-insensitive search, translation and empty result states, clearing, dialog keyboard behavior and light/dark mode.
- Go offline, relaunch the installed app and search. Reconnect and verify the revision status updates. Save and restore a draft while offline.
- Verify Google sign-in, account menu and sign-out. Use the preview test accounts to verify contribution forms, own proposals, draft restoration, review decisions and notifications, and authorized administrator controls.

## Production release

- The repository owner confirmed manual QA and approved exact preview commit `6d4c8dc0190539afd19661a71c27f5f34356a316` on 2026-12-22. A pinned release branch was used for [PR #5](https://github.com/jalejomg/kaugian/pull/5). The resulting `main` commit `a85ebcac3295151db3a5ed1c8fa0d75ad062a34c` contains the approved commit and its exact tree.
- The clean locked install, `npm test` (30 tests) and the Chromium and WebKit suite (20 cases) passed again before merging. The production D1 migration ledger matched the release's complete migration directory.
- Automatic Cloudflare Builds run `88df5fb4-697a-4593-9605-c271a53ed58e` for `main` passed all 30 CI tests and reported no migrations to apply. Deployment `81c9f83f-f465-4075-b7b7-ea1a26e1ef31` activated Worker version `3f4e7524-3b67-4de5-a79d-5c4f1f8825c1` at 100% traffic. The production backend fingerprint, runtime settings and bindings matched the previous version.
- HTTP checks at [kaugian.com](https://kaugian.com/) matched the exact approved HTML, JavaScript, CSS, icons, manifest, seed and service worker bytes. CSP and the service worker no-cache header were present. Public API reads succeeded and the local QA route returned 404.
- Fresh Chromium desktop and WebKit iPhone-emulated profiles initialized the dictionary, searched for an accented term, registered the service worker and searched after offline reload. An isolated Chromium profile upgraded from the live previous release on the same origin. The update waited behind an open form and preserved the local draft, theme and offline search. Smoke tests issued no production mutation requests.
- The browsers reported that the existing CSP blocked Cloudflare's injected Web Analytics beacon. Application checks passed with no other online browser errors. The release retained the existing CSP and Cloudflare configuration.
