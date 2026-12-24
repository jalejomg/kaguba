# Kaugian v3 release status

The user explicitly granted Manual Approval 1 for source `436242d79a24c5dc5736cbdfef5e967f8c2d08d1` and Worker version `98c1dedb-8bb4-43cb-9ee8-731223d57746`, Manual Approval 2 for source `99f5681a593b15137c54ea22b66a54ac9388caa7` and Worker version `115d9b46-27ed-45af-8870-85c7c13db551`, Manual Approval 3 for source `972fa0c98a30217fe1bac8939a44461d4d1394ec` and Worker version `bfd2d9ec-d5d2-4aa7-aeb2-f41ed59b707e`, and Manual Approval 4 for source `b2347ecc9e11d8a50634940a8c10c0a67c789c20` and Worker version `be79e116-d82d-4b8c-b4f9-720a6711b95b`. [Preview](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev).

| Milestone | Required decision | State |
|---|---|---|
| 1. Data foundation | Manual Approval 1 on preview | Explicitly approved by the user |
| 2. Platform | Manual Approval 2 on preview | Explicitly approved by the user |
| 3. PWA and synchronization | Manual Approval 3 on preview | Explicitly approved by the user |
| 4. Vocabulary import | Manual Approval 4 on preview | Explicitly approved by the user |
| 5. Integrated candidate | Explicit approval to merge and deploy production | Explicitly approved by the user |
| 6. Production rollout | Final manual acceptance with the installed PWA and physical devices | Complete. The user approved production on 2026-12-24 UTC. |

## Verified baseline

On 2026-12-23, Cloudflare showed the `kogui-dictionary` Worker serving `kaugian.com` with D1 `472ddb72-8d31-402f-9358-35025f32d6aa`. Its Builds trigger watches only `main` and runs `npm test` and `npm run deploy:production` from the repository root. Worker version `4b7d25d9-6e19-44d9-bda8-075b3f4f06c4` was at 100%. The [preview Worker](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev) binds D1 `3f942d27-f8b0-43f4-922d-a3f671979b99` and served version `dd2b3a89-eee0-4188-a9fc-747cc599b69e` at 100%. Local QA uses its own loopback entry point and database.

The existing Google web OAuth client lists the exact callbacks for the preview origin and `https://kaugian.com/api/auth/callback`. Both Workers have their correct origins and an existing Google client secret binding. The same Google client also has an older production `workers.dev` callback. OAuth configuration and secrets were left as found.

| Environment | Entries | Translations | Revision | Changes | Proposals / versions / reviews | Members / editors |
|---|---:|---:|---:|---:|---:|---:|
| Production aggregate, read-only | 26,015 | 1,911 | 7 | 7 | 2 / 3 / 2 | 6 / 2 |
| Preview aggregate before migration | 26,010 | 1,904 | 0 | 0 | 0 / 0 / 0 | 1 / 0 |
| Repository seed | 26,010 | 1,904 | 0 | 0 | — | — |

Both databases have an existing administrator. The repository seed contains 25,982 distinct exact spellings. Preview verification uses its existing test data. Production data was queried only for aggregate counts.

## Milestone 1 migration

`0002_shared_vocabulary.sql` records the two existing language identities, fixes the original dictionary’s public slug and direction, and adds database constraints for stable slugs and unordered language pairs. The legacy `kogui` identity keeps its stable ID with an unspecified external code. The original dictionary, membership, authentication, contribution and publication rows retain their existing fields. The migration aborts if it encounters a dictionary baseline other than the verified legacy pair.

`words` stores exact orthographic forms with binary comparison. The entry still holds a compatibility copy of its spelling. Existing entry and change IDs, including homonyms, remain independent. Original publication triggers stay in place. Database triggers link old-Worker inserts and spelling changes in the same transaction. The new entry lookup reads the shared form with a fallback while the backfill is in progress. Published historical records retain their own spelling snapshots.

Run the schema migration first. Execute [the backfill statement](../../../backend/maintenance/backfill-words.sql) as one D1 query per batch. Each batch advances a database checkpoint and links up to 400 entries in the same transaction. A retry continues at the committed checkpoint. A result with `complete=1` ends the run. An empty result means a prior invocation completed it. Verify counts, link integrity, and revisions after completion. Compare legacy field digests in preview before and after, and use independent test data to check concurrent publication.

### Quota and recovery

Cloudflare's account dashboard showed 1,242 of 100,000 daily Worker requests, 1.22k of 5 million daily D1 reads, 41 of 100,000 daily D1 writes, and two D1 databases totaling 9.71 MB before the preview run. D1 quota is shared across both databases. Workers Free allows 10 ms CPU per request, and static-asset requests served directly are free. D1 Free allows 500 MB per database and has a seven-day Time Travel retention window. The schema adds no services or infrastructure bindings. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

For each remote run, check the UTC-day counters and recent baseline traffic before proceeding. Budget for up to three charged writes per entry with a new form, plus the per-batch checkpoint and schema/index metadata. Use the response's `rows_written` and `rows_read` to track the run alongside account usage. Preserve at least 20,000 writes of daily headroom, pause on temporary errors or reduced headroom, and resume on a later UTC day when necessary. Confirm usage again before any separate production run. [D1 metrics](https://developers.cloudflare.com/d1/observability/metrics-analytics/).

Before production migration, verify a recovery point and the known-good Worker deployment under the release approval. If application compatibility fails, roll back the Worker code and keep the additive schema, preserving new changes. The backfill can stop at its last committed batch. Any database restore requires a separate incident decision and review of changes made since the recovery point.

## Milestone 1 preview verification

- On 2026-12-23, applied migration `0002_shared_vocabulary.sql` and its Wrangler-compatible bookkeeping row atomically to preview D1. The schema used 45 measured row writes. Cloudflare returned a preview Time Travel bookmark before the migration. The previous Worker still returned the original entry, session and change payloads after the schema migration, before backfill.
- The completed backfill used 66 batches, 364,402 D1 row reads and 78,040 D1 row writes. Retrying the completed statement wrote zero rows. Post-migration checks found 26,010 valid entry links to 25,982 word forms, zero duplicate forms, zero foreign-key violations and revision 0. Before and after, fingerprints matched for every original dictionary and entry field and for the translations, users, memberships, permissions, proposals, versions, reviews, changes and authentication tables.
- Preview deployment `4b0818f9-3954-4de3-9a25-179655db5c04` serves Worker version `98c1dedb-8bb4-43cb-9ee8-731223d57746` at 100%. Cloudflare verified the same script content as annotated upload `8c3b3818-0a07-4716-9a4e-9c09e2525365`. The shell, seed and manifest bytes match the build. Static files are served directly, with only `/api/*` configured to run Worker code first. HTTPS checks verified security and service-worker headers, unchanged API responses, authorization, and preview QA route isolation. [Cloudflare direct uploads](https://developers.cloudflare.com/workers/static-assets/direct-upload/).
- `npm test` passed the build, strict typechecks and all 46 Node tests. SQLite checks covered all seed entries, historical record comparisons, shared spelling isolation, rollback/retry, and concurrent legacy edits and backfill. `npm run test:e2e` passed all 22 tests on Chromium and iPhone-emulated WebKit with disposable D1, including concurrent approvals and publication. The lockfile audit reported zero vulnerabilities. The newer direct releases reported by npm were major versions of Preact, Vite, TypeScript and the Preact refresh integration. The project retained its existing compatible versions.
- Live preview searches worked online and offline in Chromium and iPhone-emulated WebKit. The persistent local profile at `.cache/v3-legacy-preview-profile` holds the pre-migration preview shell `3250f426ece1881f`, 26,010 IndexedDB entries at revision 0 and a guest draft. The same profile retained offline search and the draft after deployment. Actual Google sign-in and physical device testing remain manual. Preview had one administrator and zero editors at baseline, so the two-editor workflow and the distinction between editor and administrator were verified in local QA.
- Production access was read-only. The production deployment remained `419360f2-55a4-49c1-89f9-c8c183d31b4f`. Preview code rollback can reactivate `dd2b3a89-eee0-4188-a9fc-747cc599b69e` while keeping the additive schema and all committed links.

### Manual Approval 1

1. Open preview without signing in and search for both Kogui spellings and a Spanish translation such as “madre”. Check the initial data status and refresh.
2. Sign in with Google on preview. Create a test proposal, find it in your proposals, edit it, and check that the revised version appears.
3. Exercise review and roles on preview with eligible accounts or in local `npm run qa` if editor accounts are unavailable. Confirm that a denial leaves the proposal open, two distinct approvals apply the same version, and an administrator can manage editor roles. Check that publication advances the revision once.
4. Save a local draft. Go offline, reload, and confirm that search and the draft survive. Reconnect and verify the dictionary status.

Record the user's explicit decision against the deployed source and Worker version before starting Milestone 2.

## Milestone 2 platform

Migration `0003_platform.sql` adds the registry metadata, request queue, global administrator and audit records. It extends the scoped review and publication guards and keeps the original OAuth flow table readable. New sign-in flows keep their return path separately and join a dictionary only when the sign-in selected that dictionary. Existing sessions still use the same cookies. Approval resolves provisional languages explicitly and commits languages, dictionary, membership, request decision and audit together.

The preview bootstrap uses the existing application user ID and Google subject. An operator verifies a single matching account with an email previously verified by Google before running `node scripts/bootstrap-platform-admin.cjs ID_PERSISTENTE SUBJECT_GOOGLE`. Apply the generated SQL only to the intended D1 binding, then verify the singleton role and `bootstrap` audit row. The email is a lookup aid and authorization always uses the stored user ID. The production bootstrap remains subject to the production release gate.

### Milestone 2 preview verification

- Cloudflare preview deployment `65be5e79-10e6-42dd-bedb-6b0816e70cc9` serves version `115d9b46-27ed-45af-8870-85c7c13db551` at 100%. Preview D1 migration `0003_platform.sql` used 549 measured row reads and 44 row writes after a Time Travel recovery point was verified. The account showed 78.14k of 100k daily writes before the migration. The user specifically authorized the preview-only administrator grant after automatic review requested explicit scope. D1 recorded one platform administrator, one bootstrap audit row and five charged bootstrap writes. The original dictionary's administrator and membership were preserved.
- Verified live Google sign-in, the authenticated administration dashboard, a new-language request and approval, its appearance in the applicant's own requests, and the new dictionary's empty revision-zero snapshot. A reversed request was rejected with the existing dictionary link. Live suspension blocked access to the QA dictionary, restoration reopened it, and both actions appeared in the audit history. The [QA dictionary](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev/qa-v3-demo-kogui) remains active on preview with zero entries. It uses an explicitly fictional test language and has no external code.
- Public HTTPS and browser checks verified the landing page, catalog, deep links, static assets and security headers, Google callback configuration, anonymous restrictions and Kogui/Spanish search. Playwright tested desktop Chromium and iPhone-emulated WebKit. D1 still holds 26,010 original Kogui/Spanish entries and 1,904 translations at revision 0, with no foreign-key violations. Production verification was read-only and showed the same deployment as Milestone 1.
- `npm test` passed all 50 tests and strict build checks. `npm run test:e2e` passed all 24 browser cases. The audit reported zero dependency vulnerabilities. Transfer to a second verified account, preservation of editor permissions, concurrent approval, rejection reasons and request privacy were exercised with isolated local accounts. Live preview had one verified account, so cross-account transfer and privacy verification on preview remain manual. Independent downloads, the offline selector and standalone launch routing belong to Milestone 3.
- Preview code rollback can reactivate Worker version `98c1dedb-8bb4-43cb-9ee8-731223d57746`, retaining the additive D1 schema and records. Review preview lifecycle state before rolling back because the Milestone 1 Worker predates lifecycle-aware routing.

### Manual Approval 2

1. Open the landing page and catalog. Search for Kogui, open the original dictionary, and reload its direct URL.
2. Sign in and open **Mis solicitudes**. Confirm the approved QA request links to an empty dictionary. Submit the reverse Kogui/QA pair to confirm it links to the existing dictionary.
3. In **Administración**, confirm the approval, suspension and restoration are in **Historial**. If another verified preview account is available, transfer only the QA dictionary and confirm the former administrator becomes a reader. The local QA roles support an independent check of editor retention.
4. With a separate reader account, confirm that the platform dashboard and another applicant's request details are unavailable.

Record the user's explicit decision against the deployed source and Worker version before starting Milestone 3.

## Milestone 3 preview verification

- Cloudflare preview deployment `3f209858-e95b-4169-8080-b285a701eeb6` serves Worker version `bfd2d9ec-d5d2-4aa7-aeb2-f41ed59b707e` at 100%. The release uses the existing preview D1 binding and migrations through `0003_platform.sql`. The legacy dictionary remains at revision 0 with 26,010 entries and 1,904 translations. The QA dictionary remains empty at revision 0. Production verification was read-only and showed the same deployment as Milestone 2.
- `npm test` passed all 52 tests and the strict build. `npm run test:e2e` passed all 30 browser cases. Chromium and iPhone-emulated WebKit exercised selective downloading, pending copies, offline switching and deep links, reconnect catch-up, an obsolete response during a rapid switch, draft preservation on removal, concurrent tabs, interrupted transactions and denied storage. The lockfile audit reported zero vulnerabilities.
- Live preview HTTPS checks verified the exact shell and seed bytes, unchanged manifest identity and start path, and QA and missing-asset isolation. Chromium and iPhone-emulated WebKit verified that the cold catalog requested no seed, the empty QA dictionary downloaded independently, Kogui could be downloaded separately, and both dictionaries could be switched and reopened offline. A dictionary without a local copy required connectivity.
- The preserved pre-v3 preview profile booted offline from shell `3250f426ece1881f` at revision 0. The new shell `c7f01b3b4333f79a` waited for the legacy client to close before activation. A separate offline Chromium restart in emulated standalone mode then opened `/kogui-es` automatically with the same 26,010 entries and original draft. The legacy shell can still open during an offline restart before the waiting update has activated. Physical Android and iOS installation and launcher behavior remain manual.
- The [local cache comparison and operating notes](OFFLINE.md) record the D1 and KV timings, charged row counts, quota baselines, and residual availability limits. D1-only synchronization remains in preview. Emulated KV misses, stale and invalid artifacts, and unavailability returned the authoritative D1 response. The client retained local search during a simulated D1 service outage.
- Preview rollback can reactivate `115d9b46-27ed-45af-8870-85c7c13db551` with the same D1 schema. The earlier Worker and shell predate the multi-dictionary download controls. Keep the browser's existing storage during code rollback.

### Manual Approval 3

1. Open preview in the browser and verify it shows the landing page. Visit the catalog, download Kogui/Spanish and the QA dictionary, and check that both appear in the local downloads section.
2. Turn on airplane mode. Reload a direct dictionary link and switch between the downloaded dictionaries. The QA dictionary should be empty. A link to a dictionary without a copy should ask for connectivity. Save a draft, remove only its dictionary's local copy, and confirm the other dictionary remains searchable. Reconnect and redownload to retrieve the draft.
3. On an Android phone, use **Instalar Kaugian** or the browser's install menu and confirm the native prompt. On an iPhone, use Safari's share menu and **Agregar a pantalla de inicio**. Enable **Abrir como app web** if available. Launch a fresh installation from its icon and confirm it opens the catalog. Download a dictionary, reopen the app and check that it resumes the last-used available dictionary.
4. On a device that already has the old preview PWA installed on the same origin, open it online using the existing icon so the update can install. Close the app and any preview tabs, reopen it while online to let the new shell take over, then relaunch offline. Verify that it opens Kogui/Spanish and retains search and saved drafts.

Record the user's explicit decision against the deployed source and Worker version before starting Milestone 4.

## Milestone 4 vocabulary import

Migration `0004_vocabulary_imports.sql` indexes exact headwords for source browsing and association checks. It adds durable jobs and records a source revision when each job starts. A spelling correction closes the previous form's publication interval and starts a new one. Existing entry forms serve as the baseline at migration. A source with outstanding word links is unavailable for imports until those links are complete.

The administrator opens **Importar vocabulario existente** from the destination dictionary's account menu. The exact-prefix search keeps case and diacritics distinct. A job accepts 1–100 selected forms or all forms from the chosen source revision. Subsequent additions are outside an existing job's selection. A later spelling correction does not change a selection already recorded for that revision.

Batches process up to 50 distinct forms. D1 rechecks destination authority and both dictionaries' availability before writing. Existing forms are counted once as skips and retain their entries, including homonyms. Each new destination entry uses the shared form, a new entry ID, an empty translation list, and a normal publication revision. The publications, count, and cursor commit together. Retrying a cursor that already committed returns the current checkpoint. Pending jobs and recent completions appear in the import dialog. Closing the dialog stops further batches, while an in-flight batch may finish.

### Quota and compatibility

The UTC-day application limit is 4,000 attempted forms per D1 environment, including skipped forms. Quota, connectivity and permissions can pause a job at its last committed batch. After a daily limit, reopen the job after 00:00 UTC. Free-tier limits are shared by preview, production and other account traffic. [Cloudflare D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/).

Run `npm run build` and `node scripts/benchmark-vocabulary-import.cjs` to reproduce full-seed D1 metering in a disposable local runtime. The index migration measured 52,038 write rows and 104,877 read rows. Schedule the original-word backfill and index creation on separate Free-tier UTC days with room for other D1 traffic. The benchmark completed 25,982 distinct forms in seven simulated quota days, with about 44,240 writes on each full import day. The largest batch read 1,278 rows and wrote 553 rows. Cloudflare charges index writes in addition to table writes.

The migration preserves the previous Worker and change feed contract. The existing publication path assigns revisions and maintains historical entry payloads. A preview Worker rollback to version `f4572477-69d5-46e4-8220-f9b976e137f4` can retain the schema, job checkpoints, published imports, and mobile navigation. The earlier Worker continues serving and synchronizing published entries.

On December 23, the account had already used 78,281 of its 100,000 daily write rows. The user upgraded to Workers Paid and asked to continue. The Workers dashboard showed Paid as the current plan before the migration. This milestone uses the existing preview Worker and D1 bindings.

The user's mobile navigation update is live on the Milestone 3 preview backend. Source `b5f3f422d9f3d2453e73edb686491b02e0fb47b1` serves Worker version `f4572477-69d5-46e4-8220-f9b976e137f4` at 100% on deployment `01f36b13-c720-428e-bd8e-991a89e82c78`. The language pair opens the switcher, downloaded copies sort first, and the K logo opens the catalog. The catalog account control has an icon and a hover label. Chromium and iPhone-emulated WebKit passed the navigation, catalog and offline cases. Live preview showed the title and every row as two language names separated by a slash.

### Milestone 4 preview verification

- Applied `0004_vocabulary_imports.sql` and its migration record after verifying a preview Time Travel bookmark. Cloudflare measured 104,888 row reads and 52,042 row writes. The previous Worker still served the original dictionary and unchanged revision-zero feed after migration. D1 verified 26,010 Kogui/Spanish entries, 1,904 translations, 25,982 shared forms before the import, zero invalid links, and zero foreign-key violations.
- Deployment `310b30cb-f6a6-4198-bfbc-16808ef6f175` serves Worker version `be79e116-d82d-4b8c-b4f9-720a6711b95b` at 100% from source `b2347ecc9e11d8a50634940a8c10c0a67c789c20` on `feature/kaugian-v3`. It includes the requested mobile navigation and language-pair labels.
- On live preview, a signed-in administrator imported one word, then two additional words while skipping one existing form. The [preview import test dictionary](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev/kogui-qa-importacion) has three entries and zero translations. Correcting `jabak` to `jabak-qa` there advanced the test dictionary to revision four and retained the original Kogui/Spanish spelling and revision. The two other forms still reference their original shared IDs.
- Live HTTPS checks matched the shipped assets, original seed and PWA manifest. The import routes rejected anonymous access and the local QA routes were unavailable. Chromium and iPhone-emulated WebKit synchronized the four test revisions and found the corrected word after an offline reload.
- The strict build, all 55 Node tests, and all 32 Chromium and iPhone-emulated WebKit cases passed. Local verification exercised a full import, resumption after an interrupted batch, competing jobs and direct edits, access changes, exact spelling, and the daily application quota. The unchanged lockfile audit reported zero dependency vulnerabilities.
- Production verification was read-only. Its migration record showed `0001_initial.sql` and its Worker deployment remained `419360f2-55a4-49c1-89f9-c8c183d31b4f`.

### Manual Approval 4

1. Sign in as a preview administrator and open the [import test dictionary](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev/kogui-qa-importacion). Choose **Importar vocabulario existente** in its account menu. Choose Kogui/Spanish as the source.
2. Search for a published headword by its exact prefix and import it. Verify the destination search shows the headword with no translations. Import the same form again and check that the count of existing forms increases without another destination revision.
3. Choose multiple forms, import them, and compare the source and destination entries. Change a spelling only in the QA dictionary and confirm it stays unchanged in Kogui/Spanish.
4. Use a small QA source with the same primary language or the isolated local QA browser scenario to exercise **Importar todo el origen**. After a batch has committed, pause or close the dialog and reopen it. Continue from the saved counts. Use an offline reload to verify the synchronized forms remain searchable.
5. With a separate reader or editor account, check that the import control is unavailable. Confirm a suspended source cannot advance a pending job after the last committed checkpoint.

Record the user's explicit decision against the deployed source and Worker version before starting Milestone 5.

## Milestone 5 integrated candidate

The integrated candidate retains the approved preview Worker version `be79e116-d82d-4b8c-b4f9-720a6711b95b` on deployment `310b30cb-f6a6-4198-bfbc-16808ef6f175`. This milestone adds release documentation and extends existing validation. The runtime and build inputs match the deployed preview source `b2347ecc9e11d8a50634940a8c10c0a67c789c20`. A production-config dry run produced the same Worker bundle byte for byte. Live preview again matched the compiled shell, manifests and seed, enforced import authorization, and synchronized and found an imported correction offline in Chromium and iPhone-emulated WebKit.

- The strict build, 55 Node tests and 32 browser tests passed. The dependency audit included development dependencies and reported zero advisories. The available upgrades for Preact, Vite, TypeScript and the refresh plugin are major versions. The candidate retains the tested lockfile.
- A disposable copy of the installed legacy preview profile upgraded from shell `3250f426ece1881f` to `039aa502803f16a3`. After the new service worker took control online, a cold offline Chromium restart in standalone emulation opened Kogui/Spanish with all 26,010 entries at revision zero and the original draft. Physical iOS and Android acceptance still requires user testing.
- The full SQLite rehearsal applied migrations 0002–0004 before the backfill and still accepted the previous Worker's publications. It compared the legacy fields and history alongside concurrent publications, interrupted batches and retry. The disposable D1 rehearsal measured 130,060 write rows for the backfill after all indexes. The application retained open jobs across the 4,000-form UTC-day import limit and finished 25,982 distinct forms across seven simulated import days.
- A prepared local search index over the full seed measured 5.2 ms median construction. The sampled queries measured about 0.15–3.63 ms median locally, with no network requests. The updated D1/KV comparison again read one D1 row for an up-to-date or empty dictionary and about 802 D1 rows for a bounded large page. The application keeps D1 authoritative and serves the shell and original seed directly. [Offline architecture and benchmark](OFFLINE.md).
- Cloudflare confirmed the isolated D1 bindings, the production custom domain and Google secret binding, disabled production bypass URLs, and a Builds trigger restricted to `main` with `npm test` and `npm run deploy:production`. The latest main build reported success. Preview OAuth generated the registered preview callback, PKCE S256, state and nonce, and a secure HttpOnly flow cookie. Production checks were read-only. The production dictionary remained at revision seven with only migration 0001 applied, and its Time Travel bookmark was available.
- Workers Paid was verified active with renewal on January 23, 2027. Cloudflare showed $0.00 in usage charges in the current cycle. Account analytics for December 23 observed 1,912 Worker requests, about 3,365 Worker CPU milliseconds, 1,574,832 D1 reads and 130,434 D1 writes across two databases. Those measurements are below the included monthly allowances. Milestone 5 used disposable local services and bounded preview checks. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).

### Manual regression before the production decision

1. Open preview and follow the Kogui/Spanish dictionary from the K logo and catalog. Use the language-pair selector, confirm downloaded copies appear first, and search in Kogui and Spanish.
2. Sign in through Google. Use a preview test dictionary or the local QA accounts to check proposal edits, editor approvals, dictionary administration, and vocabulary import. The [import fixture](https://kogui-dictionary-preview.kogui-jalejomg.workers.dev/kogui-qa-importacion) contains test words without translations. The original Kogui/Spanish vocabulary should match its baseline.
3. On physical iOS and Android, open the installed preview PWA, verify its offline search and dictionary switcher, and confirm a saved draft survives a close and relaunch. For an existing older installation, open online and let the update take effect before doing the offline relaunch. The Chromium and WebKit automation is emulation evidence.

Review the [production migration, budget and recovery runbook](PRODUCTION.md). Record the exact PR head and the user's explicit merge and production deployment approval before beginning Milestone 6.

## Milestone 6 production release and final acceptance

The user explicitly approved merging and deploying [PR #8](https://github.com/jalejomg/kaugian/pull/8) at candidate head `c10383909dfb2553c59785613ea7a6ebcd3a195c` under the active Workers Paid plan within its included usage. The merge on 2026-12-23 produced `88790544629ba8dc097620110302da0b1fdd6c0a`. Cloudflare build `9d06d467-5fe4-476d-8a57-b04e0a8b560b` ran all 55 Node tests, applied migrations 0002–0004, and deployed Worker version `e9076b40-4d10-47f4-80c8-2b38c8437151` at 100% in deployment `1c07d511-989a-4e9c-8b0c-54177abe5c25`. This deployment was reconfirmed at closeout. [Production](https://kaugian.com).

- A production D1 Time Travel bookmark was verified before the merge. The backfill completed in 66 bounded batches, with 364,472 row reads and 130,085 row writes. All 26,015 original entries link to 25,987 exact forms, with zero invalid links and zero foreign-key violations. Kogui/Spanish retained its 1,911 translations, seven published revisions, original administrator and editor assignments. Counts for proposals, proposal versions, and reviews matched the baseline. The 26 sampled published entries and their translations also matched.
- The user separately approved the production platform administrator grant. One role and its bootstrap audit event were verified. Live checks verified Google sign-in and the return to the admin page, anonymous restrictions, the production origin and secret binding, and separate preview D1 resources. The Free zone rule limits bursts at `/api/auth/login` to 10 requests per IP in 10 seconds, with a 10-second mitigation.
- Production served the verified shell, static seed, manifest and all seven compatible change-feed revisions. Chromium and iPhone-emulated WebKit verified offline search and the downloaded indicator. A disposable copy of the installed production PWA retained its draft and all 26,015 entries at revision seven after the upgrade and a cold offline restart.
- At production validation, Cloudflare showed $0.00 in usage charges beyond the subscription. Account analytics for the observed billing window showed 2,170 Worker requests, about 4,048 Worker CPU milliseconds, 2,474,159 D1 rows read, and 312,693 D1 rows written across both databases. The rollout stayed within the included Workers Paid usage.

### Final manual production approval

On 2026-12-24 UTC, the user reported passing the existing PWA upgrade, offline search, and draft preservation on physical iOS and Android devices. The user explicitly gave final manual approval for Kaugian v3.

Browser storage eviction and shared service quotas remain the operating limits for offline and online use. Offline copies and drafts depend on device storage. Online updates, sign-in, and publication depend on connectivity and service availability. [Offline behavior and limits](OFFLINE.md) · [Production recovery runbook](PRODUCTION.md).
