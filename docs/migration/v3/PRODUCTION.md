# Kaugian v3 production release runbook

The production release starts after explicit approval to merge the reviewed PR and deploy. Workers Paid is active for Milestone 5, with its next renewal shown as January 23, 2027. Confirm the account plan and its authorized use for production before merging. The Paid rollout uses the included monthly allowances. An account upgrade, downgrade or use beyond those allowances requires separate authorization.

## Targets and release conditions

| Item | Verified value |
|---|---|
| Repository and production branch | `jalejomg/kaugian`, `main` |
| Candidate baseline | `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc` |
| Production Worker and binding | `kogui-dictionary`, `DB` → `472ddb72-8d31-402f-9358-35025f32d6aa` |
| Preview Worker and binding | `kogui-dictionary-preview`, `DB` → `3f942d27-f8b0-43f4-922d-a3f671979b99` |
| Production public origin and OAuth callback | `https://kaugian.com`, `https://kaugian.com/api/auth/callback` |
| Builds | Repository root, `main` only, `npm test`, then `npm run deploy:production` |
| Production schema before release | `0001_initial.sql` |
| Known-good production deployment at candidate verification | `419360f2-55a4-49c1-89f9-c8c183d31b4f`, Worker version `4b7d25d9-6e19-44d9-bda8-075b3f4f06c4` |

1. Read the approved PR head and current remote `main`. Recheck compatibility and obtain approval for a changed candidate before merging. Confirm the Cloudflare Builds trigger, project-local Wrangler version, D1 binding, static assets, custom domain, runtime Google secret binding and authorized redirect. Verify that the production `workers.dev` route and version URLs are disabled. The preview Worker has its own database and no Builds trigger. [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).
2. Read the current production D1 migration list, database size, `foreign_key_check`, aggregate counts, legacy dictionary identity and revision. Record the serving Worker version and deployment, and the current high-water revision. Record entry IDs and field digests for approved samples, history summaries, and a protected verification of the current administrator ID. Capture a fresh Time Travel bookmark immediately before merge. Verify the production D1 resource and bookmark returned by Cloudflare, and record them with UTC time in the release log. Free D1 retains seven days. An additional export, if required, belongs in private storage because it contains account and session data. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).
3. Check current-cycle billable usage and the account totals for Workers requests and CPU, Builds, D1 reads, writes, storage and database count. The production schema and backfill together measured about 182,200 write rows and 470,100 read rows locally. Reserve at least 200,000 included D1 write rows and 500,000 included read rows for the migration and verification, plus the headroom required by other account activity. Preview shares the account allowances. If the available included usage is inadequate, stop before merging. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).
4. Confirm the OAuth identity for the planned platform bootstrap with a read-only scoped lookup, using the email specified in the release requirements and verifying one existing user with a persistent ID, Google subject and verified email. Request any needed production privilege authorization with the exact account and scope. An absent or ambiguous identity blocks the bootstrap. The production dictionary administrator and editors retain their existing roles.

At candidate verification, production had 26,015 entries, 1,911 translations, seven publication changes at revision seven, two proposals, three proposal versions, two reviews, six members and two editors. The original dictionary had an administrator and the foreign-key check reported zero violations. Use fresh production values at release.

## Merge, build and migrate

1. Merge the approved PR into `main` after the release conditions pass. Watch the resulting Cloudflare build for the exact merge commit. The build runs the repository tests and `deploy:production` runs the build, applies pending D1 migrations, then deploys the Worker. Use that build as the single deployment path.
2. Expect `0002_shared_vocabulary.sql` to add canonical languages, shared forms, dictionary identity constraints and a backfill checkpoint. `0003_platform.sql` adds the registry and request workflow, scoped review guards, the platform role and its audit tables. `0004_vocabulary_imports.sql` adds vocabulary indexes, spelling history, import progress and the application quota counter. The schema steps preserve previous Worker reads and writes, stable IDs and history. The original seed remains a published static asset. Keep database seeding out of the deployment.
3. Verify the build and the actual production traffic version before continuing. Confirm each migration appears once in `d1_migrations`, HTTPS and static assets serve correctly, the restored routes and manifest have the expected identity, and the previous dictionary and change feed remain readable. Counts may advance through legitimate use during the deployment. Reconcile any difference against newly committed revisions and protected history.
4. Use the approved bootstrap script for the uniquely verified production account only after the separate privilege approval. Generate the SQL through `scripts/bootstrap-platform-admin.cjs` with the verified persistent ID and Google subject. Confirm the target D1 resource before executing it. Verify one global administrator and one bootstrap audit action. Production privilege actions are distinct from dictionary membership and administration.

[Cloudflare D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).

## Bounded word backfill

Run `backend/maintenance/backfill-words.sql` as one statement on production D1 per batch. The statement links up to 400 entries and advances its durable checkpoint in the same transaction. The original Worker can keep publishing. The new Worker can read an unlinked legacy spelling until its immutable word record is attached. That dictionary remains unavailable as an import source until all its entries have shared-word links.

After all schema migrations, the disposable D1 benchmark processed the public 26,010-entry seed in 66 batches, measuring 364,402 read rows and 130,060 write rows. The largest measured batch wrote 2,001 rows, and retrying after completion wrote zero. The production estimate includes additional rows for live growth, with a working per-batch budget of 2,200 writes until production metering is available. The lookup and spelling indexes from migration 0004 increase backfill writes compared with the earlier foundation-only preview rehearsal.

- On the authorized Paid plan, continue the bounded backfill after verifying the deployed schema and Worker. Start with a small number of batches, add their actual `rows_written` and `rows_read` from the D1 response, and recheck account metrics periodically. Stop before reaching the included monthly allowances. If the account returns to Free before production, reevaluate the rollout against the daily limits before merging. Allow separate quota windows for the schema and backfill, and preserve at least 20,000 daily write rows for other work.
- Confirm the production resource before executing each group. Local reproduction uses disposable D1 and the public seed. The production command below is for the approved rollout only. Keep the local CLI version pinned through the project's dependencies.

```sh
npx --no-install wrangler d1 execute DB --config wrangler.jsonc --remote --json \
  --command "$(cat backend/maintenance/backfill-words.sql)"
```

- Stop on `complete=1`, or an empty result after completion. On a transient quota or network error, verify the committed checkpoint before continuing. Reuse the same statement when capacity returns. Pause immediately on an integrity error. Never reset the checkpoint to restart a partial run.
- Verify that every entry's word link matches its spelling and primary language, original IDs and timestamps are preserved, the number of translations and applied revisions reconciles, and `foreign_key_check` returns no violations. The backfill never increments dictionary or entry revisions.

## Production security and acceptance

After production release approval, verify the zone's Free rate-limiting capacity and existing rules. At candidate verification the zone was active on Free Website, the Workers bypass URLs were disabled, and the zone had no HTTP rate-limiting phase entrypoint. Apply a narrowly scoped login rule only when the approved Free configuration and existing rules allow it. Match `/api/auth/login`, start with 10 requests in 10 seconds per IP and the shortest available mitigation, and leave ordinary search, synchronization, static assets and the OAuth callback outside that rule. Verify a normal sign-in and preserve unrelated rules. Application limits still handle protected workflows. Cloudflare's rate counters may allow brief excess traffic before enforcing a limit. [Cloudflare rate-limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/).

- Confirm actual origin, version, D1 binding, migration list, HTTPS, account configuration, and the stored production administrator. Verify the public catalog, direct Kogui/Spanish route, current incremental response and old client compatibility. Compare quota metrics before and after each stage. Use preview or local QA for changes to test content. Obtain separate approval if a production test mutation is indispensable.
- Verify actual Google sign-in in production with an authorized account. Confirm the expected return route, role, ability to open the account menu, and protection of private requests and admin pages. Recheck that the Google callback is exactly aligned with the production custom domain.
- For final manual acceptance, use an existing installation on the production origin with local vocabulary and a saved draft. Open it online, let the new shell install, close all tabs and the app, relaunch online, then reopen offline from the existing icon. Confirm original dictionary and draft preservation, the downloaded-copy indicator and offline search. On physical iOS and Android, verify installation, offline switching where downloaded copies exist, and catch-up after reconnecting. Record browser or device and result. [Offline behavior](OFFLINE.md).
- Stop after production technical validation for explicit final manual production acceptance. Physical-device tests are user acceptance evidence.

## Rollback and recovery

If tests or schema application fail, inspect the existing traffic version and migration bookkeeping. Compatible schema already committed can remain while a failed step is diagnosed. For a runtime or security regression, restore the last compatible production Worker version through Cloudflare Deployments, retain the new database schema and legitimate writes, and verify the live version and data again. If production lifecycle or new dictionary changes occurred after release, confirm that the rollback Worker enforces the resulting availability and authorization rules before routing traffic to it. Involve the operator if the last compatible version cannot safely serve the current data. Disable only the new edge rule if it caused the regression. [Workers rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

Stop the backfill on data-integrity failures and keep the last committed checkpoint. Preserve the relevant before-and-after evidence. A D1 Time Travel restore replaces database state and can lose legitimate changes since the bookmark. It requires a separate incident decision and a recovery plan for intervening writes. Never restore D1 merely to roll back Worker code. [D1 Time Travel recovery](https://developers.cloudflare.com/d1/reference/time-travel/).
