# Frontend migration plan

Baseline is `main` at `5b5b58f07f59efa3095087f0af3b8af1febaf271`. Work and preview deployment use `feature/frontend-preact-migration`.

## Baseline and scope

The static HTML shell uses global vanilla JavaScript for the dictionary, account and contribution workflows. The Worker provides a same-origin API. D1 holds permissions, proposals, entries and revision history. The 26,010-entry initial dictionary is a separate JSON resource. IndexedDB holds an atomic local copy. LocalStorage holds theme preferences and drafts. The service worker installs a versioned shell under the root scope.

- Anonymous local search in Kogui and Spanish supports accent folding, rank ordering, highlighting, multiple and absent translations, a 100-row limit and manual or automatic synchronization.
- The header includes theme, account menu, Google login, logout, membership initialization and pending proposal count.
- Visitors can save drafts. Readers can send or edit their own proposals. Editors can publish directly and review other authors' proposals. Administrators can also close proposals and manage membership. Panels include pagination and review history.
- The local QA Worker supplies test sessions. Installed PWAs use the root manifest identity and search offline after initialization.

The frontend migration includes rendering, typed logic and contracts, build integration, existing browser data compatibility, tests and isolated preview deployment. The backend, API contracts, dictionary seed, D1 schema, role rules, credentials, bindings and guides are outside implementation scope. Production release requires explicit approval of a specific preview version.

## Design and ownership

- The root Preact app composes account, dictionary and contribution features. Existing CSS, labels, controls and native dialogs carry the visual design forward.
- UI investigation and implementation delegate owns contribution, proposal, review and administration dialogs and draft handling.
- Offline delegate owns dictionary domain logic, search preparation, persistence, synchronization and associated tests.
- API delegate owns typed HTTP and account state, API tests and local role-based browser tests.
- Primary agent owns the build, theme and header, dictionary presentation, service worker, parity measurements, integration, independent review remediation and deployment.
- Use Vite with the official Preact preset, strict frontend TypeScript, and a mobile baseline of Safari 15 and Chrome 90. Preserve the classic external theme bootstrap to apply the stored theme before styles. Use browser storage and fetch directly.
- Generate a service worker cache list from the build. Use the standard waiting lifecycle so open forms can finish. Cache only explicit public shell paths. Retain `/styles.css` for the unchanged local QA Worker.

## Sequence and acceptance

1. Record baseline behavior, tests, browser evidence and bundle measurements before measuring the migration.
2. Set up strict checks and the generated static build. Integrate typed API, storage and Preact features.
3. Validate contracts, data compatibility, PWA lifecycle, all roles, visual parity and performance. Run the full automated suite and independent reviews. Resolve findings before deployment.
4. Verify the feature branch, isolated preview bindings and production build trigger. Deploy its validated commit to `kogui-dictionary-preview` and smoke-test public routes and offline behavior.
5. Record `AWAITING_MANUAL_QA_APPROVAL` and hand off the preview URL and exact deployed commit.

Preserve IndexedDB key paths and revision compare-and-swap behavior to protect competing tabs. Validate fixed-head response pages before persisting them. Preserve draft keys and values across authentication and upgrades. Cancel stale account/panel requests and guard mutations against duplicate submission. Test new service worker install failure and old-client compatibility on a single disposable origin. Verify no remote QA mutation and compare the active production deployment before and after the preview release.
