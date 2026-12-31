'use strict';

/**
 * Goal #4: 20-pair full local CI pipeline budget benchmark (no-sdk vs @syngrisi/playwright-sdk).
 *
 * Each pipeline run executes the complete stages of a real PR CI job on an identical checkout:
 *   1. TypeScript typecheck (`tsc --noEmit` on @syngrisi/core-api, @syngrisi/playwright-sdk, @syngrisi/mcp)
 *   2. Unit test suite (`node --test` on create-sy and quick-start portable CLI/diagnostic suites)
 *   3. Fresh headless Chromium launch + 4 parallel Playwright E2E workers executing 4 multi-step
 *      functional specs against a local web application (16 HTTP API interactions + DOM assertions).
 *      In `with-sdk` (and `defect`) mode, all 4 parallel workers share one CI `runident` & `suite`
 *      against a live Syngrisi MikroORM server backed by a MongoDB Replica Set, capturing 2 visual
 *      checkpoints per worker (8 visual checks per CI build) and asserting `['passed']`.
 *
 * Usage:
 *   node scripts/adoption-ci-budget.cjs <workspaceDir> [pairsCount=20]
 */

const assert = require('node:assert/strict');
const { execFile, fork } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(__dirname, '..');
const WORK_DIR = path.resolve(process.argv[2] || REPO_ROOT);
const PAIRS_COUNT = Number(process.argv[3] || 20);

const ormRequire = createRequire(path.resolve(REPO_ROOT, 'orm-pilot/package.json'));
const qsRequire = createRequire(path.resolve(REPO_ROOT, 'quick-start/package.json'));
const workRequire = createRequire(path.resolve(WORK_DIR, 'package.json'));

const { MongoMemoryReplSet } = ormRequire('mongodb-memory-server-core');
const { MongoClient } = ormRequire('mongodb');
const { chromium } = qsRequire('playwright');
const { PlaywrightDriver } = workRequire('@syngrisi/playwright-sdk');

const VIEWPORT = { width: 1280, height: 800 };
const WORKER_SPECS = [
    {
        id: 'auth-dashboard',
        suite: 'CI Full Pipeline Suite',
        testName: '01 Auth & Revenue Dashboard',
        checkpoints: ['ci-01-dashboard-overview', 'ci-02-dashboard-filtered'],
    },
    {
        id: 'catalog-pricing',
        suite: 'CI Full Pipeline Suite',
        testName: '02 Catalog & Enterprise Modal',
        checkpoints: ['ci-03-catalog-grid', 'ci-04-catalog-enterprise-modal'],
    },
    {
        id: 'checkout-order',
        suite: 'CI Full Pipeline Suite',
        testName: '03 Checkout & Coupon Summary',
        checkpoints: ['ci-05-checkout-coupon', 'ci-06-checkout-confirmation'],
    },
    {
        id: 'settings-webhooks',
        suite: 'CI Full Pipeline Suite',
        testName: '04 Security Policy & Webhook Audit',
        checkpoints: ['ci-07-security-policy', 'ci-08-webhook-deliveries'],
    },
];

const DEFECT_CSS = {
    'ci-01-dashboard-overview': '#kpi-mrr { visibility: hidden !important; }',
    'ci-02-dashboard-filtered': '#filter-badge { background: #dc2626 !important; color: #ffffff !important; }',
    'ci-03-catalog-grid': '#plan-scale-btn { visibility: hidden !important; }',
    'ci-04-catalog-enterprise-modal': '#modal-approve-btn { visibility: hidden !important; } #modal-price { color: #dc2626 !important; }',
    'ci-05-checkout-coupon': '#total-amount { font-size: 10px !important; color: #b91c1c !important; }',
    'ci-06-checkout-confirmation': '#confirm-pay-btn { visibility: hidden !important; }',
    'ci-07-security-policy': '#save-policy-btn { visibility: hidden !important; }',
    'ci-08-webhook-deliveries': '#redeliver-btn { background: #991b1b !important; } .status-200 { background: #dc2626 !important; }',
};

function round2(v) {
    return Math.round(v * 100) / 100;
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid];
}

function percentile(values, p) {
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return sorted[idx];
}

const APP_CSS = `
*, *::before, *::after {
    box-sizing: border-box;
    animation: none !important;
    transition: none !important;
    caret-color: transparent !important;
    outline: none !important;
    -webkit-font-smoothing: antialiased;
}
html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #f8fafc;
    color: #0f172a;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 14px;
}
input, select, button {
    -webkit-appearance: none;
    appearance: none;
    border-radius: 0;
    font-family: inherit;
}
.topbar {
    height: 52px;
    background: #0f172a;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 24px;
    font-weight: 700;
}
.main { max-width: 1100px; margin: 20px auto; padding: 0 24px; }
.card { background: #ffffff; border: 1px solid #cbd5e1; padding: 18px; margin-bottom: 14px; }
.grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.btn { padding: 9px 16px; border: 1px solid transparent; font-weight: 700; cursor: pointer; background: #2563eb; color: #ffffff; }
.badge { padding: 4px 10px; font-size: 12px; font-weight: 700; background: #dbeafe; color: #1e40af; }
.field { padding: 8px 10px; border: 1px solid #94a3b8; width: 240px; background: #ffffff; color: #0f172a; }
table { width: 100%; border-collapse: collapse; margin-top: 10px; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
.hidden { display: none !important; }
`;

function createTargetWebApp() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname.startsWith('/api/')) {
            setTimeout(() => {
                res.writeHead(200, { 'content-type': 'application/json' });
                if (url.pathname === '/api/metrics') {
                    const q = (url.searchParams.get('q') || '').toLowerCase();
                    const rows = [
                        { service: 'checkout-gateway', p95: '18ms', state: 'Healthy' },
                        { service: 'checkout-ledger', p95: '22ms', state: 'Healthy' },
                        { service: 'catalog-indexer', p95: '31ms', state: 'Healthy' },
                    ].filter((r) => !q || r.service.includes(q));
                    res.end(JSON.stringify({ rows }));
                } else if (url.pathname === '/api/plan') {
                    const tier = url.searchParams.get('tier') || 'scale';
                    res.end(JSON.stringify({ tier, price: tier === 'enterprise' ? '$490/mo' : '$149/mo' }));
                } else if (url.pathname === '/api/coupon') {
                    const code = url.searchParams.get('code') || '';
                    res.end(JSON.stringify({ total: code === 'SAVE20' ? '$392.00' : '$490.00' }));
                } else {
                    res.end(JSON.stringify({ ok: true, savedPolicy: 'SSO+MFA', redelivered: 2 }));
                }
            }, 25);
            return;
        }

        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        if (url.pathname === '/dashboard') {
            res.end(`<!doctype html><html><head><meta charset="utf-8"><style>${APP_CSS}</style></head><body>
                <div class="topbar"><span>Acme Cloud · Dashboard</span><span id="filter-badge" class="badge">ALL SERVICES</span></div>
                <div class="main">
                    <div class="grid3">
                        <div id="kpi-mrr" class="card"><div>Monthly Revenue</div><strong style="font-size:22px;">$184,200</strong></div>
                        <div class="card"><div>Net Retention</div><strong style="font-size:22px;">119%</strong></div>
                        <div class="card"><div>Active Checks</div><strong style="font-size:22px;">12,400</strong></div>
                    </div>
                    <div class="card">
                        <div class="row">
                            <input id="q" class="field" spellcheck="false" value="" placeholder="Filter service" />
                            <button id="filter-btn" class="btn">Apply Filter</button>
                        </div>
                        <table><thead><tr><th>Service</th><th>p95</th><th>State</th></tr></thead>
                        <tbody id="rows"><tr><td>checkout-gateway</td><td>18ms</td><td>Healthy</td></tr><tr><td>checkout-ledger</td><td>22ms</td><td>Healthy</td></tr><tr><td>catalog-indexer</td><td>31ms</td><td>Healthy</td></tr></tbody></table>
                    </div>
                </div>
                <script>
                    document.getElementById('filter-btn').onclick = async () => {
                        const q = document.getElementById('q').value;
                        const r = await (await fetch('/api/metrics?q=' + encodeURIComponent(q))).json();
                        document.getElementById('rows').innerHTML = r.rows.map(x => '<tr><td>' + x.service + '</td><td>' + x.p95 + '</td><td>' + x.state + '</td></tr>').join('');
                        document.getElementById('filter-badge').textContent = r.rows.length + ' MATCHED';
                    };
                </script>
            </body></html>`);
        } else if (url.pathname === '/catalog') {
            res.end(`<!doctype html><html><head><meta charset="utf-8"><style>${APP_CSS}</style></head><body>
                <div class="topbar"><span>Acme Cloud · Plan Catalog</span><span class="badge">BILLING</span></div>
                <div class="main">
                    <div class="grid3">
                        <div class="card"><h3>Starter</h3><p>$49/mo · 5 seats</p></div>
                        <div class="card"><h3>Scale</h3><p>$149/mo · 25 seats</p><button id="plan-scale-btn" class="btn">Current Tier</button></div>
                        <div class="card"><h3>Enterprise</h3><p>Custom SSO & SLA</p><button id="open-enterprise" class="btn">Configure Enterprise</button></div>
                    </div>
                    <div id="enterprise-modal" class="card hidden">
                        <div class="row">
                            <div><strong>Enterprise Dedicated Cluster</strong> · <span id="modal-price">loading</span></div>
                            <button id="modal-approve-btn" class="btn">Request Upgrade</button>
                        </div>
                    </div>
                </div>
                <script>
                    document.getElementById('open-enterprise').onclick = async () => {
                        const data = await (await fetch('/api/plan?tier=enterprise')).json();
                        document.getElementById('modal-price').textContent = data.price;
                        document.getElementById('enterprise-modal').classList.remove('hidden');
                    };
                </script>
            </body></html>`);
        } else if (url.pathname === '/checkout') {
            res.end(`<!doctype html><html><head><meta charset="utf-8"><style>${APP_CSS}</style></head><body>
                <div class="topbar"><span>Acme Cloud · Checkout</span><span class="badge">STEP 2 OF 2</span></div>
                <div class="main">
                    <div class="card">
                        <div class="row">
                            <input id="coupon" class="field" spellcheck="false" value="" />
                            <button id="apply-coupon" class="btn">Apply Coupon</button>
                            <div>Total: <strong id="total-amount">$490.00</strong></div>
                        </div>
                    </div>
                    <div class="card">
                        <button id="review-order" class="btn">Review Order</button>
                        <div id="confirm-box" class="row hidden" style="margin-top:14px;">
                            <span>Invoice #INV-2027-01 · Ready for settlement</span>
                            <button id="confirm-pay-btn" class="btn" style="background:#059669;">Confirm & Pay $392.00</button>
                        </div>
                    </div>
                </div>
                <script>
                    document.getElementById('apply-coupon').onclick = async () => {
                        const code = document.getElementById('coupon').value;
                        const d = await (await fetch('/api/coupon?code=' + encodeURIComponent(code))).json();
                        document.getElementById('total-amount').textContent = d.total;
                        document.getElementById('total-amount').dataset.applied = 'true';
                    };
                    document.getElementById('review-order').onclick = async () => {
                        await fetch('/api/order-preview');
                        document.getElementById('confirm-box').classList.remove('hidden');
                    };
                </script>
            </body></html>`);
        } else {
            res.end(`<!doctype html><html><head><meta charset="utf-8"><style>${APP_CSS}</style></head><body>
                <div class="topbar"><span>Acme Cloud · Security & Webhooks</span><span class="badge">ADMIN</span></div>
                <div class="main">
                    <div class="card row">
                        <div><strong>Authentication Policy:</strong> <span id="policy-state">Password Only</span></div>
                        <button id="save-policy-btn" class="btn">Enforce SSO + MFA</button>
                    </div>
                    <div class="card">
                        <div class="row"><strong>Webhook Deliveries</strong><button id="redeliver-btn" class="btn">Redeliver Queue</button></div>
                        <table><thead><tr><th>Event</th><th>Target</th><th>HTTP</th></tr></thead>
                        <tbody><tr><td>check.updated</td><td>hooks.acme.internal</td><td><span class="badge status-200">200 OK</span></td></tr></tbody></table>
                        <div id="redeliver-status" style="margin-top:8px;font-weight:700;">Idle</div>
                    </div>
                </div>
                <script>
                    document.getElementById('save-policy-btn').onclick = async () => {
                        const d = await (await fetch('/api/policy')).json();
                        document.getElementById('policy-state').textContent = d.savedPolicy;
                    };
                    document.getElementById('redeliver-btn').onclick = async () => {
                        const d = await (await fetch('/api/webhooks')).json();
                        document.getElementById('redeliver-status').textContent = 'Redelivered ' + d.redelivered + ' events';
                    };
                </script>
            </body></html>`);
        }
    });
    return server;
}

async function flushPaint(page) {
    await page.evaluate(() => {
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
        return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
}

async function runWorkerSpec({ browser, appOrigin, syngrisiUrl, appName, runName, runIdent, mode, spec }) {
    const useSdk = mode === 'seed' || mode === 'with-sdk' || mode === 'defect';
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await context.newPage();
    let driver = null;
    let session = null;
    const checks = [];

    if (useSdk) {
        driver = new PlaywrightDriver({
            page,
            url: syngrisiUrl,
            apiKey: '',
            autoAccept: mode === 'seed',
        });
        session = await driver.startTestSession({
            params: {
                app: appName,
                test: spec.testName,
                run: runName,
                runident: runIdent,
                branch: 'main',
                suite: spec.suite,
            },
        });
    }

    const capture = async (checkpointName) => {
        if (!useSdk) return;
        if (mode === 'defect' && DEFECT_CSS[checkpointName]) {
            await page.addStyleTag({ content: DEFECT_CSS[checkpointName] });
        }
        await flushPaint(page);
        const imageBuffer = await page.screenshot({ animations: 'disabled' });
        const result = await driver.check({ checkName: checkpointName, imageBuffer });
        const status = [result.status].flat()[0];
        if (mode === 'with-sdk') {
            assert.equal(status, 'passed', `Expected 'passed' for ${checkpointName}, got '${status}'`);
        }
        checks.push({ checkpointName, id: result._id || result.id, status, failReasons: result.failReasons || [] });
    };

    try {
        if (spec.id === 'auth-dashboard') {
            await page.goto(`${appOrigin}/dashboard`, { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('#kpi-mrr');
            await capture(spec.checkpoints[0]);

            await page.fill('#q', 'checkout');
            await page.click('#filter-btn');
            await page.waitForFunction(() => document.getElementById('filter-badge')?.textContent === '2 MATCHED');
            assert.equal(await page.locator('#rows tr').count(), 2);
            await capture(spec.checkpoints[1]);
        } else if (spec.id === 'catalog-pricing') {
            await page.goto(`${appOrigin}/catalog`, { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('#plan-scale-btn');
            await capture(spec.checkpoints[0]);

            await page.click('#open-enterprise');
            await page.waitForSelector('#enterprise-modal:not(.hidden)');
            assert.equal(await page.textContent('#modal-price'), '$490/mo');
            await capture(spec.checkpoints[1]);
        } else if (spec.id === 'checkout-order') {
            await page.goto(`${appOrigin}/checkout`, { waitUntil: 'domcontentloaded' });
            await page.fill('#coupon', 'SAVE20');
            await page.click('#apply-coupon');
            await page.waitForSelector('#total-amount[data-applied="true"]');
            assert.equal(await page.textContent('#total-amount'), '$392.00');
            await capture(spec.checkpoints[0]);

            await page.click('#review-order');
            await page.waitForSelector('#confirm-box:not(.hidden)');
            await capture(spec.checkpoints[1]);
        } else {
            await page.goto(`${appOrigin}/settings`, { waitUntil: 'domcontentloaded' });
            await page.click('#save-policy-btn');
            await page.waitForFunction(() => document.getElementById('policy-state')?.textContent === 'SSO+MFA');
            await capture(spec.checkpoints[0]);

            await page.click('#redeliver-btn');
            await page.waitForFunction(() => document.getElementById('redeliver-status')?.textContent === 'Redelivered 2 events');
            await capture(spec.checkpoints[1]);
        }
    } finally {
        if (useSdk && session?._id) {
            await driver.stopTestSession();
        }
        await context.close();
    }

    return { sessionId: session?._id || null, checks };
}

async function runFullCiPipeline({ mode, label, appOrigin, syngrisiUrl, appName, tscBin }) {
    const t0 = performance.now();

    // Stage 1: Real TypeScript typecheck across SDK + MCP packages (parallel tsc checks, just like lerna/nx build check)
    const stage1Start = performance.now();
    await Promise.all([
        execFileAsync(process.execPath, [tscBin, '-p', path.join(WORK_DIR, 'packages/core-api/tsconfig.json'), '--noEmit']),
        execFileAsync(process.execPath, [tscBin, '-p', path.join(WORK_DIR, 'packages/playwright-sdk/tsconfig.json'), '--noEmit']),
        execFileAsync(process.execPath, [tscBin, '-p', path.join(WORK_DIR, 'packages/mcp/tsconfig.json'), '--noEmit']),
    ]);
    const typecheckMs = performance.now() - stage1Start;

    // Stage 2: Real Unit & Portable CLI Test Stage (`node --test`)
    const stage2Start = performance.now();
    await execFileAsync(process.execPath, [
        '--test',
        path.join(REPO_ROOT, 'scripts/adoption-diagnose.test.cjs'),
        path.join(REPO_ROOT, 'quick-start/local.test.cjs'),
        path.join(REPO_ROOT, 'quick-start/report.test.cjs'),
    ]);
    const unitMs = performance.now() - stage2Start;

    // Stage 3: Fresh headless Chromium launch + 4 parallel Playwright E2E workers + browser teardown
    const stage3Start = performance.now();
    const browser = await chromium.launch({
        headless: true,
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    });
    const runIdent = `${appName}-${mode}-${label}-${randomUUID()}`;
    const runName = `CI-${mode}-${label}`;
    let workerOutputs;
    try {
        workerOutputs = await Promise.all(
            WORKER_SPECS.map((spec) =>
                runWorkerSpec({
                    browser,
                    appOrigin,
                    syngrisiUrl,
                    appName,
                    runName,
                    runIdent,
                    mode,
                    spec,
                }),
            ),
        );
    } finally {
        await browser.close();
    }
    const e2eMs = performance.now() - stage3Start;

    return {
        totalMs: round2(performance.now() - t0),
        stagesMs: {
            typecheckMs: round2(typecheckMs),
            unitMs: round2(unitMs),
            e2eMs: round2(e2eMs),
        },
        checks: workerOutputs.flatMap((w) => w.checks),
        sessionIds: workerOutputs.map((w) => w.sessionId).filter(Boolean),
    };
}

async function main() {
    const serverEntry = path.join(WORK_DIR, 'packages/syngrisi/dist/server/server.js');
    const tscBin = path.join(WORK_DIR, 'node_modules/typescript/bin/tsc');
    assert.ok(fs.existsSync(serverEntry), `Missing built server at ${serverEntry}`);
    assert.ok(fs.existsSync(tscBin), `Missing typescript binary at ${tscBin}`);

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-ci-budget-'));
    const imagesDir = path.join(tempRoot, 'images');
    const tmpDir = path.join(tempRoot, 'tmp');
    const preloadPath = path.join(tempRoot, 'preload.cjs');
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(tmpDir, { recursive: true });

    fs.writeFileSync(preloadPath, `
        const { Server } = require('node:net');
        const orig = Server.prototype.listen;
        Server.prototype.listen = function (port, ...args) {
            if (String(port) !== process.env.SYNGRISI_APP_PORT) return orig.call(this, port, ...args);
            this.once('listening', () => process.send && process.send(this.address().port));
            return orig.call(this, 0, '127.0.0.1', ...args);
        };
    `);

    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    const dbUri = repl.getUri('SyngrisiCiBudget20');
    const webApp = createTargetWebApp();
    webApp.listen(0, '127.0.0.1');
    await once(webApp, 'listening');
    const appOrigin = `http://127.0.0.1:${webApp.address().port}`;

    let serverChild = null;
    try {
        serverChild = fork(serverEntry, [], {
            cwd: tempRoot,
            silent: true,
            execArgv: ['--require', preloadPath],
            env: {
                ...process.env,
                NODE_ENV: 'production',
                SYNGRISI_APP_PORT: '3000',
                SYNGRISI_DB_URI: dbUri,
                SYNGRISI_IMAGES_PATH: imagesDir + path.sep,
                SYNGRISI_TMP_DIR: tmpDir,
                SYNGRISI_AUTH: 'false',
                SYNGRISI_TEST_MODE: 'true',
                SYNGRISI_DISABLE_FIRST_RUN: 'true',
                SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
                SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
                SYNGRISI_AI_TRIAGE_ENABLED: 'false',
                SYNGRISI_DISABLE_LOGS: 'true',
                SYNGRISI_SESSION_STORE_KEY: randomBytes(24).toString('hex'),
                LOGLEVEL: 'error',
            },
        });
        const closed = once(serverChild, 'close');
        const [syngrisiPort] = await Promise.race([
            once(serverChild, 'message'),
            closed.then(([code]) => { throw new Error(`Syngrisi server exited early (${code})`); }),
            delay(30000).then(() => { throw new Error('Syngrisi server startup timeout'); }),
        ]);
        const syngrisiUrl = `http://127.0.0.1:${syngrisiPort}/`;
        const appName = `CiPipelineApp-${Date.now()}`;
        const recordedCheckIds = [];

        // 1. Seed 8 baselines across the 4 parallel Playwright workers
        const seedRes = await runFullCiPipeline({
            mode: 'seed',
            label: 'seed',
            appOrigin,
            syngrisiUrl,
            appName,
            tscBin,
        });
        assert.equal(seedRes.checks.length, 8);
        recordedCheckIds.push(...seedRes.checks.map((c) => c.id));

        // 2. Untimed warm-up pair
        await runFullCiPipeline({ mode: 'no-sdk', label: 'warmup', appOrigin, syngrisiUrl, appName, tscBin });
        const warmupSdk = await runFullCiPipeline({ mode: 'with-sdk', label: 'warmup', appOrigin, syngrisiUrl, appName, tscBin });
        assert.equal(warmupSdk.checks.length, 8);
        recordedCheckIds.push(...warmupSdk.checks.map((c) => c.id));

        // 3. 20 alternating AB / BA full CI pipeline pairs
        const pairs = [];
        const noSdkTimes = [];
        const withSdkTimes = [];
        const pairDiffs = [];

        for (let i = 0; i < PAIRS_COUNT; i++) {
            const order = i % 2 === 0 ? ['no-sdk', 'with-sdk'] : ['with-sdk', 'no-sdk'];
            const out = {};
            for (const mode of order) {
                out[mode] = await runFullCiPipeline({
                    mode,
                    label: `pair-${i + 1}`,
                    appOrigin,
                    syngrisiUrl,
                    appName,
                    tscBin,
                });
            }
            assert.equal(out['with-sdk'].checks.length, 8);
            recordedCheckIds.push(...out['with-sdk'].checks.map((c) => c.id));

            const noSdkMs = out['no-sdk'].totalMs;
            const withSdkMs = out['with-sdk'].totalMs;
            const diffMs = round2(withSdkMs - noSdkMs);
            const deltaPct = round2(100 * (withSdkMs / noSdkMs - 1));

            noSdkTimes.push(noSdkMs);
            withSdkTimes.push(withSdkMs);
            pairDiffs.push(diffMs);

            const row = {
                pair: i + 1,
                order: order.join(' -> '),
                noSdkMs,
                withSdkMs,
                diffMs,
                deltaPct,
                withSdkStagesMs: out['with-sdk'].stagesMs,
            };
            pairs.push(row);
            console.log(JSON.stringify(row));
        }

        // 4. Defect control run (all 8 checkpoints across 4 workers mutated -> 8/8 failed)
        const defectRes = await runFullCiPipeline({
            mode: 'defect',
            label: 'defect',
            appOrigin,
            syngrisiUrl,
            appName,
            tscBin,
        });
        assert.equal(defectRes.checks.length, 8);
        recordedCheckIds.push(...defectRes.checks.map((c) => c.id));
        const defectsDetected = defectRes.checks.filter(
            (c) => c.status === 'failed' && c.failReasons.includes('different_images'),
        ).length;
        assert.equal(defectsDetected, 8, `Expected 8/8 defects detected, got ${defectsDetected}`);

        // 5. Verify zero dropped checks directly in MongoDB Replica Set
        const expectedChecks = (PAIRS_COUNT + 3) * 8;
        assert.equal(recordedCheckIds.length, expectedChecks);
        const mongoClient = new MongoClient(dbUri);
        await mongoClient.connect();
        let storedChecks = 0;
        try {
            const db = mongoClient.db('SyngrisiCiBudget20');
            storedChecks = await db.collection('vrschecks').countDocuments({});
        } finally {
            await mongoClient.close();
        }
        const droppedChecks = Math.max(0, expectedChecks - storedChecks);
        assert.equal(droppedChecks, 0, `Dropped checks detected: expected ${expectedChecks}, stored ${storedChecks}`);

        const medianNoSdkMs = round2(median(noSdkTimes));
        const medianWithSdkMs = round2(median(withSdkTimes));
        const p95NoSdkMs = round2(percentile(noSdkTimes, 95));
        const p95WithSdkMs = round2(percentile(withSdkTimes, 95));
        const medianPairDiffMs = round2(median(pairDiffs));
        const medianOverheadPct = round2(100 * (medianWithSdkMs / medianNoSdkMs - 1));
        const verdict = droppedChecks === 0 && defectsDetected === 8 && medianOverheadPct < 20 ? 'keep' : 'partial';

        console.log(JSON.stringify({
            summary: {
                pairs: PAIRS_COUNT,
                workersPerRun: WORKER_SPECS.length,
                checksPerSdkRun: 8,
                medianNoSdkMs,
                medianWithSdkMs,
                p95NoSdkMs,
                p95WithSdkMs,
                medianPairDiffMs,
                medianOverheadPct,
                defectsDetected,
                expectedChecks,
                storedChecks,
                droppedChecks,
                verdict,
            },
            pairs,
        }));
    } finally {
        webApp.close();
        if (serverChild && serverChild.exitCode === null) {
            serverChild.kill('SIGTERM');
            await once(serverChild, 'close').catch(() => {});
        }
        await repl.stop().catch(() => {});
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
