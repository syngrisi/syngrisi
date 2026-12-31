# Local Quick Start

## Review a page in your application

Run from your application directory with Node.js 22.19 or newer.

```sh
npx @syngrisi/quick-start https://example.com
```

The first capture downloads headless Chromium if needed. The report opens in your default browser. Inspect the screenshot, click **Approve as baseline**, then stop the viewer with Ctrl+C. Run the same command again after editing the page. Use `--no-open` to print the local link without launching a browser, or `--name cart-mobile --viewport 390x844` to check a specific layout.

Use `npx @syngrisi/quick-start check URL` for JSON output (exit 0 for a match, 1 for a new or changed image, 2 for an error). Use `npx @syngrisi/quick-start report` to review the latest capture. Run `npx @syngrisi/quick-start demo` for a self-contained example.

Approved images and the JSON manifest live in `.syngrisi/` under the working directory. Review them for sensitive data before committing. Reports and local SQLite history are ignored by Git. This single-user trial needs no database service.

## Install from a local archive

Copy the standalone archive into your application directory and keep it available for reinstalls. With Yarn Classic, run

```sh
yarn add --dev file:./syngrisi-quick-start-0.1.2.tgz
yarn syngrisi https://example.com
```

## From a Syngrisi checkout

To give another project a standalone archive, run `corepack yarn --cwd quick-start pack:standalone` from the repository root. The archive is written to `quick-start/dist/`. Verify it with `node quick-start/package-smoke.cjs quick-start/dist/syngrisi-quick-start-0.1.2.tgz`.

From the application repository, run the launcher in your Syngrisi checkout. Use Node.js 22.19+ and Corepack. Replace the example path with your own.

```sh
/path/to/syngrisi/quick-start/syngrisi
```

The first run installs pinned dependencies with Yarn Classic in the Syngrisi checkout and needs network access on a cold cache. It creates `.syngrisi/.gitignore` and `.syngrisi/state.sqlite` in the working directory. The demo needs no Docker, database service or browser installation. Use `node /path/to/syngrisi/quick-start/syngrisi` if the launcher is not executable.

The demo uses a temporary directory. It approves a sample image, changes one pixel, reports a simulated font-loading problem and restores the image. Expect **approved → passed → failed → passed**. On Node 22 the built-in SQLite driver prints an experimental warning. The standalone 0.1.2 archive bundles only the used Drizzle SQLite slice (with its Apache-2.0 license notice) so `npx` skips resolving optional peer dependencies. The main server uses MikroORM (MongoDB for shared team instances or `SYNGRISI_LOCAL_DIR` for local SQLite).

## Check a URL and approve the first image

Run from the project that should own the baselines. With the launcher on your PATH, use `syngrisi check https://example.com`. The equivalent using a checkout is

```sh
sy=/path/to/syngrisi/quick-start/syngrisi
"$sy" check https://example.com
"$sy" report
```

The first check returns `new` (exit 1). Open the printed loopback URL, inspect the screenshot, and click **Approve as baseline**. Stop the viewer with Ctrl+C. Repeat the check to compare against that exact image. A failed check does not replace the reference.

Chromium runs headless in a fresh session. The first URL check downloads the Playwright browser if missing. The default is 1280×720, scale 1, light theme, en-US and UTC. Animations are disabled for capture. Dynamic content and changes across machines can still affect results. This command captures the viewport after page load. Use the SDK for login flows or application-specific waits.

```sh
"$sy" check http://localhost:5173/cart --name cart-mobile --viewport 390x844
```

The generated name includes a hash of origin and path plus the viewport. Query strings and fragments are ignored for naming. Give different states distinct names with `--name`. A custom name fully replaces the generated key, so include the viewport if needed.

### Review saved comparisons

Both PNG and URL checks write a self-contained HTML report and a capture record under `.syngrisi/runs/`. The JSON output includes the HTML path and report ID. Open HTML directly for offline viewing, or run `"$sy" report ID` for interactive approval. Without an ID the viewer uses the latest check. The command `"$sy" approve-report ID` accepts the captured image without visiting the site again. Reopening a live report shows Approved when its capture is already the current baseline. The offline HTML preserves the original comparison. A changed baseline blocks stale approvals. Only approve a capture after reviewing it.

These reports can contain sensitive screenshots. They are ignored by Git and stay on disk until you remove them. Delete `.syngrisi/runs/` to clear reports while keeping the approved images and SQLite history. No report server runs after you stop the viewer.

## Check a real PNG

From the directory where you want the baselines, run the CLI using its path in this checkout. Review the image before approving it. Include the project, screen and viewport in the name. The name alone selects the baseline.

```sh
sy=/path/to/syngrisi/quick-start/syngrisi
"$sy" approve checkout-mobile before.png
"$sy" check checkout-mobile after.png
"$sy" history
```

The check compares decoded RGBA values exactly, up to 4 megapixels and 16 MB. No masks or tolerances apply. Exit codes are 0 for approved or passed, 1 for new or failed and 2 for input or storage errors. A second approval replaces the reference for that name. An optional fourth argument after the image supplies a JSON file with capture metadata. Missing information is reported explicitly. A finding never turns a failure into a pass.

## Hand off a baseline

Run `npx @syngrisi/quick-start status` (or `"$sy" status`) before staging files in Git. It prints a JSON summary without modifying local state: `stageFiles` and `totalGitBytes` list the exact `.syngrisi/baselines.json` and referenced `.syngrisi/baselines/<sha256>.png` files to commit, `unreferencedPngFiles` highlights superseded local PNGs to leave unstaged, and `recommendServer` turns `true` once the repository reaches 50 baselines or 5 MiB of baseline assets.

Inspect `.syngrisi/baselines.json` and the corresponding `.syngrisi/baselines/<sha256>.png` before committing them with `.syngrisi/.gitignore`. Only use non-sensitive images and names. The tool never runs Git. Previous PNGs may still exist after an update. Stage only referenced images. Keep `state.sqlite*` and run artifacts local. On a fresh checkout, the same name selects the committed reference. The local history starts empty and shows the latest 100 events. A malformed manifest or a checksum mismatch stops the check.

## Diagnose with Playwright

In a Playwright test with an existing page, capture both the screenshot and the main document's environment immediately before comparison.

```js
const { capture } = require('./quick-start/capture.cjs')
const { check } = require('./quick-start/local.cjs')
const result = check({ name: 'checkout-mobile', ...await capture(page) })
console.log(result.status, result.findings)
```

For the initial reference only, pass `approve: true` after checking the page. To inspect two existing metadata files separately, run `node scripts/adoption-diagnose.cjs before.json after.json`. Findings cover the browser and OS, viewport, scale, locale, time zone, loaded document fonts, pending or broken images and font readiness. A loaded family name cannot prove which font file rendered a particular glyph. Images outside the main document or loaded through CSS may be missing from these counts.

## Existing Playwright SDK

The optional [adapter example](sdk.test.cjs) uses the real SDK with an ephemeral localhost listener in the same process. Pass the returned URL and headers to PlaywrightDriver and close the adapter in a finally block. It accepts basic session start, PNG submission and session stop. Each SDK baseline matches the check name, viewport, browser name, operating system, app and branch. Browser version changes are reported in the findings.

Existing name-only references remain available through the CLI. The SDK reports `new` until it has a reference for the full set of fields. Review the capture, then run the adapter with `seed: true` to approve a missing SDK reference. This upgrades the manifest to version 2, so use the current CLI version to read or update it. SDK requests carry less metadata than direct capture. Advanced comparison options and the web dashboard require the full server.

This mode is for one local user and short trials. Keep the working directory on local disk. The manifest is the source of approved references and SQLite stores disposable history. A crash after manifest replacement can lose the corresponding history event. For shared access, use the [server setup](../README.md#-quick-start).

## Move approved images to the team server

Run from the application directory with a reviewed manifest. Use the Syngrisi HTTP URL, never a MongoDB connection string. If authentication is enabled, supply `SYNGRISI_API_KEY` or `SYNGRISI_AUTH_TOKEN` in the environment. Use HTTPS for remote servers. The preview sends identity fields to the selected server, without uploading images or creating sessions.

```sh
sy=/path/to/syngrisi/quick-start/syngrisi
"$sy" migrate --url http://127.0.0.1:3000
"$sy" migrate --url http://127.0.0.1:3000 --apply
```

SDK entries carry their own environment. For name-only CLI entries, supply all five extra fields on both commands. They apply to every name-only entry, so only use this form if those images share the same environment.

```sh
"$sy" migrate --url http://127.0.0.1:3000 --app Store --branch main --browser chromium --os Linux --viewport 390x844
```

Read the JSON plan before adding `--apply`. A missing reference is eligible for import. Identical PNG bytes are skipped. A conflict blocks the entire batch before any upload. Inspect the conflicting server reference in Syngrisi and resolve it manually. There is no force flag. Exit codes are 0 for success, 1 for conflicts and 2 for input or server errors.

Apply validates the files and builds a fresh plan, then uses the SDK to create and approve new checks and verifies each remote image hash. The server stores the images and tracks their references in MongoDB. History, masks and diagnostic findings stay local. Use a quiet branch. The server has no atomic batch import or lock across reviewers. Another edit, a fallback branch, prior unapproved checks or a connection error can interrupt the import after some writes. Inspect the target and repeat the preview before retrying.

The [integration check](mongo.test.cjs) verifies ten distinct approved PNGs in a fresh Git clone, after restarting the local adapter, and after replaying them into an isolated MongoDB-backed server. Each MongoDB check must use the snapshot ID approved for its own baseline. An unchanged screenshot passes, a visibly changed one fails, and a restored one passes on both targets. Changing any of the six identity fields gives a new check in both modes with the server's default settings. Comparison settings, masks, branch fallback and server-only features can change the outcome on other inputs.

## Verify

Run `yarn --cwd quick-start test` for the portable checks. With Chromium installed, run `yarn --cwd quick-start test:browser` for URL capture, error handling and live approval across restarts. With @syngrisi/playwright-sdk available, run `node --test quick-start/sdk.test.cjs` from the root.

To run the optional handoff check with the same published SDK and server versions, install its test dependencies in a temporary directory and run from the repository root. MongoDB's test launcher needs a compatible `mongod` binary and downloads it if necessary. You can use an existing binary by setting `MONGOMS_SYSTEM_BINARY`.

```sh
deps="$(mktemp -d)"
yarn --cwd "$deps" init -y
yarn --cwd "$deps" add @syngrisi/playwright-sdk@3.19.1 @syngrisi/syngrisi@3.19.1 playwright@1.66.1 mongodb-memory-server-core@12.1.0
yarn --cwd "$deps" playwright install chromium
NODE_PATH="$deps/node_modules" node --test quick-start/mongo.test.cjs
```
