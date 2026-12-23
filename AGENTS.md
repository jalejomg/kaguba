# Kaugian project memory

## Product design

- The dictionary is publicly searchable without signing in. The current dictionary is Kogui/Spanish.
- Signed-in readers can propose new words, corrections to words, and additions or corrections to translations. They can view and edit their own open proposals.
- Editors can publish changes directly or review other people's proposals. Two distinct editors must approve the same proposal version for automatic publication. An administrator can approve immediately.
- A denial leaves a proposal open. Reviewers can optionally give a reason and suggest a correction, and can change their decision while the proposal remains open. Only the administrator can close a proposal without applying it.
- Editing a proposal creates a new version and resets its approvals. Prevent self-review and detect changes to the underlying entry before publishing.
- Each dictionary has one administrator, who can grant or revoke editor permissions. New members are readers by default.
- Public onboarding guides should avoid disclosing roles. Keep the review tutorial separate from general user guidance.
- Use the green and cream visual language of the app and guides, with restrained gold accents in illustrations. Keep the interface responsive on phones and laptops.
- Keep the dictionary installable as a PWA. Search works offline after the first online load. Local drafts are supported, while sign-in, submission, publication, review, and permission changes require connectivity.

## Architecture

- Use Cloudflare Workers for the TypeScript API, Workers Static Assets for the web interface, and D1 for persistent data. Build the lightweight frontend with Preact, strict TypeScript, Vite, and native CSS.
- Compose the API with Hono in `backend/app.ts` and keep `backend/worker.ts` as the Worker entry point. Keep routes, request middleware, and feature services separate. Keep static asset handling at the Worker boundary and local QA authentication in its own entry point.
- Use the inferred Hono RPC contract through `src/infrastructure/api.ts`. Import the server application type with `import type`. Preserve bounded server parsing, authorization and runtime client validation when changing a route.
- Use one D1 database for the current and future dictionaries. Scope entries, memberships, permissions, proposals, reviews, and changes by dictionary ID. Enforce isolation in API authorization and database constraints. Each future dictionary has its own administrator and editors. Creating additional dictionaries in the interface is a later stage.
- Use Google OpenID Connect for sign-in with authorization code flow, PKCE, state, and nonce. Verify ID tokens server-side and use secure HttpOnly session cookies. Check permissions on the server for every protected operation.
- Store published changes with per-dictionary revisions. The service worker caches the app shell and IndexedDB stores the dictionary for offline search. Synchronize changes incrementally when connected.
- The production origin is https://kaugian.com. Its Google OAuth callback is https://kaugian.com/api/auth/callback. Keep the configured origin, Cloudflare custom domain, and authorized OAuth redirect aligned.
- Deploy production from the main branch through Cloudflare Builds. Run tests, apply D1 migrations, and deploy the Worker. Keep preview resources separate from production and migrations compatible with the currently running version.

## Cost constraints

- Minimize infrastructure cost and aim to stay within Cloudflare's free Workers and D1 quotas. Avoid services that pause inactive projects and avoid unnecessary paid infrastructure.
- Serve static assets directly and use local search and incremental synchronization to reduce Worker invocations and D1 reads. Monitor usage and free-tier limits before adding capacity.
- Cloudflare manages HTTPS certificates for the Worker custom domain. Budget for domain registration and renewal. Free-tier quotas can still limit API availability when exceeded.
