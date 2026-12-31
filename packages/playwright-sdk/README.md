
# Syngrisi Playwright SDK

Syngrisi Playwright SDK, `@syngrisi/playwright-sdk` provides a simple and powerful way to integrate visual regression
testing into your Playwright tests. By using this SDK, you can send snapshots from your browser tests to the Syngrisi
server for comparison against baseline images, and easily manage visual testing sessions.

## Features

- Start and stop test sessions seamlessly within your test flows.
- Perform visual checks with automatic baseline comparison.
- Fetch baseline and snapshot data programmatically.
- Easily extendable to fit any Playwright-based testing framework.

## Installation

To install the Syngrisi Playwright SDK, run:

```bash
yarn add -D @syngrisi/playwright-sdk
```

## Base Workflow Overview

There are 3 basic steps for each test:

```mermaid
flowchart TD
    subgraph Init["0. Initialization"]
        A[new PlaywrightDriver] --> |config: page, url, apiKey| B[Setup API client]
    end

    subgraph Session["Test Session"]
        C[startTestSession] --> |params: test, app, run, branch| D[Session started]
        D --> E{Perform checks}
        E --> F[check 1]
        E --> G[check 2]
        E --> H[check N...]
        F & G & H --> I[stopTestSession]
    end

    subgraph Checks["Check Flow"]
        J[check] --> |imageBuffer, checkName| K[Send to Syngrisi]
        K --> L{Status?}
        L --> |new + autoAccept| M[acceptCheck]
        L --> |passed/failed| N[Return result]
        M --> N
    end

    Init --> Session
    Session --> Checks
```

## Usage

Set `SYNGRISI_URL` to your server URL and `SYNGRISI_API_KEY` if the server requires an API key.

```js
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PlaywrightDriver } from '@syngrisi/playwright-sdk';

test('homepage visual check', async ({ page }) => {
    const driver = new PlaywrightDriver({
        page,
        url: process.env.SYNGRISI_URL ?? 'http://localhost:3000',
        apiKey: process.env.SYNGRISI_API_KEY ?? ''
    });

    await driver.startTestSession({
        params: {
            test: 'Homepage',
            app: 'Example App',
            run: 'Visual tests',
            runident: randomUUID(),
            branch: 'main',
            suite: 'Smoke tests'
        }
    });

    try {
        await page.goto('https://example.com');
        await driver.waitForFonts();

        const result = await driver.check({
            checkName: 'Homepage',
            imageBuffer: await page.screenshot({ fullPage: true, animations: 'disabled' }),
            params: {}
        });
        const status = 'status' in result ? result.status : undefined;
        const statuses = Array.isArray(status) ? status : [status];
        expect(statuses, 'Homepage must pass its Syngrisi baseline comparison').toEqual(['passed']);
    } finally {
        await driver.stopTestSession();
    }
});
```

`check()` returns the comparison status. The Playwright test passes only when Syngrisi reports `passed`. A first check without a baseline returns `new`. Accept that snapshot in Syngrisi to establish the baseline for later comparisons. If a failure includes the `not_accepted` reason, review the pending baseline in Syngrisi. The `finally` block closes the session even if navigation, the screenshot, or the assertion fails.

### Auto-Accept Mode

When `autoAccept` is enabled, new checks (with no existing baseline) are automatically accepted as the new baseline. This is useful for:
- Initial test runs when establishing baselines
- CI/CD pipelines where human review isn't needed for new checks
- Development workflows where baselines change frequently

You can enable auto-accept at two levels:

1. **Driver level** (applies to all checks):
```js
const driver = new PlaywrightDriver({
    page: page,
    url: 'your-syngrisi-url',
    apiKey: 'your-api-key',
    autoAccept: true
});
```

2. **Check level** (overrides the driver setting for an individual check within an active session):
```js
await driver.check({
    checkName: 'Header',
    imageBuffer: await page.locator('h1').screenshot({ animations: 'disabled' }),
    params: {
        autoAccept: true // or false to disable for this check
    }
});
```

### Tolerance Threshold

Tolerance allows checks with small visual differences to pass instead of failing. Set `toleranceThreshold` (0-100%) to define the maximum acceptable mismatch percentage.

**Per-check** (overrides baseline setting for this check only):
```js
await driver.check({
    checkName: 'Header',
    imageBuffer: screenshot,
    params: {
        toleranceThreshold: 0.5 // Allow up to 0.5% pixel difference
    }
});
```

Tolerance can also be configured on the baseline via the Syngrisi UI or API (`PUT /v1/baselines/{id}`). Per-check tolerance always takes priority over baseline tolerance.

## Additional Methods

### Accept a Check

Programmatically accept a check by setting a new baseline:

```js
const result = await driver.acceptCheck({
    checkId: 'check-id-123',
    baselineId: 'baseline-id-456'
});
```

### Get Baselines

Fetch existing baselines matching criteria:

```js
const baselines = await driver.getBaselines({
    params: {
        name: 'Header',
        app: 'MyProject',
        branch: 'main'
    }
});
```

### Get Snapshots

Retrieve snapshots based on search criteria:

```js
const snapshots = await driver.getSnapshots({
    params: {
        name: 'Header',
        app: 'MyProject',
        branch: 'main'
    }
});
```

### Set Ignore Regions

Set regions to exclude from visual comparison on a baseline:

```js
// First, get the baseline
const baselines = await driver.getBaselines({
    params: {
        name: 'Header',
        app: 'MyProject',
        branch: 'main'
    }
});

// Set ignore regions (coordinates in pixels)
await driver.setIgnoreRegions({
    baselineId: baselines.results[0]._id,
    regions: [
        { left: 0, top: 0, right: 100, bottom: 50 },     // Top banner area
        { left: 200, top: 300, right: 400, bottom: 350 } // Dynamic content
    ]
});

// Or use the Region helper class
await driver.setIgnoreRegions({
    baselineId: 'baseline-id-123',
    regions: [
        new PlaywrightDriver.Region(0, 0, 100, 50)
    ]
});
```

Region coordinates:
- `left`: X coordinate of the left edge
- `top`: Y coordinate of the top edge
- `right`: X coordinate of the right edge
- `bottom`: Y coordinate of the bottom edge

### Collect DOM data for RCA

The SDK can attach a DOM dump to a check so Syngrisi can run Root Cause Analysis (RCA). Either let `check()` collect it automatically by passing `collectDom: true`:

```js
await driver.check({
    checkName: 'Header',
    imageBuffer: screenshot,
    params: { app: 'MyProject', branch: 'main' },
    collectDom: true // collects the current page DOM and sends it with the check
});
```

Or collect the dump yourself and pass it via `domDump`:

```js
const domDump = await driver.collectDomDump(); // returns the DOM tree, or null
await driver.check({
    checkName: 'Header',
    imageBuffer: screenshot,
    params: { app: 'MyProject', branch: 'main' },
    domDump
});
```

DOM collection is skipped when `SYNGRISI_DISABLE_DOM_DATA` is `"true"`.

## Environment variables

Environment variables are used to modify the behavior of the Syngrisi Playwright SDK without code changes.

Example: To set the log level to debug, use the following command:

Windows: `set SYNGRISI_LOG_LEVEL=debug`
macOS/Linux: `export SYNGRISI_LOG_LEVEL=debug`

`SYNGRISI_LOG_LEVEL` - logging level (`"trace" | "debug" | "info" | "warn" | "error"`)
`SYNGRISI_DISABLE_DOM_DATA` - disable DOM data collection for RCA (`"true" | "false"`), default: `"true"`

## Documentation

For detailed information about all available methods, parameters, and configurations, please refer to
the [Syngrisi GitHub repository](https://github.com/syngrisi/syngrisi).

## License

This project is licensed under the ISC License.

