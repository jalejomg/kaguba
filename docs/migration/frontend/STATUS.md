# Frontend migration status

State: `COMPLETE`

- Branch: `feature/frontend-preact-migration`
- Baseline: `5b5b58f07f59efa3095087f0af3b8af1febaf271`
- Baseline static output captured in ignored local artifacts. Locked build and tests passed 14/14. Three independent discovery passes covered UI, offline and API workflows.
- The Cloudflare connection can read the existing preview Worker. Its D1 binding is separate from production. Its existing public URL is https://kogui-dictionary-preview.kogui-jalejomg.workers.dev.
- The Preact, TypeScript and Vite implementation is integrated. Independent functional, offline, performance and security reviews completed. Remediation addressed redundant logout feedback, eager index allocation at startup, cross-platform cache paths and verification of the previous cache after a failed update.
- A fresh locked install and final post-remediation validation passed 30 Node tests and 20 browser cases. Wrangler's build-only dry run succeeded.
- Production builds are restricted to `main`, as confirmed through the Cloudflare build trigger. The dedicated preview Worker has no Git build trigger.
- Validated and pushed commit: `6d4c8dc0190539afd19661a71c27f5f34356a316`.
- Preview deployment `3f5a5cb5-c6e8-42dc-93f4-3da532fc92dd` serves Worker version `662ad6ae-59a5-42ec-a687-7b420c8072a4` at 100% traffic. The new version preserves the prior backend fingerprint, bindings and asset routing. The production deployment ID matched the baseline after the preview release.
- Live HTTP, Chromium and WebKit smoke verification passed. Build marker: `a7b62004ecb2ab05`.
- Manual QA passed and the repository owner explicitly approved preview commit `6d4c8dc0190539afd19661a71c27f5f34356a316` on 2026-12-22.
- [PR #5](https://github.com/jalejomg/kaugian/pull/5) merged the exact approved tree into `main` as `a85ebcac3295151db3a5ed1c8fa0d75ad062a34c`. Premerge validation passed a fresh locked install, 30 Node tests and 20 browser cases. The production migration ledger contained `0001_initial.sql`, matching the complete migration directory.
- Cloudflare Builds run `88df5fb4-697a-4593-9605-c271a53ed58e` succeeded. Production deployment `81c9f83f-f465-4075-b7b7-ea1a26e1ef31` serves Worker version `3f4e7524-3b67-4de5-a79d-5c4f1f8825c1` at 100% traffic.
- Verified [kaugian.com](https://kaugian.com/) serves the approved build marker `a7b62004ecb2ab05`. Live checks passed for the public API, local and offline search, and upgrade of the previous production service worker. See [VALIDATION.md](VALIDATION.md).
