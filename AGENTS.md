# Kaugian project memory

## Product design

- Each active dictionary is publicly searchable without signing in. Kogui/Spanish retains its existing identity and data. The multilingual platform uses one shared implementation in Spanish.
- Signed-in readers can propose new words, corrections to words, and additions or corrections to translations. They can view and edit their own open proposals.
- Editors can publish changes directly or review other people's proposals. Two distinct editors must approve the same proposal version for automatic publication. An administrator can approve immediately.
- A denial leaves a proposal open. Reviewers can optionally give a reason and suggest a correction, and can change their decision while the proposal remains open. Only the administrator can close a proposal without applying it.
- Editing a proposal creates a new version and resets its approvals. Prevent self-review and detect changes to the underlying entry before publishing.
- Each dictionary has one administrator, who can grant or revoke editor permissions. New members are readers by default. The separately bootstrapped super administrator can exercise dictionary administrator authority, manage the language registry and dictionary lifecycle, and review creation requests. Keep request data private and audit privileged platform actions.
- Dictionary administrators can import published headwords from active dictionaries with the same primary language. Freeze the source selection at its publication revision, skip existing exact forms, and publish new entries with independent revisions and empty translations. Keep the import checkpoint resumable and recheck access and dictionary status for each batch.
- Register canonical languages with stable IDs. Allow at most one dictionary per unordered pair, including suspended dictionaries. Keep the dictionary slug and primary-to-target direction immutable. Approved dictionaries start empty, and the applicant becomes its administrator.
- Public onboarding guides should avoid disclosing roles. Keep the review tutorial separate from general user guidance.
- Use the green and cream visual language of the app and guides, with restrained gold accents in illustrations. Keep the interface responsive on phones and laptops.
- Make the dictionary title the switcher and the K logo the header link to the catalog. Show downloaded dictionaries first. Use meaningful icons for mobile navigation and catalog controls, with accessible names and desktop hover labels.
- Keep the dictionary installable as a PWA. Search works offline after the first online load. Local drafts are supported, while sign-in, submission, publication, review, and permission changes require connectivity.

## Architecture

- Use Cloudflare Workers for the TypeScript API, Workers Static Assets for the web interface, and D1 for persistent data. Build the lightweight frontend with Preact, strict TypeScript, Vite, and native CSS.
- Compose the API with Hono in `backend/app.ts` and keep `backend/worker.ts` as the Worker entry point. Keep routes, request middleware, and feature services separate. Keep static asset handling at the Worker boundary and local QA authentication in its own entry point.
- Use the inferred Hono RPC contract through `src/infrastructure/api.ts`. Import the server application type with `import type`. Preserve bounded server parsing, authorization and runtime client validation when changing a route.
- Use one D1 database per environment for the current and future dictionaries. Scope entries, translations, memberships, permissions, proposals, reviews, and revisions by dictionary ID. Enforce isolation in API authorization and database constraints. Entries can share immutable, exact orthographic forms within the same primary language. Keep homonyms separate and relink only the corrected entry when spelling changes. Published translations remain dictionary-specific.
- Use Google OpenID Connect for sign-in with authorization code flow, PKCE, state, and nonce. Verify ID tokens server-side and use secure HttpOnly session cookies. Check permissions on the server for every protected operation.
- Store published changes with per-dictionary revisions. Use one app shell and independently downloadable IndexedDB dictionary copies for offline search. Synchronize the active dictionary incrementally when connected. Preserve the root manifest identity, registration and start URL, and keep existing Kogui snapshots and drafts through upgrades.
- The production origin is https://kaugian.com. Its Google OAuth callback is https://kaugian.com/api/auth/callback. Keep the configured origin, Cloudflare custom domain, and authorized OAuth redirect aligned.
- Deploy production from the main branch through Cloudflare Builds. Run tests, apply D1 migrations, and deploy the Worker. Keep preview resources separate from production and migrations compatible with the currently running version.
- Follow the [v3 rollout record](docs/migration/v3/STATUS.md) and obtain explicit manual approval at each milestone before starting the next. Obtain separate approval before merging or deploying to production. Keep additive migrations and bounded backfills safe for the previous Worker and existing clients.

## Cost constraints

- Use Workers Free and D1 Free. Prefer temporary unavailability when shared account quotas are exhausted. Paid infrastructure, plan upgrades and billing changes require separate approval.
- Serve static assets directly and use local search and incremental synchronization to reduce Worker invocations and D1 reads. Monitor usage and free-tier limits before adding capacity.
- Import up to 50 forms per batch and examine up to 4,000 forms per UTC day per environment. Check shared account usage before creating import indexes or running a large preview verification.
- Cloudflare manages HTTPS certificates for the Worker custom domain. Budget for domain registration and renewal. Free-tier quotas can still limit API availability when exceeded.
