# @syngrisi/syngrisi

## 3.19.2

### Patch Changes

-   cdf2b4c: Accept API base URLs with or without a trailing slash. The bundled Docker Compose deployment now keeps the MongoDB port internal. Use the Compose network for database access or configure an explicit local override if needed.

    Finish sessions immediately when all recorded checks have completed, and reduce MongoDB reads for visual checks. Await all check requests before ending a session.

    -   @syngrisi/node-resemble.js@3.19.2

## 3.19.1

### Patch Changes

-   6bf281b: Speed up baseline retention snapshot cleanup with indexes and batched reference checks, add Handle Orphan Snapshots task, and keep admin task streams alive past reverse-proxy idle timeouts.
    -   @syngrisi/node-resemble.js@3.19.1

## 3.19.0

### Minor Changes

-   abb1ce7: Add instance-wide baseline retention cleanup (age + keep-last) with Admin UI, scheduler, CLI and E2E coverage

### Patch Changes

-   @syngrisi/node-resemble.js@3.19.0

## 3.18.1

### Patch Changes

-   1e62228: Fix Admin CORS & Embed page scroll: allow overflow:auto on admin main content area.
    -   @syngrisi/node-resemble.js@3.18.1

## 3.18.0

### Minor Changes

-   e092c82: CORS & Embed: admin-managed credentialed cross-origin Accept (e.g. from Jenkins Allure) without sharing an API key.

    -   **Admin → CORS & Embed**: enable flag, allowed origins, credentials, session `SameSite` (`lax`|`none`), CSRF requirement, Accept roles/statuses, optional CSP `frame-ancestors`
    -   **API**: `GET/PUT /v1/cors-embed`, `GET /v1/cors-embed/csrf`, `POST /v1/cors-embed/prepare-cookie`, `GET /v1/cors-embed/status`
    -   **Middleware**: production credentialed CORS + CSRF for allowlisted origins; session cookie upgrade when `sameSite=none`
    -   **Accept guard**: cross-origin Accept limited to configured roles and check statuses / fail reasons
    -   **Docs**: `docs/CORS_EMBED.md`; e2e coverage under `INTEGRATION/cors_embed` and `AP/settings/cors_embed_ui`
    -   **Fix**: clear `base_filter` atomically when changing navbar Group by (stale run filter after regrouping)

### Patch Changes

-   @syngrisi/node-resemble.js@3.18.0

## 3.17.0

### Patch Changes

-   @syngrisi/node-resemble.js@3.17.0

## 3.16.1

### Patch Changes

-   d55a011: Fix: accepting from the "AI match / similar" view no longer accepts the whole
    test. When the grid is filtered to a subset of checks (similar/AI-match, or a
    triage `_idIn` set), the bulk "accept tests" action now accepts only those
    displayed checks — the server-side `test.accept` takes an optional `checkIds`
    filter (`PUT /v1/tests/accept/:id` body), and the UI passes the currently
    filtered check ids. With no filter, the whole test is accepted as before.
    -   @syngrisi/node-resemble.js@3.16.1

## 3.16.0

### Minor Changes

-   2aeeb17: RCA (Root Cause Analysis) is now a persistent admin setting. Admins can toggle
    it from **Admin → Settings** without a restart (default OFF). The `SYNGRISI_RCA`
    environment variable still takes priority when set: the toggle is then locked
    and shows a "Set by SYNGRISI_RCA" badge with an explanatory note. `SYNGRISI_RCA`
    is read directly from the environment (no longer a strict envalid var, so an
    empty value no longer crashes the server).

    Settings UX cleanup: boolean settings now show a single toggle (the redundant
    second "enabled" switch is gone) and each setting card has a "?" help icon that
    reveals its description on click.

### Patch Changes

-   @syngrisi/node-resemble.js@3.16.0

## 3.15.1

### Patch Changes

-   601daff: Fix a 500 (`StrictPopulateError`) on list endpoints when a client sends a
    populate path that isn't in the target model's schema. The invalid `groupBy`
    URL value `Tests` fell through to the default populate `suite,app,test,...`,
    which was sent to the tests resource (no `test` path) and crashed the grouping
    panel with "Request failed with status 500". The pagination plugin now skips
    populate paths not present in the schema (`strictPopulate: false`) instead of
    throwing.
    -   @syngrisi/node-resemble.js@3.15.1

## 3.15.0

### Minor Changes

-   1580922: Security & correctness hardening batch (audit-driven):

    -   **Security**: stop leaking password/salt/apiKey hashes from `GET /v1/users`;
        scope share tokens to their own check (fix IDOR across DOM snapshots, baseline
        history and the `/snapshoots` static dir); opt-in webhook SSRF protection
        (`SYNGRISI_WEBHOOK_SSRF_PROTECTION`, default off) + no more `secret` leak on
        webhook registration; reject Mongo operator-injection / bound the name regex on
        the AI checks endpoint; prevent Zip-Slip in admin data restore; default SAML
        assertion/response signature verification on (opt-out via env), production
        `secure` session cookie + HSTS, tightened CSP.
    -   **Bug fixes**: snapshot image files are now actually removed on the last
        reference (were leaking on disk); check removal deletes actual/diff snapshots by
        their own field; database restore takes a pre-restore safety backup and rolls
        back on failure, with an atomic job-admission lock (no more destructive
        drop-before-import).
    -   **Quality/tooling**: server unit tests wired into a runnable `test:server` +
        root `verify` + CI job; characterization tests for critical/destructive paths;
        UI fixes (JSON.parse guard, memoization, real LRU image cache, RCA cancellation);
        auth middleware fully type-checked (`@ts-nocheck` removed); ~17 MB of dead code
        removed; controller→service layering for auth/client/baseline controllers.

### Patch Changes

-   Updated dependencies [67f3c32]
    -   @syngrisi/node-resemble.js@3.15.0

## 3.14.1

### Patch Changes

-   2355e71: Add UI e2e coverage and documentation for baseline promotion and per-project retention.

    -   E2E: run-kebab promotion flow (promote → confirm → main gets its own accepted baseline) and a Project settings UI scenario that persists retention on the App document.
    -   Docs: a "Promoting baselines on merge" section in `BRANCH_BASELINES.md` and a new `RETENTION.md`, both linked from the README.
    -   @syngrisi/node-resemble.js@3.14.1

## 3.14.0

### Minor Changes

-   c1a0f17: Add baseline promotion and per-project retention.

    -   **Baseline promotion on merge**: promote a feature branch's accepted baselines to the project's main branch via a new `POST /v1/baselines/promote` endpoint (accepts `{runId}` or `{app, fromBranch, toBranch?}`, CI-callable with an API key) and a "Promote baselines to main" action in the run kebab menu.
    -   **Per-project retention**: auto-delete old checks per project, configured in Admin → Settings → Project settings (`retentionEnabled` / `retentionDays`). The cleanup scheduler now also runs per-project retention on top of the instance-wide policy.

### Patch Changes

-   c1a0f17: Add an official `syngrisi-status` composite GitHub Action (poll `/v1/tests?filter={"run":...}` and gate the job on Passed/Failed/New) plus an example reusable workflow, and document the two-piece CI setup (server-side `commit` status via `startTestSession`, CI-side poll-and-gate) in a new `docs/CI.md` guide linked from the README.
    -   @syngrisi/node-resemble.js@3.14.0

## 3.13.0

### Minor Changes

-   2c52b07: Admin UI unification: a shared page header (icon + title + description) across all admin pages; boolean settings now use a single Switch instead of a select+checkbox; the Users list is a proper table with Add/Edit/Delete modals (matching the Webhooks page) instead of an always-editable input grid, and no longer shows raw Id/Password columns. The main results grid hides the low-value Id column by default (still toggleable), renders Viewport as plain text to match the other meta cells, and aligns the "running" status color with the run rings.

### Patch Changes

-   @syngrisi/node-resemble.js@3.13.0

## 3.12.0

### Minor Changes

-   7554935: Check Details three-dots menu gains "Open in Baselines" (jump to the baselines grid filtered by the check's name) and "Time machine" (open the baseline history modal inline). The branch-baseline fallback is now explicit opt-in via a `branchFallbackEnabled` toggle (default off), with its settings moved from the AI page into a new "Project settings" tab under Admin → Settings. Adds a `run.finished` webhook event, fired when a run's last test finishes. Fixes the Delete Baseline modal's "N checks" link, which pointed at a non-existent `/checks` route (now `/checks-list?baselineId=…`, with ChecksList able to filter by baseline).

### Patch Changes

-   @syngrisi/node-resemble.js@3.12.0

## 3.11.0

### Minor Changes

-   6124cd0: Add a baseline "time machine": a history slider over a check's accepted baselines (`GET /v1/baselines/history`), with an optional AI-generated one-line summary of what changed between two consecutive baselines (`POST /v1/baselines/history-summary`, reusing the configured AI triage provider; degrades to a plain slider when no provider is configured). New "History" action on the Baselines table opens a modal with the slider and prev/next controls.
-   6124cd0: Add read-time baseline fallback to a project's configured main branch: when a check on another branch has no accepted baseline of its own, it is now compared against the main branch's accepted baseline instead of landing as `new`/`not_accepted`. Configure it per project via the new `mainBranch` field (Admin → AI → Projects settings, or `PATCH /v1/app/:id/triage-policy`). Accepting stays branch-scoped — a check's own branch still gets its own baseline on accept. Empty/unset `mainBranch` preserves today's behavior.
-   6124cd0: Add GitHub commit-status integration: an optional `commit` param on `startSession` (SDKs and core-api) is persisted on the Run, and a session's outcome (pending/success/failure) is reported back to GitHub via `POST /repos/{owner}/{repo}/statuses/{sha}` with a deep link to the run's grid. Configure via `SYNGRISI_GITHUB_TOKEN`, `SYNGRISI_GITHUB_REPO`, `SYNGRISI_PUBLIC_URL` (and optional `SYNGRISI_GITHUB_API_URL`); dormant (zero requests) unless all of these plus a run's `commit` are set. See `docs/environment_variables.md`.
-   6124cd0: "Private AI" out of the box: `docker compose --profile ai up` now brings up a bundled Ollama service with a vision model (`OLLAMA_MODEL`, default `gemma4:12b`) for AI Triage — zero API keys, zero screenshot egress. The model is pulled by a one-shot `ollama-pull` helper into a persistent named volume, so the Ollama healthcheck never blocks on a multi-GB download. The triage provider can now also be seeded from env via `SYNGRISI_AI_TRIAGE_PROVIDER_JSON` (raw JSON: `type`, `baseUrl`, `apiKey`, `model`, …), which is applied to the `ai_triage_provider` setting on startup with env-over-admin precedence — headless/CI provisioning without touching the admin UI. Documented in `docs/AI_FEATURES.md` ("Private AI with Ollama").
-   6124cd0: Add webhooks management: a CRUD API (`GET/POST/PATCH/DELETE /v1/webhooks`) and admin UI to register, enable/disable and delete webhooks on top of the existing delivery engine, plus a new `test.finished` event fired when a test session ends. See `packages/syngrisi/docs/WEBHOOKS.md`.

### Patch Changes

-   082150f: Server hardening: reject unknown Mongo operators in client-supplied filters (blocks NoSQL operator injection such as `$where`/`$expr`), make AI Triage and AI Match background schedulers safe for multi-instance deployments via atomic per-check claims with a lease, and replace synchronous `fs` calls in request paths with `fs.promises`.
    -   @syngrisi/node-resemble.js@3.11.0

## 3.10.1

### Patch Changes

-   6d10847: CI no longer runs E2E tests by default. E2E on CI is now opt-in and runs only when the pushed HEAD commit message carries the explicit run-e2e opt-in marker (or via the manual "E2E Tests" workflow). Running E2E locally before merging/releasing is required instead. Documentation updated accordingly.
-   1f7b14d: Add a help "?" icon with a detailed hover tooltip to each comparison mode in the match-type selector, explaining how Pixel Perfect, Tolerant, Ignore Anti-aliasing and Ignore Colors actually work.
    -   @syngrisi/node-resemble.js@3.10.1

## 3.10.0

### Minor Changes

-   9b6729d: Add a true pixel-to-pixel comparison mode and make it the default

    The default comparison mode (`matchType: 'nothing'`, previously labelled **Standard**) now performs an **exact, zero-tolerance** pixel-to-pixel comparison and is labelled **Pixel Perfect** in the UI. The previous behaviour — which tolerated differences up to ±16 per colour channel despite being called "Standard" — is still available as a new **Tolerant** mode (`matchType: 'tolerant'`).

    -   `node-resemble.js` gains an `exact()` method (all tolerances set to 0). `ignoreNothing()` keeps its ±16 behaviour and now backs the Tolerant mode.
    -   Baseline match-type options: `nothing` (Pixel Perfect, exact, default), `tolerant` (allow minor per-pixel differences), `antialiasing`, `colors`.

    ⚠️ **Behaviour change (no data migration):** existing baselines with `matchType: 'nothing'` (or unset) are now compared strictly. Renders that previously passed thanks to the ±16 tolerance may start reporting differences, and reported diff percentages go up (so more checks exceed the 5% ceiling under which the diff-highlight tool is offered). To restore the old leniency for a baseline, switch its match type to **Tolerant**.

### Patch Changes

-   Updated dependencies [9b6729d]
    -   @syngrisi/node-resemble.js@3.10.0

## 3.9.2

### Patch Changes

-   a87f626: Harden the AI Triage / RCA subsystem and fix several admin-panel bugs

    Security and reliability:

    -   Require authentication and the admin role, and validate the request body with a strict schema, on `PATCH /v1/app/:id/triage-policy`; require authentication on `GET /v1/app` (both were previously reachable without auth).
    -   Escape user- and DB-derived data rendered into the `/ai/*` HTML views (reflected and stored XSS).
    -   Scope the `OPENAI_API_KEY` / OpenAI base URL to the openai provider only, so they no longer leak to Anthropic, Gemini, or a custom-baseUrl provider.
    -   Stop reflecting raw upstream response bodies from the AI provider "Test connection" check.
    -   Make the AI Triage queue "restart all" asynchronous (re-queues via the background scheduler instead of blocking the HTTP request), and retry transient provider failures a bounded number of times instead of permanently marking a check failed.

    Admin panel:

    -   Confirm before restoring the database and before deleting a backup job, and guard those action buttons against double-submit.
    -   "Test connection" no longer sends the masked `***` API-key placeholder; the server backfills the stored key.
    -   Keep the user row in edit mode until a save succeeds and resync the row with server state on refetch.
    -   Resync the settings and plugin-settings forms with server state; use a proper numeric input instead of forcing an empty value to `0`; remove leftover debug logging.
    -   Confirm before discarding unsaved AI Triage edits when switching projects, and disable window-focus refetch that could silently overwrite them; use stable keys for the verdict/example rows.
    -   Add `rel="noopener noreferrer"` to the external documentation link and fix the log-refresh pluralization.
    -   @syngrisi/node-resemble.js@3.9.2

## 3.9.1

### Patch Changes

-   22242d8: Clarify the two AI Triage switches in the admin panel

    The global master switch (Settings tab) is now labelled "Enable AI Triage (whole instance)" with a description explaining it controls the feature and its UI controls instance-wide. The per-project switch (Projects settings tab) is now labelled "Auto-triage for this project" with a description noting it auto-classifies new failed checks and requires AI Triage to be enabled instance-wide. This removes the confusion where toggling the per-project switch appeared to do nothing to the toolbar controls.

    -   @syngrisi/node-resemble.js@3.9.1

## 3.9.0

### Minor Changes

-   f0fcb4c: AI Triage gating, preview card menu and Backup page fix

    -   **AI Triage gating**: the "Filter by AI verdict" toolbar control and the "Run AI triage" button in Check Details are now hidden when AI triage is globally disabled. The global `ai_triage_enabled` flag is exposed via `GET /settings/public` so the UI can react to it.
    -   **Preview card menu**: each check preview card now has a three-dots menu in its title with "AI Match" (find similar checks) and "Delete baseline".
    -   **Backup page**: fixed column/value misalignment in the Job History table on the Data Management page.

### Patch Changes

-   @syngrisi/node-resemble.js@3.9.0

## 3.8.0

### Minor Changes

-   76c9fd2: Check Details, RCA and reporting improvements

    -   **RCA panel**: controls moved into a dedicated panel toolbar (wireframe toggle + change-stats badges), full light/dark theme support, neutral (non status-colored) Issues / All Changes tabs, and a fix for the wireframe overlay being hidden behind the screenshot. New icons for the RCA toggle (microscope) and the wireframe toggle.
    -   **Copy check info**: a button in the Check Details header copies a Markdown summary (status, project/suite/test/run, resolution, browser, OS, branch, diff %, id, deep link) to the clipboard.
    -   **Download screenshots**: a Check Details menu item saves the actual / baseline / diff images as PNG files named after the check.
    -   **Toolbar layout**: the three-dots menu moved to the far right, the RCA toggle restyled to match the other toolbar icons, and RCA / AI Match / Triage grouped together without dividers.
    -   **Run report API**: new `GET /ai/report/:runId` endpoint returning an aggregated run report (run metadata, status breakdown, diff summary, and the tests with their checks).

-   79adf9b: RCA bug fixes and panel polish

    -   **Empty baseline**: a check whose baseline DOM is empty/degenerate (e.g. a cleared `<body>`) now reports its added/removed elements instead of "No DOM changes detected".
    -   **Issue aggregation**: many similar structural changes are grouped into a single issue card (e.g. "4 elements added (div)", "9 elements moved or resized") instead of one near-identical card per element.
    -   **Stats badges**: the RCA panel now shows geometry and content/text badges so the per-type counts reconcile with the total.
    -   **Panel layout**: stats on the left and the wireframe toggle on the right of the panel toolbar, theme-aware light/dark, neutral Issues/All Changes tabs, the severity icon color matches its badge, long XPaths are truncated to one line with the full path on hover, and the expanded issue/change card is highlighted.
    -   **Wireframe overlay** is now actually visible (it was rendering but at a near-invisible opacity).

### Patch Changes

-   @syngrisi/node-resemble.js@3.8.0

## 3.7.0

### Minor Changes

-   [`5d849c4`](https://github.com/syngrisi/syngrisi/commit/5d849c4b260e71f13ae11d68d368042dde39a07e) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - AI Match (Beta): from one failed check, find the same visual change across the other failed checks in the same run — other resolutions **and** other browsers (not limited to cross-resolution). The Check Details modal gains an "AI Match" icon that leaves the modal and filters the main grid to the ranked cluster, auto-expanded, each check showing a `~NN%` similarity score; the active filter appears as a compact, resettable badge inside the quick filter. Matching is 100% local — a lightweight Lab colour-histogram change descriptor, no ML model and no network — computed per check in the background and ranked by cosine distance. Configurable per project: a match threshold under Admin → AI → Projects settings (a new tab housing the per-project triage and AI Match settings). Off by default.

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.7.0

## 3.6.0

### Minor Changes

-   [#35](https://github.com/syngrisi/syngrisi/pull/35) [`8d3260a`](https://github.com/syngrisi/syngrisi/commit/8d3260ab85219d33fdd9b1c0677ce26cb137e753) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - AI Triage (Beta): vision-LLM classification of failed checks with per-project config (off by default), per-verdict labels/colors/icons, confidence threshold with Unknown masking, auto-accept policy, in-progress badge, dedicated Admin → AI page, and a background scheduler. Providers: OpenAI-compatible (incl. self-hosted Ollama/vLLM), Anthropic, Gemini. "Test connection" is now a lightweight reachability check (provider/model ping, 15s timeout) instead of a full classification, so it no longer hangs on slow local models. Provider form gained temperature / max tokens / request timeout with inline help popovers; grid check-status is shown as icons without badge chrome. Verdict filtering supports selecting multiple verdicts (checkboxes), hides tests that have no matching check, and clicking a verdict badge filters the current run by that verdict. Per-project prompt customization: a full system-prompt override (with "reset to default" and inline help) and few-shot example images mapped to verdicts that the model sees before the actual check. The default prompt was sharpened with explicit visual-evidence criteria per verdict and a 0–10 confidence rubric. The prompt editor always shows the effective prompt (the default when not overridden), and prompts support {{placeholders}} (checkName, testName, suiteName, appName, viewport, browser, os, branch, diffPercent, failReasons, status, verdicts, …) substituted with each check's real values at triage time. Failed checks are enqueued for analysis immediately (the scheduler is kicked on creation, with the poller as a fallback). The Admin → AI page has a Queue tab: failed checks grouped by run with manual restart / cancel (per check and per run); cancelling stamps a reserved "cancelled" verdict.

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.6.0

## 3.5.1

### Patch Changes

-   [`a7a3124`](https://github.com/syngrisi/syngrisi/commit/a7a31241435514d1916d653cb3a49cb7993654d9) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Update all dependencies to their latest versions across the monorepo (mongoose 9, vite 8, typescript 6, playwright-bdd 9, react 19.2.7, sharp 0.35, babel 8, jasmine 6, connect-mongo 6, @wdio/\* 9.29, zod 4.4, and more). No public API changes. eslint held at 9.x (eslint 10 drops legacy .eslintrc support) and lint-staged held at 16.x (17 requires Node >=22.22.1).

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.5.1

## 3.5.0

### Minor Changes

-   [`87a70ab`](https://github.com/syngrisi/syngrisi/commit/87a70abbeaec6e9d98e6907a20625ab84165a6ee) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Add status toggles to the main table quick filter.

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.5.0

## 3.4.8

### Patch Changes

-   [`d5b9bcd`](https://github.com/syngrisi/syngrisi/commit/d5b9bcdcc5aa9396fb2387343e420cdf10a89395) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - feat(ui): preserve zoom and pan when switching between simple views (actual / expected / diff). Also simplifies `loadRegionsData` by removing dead snapshot code that re-serialized the same state twice.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.8

## 3.4.7

### Patch Changes

-   [`f7c19b3`](https://github.com/syngrisi/syngrisi/commit/f7c19b38111f813eb3dd66bfc907e7b1398f737e) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - test(e2e): tag flaky `Auto regions - save and verify persistence` scenario so it runs in the dedicated flaky pool with retries instead of failing the main parallel suite

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.7

## 3.4.6

### Patch Changes

-   [`6d16f8d`](https://github.com/syngrisi/syngrisi/commit/6d16f8da248a12bf270ebb9c99b7bac9f67f3929) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix: use diffId.filename for diff view detection, guard panToCanvasWidthCenter against null images, allow small tolerance threshold values

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.6

## 3.4.5

### Patch Changes

-   [`2d6b4e1`](https://github.com/syngrisi/syngrisi/commit/2d6b4e1ce0de799838526716fec7e0b9c06f547b) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix: default failed check modal to diff view, adjust light theme check card surface, fix e2e noRetry param in app-server fixture

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.5

## 3.4.4

### Patch Changes

-   [`886416a`](https://github.com/syngrisi/syngrisi/commit/886416aaccc2e14c8bf4d5548795ba97aa4a260d) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix(ui): improve accept icon contrast in dark theme

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.4

## 3.4.3

### Patch Changes

-   [`420a239`](https://github.com/syngrisi/syngrisi/commit/420a23963c39d5ecda4bbcaa6a77bc55d8104aca) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Stabilize Mantine Combobox select: add native DOM change listener to SafeSelect for reliable Playwright interaction. Fixes all group-by related E2E failures and reduces flaky tests from 22 to 4.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.3

## 3.4.2

### Patch Changes

-   [`e26c0d3`](https://github.com/syngrisi/syngrisi/commit/e26c0d3ba9efb94888548729811e62cd0e200a29) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Fix E2E select step regression: simplify Mantine Combobox handling to not break native select elements. Fix navbar group-by visibility selectors.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.2

## 3.4.1

### Patch Changes

-   [`81637a9`](https://github.com/syngrisi/syngrisi/commit/81637a9db0a5d28216532c37c4ed17d4c38f70ad) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Fix Mantine Combobox select interaction in E2E test steps. Handle both native select and Mantine Combobox input for group-by, filter, and other select components.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.1

## 3.4.0

### Minor Changes

-   [#24](https://github.com/syngrisi/syngrisi/pull/24) [`a9fcff8`](https://github.com/syngrisi/syngrisi/commit/a9fcff8cb03680a54b6088e318db1d3449afbdde) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Major frontend dependency updates

    -   Mantine UI: 5 → 9 (complete migration across 150+ files)
    -   React: 18 → 19
    -   TanStack React Query: 4 → 5
    -   React Router: 6 → 7 (react-router-dom → react-router)
    -   Replaced react-icons with @tabler/icons-react
    -   Replaced use-query-params with custom useSearchParams-based hook
    -   Removed ESLint legacy config from ui-app (unified with root ESLint 9)

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.4.0

## 3.3.1

### Patch Changes

-   [#22](https://github.com/syngrisi/syngrisi/pull/22) [`ddcccee`](https://github.com/syngrisi/syngrisi/commit/ddccceed9dc0cb340cbb1a22ac1f586957a6e5be) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Update frontend dependencies: TypeScript 4.9→5.9, Vite 6→7, date-fns 2→4, react-icons 4→5, react-error-boundary 3→4, and minor/patch updates across all packages. Fix outdated documentation paths and remove deprecated WDIO references.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.3.1

## 3.3.0

### Minor Changes

-   [#20](https://github.com/syngrisi/syngrisi/pull/20) [`4f898d3`](https://github.com/syngrisi/syngrisi/commit/4f898d36e51c2f06d9fe3c2163cd7eb4c0731af8) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Optimize React frontend performance: memoization, code splitting, and lazy rendering

    -   Add React.memo to key components (Row, Check, RunItem, SuiteItem, BaseItemWrapper, Header) to prevent cascade re-renders
    -   Add useCallback/useMemo for stable function references and computed values
    -   Code-split CheckDetails (with fabric.js) into lazy-loaded chunk, reducing main bundle from 585KB to 147KB (-75%)
    -   Lazy-load ChecksList route
    -   Conditionally render Checks only when table row is expanded, preventing unnecessary API queries for collapsed rows
    -   Fix useMemo dependencies in useInfinityScroll

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.3.0

## 3.2.3

### Patch Changes

-   [#18](https://github.com/syngrisi/syngrisi/pull/18) [`b14aee5`](https://github.com/syngrisi/syngrisi/commit/b14aee532f87ee7c1db03b1aa77571c3ef52b303) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Fix modal refresh after recompare and stabilize request reduction related e2e flows.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.2.3

## 3.2.2

### Patch Changes

-   [`ab4989b`](https://github.com/syngrisi/syngrisi/commit/ab4989bf2b5347a2936845532d963fe0a704436c) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Fix navbar runs disappearing after table filter and page refresh

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.2.2

## 3.2.1

### Patch Changes

-   [`8801e0e`](https://github.com/syngrisi/syngrisi/commit/8801e0eea08ecb26fe1875782f5ca89e106055d0) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Add delete button for completed backup jobs in Data Management admin panel. Fix vertical scroll on the Data Management page.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.2.1

## 3.2.0

### Minor Changes

-   [`5972dc1`](https://github.com/syngrisi/syngrisi/commit/5972dc1448f8726a6c92bc34ea01efd97f546172) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Add per-check tolerance threshold via API. Tolerance can now be passed as `toleranceThreshold` (0-100%) in check params, overriding baseline tolerance for that specific check. Includes UI indicator showing tolerance source (API vs baseline), coercion fixes for form-data, and e2e test coverage.

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.2.0

## 3.1.7

### Patch Changes

-   [`64bfad8`](https://github.com/syngrisi/syngrisi/commit/64bfad8c0c3735265995700b288f45a5f98e3a5b) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Update CP header checks, refine table/header behavior in UI, and refresh MCP step metadata for E2E coverage.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.7

## 3.1.6

### Patch Changes

-   [`34aeba6`](https://github.com/syngrisi/syngrisi/commit/34aeba6aac794c4109daada6b310829e80863832) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Add navbar resize stability fixes, panel resizing support improvements, and sync MCP step definitions with updated E2E coverage.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.6

## 3.1.5

### Patch Changes

-   [`def594c`](https://github.com/syngrisi/syngrisi/commit/def594c78cf5949daf1ebdf6305858b34f2fbaae) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Stabilize JWT auth header handling and add M2M end-to-end coverage for client API endpoints.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.5

## 3.1.4

### Patch Changes

-   [#10](https://github.com/syngrisi/syngrisi/pull/10) [`d18453e`](https://github.com/syngrisi/syngrisi/commit/d18453e3020216422c071612af4e7cf1a2eba79a) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Stabilize jwt-auth validation/startup and e2e auth flows.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.4

## 3.1.3

### Patch Changes

-   [`2f215f0`](https://github.com/syngrisi/syngrisi/commit/2f215f09911772bd4afafa37b46c2647118dca57) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Fix RCA tests DOM data collection and HTTP test user creation retry logic

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.3

## 3.1.2

### Patch Changes

-   [`8fcaf5d`](https://github.com/syngrisi/syngrisi/commit/8fcaf5d3f6e3a1533c6a9f949a1cc0924f2c76dd) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Various bug fixes, UI improvements, and documentation updates.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.2

## 3.1.1

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.1

## 3.1.0

### Minor Changes

-   [`82bd4f7`](https://github.com/syngrisi/syngrisi/commit/82bd4f70168e7ac40fdde99c9610567cba179b10) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - feat(sso): add SAML IdP metadata loader and comprehensive documentation

    **SSO Enhancements:**

    -   Add automatic IdP configuration from metadata URL (`SSO_IDP_METADATA_URL`)
    -   Add `/v1/auth/sso/metadata` endpoint for SP metadata export
    -   Add `SSO_IDP_ISSUER` for IdP issuer validation
    -   Add `SSO_AUTO_CREATE_USERS` and `SSO_ALLOW_ACCOUNT_LINKING` options
    -   Add OAuth2 specific variables: `SSO_AUTHORIZATION_URL`, `SSO_TOKEN_URL`, `SSO_USERINFO_URL`, `SSO_CALLBACK_URL`

    **Documentation:**

    -   Add comprehensive SSO docs: architecture, integration guide, troubleshooting
    -   Add Okta SAML Quick Start guide
    -   Add security best practices and migration guides

    **Testing:**

    -   Add E2E tests for SSO metadata functionality

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.1.0

## 3.0.0

### Minor Changes

-   [`bfbd1c8`](https://github.com/syngrisi/syngrisi/commit/bfbd1c8b897cdf0d8806459ef84b8f435ef5be97) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - feat: add Root Cause Analysis (RCA) feature for visual regression debugging

    Server:

    -   Add DomSnapshot model for storing DOM snapshots with gzip compression
    -   Add dom-snapshot.service for DOM snapshot CRUD operations with deduplication
    -   Add new API endpoints: GET /v1/checks/{id}/dom, GET /v1/baselines/{id}/dom
    -   Add x-domdump-compressed header support for compressed DOM data
    -   All DOM operations are non-critical (wrapped in try-catch)

    UI:

    -   Add RCA panel component with DOM diff visualization
    -   Add wireframe overlay for visual element highlighting
    -   Add RCA toggle button in toolbar (keyboard shortcut: D)
    -   Display change statistics: added nodes, removed nodes, style changes
    -   Show detailed property changes (before/after values)
    -   Graceful error handling when DOM data is unavailable

    Configuration:

    -   Add SYNGRISI_DOM_SNAPSHOTS_PATH for custom DOM storage location
    -   Backward compatible: checks without DOM data work as before

### Patch Changes

-   [`11ce3ac`](https://github.com/syngrisi/syngrisi/commit/11ce3acab7660cb9952517acda6604944f8fc013) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix(ui): fix RCA panel scrolling behavior to prevent page scroll when panel scroll ends

-   [`e21daff`](https://github.com/syngrisi/syngrisi/commit/e21daffe1ac1c9d4acced4eec668d32dd4b5c6cd) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - Documented that enabling RCA requires `SYNGRISI_DISABLE_DOM_DATA=false` to send DOM snapshots.

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@3.0.0

## 2.6.1

### Patch Changes

-   Fix filter drawer layout and button visibility on smaller screens:

    -   Fix alignment of buttons in check details filter
    -   Fix filter drawer width to ensure buttons are visible on small screens
    -   Fix table and filter drawer layout to prevent overflow
    -   Increase filter drawer z-index and padding
    -   Remove negative margin from filter scroll area

-   Updated dependencies:
    -   @syngrisi/node-resemble.js@2.6.1

## 2.6.0

### Minor Changes

-   ### Features

    -   Refactor screenshot details and view controls with improved UI/UX

    ### Bug Fixes

    -   Fix race condition in check details canvas rendering
    -   Improve check details canvas performance by updating images on existing canvas instead of re-initializing
    -   Resolve cursor display issues in canvas view
    -   Improve toolbar layout and fix navigation arrow positioning
    -   Improve ActionPopoverIcon click handling and E2E test stability

    ### Improvements

    -   Centralize retry logic in SyngrisiApi (core-api)
    -   Update seed scripts and data

### Patch Changes

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@2.6.0

## 2.5.3

### Patch Changes

-   [`246ba5e`](https://github.com/syngrisi/syngrisi/commit/246ba5e5a038d319f6dfc6d4118512f031268dc9) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix: improve ActionPopoverIcon click handling and E2E test stability

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@2.5.3

## 2.5.2

### Patch Changes

-   [`b1bff19`](https://github.com/syngrisi/syngrisi/commit/b1bff196f04216abe1c8ca7ed67e15928e5572e0) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - feat(scripts): add log streaming and background process handling to staging TUI

-   [`ab44149`](https://github.com/syngrisi/syngrisi/commit/ab4414998da764c906db7704141eec669c2fc360) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - fix(ui): replace duplicate IconWand with IconAdjustments in CheckDetails toolbar

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@2.5.2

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

-   Updated dependencies [[`e51dcd5`](https://github.com/syngrisi/syngrisi/commit/e51dcd51badbd12145916793e3ecc7e2ac004fe7)]:
    -   @syngrisi/node-resemble.js@2.5.1

## 2.5.0

### Minor Changes

-   12f95d0: Phase 3 "SDK & UI Features" release:

    -   **SDK (WDIO & Playwright)**: Add `autoAccept` option to automatically accept new baselines (driver-level and check-level)
    -   **SDK (WDIO & Playwright)**: Add `setIgnoreRegions()` method to set ignore regions on baselines programmatically
    -   **SDK (WDIO & Playwright)**: Add `Driver.Region` helper class for creating region objects
    -   **API**: Add `updateBaseline()` method to core-api for updating baseline properties
    -   **UI**: Add "Checked area only" button (bound region) to regions toolbar with keyboard shortcut (B)
    -   **UI**: Add "Auto-ignore mode" selector for choosing comparison type (Standard, Anti-aliasing, Colors)
    -   **UI**: Add keyboard shortcut (A) for adding ignore regions
    -   **Schema**: Add `ignoreRegions`, `boundRegions`, and `matchType` to baseline PUT schema

-   7694f15: feat(share): implement check sharing for anonymous read-only access

    Add ability to share check details via unique URL that allows anonymous users to view check information in read-only mode without authentication.

    **Features:**

    -   Share button in Check Details menu creates shareable links
    -   Share links provide read-only access (Accept, Remove, menu hidden)
    -   Share modal with create/copy/revoke functionality
    -   No expiration - links must be manually revoked
    -   Tokens are hashed before storage for security

    **API Endpoints:**

    -   POST /api/v1/checks/:checkId/share - Create share token
    -   GET /api/v1/checks/:checkId/share - List share tokens
    -   GET /api/v1/checks/:checkId/share/validate - Validate token (public)
    -   DELETE /api/v1/share/:tokenId - Revoke share token

### Patch Changes

-   54cc35f: Phase 1 "Quick Wins" release:

    -   **UI**: Replace navigation arrows with chevron icons for consistent toolbar styling
    -   **UI**: Add loading indicator while images are loading in CheckDetails modal
    -   **Dependencies**: Update frontend packages within semver constraints
    -   **Docs**: Fix typos in SDK documentation (singrisi -> syngrisi)
    -   **Docs**: Fix incorrect class name in wdio-sdk README (SyngrisiDriver -> WDIODriver)
    -   **Docs**: Update documentation links and license information in SDK READMEs

-   0d66761: Phase 2 "Improvements" release:

    -   **Security**: Update Vite from 3.x to 7.x to fix 10 security vulnerabilities (8 moderate, 2 low)
    -   **Security**: Update @vitejs/plugin-react to 4.x for Vite 7 compatibility
    -   **CI**: Add Playwright browser caching to speed up E2E test runs
    -   **Docs**: Improve wdio-sdk README with corrected code examples and additional API documentation
    -   **Performance**: Image preloading on test row expansion already implemented in codebase
    -   @syngrisi/node-resemble.js@2.5.0

## 2.4.1

### Patch Changes

-   [`7bd73c3`](https://github.com/syngrisi/syngrisi/commit/7bd73c374cd098258d33da453fca352ccd6aeeee) Thanks [@viktor-silakov](https://github.com/viktor-silakov)! - ### CI/E2E Improvements

    -   Add yarn and Playwright browser caching for faster CI runs
    -   Stabilize flaky E2E tests with proper waits and API synchronization
    -   Add JSON/HTML reporters and comprehensive artifact uploads
    -   Add manual E2E test workflow

    ### Docker/MongoDB

    -   Upgrade MongoDB to 8.0 with configurable version via MONGODB_VERSION env
    -   Fix healthcheck to work with auth enabled
    -   Remove obsolete docker-compose version attribute

    ### Documentation

    -   Update system requirements: Node.js v22.19.0, MongoDB 8.0

-   Updated dependencies []:
    -   @syngrisi/node-resemble.js@2.4.1
