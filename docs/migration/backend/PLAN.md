# Hono backend migration plan

Baseline `a85ebcac3295151db3a5ed1c8fa0d75ad062a34c` on `main`. Work and preview release use `feature/backend-hono-migration`.

## Scope

The baseline Worker dispatches HTTP methods in one file and shares SQL and validation through `db.ts`. The frontend uses a native Fetch facade with runtime validation and depends on stable JSON, error, cookie and redirect behavior. The existing deployment runs Workers Static Assets and D1, with a separate local QA Worker and preview D1 binding.

Compose explicit Hono routes for authentication, dictionary reads and synchronization, member/account operations, and contributions. Put request parsing and response mapping at the HTTP edge. Keep D1 statements, permission lookups and proposal workflows together by feature. Continue using the existing auth implementation, upgrading its JOSE dependency. Reuse the dictionary revision already loaded by middleware for each sync page.

Keep `worker.ts` as the Cloudflare entry point, `types.ts` as the frontend type-import surface and `qa-worker.ts` as a loopback-only entry point. Preserve source under `src/`, API contracts, database schema, seed, OAuth/session model, preview and production bindings and deployment automation. Hono RPC belongs to Stage 2.

## Endpoint inventory

Here `D` is `/api/dictionaries/:dictionaryId`. Dictionary reads first verify dictionary existence. Select query values use the first occurrence. All API mutations require both the request URL origin and the `Origin` header to match `APP_ORIGIN`. Requests with JSON bodies use the existing JSON media-type check and 65,536-byte ceiling.

| Method and path | Inputs and access | Success and effects |
|---|---|---|
| GET `/api/auth/login` | `dictionary` defaults to `kogui-es`, configured URL origin, no session required | 303 with Google URL and flow cookie. D1 login bucket 30 per 600 seconds per hashed client IP. Atomic expiry cleanup and flow creation. Plain text 503 if unconfigured and 429 if limited. |
| GET `/api/auth/callback` | Configured URL origin, `state`, `code`, matching unexpired flow cookie and Google ID token | 303 to home or `/?auth_error=1`. Atomically consume flow, upsert Google user, and batch membership, new session and prior session removal. Return separate flow clear and session cookies on success. |
| POST `/api/auth/logout` | Origin, optional session cookie | 200 `{ok}`, deletes the supplied session and clears the cookie. |
| GET `D` | Public | 200 `{id,name,sourceLanguage,targetLanguage,revision}`. |
| GET `D/changes` | Public, decimal safe integers `since` and `until` | 200 `{dictionaryId,from,revision,head,changes}` with at most 200 ordered `{revision,entry}` snapshots. 409 for inconsistent revision bounds. |
| GET `D/entries/:entryId` | Public | 200 `{id,word,version,translations}` with translations ordered by ID. 404 for an entry absent in this dictionary. |
| GET `D/me` | Optional session | 200 `{user,role,joined,loginConfigured}`. Anonymous user is null. |
| POST `D/join` | Session | 200 `{ok}`. Idempotently inserts membership. |
| GET `D/proposals` | Member, `mine=1` or editor/admin, optional decimal `offset` up to 1,000,000 | 200 `{items,nextOffset}`. Up to 50, ordered by newest creation time then descending ID. Open proposals by default. |
| POST `D/proposals` | Member, operation payload | 201 `{id,status,version}`. Creates proposal and version 1 in one batch. Twenty per user per hour, checked before parsing. |
| GET `D/proposals/count` | Editor/admin member | 200 `{count}`. Counts open proposals by other authors. |
| GET `D/proposals/:proposalId` | Member, author or editor/admin, optional `offset` with list validation | 200 proposal, with author, timestamps, status, operation, payload, base snapshot, current reviews and eligible approvals. 404 for missing or inaccessible detail. |
| PATCH `D/proposals/:proposalId` | Member and author of current open version, version and operation payload | 200 `{id,version,status}`. Conditional version insert and increment in one batch. 409 for stale/unauthorized writes. |
| POST `D/proposals/:proposalId/review` | Editor/admin member other than the author, current version, decision and optional reason/suggestion | 200 `{status}`. Review upsert and eligible publication in one batch. 120 per user per hour after validation. 409 for stale or forbidden reviews and publication conflicts. |
| POST `D/proposals/:proposalId/close` | Admin member, current version and optional reason | 200 `{status:"closed"}`. Guarded update. 409 when unavailable. |
| POST `D/edits` | Editor/admin member, operation payload | 201 `{ok}`. Guarded insertion into `applied_changes`. |
| GET `D/members` | Admin member, optional decimal `offset` up to 1,000,000 | 200 `{items,nextOffset}`. Up to 100 ordered by display name then ID. |
| PATCH `D/members/:memberId` | Admin member, `role` of `reader` or `editor` | 200 `{ok}`. Guarded permission and audit changes in one batch. Admin cannot be changed. 404 for missing member. |

Change payloads support `create_entry`, `update_word`, `add_translation` and `update_translation`. Word and translation lengths are 200 and 4,000 characters after trimming. New entries allow at most 20 translations. Existing-entry changes require the entry ID and current `baseVersion`. Translation updates also require the translation ID. Duplicate checks use NFKC, whitespace folding and lowercasing.

Dynamic JSON uses `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` except logout, which has its own no-store/cookie response. OAuth redirects include `Referrer-Policy: no-referrer`. HTTPS cookies retain `__Host-`, Secure, HttpOnly, SameSite=Lax and Path=/. The session lifetime is seven days and the flow lifetime is 600 seconds. Preserve native response construction for these contracts.

API routing retains the `/api/` boundary, exact auth paths, dictionary slash normalization and raw IDs of 1–100 ASCII letters, digits, underscores or hyphens. Preserve the Spanish error envelope and status precedence, including origin, missing dictionary, session and proposal membership checks. Intercept Hono's implicit HEAD-to-GET dispatch before any GET operation.

## Acceptance and ownership

1. Establish the locked baseline, existing tests, API contracts, deployed revisions, advisory audit and repeatable local timing.
2. Review routing with the HTTP delegate, auth with the security delegate, and D1 invariants with the data delegate. These delegates also own focused regression tests. The primary engineer owns implementation, tooling, integration, deployment and the full suite.
3. Verify strict builds, browser and PWA regressions, contract and OAuth tests, D1 rollback and concurrency, dependency audit, and production-compatible Worker packaging. Confirm the frontend sources, seed, migrations, auth mechanisms and configuration are preserved. Review app composition, errors, data and security independently.
4. Deploy the validated branch to the existing isolated preview Worker through the Cloudflare connection. Verify with read-only requests. Wait for Gate 1 before the production PR can be merged.
5. Verify the production Builds release and public smoke tests before Gate 2.
