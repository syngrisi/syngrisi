const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const crypto = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');

const ormRequire = createRequire(path.resolve(__dirname, '../../orm-pilot/package.json'));
const quickStartRequire = createRequire(path.resolve(__dirname, '../../quick-start/package.json'));

function resolvePackage(name) {
    try {
        return require(name);
    } catch {
        return quickStartRequire(name);
    }
}

const { MongoMemoryServer } = ormRequire('mongodb-memory-server-core');
const { MongoClient, ObjectId } = ormRequire('mongodb');
const { chromium } = resolvePackage('playwright');
const { PNG } = resolvePackage('pngjs');

const SERVER_ENTRY = path.resolve(
    process.argv[2]
    || process.env.SYNGRISI_SERVER_ENTRY
    || path.resolve(__dirname, '../../packages/syngrisi/dist/server/server.js'),
);

const VIEWPORT = { width: 1440, height: 950 };
const TIMED_PAIRS = 5;

function makeStorefrontPng({
    width = 160,
    height = 120,
    payButton = true,
    bannerColor = [37, 75, 220],
    accentShift = 0,
} = {}) {
    const png = new PNG({ width, height });
    const fillRect = (x0, y0, x1, y1, [r, g, b]) => {
        for (let y = Math.max(0, y0); y < Math.min(height, y1); y += 1) {
            for (let x = Math.max(0, x0); x < Math.min(width, x1); x += 1) {
                const idx = (width * y + x) << 2;
                png.data[idx] = r;
                png.data[idx + 1] = g;
                png.data[idx + 2] = b;
                png.data[idx + 3] = 255;
            }
        }
    };

    // Light background + header banner + card + total row + optional Pay button.
    fillRect(0, 0, width, height, [245, 247, 251]);
    fillRect(0, 0, width, 20, bannerColor);
    fillRect(14, 28 + accentShift, width - 14, 72 + accentShift, [255, 255, 255]);
    fillRect(20, 36 + accentShift, 48, 64 + accentShift, [220, 230, 252]);
    fillRect(56, 38 + accentShift, 132, 46 + accentShift, [20, 29, 44]);
    fillRect(56, 52 + accentShift, 112, 58 + accentShift, [82, 94, 114]);
    fillRect(14, 78, width - 14, 82, [219, 225, 235]);
    if (payButton) {
        fillRect(22, 88, width - 22, 110, [52, 70, 203]);
    }

    return PNG.sync.write(png);
}

function hashUserPasswordSync(password) {
    const salt = crypto.randomBytes(32).toString('hex');
    const derived = crypto.pbkdf2Sync(password, salt, 25000, 512, 'sha256');
    return { salt, password: derived.toString('hex') };
}

function sha512Hex(input) {
    return crypto.createHash('sha512').update(input).digest('hex');
}

function toFormData(fields) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
        form.append(key, value);
    }
    return form;
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : Math.round(sorted[mid]);
}

async function apiJson(url, expectedStatus, init = {}) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000), ...init });
    const text = await res.text();
    assert.equal(res.status, expectedStatus, `${init.method || 'GET'} ${url} expected ${expectedStatus}, got ${res.status}: ${text}`);
    return text ? JSON.parse(text) : null;
}

async function startIsolatedServer(tempDir, mongoUri) {
    const preloadPath = path.join(tempDir, 'loopback-preload.cjs');
    fs.writeFileSync(preloadPath, `
        const { Server } = require('node:net');
        const listen = Server.prototype.listen;
        Server.prototype.listen = function (port, ...args) {
            if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args);
            this.once('listening', () => process.send && process.send(this.address().port));
            return listen.call(this, 0, '127.0.0.1', ...args);
        };
    `);

    const imagesDir = path.join(tempDir, 'images');
    const domDir = path.join(tempDir, 'dom');
    const tmpDir = path.join(tempDir, 'tmp');
    const jobsDir = path.join(tempDir, 'jobs');
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(domDir, { recursive: true });
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.mkdirSync(jobsDir, { recursive: true });

    const server = fork(SERVER_ENTRY, [], {
        cwd: tempDir,
        silent: true,
        execArgv: ['--require', preloadPath],
        env: {
            ...process.env,
            NODE_ENV: 'development',
            SYNGRISI_DB_URI: mongoUri,
            SYNGRISI_APP_PORT: '3000',
            SYNGRISI_IMAGES_PATH: imagesDir + path.sep,
            SYNGRISI_DOM_SNAPSHOTS_PATH: domDir,
            SYNGRISI_TMP_DIR: tmpDir,
            SYNGRISI_ADMIN_DATA_JOBS_PATH: jobsDir,
            SYNGRISI_AUTH: 'true',
            SYNGRISI_TEST_MODE: 'false',
            SYNGRISI_DISABLE_FIRST_RUN: 'true',
            SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_DISABLE_LOGS: 'true',
            SYNGRISI_AUTH_RATE_LIMIT_MAX: '200',
            SYNGRISI_SETTINGS_SQLITE_FILE: path.join(tempDir, 'settings.sqlite'),
        },
    });

    let logs = '';
    for (const stream of [server.stdout, server.stderr]) {
        stream.on('data', (chunk) => {
            logs = (logs + chunk.toString()).slice(-4000);
        });
    }

    const closed = once(server, 'close');
    const [port] = await Promise.race([
        once(server, 'message'),
        closed.then(() => { throw new Error(`Server exited before listening:\n${logs}`); }),
        delay(30000, null, { ref: false }).then(() => { throw new Error(`Server startup timeout:\n${logs}`); }),
    ]);

    const origin = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 40; attempt += 1) {
        try {
            const res = await fetch(`${origin}/v1/auth/sso/status`, { signal: AbortSignal.timeout(2000) });
            if (res.ok) break;
        } catch {
            // Wait until routes finish initializing.
        }
        await delay(150);
    }

    return {
        origin,
        stop: async () => {
            if (server.exitCode === null) {
                server.kill('SIGTERM');
            }
            const killTimer = setTimeout(() => {
                if (server.exitCode === null) server.kill('SIGKILL');
            }, 8000);
            await closed;
            clearTimeout(killTimer);
        },
    };
}

async function seedReviewerAndLogin(origin, db) {
    const username = 'reviewer@syngrisi.local';
    const password = 'ReviewVerify!2027';
    const rawApiKey = 'REV1EW0-VERIFY0-KEY2027-0000001';
    const { salt, password: passwordHash } = hashUserPasswordSync(password);
    const now = new Date();

    await db.collection('vrsusers').updateOne(
        { username },
        {
            $set: {
                username,
                firstName: 'Review',
                lastName: 'Engineer',
                role: 'reviewer',
                salt,
                password: passwordHash,
                apiKey: sha512Hex(rawApiKey),
                provider: 'local',
                authSource: 'local',
                updatedDate: now,
            },
            $setOnInsert: {
                _id: new ObjectId(),
                createdDate: now,
            },
        },
        { upsert: true },
    );

    // Ensure Guest user exists for share-mode read access and share_enabled is active.
    const loginRes = await fetch(`${origin}/v1/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: origin,
        },
        body: JSON.stringify({ username, password }),
    });
    assert.equal(loginRes.status, 200, `Login failed: ${await loginRes.text()}`);
    const setCookie = loginRes.headers.getSetCookie?.() || [loginRes.headers.get('set-cookie')].filter(Boolean);
    const cookieHeader = setCookie.map((c) => c.split(';')[0]).join('; ');
    assert.ok(cookieHeader.includes('connect.sid='), 'Expected session cookie from /v1/auth/login');

    const settings = await apiJson(`${origin}/v1/settings/public`, 200, {
        headers: { Cookie: cookieHeader },
    });
    const shareSetting = settings.find((s) => s.name === 'share_enabled');
    assert.equal(shareSetting?.value, 'true', 'share_enabled must be true');

    return { username, password, rawApiKey, cookieHeader };
}

async function sdkCreateCheck(origin, apiKey, testId, fields, pngBuffer) {
    const hashcode = sha512Hex(pngBuffer);
    const baseFields = {
        testid: testId,
        name: fields.name,
        appName: fields.app,
        suitename: fields.suite,
        branch: fields.branch,
        viewport: fields.viewport || '160x120',
        browserName: fields.browser || 'chrome',
        browserVersion: '125',
        browserFullVersion: '125.0.0.0',
        os: fields.os || 'linux',
        hashcode,
    };

    const firstRes = await fetch(`${origin}/v1/client/createCheck`, {
        method: 'POST',
        headers: { apikey: apiKey },
        body: toFormData(baseFields),
        signal: AbortSignal.timeout(15000),
    });

    if (firstRes.status === 200) {
        return firstRes.json();
    }
    assert.equal(firstRes.status, 206, `Unexpected createCheck status ${firstRes.status}: ${await firstRes.text()}`);

    const uploadBody = toFormData(baseFields);
    uploadBody.append('file', new Blob([pngBuffer], { type: 'image/png' }), `${fields.name}.png`);
    return apiJson(`${origin}/v1/client/createCheck`, 200, {
        method: 'POST',
        headers: { apikey: apiKey },
        body: uploadBody,
    });
}

async function sdkSession(origin, apiKey, params, checks) {
    const session = await apiJson(`${origin}/v1/client/startSession`, 200, {
        method: 'POST',
        headers: { apikey: apiKey },
        body: toFormData({
            name: params.testName,
            app: params.app,
            suite: params.suite,
            branch: params.branch,
            viewport: params.viewport || '160x120',
            browser: params.browser || 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: params.os || 'linux',
            run: params.run,
            runident: params.runident,
        }),
    });

    const created = [];
    for (const checkSpec of checks) {
        const res = await sdkCreateCheck(origin, apiKey, session._id, {
            name: checkSpec.name,
            app: params.app,
            suite: params.suite,
            branch: params.branch,
            viewport: params.viewport,
            browser: params.browser,
            os: params.os,
        }, checkSpec.png);
        created.push(res);
    }

    await apiJson(`${origin}/v1/client/stopSession/${session._id}`, 200, {
        method: 'POST',
        headers: { apikey: apiKey },
        body: toFormData({}),
    });

    return { session, checks: created };
}

async function acceptBaselineViaApi(origin, cookieHeader, checkId, snapshotId) {
    return apiJson(`${origin}/v1/checks/${checkId}/accept`, 200, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            Cookie: cookieHeader,
            Origin: origin,
        },
        body: JSON.stringify({ baselineId: snapshotId }),
    });
}

async function seedDataset(origin, auth) {
    const app = 'Adoption Storefront';
    const suite = 'Checkout Visual Suite';
    const branch = 'main';

    const baselinePayPng = makeStorefrontPng({ payButton: true, bannerColor: [37, 75, 220], accentShift: 0 });
    const benign1Png = makeStorefrontPng({ payButton: true, bannerColor: [42, 82, 225], accentShift: 1 });
    const benign2Png = makeStorefrontPng({ payButton: true, bannerColor: [46, 86, 230], accentShift: 2 });
    const benign3Png = makeStorefrontPng({ payButton: true, bannerColor: [50, 90, 235], accentShift: 3 });
    const criticalMissingPayPng = makeStorefrontPng({ payButton: false, bannerColor: [37, 75, 220], accentShift: 0 });

    const privateBaselinePng = makeStorefrontPng({ payButton: true, bannerColor: [18, 120, 90], accentShift: 0 });
    const privateFailedPng = makeStorefrontPng({ payButton: false, bannerColor: [18, 120, 90], accentShift: 4 });

    // Seed in deterministic order so target-workflow-check gets the newest _id (first in Review Queue).
    const testSpecs = [
        {
            key: 'private',
            testName: 'Private Isolated Checkout Test',
            run: 'Private Baseline Run',
            runident: 'run-private',
            items: [{ name: 'private-unshared-check', basePng: privateBaselinePng, failPng: privateFailedPng }],
        },
        {
            key: 'foreign',
            testName: 'Foreign Order Summary Test',
            run: 'Release 24 Run',
            runident: 'run-release-24',
            items: [{
                name: 'foreign-check',
                basePng: makeStorefrontPng({ payButton: true, bannerColor: [60, 70, 180], accentShift: 0 }),
                failPng: makeStorefrontPng({ payButton: true, bannerColor: [60, 70, 180], accentShift: 6 }),
            }],
        },
        {
            key: 'multi',
            testName: 'Multi-Check Checkout Flow',
            run: 'Release 24 Run',
            runident: 'run-release-24',
            items: [
                { name: 'benign-1', basePng: baselinePayPng, failPng: benign1Png },
                { name: 'benign-2', basePng: baselinePayPng, failPng: benign2Png },
                { name: 'benign-3', basePng: baselinePayPng, failPng: benign3Png },
                { name: 'critical-missing-pay-btn', basePng: baselinePayPng, failPng: criticalMissingPayPng },
            ],
        },
        ...['checkout-header', 'checkout-footer', 'shipping-phone', 'shipping-tablet', 'cart-summary'].map((name, idx) => ({
            key: name,
            testName: `Single Test - ${name}`,
            run: 'Release 24 Run',
            runident: 'run-release-24',
            items: [{
                name,
                basePng: makeStorefrontPng({ payButton: true, bannerColor: [30 + idx * 10, 60, 200], accentShift: 0 }),
                failPng: makeStorefrontPng({ payButton: true, bannerColor: [30 + idx * 10, 60, 200], accentShift: 5 + idx }),
            }],
        })),
        {
            key: 'target',
            testName: 'Target Workflow Checkout Test',
            run: 'Release 24 Run',
            runident: 'run-release-24',
            items: [{
                name: 'target-workflow-check',
                basePng: makeStorefrontPng({ payButton: true, bannerColor: [90, 40, 190], accentShift: 0 }),
                failPng: makeStorefrontPng({ payButton: false, bannerColor: [90, 40, 190], accentShift: 3 }),
            }],
        },
    ];

    // Phase 1: Establish accepted baselines.
    for (const spec of testSpecs) {
        const baseRun = await sdkSession(
            origin,
            auth.rawApiKey,
            {
                testName: spec.testName,
                app,
                suite,
                branch,
                run: `${spec.run} (baseline)`,
                runident: `${spec.runident}-base`,
            },
            spec.items.map((item) => ({ name: item.name, png: item.basePng })),
        );
        for (const check of baseRun.checks) {
            await acceptBaselineViaApi(origin, auth.cookieHeader, check._id, check.actualSnapshotId);
        }
    }

    // Phase 2: Submit failing comparisons (12 failed checks total).
    const failedByKey = {};
    for (const spec of testSpecs) {
        const failRun = await sdkSession(
            origin,
            auth.rawApiKey,
            {
                testName: spec.testName,
                app,
                suite,
                branch,
                run: spec.run,
                runident: spec.runident,
            },
            spec.items.map((item) => ({ name: item.name, png: item.failPng })),
        );
        for (const check of failRun.checks) {
            assert.equal(check.status, 'failed', `Expected seeded check ${check.name} to fail`);
        }
        failedByKey[spec.key] = {
            testId: failRun.session._id,
            testName: spec.testName,
            checks: failRun.checks,
        };
    }

    const failedCheckList = await apiJson(
        `${origin}/v1/checks?${new URLSearchParams({
            filter: JSON.stringify({ status: 'failed' }),
            limit: '50',
            sortBy: '_id:desc',
            populate: 'actualSnapshotId,baselineId,diffId,test',
        })}`,
        200,
        { headers: { apikey: auth.rawApiKey } },
    );
    assert.equal(failedCheckList.totalResults, 12, 'Expected exactly 12 failed checks seeded');

    return {
        app,
        suite,
        branch,
        criticalMissingPayPng,
        failedByKey,
        allFailedChecks: failedCheckList.results,
    };
}

async function waitForDiffCanvas(page, expectedCheckId) {
    const handle = await page.waitForFunction((targetId) => {
        const current = new URL(location.href).searchParams.get('checkId');
        const view = window.mainView;
        const canvas = view?.canvas;
        if (targetId && current !== targetId) return false;
        if (!current || view?.currentView !== 'diff' || !canvas?.lowerCanvasEl?.isConnected) return false;
        const actualImg = view.actualImage?.getElement?.();
        const baselineImg = view.expectedImage?.getElement?.();
        const diffImg = view.diffImage?.getElement?.();
        const loaded = (img) => Boolean(img?.complete && img.naturalWidth > 0);
        return loaded(actualImg) && loaded(baselineImg) && loaded(diffImg)
            && canvas.getObjects().includes(view.diffImage) && !canvas.isRendering;
    }, expectedCheckId || null);
    await handle.dispose();
}

async function captureAuthStorageState(browser, origin, username, password) {
    const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    try {
        await page.goto(`${origin}/auth`);
        await page.locator('[data-test="login-email-input"]').fill(username);
        await page.locator('[data-test="login-password-input"]').fill(password);
        await Promise.all([
            page.waitForURL((url) => !url.pathname.startsWith('/auth')),
            page.locator('[data-test="login-submit"]').click(),
        ]);
        await page.locator('tr[data-row-name]').first().waitFor();
        return await context.storageState();
    } finally {
        await context.close();
    }
}

async function createShareViaUi(page, origin, expectedCheckId) {
    const dialog = page.getByRole('dialog');
    await dialog.locator('[data-test="check-details-menu"]').click();
    await page.locator('[data-test="menu-share-check"]').click();
    const createBtn = page.locator('[data-test="create-share-button"]');
    await createBtn.waitFor();

    const [shareRes] = await Promise.all([
        page.waitForResponse((res) => (
            res.url().startsWith(`${origin}/v1/share/checks/`)
            && res.url().endsWith('/share')
            && res.request().method() === 'POST'
        )),
        createBtn.click(),
    ]);
    assert.equal(shareRes.status(), 200, 'Share link creation should return 200');
    const shareData = await shareRes.json();
    if (expectedCheckId) {
        assert.ok(shareData.shareUrl.includes(`checkId=${expectedCheckId}`), 'Share URL must match opened check');
    }
    const shareInput = page.locator('[data-test="share-url-input"]');
    await shareInput.waitFor();
    const inputVal = await shareInput.inputValue();
    assert.ok(inputVal.includes(`share=${shareData.token}`), 'Share input must display the share= URL');
    return shareData;
}

async function runSinglePart1Workflow({ browser, origin, storageState, route, targetCheck, targetTestName }) {
    const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block', storageState });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    try {
        const t0 = performance.now();
        let sharedCheckId = targetCheck._id;
        let decisionType = 'mark_as_bug';

        if (route === 'results') {
            await page.goto(origin);
            await page.locator('tr[data-row-name]').first().waitFor();
            await page.locator('button[aria-label^="New status"]').click();
            await page.locator('button[aria-label^="Passed status"]').click();
            const row = page.locator('tr[data-row-name]').filter({ hasText: targetTestName }).filter({ hasText: 'Failed' }).first();
            await row.waitFor();
            await row.locator('td').nth(1).click();
            await row.locator('xpath=following-sibling::tr[1]').locator(`a[href*="checkId=${targetCheck._id}"]`).click();
            await waitForDiffCanvas(page, targetCheck._id);
            const tDiff = performance.now();

            // Test Results CheckDetails exposes AcceptButton (check-accept-icon -> check-accept-icon-confirm) inside the dialog.
            decisionType = 'accept';
            const dialog = page.getByRole('dialog');
            await dialog.locator('[data-test="check-accept-icon"]').click();
            const [acceptRes] = await Promise.all([
                page.waitForResponse((res) => (
                    res.url() === `${origin}/v1/checks/${targetCheck._id}/accept`
                    && res.request().method() === 'PUT'
                )),
                page.locator('[data-test="check-accept-icon-confirm"]').last().click(),
            ]);
            assert.equal(acceptRes.status(), 200, 'Accept decision in Test Results CheckDetails failed');
            const tDecision = performance.now();

            const shareData = await createShareViaUi(page, origin, targetCheck._id);
            const tShare = performance.now();

            assert.deepEqual(errors, [], `Page errors on results route: ${errors.join('; ')}`);
            return {
                route,
                decisionType,
                checkId: targetCheck._id,
                sharedCheckId,
                shareData,
                toFirstDiffMs: Math.round(tDiff - t0),
                toDecisionSavedMs: Math.round(tDecision - tDiff),
                toShareLinkReadyMs: Math.round(tShare - tDecision),
                totalWorkflowMs: Math.round(tShare - t0),
            };
        }

        // Review Queue route -> Failed -> Start review -> Mark as bug -> Share.
        await page.goto(origin);
        await page.getByRole('link', { name: 'Review Queue', exact: true }).first().click();
        await Promise.all([
            page.waitForResponse((res) => {
                const url = new URL(res.url());
                if (url.searchParams.get('queryID') !== 'review_queue') return false;
                try {
                    return JSON.parse(url.searchParams.get('filter') || '{}').status === 'failed';
                } catch {
                    return false;
                }
            }),
            page.getByText('Failed', { exact: true }).first().click(),
        ]);
        await page.getByText('12 to review', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Start review', exact: true }).click();
        await waitForDiffCanvas(page, targetCheck._id);
        const tDiff = performance.now();

        const [bugRes] = await Promise.all([
            page.waitForResponse((res) => (
                res.url() === `${origin}/v1/checks/${targetCheck._id}`
                && res.request().method() === 'PUT'
            )),
            page.getByRole('button', { name: 'Mark as bug', exact: true }).first().click(),
        ]);
        assert.equal(bugRes.status(), 200, 'Mark as bug in Review Queue failed');
        assert.equal((await bugRes.json()).markedAs, 'bug');
        const tDecision = performance.now();

        // Review Queue auto-advances to the next failed check in the modal; wait for its diff canvas before sharing.
        await page.waitForURL((url) => url.searchParams.has('checkId') && url.searchParams.get('checkId') !== targetCheck._id);
        sharedCheckId = new URL(page.url()).searchParams.get('checkId');
        await waitForDiffCanvas(page, sharedCheckId);
        const shareData = await createShareViaUi(page, origin, sharedCheckId);
        const tShare = performance.now();

        assert.deepEqual(errors, [], `Page errors on queue route: ${errors.join('; ')}`);
        return {
            route,
            decisionType,
            checkId: targetCheck._id,
            sharedCheckId,
            shareData,
            toFirstDiffMs: Math.round(tDiff - t0),
            toDecisionSavedMs: Math.round(tDecision - tDiff),
            toShareLinkReadyMs: Math.round(tShare - tDecision),
            totalWorkflowMs: Math.round(tShare - t0),
        };
    } finally {
        await context.close();
    }
}

async function runPart1({ browser, origin, storageState, db, dataset }) {
    const targetCheck = dataset.failedByKey.target.checks[0];
    const targetTestId = dataset.failedByKey.target.testId;
    const targetTestName = dataset.failedByKey.target.testName;

    const targetCheckObjId = new ObjectId(targetCheck._id);
    const targetTestObjId = new ObjectId(targetTestId);
    const initialCheckDoc = await db.collection('vrschecks').findOne({ _id: targetCheckObjId });
    const initialTestDoc = await db.collection('vrstests').findOne({ _id: targetTestObjId });
    const initialBaselineIds = (await db.collection('vrsbaselines').find({}, { projection: { _id: 1 } }).toArray())
        .map((row) => row._id);

    const resetState = async (preserveShareTokenId) => {
        await db.collection('vrschecks').replaceOne({ _id: targetCheckObjId }, initialCheckDoc);
        await db.collection('vrstests').replaceOne({ _id: targetTestObjId }, initialTestDoc);
        await db.collection('vrsbaselines').deleteMany({ _id: { $nin: initialBaselineIds } });
        if (preserveShareTokenId) {
            await db.collection('vrssharetokens').deleteMany({ _id: { $ne: new ObjectId(preserveShareTokenId) } });
        } else {
            await db.collection('vrssharetokens').deleteMany({});
        }
    };

    // 1 warm-up pair + 5 timed pairs.
    const warmup = [];
    for (const route of ['results', 'queue']) {
        const res = await runSinglePart1Workflow({ browser, origin, storageState, route, targetCheck, targetTestName });
        warmup.push(res);
        await resetState(null);
    }

    const runs = { results: [], queue: [] };
    let finalShare = null;

    for (let i = 0; i < TIMED_PAIRS; i += 1) {
        const order = i % 2 === 0 ? ['results', 'queue'] : ['queue', 'results'];
        for (const route of order) {
            const isLastOverall = i === TIMED_PAIRS - 1 && route === order[1];
            const res = await runSinglePart1Workflow({ browser, origin, storageState, route, targetCheck, targetTestName });
            runs[route].push({
                toFirstDiffMs: res.toFirstDiffMs,
                toDecisionSavedMs: res.toDecisionSavedMs,
                toShareLinkReadyMs: res.toShareLinkReadyMs,
                totalWorkflowMs: res.totalWorkflowMs,
            });
            if (route === 'queue') {
                finalShare = res.shareData;
            }
            const preserveId = isLastOverall && finalShare ? finalShare.shareTokenId : null;
            await resetState(preserveId);
        }
    }

    // Ensure finalShare still exists in case the last pair ran ['queue', 'results'] and results came last.
    const activeTokenDoc = await db.collection('vrssharetokens').findOne({ _id: new ObjectId(finalShare.shareTokenId) });
    if (!activeTokenDoc) {
        const extra = await runSinglePart1Workflow({ browser, origin, storageState, route: 'queue', targetCheck, targetTestName });
        finalShare = extra.shareData;
        await resetState(finalShare.shareTokenId);
    }

    const summarize = (list) => ({
        runs: list,
        medianToFirstDiffMs: median(list.map((r) => r.toFirstDiffMs)),
        medianToDecisionSavedMs: median(list.map((r) => r.toDecisionSavedMs)),
        medianToShareLinkReadyMs: median(list.map((r) => r.toShareLinkReadyMs)),
        medianTotalWorkflowMs: median(list.map((r) => r.totalWorkflowMs)),
    });

    return {
        warmupCount: warmup.length,
        timedPairs: TIMED_PAIRS,
        results: summarize(runs.results),
        queue: summarize(runs.queue),
        finalShare,
    };
}

async function runPart2({ browser, origin, auth, dataset, finalShare }) {
    const shareParsed = new URL(finalShare.shareUrl, origin);
    const sharedCheckId = shareParsed.searchParams.get('checkId');
    const rawToken = shareParsed.searchParams.get('share');
    assert.ok(sharedCheckId && rawToken === finalShare.token, 'Invalid shareUrl from Part 1');

    const sharedCheck = dataset.allFailedChecks.find((c) => c._id === sharedCheckId);
    assert.ok(sharedCheck, `Shared check ${sharedCheckId} not found in seeded checks`);

    const privateCheck = dataset.failedByKey.private.checks[0];
    const privateMeta = dataset.allFailedChecks.find((c) => c._id === privateCheck._id);
    assert.notEqual(sharedCheckId, privateCheck._id, 'Shared check must be distinct from private unshared check');

    // 1. Verify unauthenticated requests without share token are rejected.
    const unauthChecks = await fetch(`${origin}/v1/checks`, { signal: AbortSignal.timeout(10000) });
    assert.equal(unauthChecks.status, 401, 'GET /v1/checks without auth or share token must return 401');

    const unauthRoot = await fetch(`${origin}/`, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
    assert.ok([301, 302].includes(unauthRoot.status), `GET / without auth must redirect, got ${unauthRoot.status}`);
    assert.ok((unauthRoot.headers.get('location') || '').startsWith('/auth'), 'Unauthenticated / must redirect to /auth');

    // 2. Open colleague browser context with NO cookies and navigate to shareUrl.
    const colleagueContext = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block' });
    const colleaguePage = await colleagueContext.newPage();
    colleaguePage.setDefaultTimeout(15000);
    const colleagueErrors = [];
    colleaguePage.on('pageerror', (err) => colleagueErrors.push(err.message));

    try {
        await colleaguePage.goto(`${origin}${finalShare.shareUrl}`);
        assert.ok(!new URL(colleaguePage.url()).pathname.startsWith('/auth'), 'Share link must bypass /auth login redirect');
        await waitForDiffCanvas(colleaguePage, sharedCheckId);
        assert.deepEqual(colleagueErrors, [], `Colleague share view page errors: ${colleagueErrors.join('; ')}`);
    } finally {
        await colleagueContext.close();
    }

    // 3. API isolation assertions with share token (?share= and x-share-token header).
    const crossCheckQuery = new URLSearchParams({
        filter: JSON.stringify({ _id: privateCheck._id }),
        share: rawToken,
    });
    const scopedChecksViaQuery = await apiJson(`${origin}/v1/checks?${crossCheckQuery}`, 200);
    assert.equal(scopedChecksViaQuery.totalResults, 1);
    assert.deepEqual(scopedChecksViaQuery.results.map((r) => r._id), [sharedCheckId]);

    const scopedChecksViaHeader = await apiJson(
        `${origin}/v1/checks?${new URLSearchParams({ filter: JSON.stringify({ _id: privateCheck._id }) })}`,
        200,
        { headers: { 'x-share-token': rawToken } },
    );
    assert.equal(scopedChecksViaHeader.totalResults, 1);
    assert.deepEqual(scopedChecksViaHeader.results.map((r) => r._id), [sharedCheckId]);

    // Private snapshot PNG is blocked while shared snapshot PNG succeeds.
    const privateImgByQuery = await fetch(
        `${origin}/snapshoots/${privateMeta.actualSnapshotId.filename}?share=${encodeURIComponent(rawToken)}`,
        { signal: AbortSignal.timeout(10000) },
    );
    assert.ok([401, 403, 404].includes(privateImgByQuery.status), `Private snapshot leaked via ?share: ${privateImgByQuery.status}`);

    const privateImgByHeader = await fetch(
        `${origin}/snapshoots/${privateMeta.actualSnapshotId.filename}`,
        { headers: { 'x-share-token': rawToken }, signal: AbortSignal.timeout(10000) },
    );
    assert.ok([401, 403, 404].includes(privateImgByHeader.status), `Private snapshot leaked via x-share-token: ${privateImgByHeader.status}`);

    const sharedImgRes = await fetch(
        `${origin}/snapshoots/${sharedCheck.actualSnapshotId.filename}?share=${encodeURIComponent(rawToken)}`,
        { signal: AbortSignal.timeout(10000) },
    );
    assert.equal(sharedImgRes.status, 200, 'Shared check PNG must load with share token');

    // 4. All mutating endpoints attempted by unauthenticated colleague with share token must be rejected.
    const checkBefore = await apiJson(
        `${origin}/v1/checks?${new URLSearchParams({ filter: JSON.stringify({ _id: sharedCheckId }) })}`,
        200,
        { headers: { apikey: auth.rawApiKey } },
    );
    const baselineBefore = await apiJson(
        `${origin}/v1/baselines?${new URLSearchParams({ limit: '0' })}`,
        200,
        { headers: { apikey: auth.rawApiKey } },
    );

    const mutationAttempts = [
        {
            name: 'PUT /v1/checks/:id/accept',
            url: `${origin}/v1/checks/${sharedCheckId}/accept?share=${encodeURIComponent(rawToken)}`,
            method: 'PUT',
            body: { baselineId: sharedCheck.actualSnapshotId._id },
            expectedStatuses: [401, 403],
        },
        {
            name: 'PUT /v1/checks/:id',
            url: `${origin}/v1/checks/${sharedCheckId}?share=${encodeURIComponent(rawToken)}`,
            method: 'PUT',
            body: { markedAs: 'bug' },
            expectedStatuses: [401, 403],
        },
        {
            name: 'PUT /v1/tests/accept/:id',
            url: `${origin}/v1/tests/accept/${sharedCheck.test._id}?share=${encodeURIComponent(rawToken)}`,
            method: 'PUT',
            body: {},
            expectedStatuses: [301, 302, 401, 403],
        },
        {
            name: 'DELETE /v1/checks/:id',
            url: `${origin}/v1/checks/${sharedCheckId}?share=${encodeURIComponent(rawToken)}`,
            method: 'DELETE',
            expectedStatuses: [401, 403],
        },
    ];

    const mutationStatuses = {};
    for (const attempt of mutationAttempts) {
        const res = await fetch(attempt.url, {
            method: attempt.method,
            redirect: 'manual',
            headers: {
                'x-share-token': rawToken,
                ...(attempt.body ? { 'Content-Type': 'application/json' } : {}),
            },
            ...(attempt.body ? { body: JSON.stringify(attempt.body) } : {}),
            signal: AbortSignal.timeout(10000),
        });
        assert.ok(
            attempt.expectedStatuses.includes(res.status),
            `${attempt.name} with share token returned ${res.status}, expected one of ${attempt.expectedStatuses.join(',')}`,
        );
        mutationStatuses[attempt.name] = res.status;
    }

    const checkAfter = await apiJson(
        `${origin}/v1/checks?${new URLSearchParams({ filter: JSON.stringify({ _id: sharedCheckId }) })}`,
        200,
        { headers: { apikey: auth.rawApiKey } },
    );
    assert.equal(checkAfter.totalResults, 1);
    assert.equal(checkAfter.results[0].markedAs || null, checkBefore.results[0].markedAs || null);
    assert.notEqual(checkAfter.results[0].markedAs, 'bug', 'Blocked colleague PUT must not mark check as bug');
    assert.deepEqual(checkAfter.results[0].status, ['failed']);

    const baselineAfter = await apiJson(
        `${origin}/v1/baselines?${new URLSearchParams({ limit: '0' })}`,
        200,
        { headers: { apikey: auth.rawApiKey } },
    );
    assert.equal(baselineAfter.totalResults, baselineBefore.totalResults, 'Baselines must remain unchanged after blocked share mutations');

    // 5. Revoke share token as logged-in reviewer and confirm immediate invalidation.
    const revokeRes = await apiJson(`${origin}/v1/share/${finalShare.shareTokenId}`, 200, {
        method: 'DELETE',
        headers: { Cookie: auth.cookieHeader, Origin: origin },
    });
    assert.deepEqual(revokeRes, { success: true });

    const validateAfterRevoke = await apiJson(
        `${origin}/v1/share/checks/${sharedCheckId}/share/validate?${new URLSearchParams({ token: rawToken })}`,
        200,
    );
    assert.deepEqual(validateAfterRevoke, { valid: false });

    const checksAfterRevoke = await fetch(`${origin}/v1/checks`, {
        headers: { 'x-share-token': rawToken },
        signal: AbortSignal.timeout(10000),
    });
    assert.equal(checksAfterRevoke.status, 401);

    return {
        sharedCheckId,
        privateCheckId: privateCheck._id,
        unauthChecksStatus: unauthChecks.status,
        unauthRootRedirectStatus: unauthRoot.status,
        colleagueViewerImagesLoaded: true,
        colleaguePageErrors: colleagueErrors.length,
        privateSnapshotBlockedStatuses: {
            query: privateImgByQuery.status,
            header: privateImgByHeader.status,
        },
        sharedSnapshotStatus: sharedImgRes.status,
        mutationStatuses,
        revokedValid: validateAfterRevoke.valid,
    };
}

async function runPart3({ browser, origin, auth, dataset }) {
    const multi = dataset.failedByKey.multi;
    const foreign = dataset.failedByKey.foreign;
    const byName = Object.fromEntries(multi.checks.map((c) => [c.name, c]));
    const benign1 = byName['benign-1'];
    const benign2 = byName['benign-2'];
    const benign3 = byName['benign-3'];
    const critical = byName['critical-missing-pay-btn'];
    const foreignCheck = foreign.checks[0];

    // 1. Scoped group acceptance on multi-check test with checkIds=[benign1, benign2, foreignCheck].
    await apiJson(`${origin}/v1/tests/accept/${multi.testId}`, 200, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            Cookie: auth.cookieHeader,
            Origin: origin,
        },
        body: JSON.stringify({ checkIds: [benign1._id, benign2._id, foreignCheck._id] }),
    });

    const inspectIds = [benign1._id, benign2._id, benign3._id, critical._id, foreignCheck._id];
    const updated = await apiJson(
        `${origin}/v1/checks?${new URLSearchParams({
            filter: JSON.stringify({ _id: { $in: inspectIds } }),
            limit: '20',
        })}`,
        200,
        { headers: { apikey: auth.rawApiKey } },
    );
    const updatedMap = Object.fromEntries(updated.results.map((c) => [c._id, c]));

    for (const accepted of [benign1, benign2]) {
        assert.equal(updatedMap[accepted._id].markedAs, 'accepted');
        assert.equal(updatedMap[accepted._id].isCurrentlyAccepted, true, `${accepted.name} must be currently accepted`);
        assert.equal(updatedMap[accepted._id].baselineId, updatedMap[accepted._id].actualSnapshotId);
    }

    for (const untouched of [benign3, critical, foreignCheck]) {
        assert.equal(Boolean(updatedMap[untouched._id].isCurrentlyAccepted), false, `${untouched.name} must remain unaccepted`);
        assert.notEqual(updatedMap[untouched._id].baselineId, updatedMap[untouched._id].actualSnapshotId, `${untouched.name} baseline must not update to actual`);
        assert.deepEqual(updatedMap[untouched._id].status, ['failed'], `${untouched.name} must remain failed`);
    }

    // Re-submit critical-missing-pay-btn in a follow-up SDK session; it must STILL fail.
    const followUp = await sdkSession(
        origin,
        auth.rawApiKey,
        {
            testName: 'Follow-Up Critical Regression Verification',
            app: dataset.app,
            suite: dataset.suite,
            branch: dataset.branch,
            run: 'Release 24 Follow-Up Run',
            runident: 'run-release-24-followup',
        },
        [{ name: 'critical-missing-pay-btn', png: dataset.criticalMissingPayPng }],
    );
    assert.equal(followUp.checks[0].status, 'failed', 'Critical missing-Pay-button regression must still fail');

    // 2. Verify docs-src/adoption-2027/review.html confirmation guard against accidental bulk accept.
    const reviewHtmlUrl = `file://${path.resolve(__dirname, 'review.html')}`;
    const reviewContext = await browser.newContext({ viewport: VIEWPORT });
    const reviewPage = await reviewContext.newPage();
    reviewPage.setDefaultTimeout(10000);
    const reviewErrors = [];
    reviewPage.on('pageerror', (err) => reviewErrors.push(err.message));

    try {
        await reviewPage.goto(reviewHtmlUrl);
        assert.equal(await reviewPage.locator('#count').textContent(), '12 of 12 remaining');
        await reviewPage.locator('#accept').click();
        assert.equal(await reviewPage.locator('#confirm').isHidden(), false, '#accept must open confirmation step');
        assert.equal(await reviewPage.locator('#count').textContent(), '12 of 12 remaining');

        await reviewPage.locator('#cancel').click();
        assert.equal(await reviewPage.locator('#confirm').isHidden(), true, '#cancel must close confirmation step');
        assert.equal(await reviewPage.locator('#count').textContent(), '12 of 12 remaining');

        await reviewPage.locator('#accept').click();
        await reviewPage.locator('#confirm-accept').click();
        assert.equal(await reviewPage.locator('#count').textContent(), '11 of 12 remaining');
        assert.deepEqual(reviewErrors, [], `review.html errors: ${reviewErrors.join('; ')}`);
    } finally {
        await reviewContext.close();
    }

    return {
        scopedAcceptedIds: [benign1._id, benign2._id],
        untouchedFailedIds: [benign3._id, critical._id, foreignCheck._id],
        followUpCriticalCheckId: followUp.checks[0]._id,
        followUpCriticalStatus: followUp.checks[0].status,
        reviewHtmlAfterCancel: '12 of 12 remaining',
        reviewHtmlAfterConfirmOne: '11 of 12 remaining',
    };
}

async function main() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-review-verify-'));
    let mongoServer;
    let mongoClient;
    let serverHandle;
    let browser;

    try {
        mongoServer = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
        const mongoUri = mongoServer.getUri('SyngrisiReviewVerify');
        serverHandle = await startIsolatedServer(tempDir, mongoUri);

        mongoClient = new MongoClient(mongoUri);
        await mongoClient.connect();
        const db = mongoClient.db('SyngrisiReviewVerify');

        const auth = await seedReviewerAndLogin(serverHandle.origin, db);
        const dataset = await seedDataset(serverHandle.origin, auth);

        browser = await chromium.launch({
            headless: true,
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
        });
        const storageState = await captureAuthStorageState(browser, serverHandle.origin, auth.username, auth.password);

        const part1 = await runPart1({ browser, origin: serverHandle.origin, storageState, db, dataset });
        const part2 = await runPart2({ browser, origin: serverHandle.origin, auth, dataset, finalShare: part1.finalShare });
        const part3 = await runPart3({ browser, origin: serverHandle.origin, auth, dataset });

        const summary = {
            status: 'passed',
            serverEntry: SERVER_ENTRY,
            authEnabled: true,
            seededFailedComparisons: dataset.allFailedChecks.length,
            part1: {
                warmupCount: part1.warmupCount,
                timedPairs: part1.timedPairs,
                results: part1.results,
                queue: part1.queue,
            },
            part2,
            part3,
        };
        console.log(JSON.stringify(summary, null, 2));
    } finally {
        await browser?.close().catch(() => {});
        await mongoClient?.close().catch(() => {});
        await serverHandle?.stop().catch(() => {});
        await mongoServer?.stop().catch(() => {});
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
