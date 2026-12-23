# Kaugian v3 release status

Milestone 1 is in progress on `feature/kaugian-v3`, based on GitHub `main` at `33bd94e63fd7258261dbdf7b0e933ad3d876a3fc`.

| Milestone | Required decision | State |
|---|---|---|
| 1. Data foundation | Manual Approval 1 on preview | Pending deployment and QA |
| 2. Platform | Manual Approval 2 on preview | Awaiting Milestone 1 |
| 3. PWA and synchronization | Manual Approval 3 on preview | Awaiting Milestone 2 |
| 4. Vocabulary import | Manual Approval 4 on preview | Awaiting Milestone 3 |
| 5. Integrated candidate | Explicit approval to merge and deploy production | Awaiting Milestone 4 |
| 6. Production rollout | Final manual acceptance with the installed PWA and physical devices | Awaiting release approval |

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
