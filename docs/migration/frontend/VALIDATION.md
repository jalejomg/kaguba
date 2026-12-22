# Frontend migration validation

## Baseline

- `npm ci --offline --cache .cache/npm` restored the locked dependency tree after populating the workspace cache. `npm test` rebuilt the frontend and backend and passed 14 tests. The tested commit is `5b5b58f07f59efa3095087f0af3b8af1febaf271`.
- The original application JavaScript totals 34,749 B raw and 10,641 B gzip. CSS is 9,120 B raw and 2,487 B gzip. HTML is 6,430 B raw and 2,019 B gzip. Total HTML, CSS and application JavaScript is 50,299 B raw and 15,147 B gzip. Figures sum individual asset sizes using Node 26.13.1 zlib gzip.
- Separate seed is 2,147,705 B raw and 236,848 B gzip. It holds 26,010 entries.
- The original scan and sort on Node 26.13.1, using the actual seed and median of ten samples after five warmups, took approximately 7.14 ms for `a`, 4.75 ms for `madre`, 5.11 ms for `árbol` and 4.51 ms for `zzyxyz`. These samples exclude debounce, DOM and network.
- The production deployment ID before any migration deployment was `c97695e6-27be-40eb-8954-f95fb5769f27`. The previous preview used its separate D1 binding and the normal backend Worker.

## Pending

Migrated build, strict type checking, browser parity, role workflows, upgrade, performance, independent security review and preview smoke tests are pending. Physical Android/iPhone installation and real Google OAuth require manual QA.
