# @syngrisi/core-api

## 3.19.2

### Patch Changes

-   cdf2b4c: Accept API base URLs with or without a trailing slash. The bundled Docker Compose deployment now keeps the MongoDB port internal. Use the Compose network for database access or configure an explicit local override if needed.

    Finish sessions immediately when all recorded checks have completed, and reduce MongoDB reads for visual checks. Await all check requests before ending a session.

## 3.19.1

## 3.19.0

## 3.18.1

## 3.18.0

## 3.17.0

## 3.16.1

## 3.16.0

## 3.15.1

### Patch Changes

-   a15fb45: Restore transient-failure retries lost in the got→fetch migration: idempotent
    requests (getIdent/getBaselines/getSnapshots and the accept/updateBaseline PUTs)
    now retry on network-level errors and retryable 5xx/408/429 statuses, matching
    got's previous default. POST requests (startSession/createCheck) are still never
    retried.

## 3.15.0

### Minor Changes

-   7771cfb: Consolidate shared SDK code into @syngrisi/core-api: both SDKs now consume the
    shared paramsGuard and the canonical check schema from core-api; removed dead
    duplicated utils and RequiredIdentOptionsSchema. No public driver method
    signatures changed.

### Patch Changes

-   def1d0f: Replace the unmaintained `got-cjs` dependency with native `fetch`/`FormData`/`Blob`; no change to the public `SyngrisiApi` API.

## 3.14.1

## 3.14.0

## 3.13.0

## 3.12.0

## 3.11.0

### Minor Changes

-   6124cd0: Add GitHub commit-status integration: an optional `commit` param on `startSession` (SDKs and core-api) is persisted on the Run, and a session's outcome (pending/success/failure) is reported back to GitHub via `POST /repos/{owner}/{repo}/statuses/{sha}` with a deep link to the run's grid. Configure via `SYNGRISI_GITHUB_TOKEN`, `SYNGRISI_GITHUB_REPO`, `SYNGRISI_PUBLIC_URL` (and optional `SYNGRISI_GITHUB_API_URL`); dormant (zero requests) unless all of these plus a run's `commit` are set. See `docs/environment_variables.md`.

## 3.10.1

## 3.10.0

## 3.9.2

## 3.9.1

## 3.9.0

## 3.8.0

## 3.7.0

## 3.6.0

## 3.5.1

## 3.5.0

## 3.4.8

## 3.4.7

## 3.4.6

## 3.4.5

## 3.4.4

## 3.4.3

## 3.4.2

## 3.4.1

## 3.4.0

## 3.3.1

## 3.3.0

## 3.2.3

## 3.2.2

## 3.2.1

## 3.2.0

### Minor Changes

-   [`5972dc1`](https://github.com/syngrisi/syngrisi/commit/5972dc1448f8726a6c92bc34ea01efd97f546172) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Add per-check tolerance threshold via API. Tolerance can now be passed as `toleranceThreshold` (0-100%) in check params, overriding baseline tolerance for that specific check. Includes UI indicator showing tolerance source (API vs baseline), coercion fixes for form-data, and e2e test coverage.

## 3.1.7

## 3.1.6

## 3.1.5

### Patch Changes

-   [`def594c`](https://github.com/syngrisi/syngrisi/commit/def594c78cf5949daf1ebdf6305858b34f2fbaae) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Stabilize JWT auth header handling and add M2M end-to-end coverage for client API endpoints.

## 3.1.4

## 3.1.3

## 3.1.2

### Patch Changes

-   [`8fcaf5d`](https://github.com/syngrisi/syngrisi/commit/8fcaf5d3f6e3a1533c6a9f949a1cc0924f2c76dd) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Various bug fixes, UI improvements, and documentation updates.

## 3.1.1

### Patch Changes

-   [`3ebe869`](https://github.com/syngrisi/syngrisi/commit/3ebe869da9c9ef67176f00e374d9da7b7139d01d) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix(deps): replace @wdio/logger with loglevel and sync dependencies

    -   Replace @wdio/logger with loglevel in core-api package
    -   Update playwright-bdd to ^8.4.2
    -   Update vite to ^7.2.6
    -   Sync zod, got-cjs, winston versions across packages
    -   Update @changesets/cli to ^2.29.8

## 3.1.0

## 3.0.0

### Minor Changes

-   [`bfbd1c8`](https://github.com/syngrisi/syngrisi/commit/bfbd1c8b897cdf0d8806459ef84b8f435ef5be97) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - feat: add DOM snapshot types and compression utilities for RCA

    -   Add DomNode schema for typed DOM tree representation
    -   Add compression utilities for efficient DOM data transfer (gzip for payloads > 50KB)
    -   Add domCollector module for browser-side DOM tree collection
    -   Add optional skipDomData parameter to control DOM data transmission
    -   Add SYNGRISI_DISABLE_DOM_DATA environment variable support

## 2.6.1

## 2.6.0

## 2.5.3

### Patch Changes

-   [`05fa851`](https://github.com/syngrisi/syngrisi/commit/05fa851c544a6098e1da45e4ff2df9a35ed95c27) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Refactor API client to use centralized retry logic for better maintainability and error handling.

## 2.5.2

## 2.5.1

### Patch Changes

-   [`e51dcd5`](https://github.com/syngrisi/syngrisi/commit/e51dcd51badbd12145916793e3ecc7e2ac004fe7) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - chore: monorepo infrastructure improvements

    -   Migrate all npm commands to yarn across the repository
    -   Fix chalk v5 compatibility issue with @wdio/logger (force chalk v4.1.2)
    -   Add lint-staged and husky pre-commit hooks
    -   Standardize engines.node (>=22.19.0) across all packages
    -   Add root tsconfig.json for TypeScript project references
    -   Add vitest configs and basic tests to SDK packages
    -   Unify licenses to MIT across all packages
    -   Add files field to package.json for proper npm publishing
    -   Update CLAUDE.md and agent documentation with yarn instructions
    -   Add monorepo improvement plan documentation

## 2.5.0

### Patch Changes

-   12f95d0: Phase 3 "SDK & UI Features" release:

    -   **SDK (WDIO & Playwright)**: Add `autoAccept` option to automatically accept new baselines (driver-level and check-level)
    -   **SDK (WDIO & Playwright)**: Add `setIgnoreRegions()` method to set ignore regions on baselines programmatically
    -   **SDK (WDIO & Playwright)**: Add `Driver.Region` helper class for creating region objects
    -   **API**: Add `updateBaseline()` method to core-api for updating baseline properties
    -   **UI**: Add "Checked area only" button (bound region) to regions toolbar with keyboard shortcut (B)
    -   **UI**: Add "Auto-ignore mode" selector for choosing comparison type (Standard, Anti-aliasing, Colors)
    -   **UI**: Add keyboard shortcut (A) for adding ignore regions
    -   **Schema**: Add `ignoreRegions`, `boundRegions`, and `matchType` to baseline PUT schema

## 2.4.1
