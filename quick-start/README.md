# Local Quick Start

Run a visual check without Docker, a database service or a browser installation. From the repository root with Node.js 22.19+ and Yarn Classic, run

```sh
yarn --cwd quick-start install --frozen-lockfile
yarn --cwd quick-start start
```

The demo uses a temporary directory. It approves a sample image, changes one pixel, reports a simulated font-loading problem and restores the image. Expect **approved → passed → failed → passed**. On Node 22 the built-in SQLite driver prints an experimental warning. The standalone package pins Drizzle 1.0.0-rc.6. The main application still uses MongoDB.

## Check a real PNG

From the directory where you want the baselines, run the CLI using its path in this checkout. Review the image before approving it. Include the project, screen and viewport in the name. The name alone selects the baseline.

```sh
node quick-start/cli.cjs approve checkout-mobile before.png
node quick-start/cli.cjs check checkout-mobile after.png
node quick-start/cli.cjs history
```

The check compares decoded RGBA values exactly, up to 4 megapixels and 16 MB. No masks or tolerances apply. Exit codes are 0 for approved or passed, 1 for new or failed and 2 for input or storage errors. A second approval replaces the reference for that name. An optional fourth argument after the image supplies a JSON file with capture metadata. Missing information is reported explicitly. A finding never turns a failure into a pass.

## Hand off a baseline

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

This mode is for one local user and short trials. Keep the working directory on local disk. The manifest is the source of approved references and SQLite stores disposable history. A crash after manifest replacement can lose the corresponding history event. There is no automatic MongoDB migration. For shared access, use the [server setup](../README.md#-quick-start).

## Verify

Run `yarn --cwd quick-start test` for the portable checks. With Playwright, Chromium and @syngrisi/playwright-sdk available, run `node --test quick-start/capture.test.cjs quick-start/sdk.test.cjs` from the root.
