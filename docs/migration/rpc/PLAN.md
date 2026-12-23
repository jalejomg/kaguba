# Hono RPC migration plan

The approved baseline is `main` at `6f7919a0dd17e9aafd1cb34762d9740f9b4a282f`. The separate release branch is `feature/hono-rpc-integration`.

## API and transport

The [Stage 1 endpoint inventory](../backend/PLAN.md#endpoint-inventory) remains the wire contract. Legacy clients must continue to call the same endpoints with the same HTTP methods, DTO fields, cookies, headers and errors. The frontend's transport facade handles same-origin Fetch, runtime response validation, caller cancellation and request deadlines. The dictionary feature applies its own fixed-head and revision-stream validation before writing IndexedDB.

- Export the composed Hono application type from `backend/app.ts`. Infer path parameters from existing route strings and success responses from feature JSON responses. Describe the existing JSON error envelope with Hono's global response type. Preserve native Google redirects, cookie headers and plain-text sign-in errors.
- Custom Hono middleware reads JSON through the existing bounded parser. Its typed input describes the HTTP request. It passes the validator's actual checked result to handlers, including prepared change commands. Keep database-dependent checks, authorization and rate limiting at the same points. Read query fields with the existing first-value semantics.
- Mount the RPC client at the same-origin root and use it inside `src/infrastructure/api.ts`. Let the facade project inferred types into application types and run the existing runtime decoders on network data. Continue using native Fetch with same-origin cookies, no-store, caller cancellation, a 12-second default deadline and a 10-second sync deadline.
- Keep runtime imports of the API contract on the server side. The browser imports only the Hono RPC client runtime, application code and Preact. No new dependency is required. [Hono RPC documentation](https://hono.dev/docs/guides/rpc)

## Verification and release

1. Record the Stage 1 baseline, including build, API latency and browser startup from the approved commit.
2. Check request and response inference with positive and negative TypeScript tests. Compare all facade requests against the previous transport and exercise runtime rejection of malformed response data. Run every existing backend, frontend and browser test.
3. Inspect emitted JavaScript and Rollup modules for the backend boundary. Compare raw and compressed bundle sizes, browser request counts, cold/warm/offline startup, and local D1 latency. Verify a Stage 1 service worker can update to the RPC shell while retaining browser state.
4. Review the input and response contracts, auth boundaries, data invariants and performance independently. Deploy the exact validated commit to the existing isolated preview Worker with its asset settings intact. Run only read-only remote checks.
5. Wait for explicit preview approval before the production PR merge. Verify the production Builds deployment before the final manual approval.

The primary engineer owns backend inference, validation, tests and release. The frontend delegate owns facade integration and direct transport comparison. The performance delegate owns browser measurements, bundle-boundary inspection and the Stage 1-to-Stage 2 PWA transition check. The independent reviewer checks the integrated contracts, security boundaries and D1 behavior.
