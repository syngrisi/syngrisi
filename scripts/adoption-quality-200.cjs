'use strict';

/**
 * Goal #31: 200-screen adoption quality benchmark + AI Match Top-5 recall + labeled RCA benchmark.
 *
 * Usage:
 *   node scripts/adoption-quality-200.cjs [serverEntry]
 *
 * Default serverEntry: packages/syngrisi/dist/server/server.js
 */

const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const { createRequire, stripTypeScriptTypes } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const REPO_ROOT = path.resolve(__dirname, '..');
const ormRequire = createRequire(path.resolve(REPO_ROOT, 'orm-pilot/package.json'));
const quickStartRequire = createRequire(path.resolve(REPO_ROOT, 'quick-start/package.json'));

function resolveDependency(moduleName, preferredRequire) {
    try {
        return preferredRequire(moduleName);
    } catch {
        return require(moduleName);
    }
}

const { MongoMemoryServer } = resolveDependency('mongodb-memory-server-core', ormRequire);
const { MongoClient } = resolveDependency('mongodb', ormRequire);
const { chromium } = resolveDependency('playwright', quickStartRequire);
const { PNG } = resolveDependency('pngjs', quickStartRequire);

const VIEWPORTS = [
    { width: 360, height: 740, label: '360x740' },
    { width: 768, height: 1024, label: '768x1024' },
    { width: 1280, height: 800, label: '1280x800' },
    { width: 1440, height: 900, label: '1440x900' },
];

const TEMPLATE_COUNT = 50;
const DEFECT_TEMPLATE_COUNT = 25;
const AI_MATCH_TEMPLATE_COUNT = 5;

function round2(value) {
    return Math.round(value * 100) / 100;
}

function sha512Hex(buf) {
    return createHash('sha512').update(buf).digest('hex');
}

function writeLoopbackPreload(preloadPath) {
    fs.writeFileSync(
        preloadPath,
        [
            "'use strict';",
            "const { Server } = require('node:net');",
            'const origListen = Server.prototype.listen;',
            'Server.prototype.listen = function (port, ...args) {',
            '    if (String(port) !== process.env.SYNGRISI_APP_PORT) {',
            '        return origListen.call(this, port, ...args);',
            '    }',
            "    this.once('listening', () => {",
            '        const addr = this.address();',
            "        if (typeof process.send === 'function') {",
            '            process.send({ port: addr.port, address: addr.address });',
            '        }',
            '    });',
            "    return origListen.call(this, 0, '127.0.0.1', ...args);",
            '};',
            '',
        ].join('\n'),
    );
}

async function startSyngrisiServer({ entry, preloadPath, workDir, dbUri, imagesDir, sessionStoreKey }) {
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(imagesDir, { recursive: true });
    const normalizedImagesDir = imagesDir.endsWith(path.sep) ? imagesDir : `${imagesDir}${path.sep}`;
    const child = require('node:child_process').fork(entry, [], {
        cwd: workDir,
        silent: true,
        execArgv: ['--require', preloadPath],
        env: {
            PATH: process.env.PATH,
            NODE_ENV: 'production',
            SYNGRISI_APP_PORT: '3000',
            SYNGRISI_HOSTNAME: '127.0.0.1',
            SYNGRISI_DB_URI: dbUri,
            SYNGRISI_IMAGES_PATH: normalizedImagesDir,
            SYNGRISI_DOM_SNAPSHOTS_PATH: normalizedImagesDir,
            SYNGRISI_TMP_DIR: path.join(workDir, 'tmp'),
            SYNGRISI_ADMIN_DATA_JOBS_PATH: path.join(workDir, 'jobs'),
            SYNGRISI_AUTH: 'true',
            SYNGRISI_TEST_MODE: 'false',
            SYNGRISI_DISABLE_FIRST_RUN: 'true',
            SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
            SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
            SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_SESSION_STORE_KEY: sessionStoreKey,
            LOGLEVEL: 'error',
        },
    });

    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', (chunk) => {
            output = (output + chunk.toString('utf8')).slice(-4000);
        });
    }

    const closed = once(child, 'close');
    try {
        const [info] = await Promise.race([
            once(child, 'message'),
            closed.then(([code, signal]) => {
                throw new Error(`Syngrisi server exited early (code=${code}, signal=${signal}):\n${output}`);
            }),
            delay(30000, null, { ref: false }).then(() => {
                throw new Error(`Syngrisi server startup timed out:\n${output}`);
            }),
        ]);
        assert.equal(info.address, '127.0.0.1', `Expected loopback bind, got ${info.address}`);
        assert.ok(Number.isInteger(info.port) && info.port > 0, `Invalid port: ${info.port}`);
        return {
            child,
            closed,
            port: info.port,
            origin: `http://127.0.0.1:${info.port}`,
        };
    } catch (error) {
        await stopSyngrisiServer({ child, closed });
        throw error;
    }
}

async function stopSyngrisiServer(handle) {
    if (!handle || !handle.child) return;
    const { child, closed } = handle;
    if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
    }
    const killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
            child.kill('SIGKILL');
        }
    }, 12000);
    await closed.finally(() => clearTimeout(killTimer));
}

async function seedAdminUser(dbUri, rawApiKey) {
    const adminSeedPath = path.resolve(REPO_ROOT, 'packages/syngrisi/src/seeds/admin.json');
    const adminSeed = JSON.parse(fs.readFileSync(adminSeedPath, 'utf8'));
    const client = new MongoClient(dbUri);
    await client.connect();
    try {
        await client.db().collection('vrsusers').insertOne({
            username: adminSeed.username,
            role: adminSeed.role,
            firstName: adminSeed.firstName,
            lastName: adminSeed.lastName,
            provider: 'local',
            authSource: 'local',
            salt: adminSeed.salt,
            password: adminSeed.password,
            apiKey: sha512Hex(rawApiKey),
        });
    } finally {
        await client.close();
    }
}

function buildForm(fields) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) {
        body.append(key, String(value));
    }
    return body;
}

async function apiRequest(origin, apiPath, expectedStatus, init = {}, rawApiKey = undefined) {
    const headers = { ...(init.headers || {}) };
    if (rawApiKey !== undefined) {
        headers.apikey = rawApiKey;
    }
    const response = await fetch(`${origin}${apiPath}`, {
        signal: AbortSignal.timeout(20000),
        ...init,
        headers,
    });
    const text = await response.text();
    assert.equal(
        response.status,
        expectedStatus,
        `${apiPath} expected HTTP ${expectedStatus}, got ${response.status}: ${text.slice(0, 500)}`,
    );
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

const FLAT_CSS = `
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
    line-height: 1.4;
}
.btn, input, select, button {
    -webkit-appearance: none;
    appearance: none;
    border-radius: 0;
    font-family: inherit;
}
.shell {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
}
.topbar {
    height: 48px;
    padding: 0 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: #ffffff;
    font-weight: 700;
    flex-shrink: 0;
}
.main {
    flex: 1;
    padding: 16px;
    overflow: hidden;
}
.card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    padding: 14px;
}
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px;
}
.row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}
.badge {
    display: inline-block;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 700;
}
.btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 10px 16px;
    border: 1px solid transparent;
    font-size: 13px;
    font-weight: 700;
}
table {
    width: 100%;
    border-collapse: collapse;
}
th, td {
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid #e2e8f0;
    font-size: 12px;
}
`;

// 50 genuinely varied UI layouts across 10 domain archetypes with distinct palettes.
const ARCHETYPES = [
    'ecommerce-card',
    'checkout-form',
    'saas-kpi',
    'admin-table',
    'kanban-board',
    'pricing-tiers',
    'settings-toggles',
    'webhook-logs',
    'invoice-table',
    'modal-timeline',
];

const PALETTES = [
    { nav: '#0f172a', accent: '#2563eb', badgeBg: '#dbeafe', badgeFg: '#1e40af', surface: '#ffffff' },
    { nav: '#064e3b', accent: '#059669', badgeBg: '#d1fae5', badgeFg: '#065f46', surface: '#f0fdf4' },
    { nav: '#312e81', accent: '#7c3aed', badgeBg: '#ede9fe', badgeFg: '#5b21b6', surface: '#faf5ff' },
    { nav: '#7c2d12', accent: '#ea580c', badgeBg: '#ffedd5', badgeFg: '#9a3412', surface: '#fff7ed' },
    { nav: '#134e4a', accent: '#0d9488', badgeBg: '#ccfbf1', badgeFg: '#115e59', surface: '#f0fdfa' },
    { nav: '#831843', accent: '#db2777', badgeBg: '#fce7f3', badgeFg: '#9d174d', surface: '#fdf2f8' },
    { nav: '#1e293b', accent: '#0284c7', badgeBg: '#e0f2fe', badgeFg: '#075985', surface: '#f0f9ff' },
    { nav: '#3f6212', accent: '#65a30d', badgeBg: '#ecfccb', badgeFg: '#3f6212', surface: '#f7fee7' },
    { nav: '#4c1d95', accent: '#9333ea', badgeBg: '#f3e8ff', badgeFg: '#6b21a8', surface: '#faf5ff' },
    { nav: '#713f12', accent: '#d97706', badgeBg: '#fef3c7', badgeFg: '#92400e', surface: '#fffbeb' },
];

// Deterministic defect mutations for templates 0..24.
// Templates 0..4 have distinct chromatic signatures for cross-viewport AI Match verification.
function getDefectCss(templateIndex) {
    if (templateIndex === 0) {
        return '#media-box { background: #dc2626 !important; color: #ffffff !important; }';
    }
    if (templateIndex === 1) {
        return '#submit-btn { background: #f59e0b !important; color: #111827 !important; }';
    }
    if (templateIndex === 2) {
        return '#promo-shift-banner { display: flex !important; height: 48px !important; background: #10b981 !important; color: #064e3b !important; }';
    }
    if (templateIndex === 3) {
        return 'table { background: #bae6fd !important; border: 3px solid #0284c7 !important; } #primary-cta { visibility: hidden !important; }';
    }
    if (templateIndex === 4) {
        return '#media-box { background: #db2777 !important; color: #ffffff !important; } #status-badge { background: #831843 !important; color: #ffffff !important; }';
    }

    const mutations = [
        '#primary-cta { visibility: hidden !important; }',
        '#screen-heading { width: 42px !important; overflow: hidden !important; white-space: nowrap !important; display: inline-block !important; color: #b91c1c !important; }',
        '.main::before { content: "LAYOUT SHIFT NOTICE"; display: flex; align-items: center; height: 44px; padding: 0 12px; margin-bottom: 10px; background: #fef3c7; color: #92400e; border: 2px solid #d97706; font-weight: 700; }',
        '#screen-heading, #status-badge { color: #cbd5e1 !important; background: #f1f5f9 !important; }',
        '#status-badge { background: #991b1b !important; color: #fef2f2 !important; padding: 8px 18px !important; } .card { border: 3px solid #dc2626 !important; }',
    ];
    return mutations[(templateIndex - 5) % mutations.length];
}

function renderTemplateHtml(templateIndex, extraCss = '') {
    const archetype = ARCHETYPES[templateIndex % ARCHETYPES.length];
    const palette = PALETTES[templateIndex % PALETTES.length];
    const variant = Math.floor(templateIndex / ARCHETYPES.length) + 1;
    const title = `Screen ${String(templateIndex + 1).padStart(2, '0')} - ${archetype} v${variant}`;

    let bodyHtml = '';
    if (archetype === 'ecommerce-card') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:12px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;color:#0f172a;">Pro Studio Headphones #${variant}</h2>
                    <span id="status-badge" class="badge" style="background:${palette.badgeBg};color:${palette.badgeFg};">IN STOCK</span>
                </div>
                <div id="media-box" style="height:110px;background:${palette.accent};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;margin-bottom:12px;">PRODUCT PREVIEW ${templateIndex + 1}</div>
                <div class="row">
                    <div>
                        <div style="font-size:12px;color:#475569;">SKU-A${100 + templateIndex}</div>
                        <div id="price-tag" style="font-size:22px;font-weight:700;">$${149 + templateIndex * 5}.00</div>
                    </div>
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#ffffff;min-width:140px;">Add to Cart</button>
                </div>
            </div>`;
    } else if (archetype === 'checkout-form') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:10px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">Express Checkout #${variant}</h2>
                    <span id="status-badge" class="badge" style="background:#059669;color:#ffffff;">VERIFIED</span>
                </div>
                <div id="media-box" style="height:36px;background:${palette.badgeBg};color:${palette.badgeFg};padding:8px 12px;font-weight:700;margin-bottom:10px;">Order Total: <span id="price-tag">$${240 + templateIndex}.00</span></div>
                <div class="grid" style="margin-bottom:12px;">
                    <div style="border:1px solid #cbd5e1;padding:8px;background:#fff;">Card ending 4242</div>
                    <div style="border:1px solid #cbd5e1;padding:8px;background:#fff;">Billing ZIP 10001</div>
                </div>
                <div class="row">
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">Apply Promo</button>
                    <button id="submit-btn" class="btn" style="background:#0f172a;color:#fff;min-width:150px;">Pay Now</button>
                </div>
            </div>`;
    } else if (archetype === 'saas-kpi') {
        bodyHtml = `
            <div id="promo-shift-banner" style="display:none;align-items:center;padding:0 14px;font-weight:700;margin-bottom:8px;">Scheduled Maintenance Window Notice</div>
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:12px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">Revenue Telemetry #${variant}</h2>
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">Export CSV</button>
                </div>
                <div class="grid" style="margin-bottom:12px;">
                    <div class="card"><div style="font-size:11px;color:#475569;">MRR</div><div id="kpi-value" style="font-size:22px;font-weight:700;">$${84 + templateIndex}k</div></div>
                    <div class="card"><div style="font-size:11px;color:#475569;">NRR</div><div style="font-size:22px;font-weight:700;">118%</div></div>
                    <div class="card"><div style="font-size:11px;color:#475569;">Churn</div><div id="status-badge" class="badge" style="background:${palette.badgeBg};color:${palette.badgeFg};">0.8%</div></div>
                </div>
                <div id="media-box" style="height:48px;background:#e2e8f0;display:flex;align-items:flex-end;gap:8px;padding:6px;">
                    <div style="flex:1;height:55%;background:${palette.accent};"></div>
                    <div style="flex:1;height:75%;background:${palette.accent};"></div>
                    <div style="flex:1;height:95%;background:${palette.accent};"></div>
                </div>
            </div>`;
    } else if (archetype === 'admin-table') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:10px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">User Directory #${variant}</h2>
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">Invite Member</button>
                </div>
                <table>
                    <thead><tr><th>Name</th><th>Role</th><th class="col-extra">Last Login</th><th>Status</th></tr></thead>
                    <tbody>
                        <tr><td>Alice Chen</td><td>Owner</td><td class="col-extra">2h ago</td><td><span id="status-badge" class="badge" style="background:${palette.badgeBg};color:${palette.badgeFg};">Active</span></td></tr>
                        <tr><td>Marco Diaz</td><td>Reviewer</td><td class="col-extra">5h ago</td><td>Active</td></tr>
                        <tr><td>Sara Patel</td><td>Viewer</td><td class="col-extra">1d ago</td><td id="price-tag">Active</td></tr>
                    </tbody>
                </table>
            </div>`;
    } else if (archetype === 'kanban-board') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:10px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">Sprint Board #${variant}</h2>
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">New Issue</button>
                </div>
                <div class="grid">
                    <div class="card"><div style="font-weight:700;margin-bottom:6px;">Backlog</div><div id="media-box" style="padding:8px;background:${palette.badgeBg};color:${palette.badgeFg};">SYN-${100 + templateIndex}</div></div>
                    <div class="card"><div style="font-weight:700;margin-bottom:6px;">In Review</div><span id="status-badge" class="badge" style="background:${palette.accent};color:#fff;">2 Checks</span></div>
                    <div class="card col-extra"><div style="font-weight:700;margin-bottom:6px;">Done</div><div id="price-tag">14 pts</div></div>
                </div>
            </div>`;
    } else if (archetype === 'pricing-tiers') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:10px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">Plan Comparison #${variant}</h2>
                    <span id="status-badge" class="badge" style="background:${palette.badgeBg};color:${palette.badgeFg};">ANNUAL</span>
                </div>
                <div class="grid">
                    <div class="card"><div style="font-weight:700;">Starter</div><div style="font-size:20px;font-weight:700;">$29</div></div>
                    <div id="featured-tier" class="card" style="background:${palette.accent};color:#ffffff;">
                        <div style="font-weight:700;">Scale</div>
                        <div id="price-tag" style="font-size:20px;font-weight:700;">$99</div>
                        <button id="primary-cta" class="btn" style="margin-top:8px;background:#ffffff;color:#0f172a;">Select Plan</button>
                    </div>
                </div>
            </div>`;
    } else if (archetype === 'settings-toggles') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:12px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">Security Policy #${variant}</h2>
                    <button id="submit-btn" class="btn" style="background:${palette.accent};color:#fff;">Save Policy</button>
                </div>
                <div class="row" style="padding:8px 0;border-bottom:1px solid #e2e8f0;">
                    <span>Enforce SSO</span>
                    <span id="status-badge" class="badge" style="background:${palette.badgeBg};color:${palette.badgeFg};">ENABLED</span>
                </div>
                <div class="row" style="padding:8px 0;">
                    <span>Auto-Triage Gate</span>
                    <button id="primary-cta" class="btn" style="background:#0f172a;color:#fff;">Configure</button>
                </div>
            </div>`;
    } else if (archetype === 'webhook-logs') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div id="alert-banner" style="padding:8px 12px;background:${palette.badgeBg};color:${palette.badgeFg};font-weight:700;margin-bottom:10px;">Webhook Delivery Queue #${variant}</div>
                <div class="row" style="margin-bottom:8px;">
                    <h2 id="screen-heading" style="margin:0;font-size:16px;">Recent Deliveries</h2>
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">Redeliver Failed</button>
                </div>
                <table>
                    <thead><tr><th>Event</th><th class="col-extra">Latency</th><th>Code</th></tr></thead>
                    <tbody>
                        <tr><td>check.updated</td><td class="col-extra">42ms</td><td><span id="status-badge" class="badge" style="background:#059669;color:#fff;">200</span></td></tr>
                        <tr><td>run.finished</td><td class="col-extra">61ms</td><td id="price-tag">200</td></tr>
                    </tbody>
                </table>
            </div>`;
    } else if (archetype === 'invoice-table') {
        bodyHtml = `
            <div class="card" style="background:${palette.surface};">
                <div class="row" style="margin-bottom:10px;">
                    <h2 id="screen-heading" style="margin:0;font-size:18px;">Billing Ledger #${variant}</h2>
                    <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">Download PDF</button>
                </div>
                <table>
                    <thead><tr><th>Invoice</th><th class="col-extra">Period</th><th>Amount</th><th>State</th></tr></thead>
                    <tbody>
                        <tr><td>INV-2026-0${variant}</td><td class="col-extra">Dec 2026</td><td id="price-tag">$490.00</td><td><span id="status-badge" class="badge" style="background:${palette.badgeBg};color:${palette.badgeFg};">PAID</span></td></tr>
                        <tr><td>INV-2026-0${variant + 1}</td><td class="col-extra">Nov 2026</td><td>$490.00</td><td>PAID</td></tr>
                    </tbody>
                </table>
            </div>`;
    } else {
        // modal-timeline
        bodyHtml = `
            <div class="card" style="padding:0;overflow:hidden;">
                <div id="modal-header" style="padding:14px 16px;background:${palette.nav};color:#ffffff;display:flex;align-items:center;justify-content:space-between;">
                    <span id="screen-heading" style="font-weight:700;font-size:16px;">Release Sign-off Modal #${variant}</span>
                    <span id="status-badge" class="badge" style="background:${palette.accent};color:#fff;">READY</span>
                </div>
                <div style="padding:16px;background:${palette.surface};">
                    <div id="media-box" style="padding:10px;border-left:4px solid ${palette.accent};background:#ffffff;margin-bottom:12px;">
                        Timeline Step 1: 200 checks verified · Step 2: Baseline clean
                    </div>
                    <div class="row">
                        <span id="price-tag" style="font-weight:700;">Build #${3100 + templateIndex}</span>
                        <button id="primary-cta" class="btn" style="background:${palette.accent};color:#fff;">Approve Release</button>
                    </div>
                </div>
            </div>`;
    }

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>${FLAT_CSS}\n${extraCss}</style>
</head>
<body>
    <div class="shell">
        <div class="topbar" style="background:${palette.nav};">
            <span>Syngrisi Benchmark · ${title}</span>
            <span class="badge" style="background:${palette.accent};color:#ffffff;">T${templateIndex + 1}</span>
        </div>
        <div class="main">${bodyHtml}</div>
    </div>
</body>
</html>`;
}

async function submitCheck(origin, rawApiKey, sessionId, checkName, ident, pngBuffer) {
    const hashcode = sha512Hex(pngBuffer);
    const fields = {
        testid: sessionId,
        name: checkName,
        appName: ident.app,
        suitename: ident.suite,
        branch: ident.branch,
        viewport: ident.viewport,
        browserName: ident.browserName,
        browserVersion: ident.browserVersion,
        browserFullVersion: ident.browserFullVersion,
        os: ident.os,
        hashcode,
    };

    const initialRes = await fetch(`${origin}/v1/client/createCheck`, {
        method: 'POST',
        headers: { apikey: rawApiKey },
        body: buildForm(fields),
        signal: AbortSignal.timeout(20000),
    });
    const initialBody = await initialRes.text();
    if (initialRes.status === 200) {
        return JSON.parse(initialBody);
    }
    assert.equal(
        initialRes.status,
        206,
        `Unexpected createCheck status ${initialRes.status} for ${checkName}: ${initialBody}`,
    );

    const uploadBody = buildForm(fields);
    uploadBody.append('file', new Blob([pngBuffer], { type: 'image/png' }), `${checkName}.png`);
    return apiRequest(
        origin,
        '/v1/client/createCheck',
        200,
        { method: 'POST', body: uploadBody },
        rawApiKey,
    );
}

async function runRcaBenchmark() {
    const domDiffPath = path.resolve(REPO_ROOT, 'packages/syngrisi/src/ui-app/shared/utils/domDiff.ts');
    const rawTs = fs.readFileSync(domDiffPath, 'utf8')
        .replace(/^import\s*\{[\s\S]*?\}\s*from\s*['"]@shared\/interfaces\/IRCA['"];?/m, '');
    const strippedJs = stripTypeScriptTypes(rawTs, { mode: 'strip' });
    const mod = await import(`data:text/javascript;base64,${Buffer.from(strippedJs).toString('base64')}`);
    const { diffDOMTrees } = mod;
    assert.equal(typeof diffDOMTrees, 'function', 'diffDOMTrees must be exported as a function');

    const mkNode = (tagName, opts = {}) => ({
        tagName,
        attributes: opts.attributes || {},
        rect: opts.rect || { x: 0, y: 0, width: 200, height: 40 },
        computedStyles: opts.computedStyles || { display: 'block', color: 'rgb(15, 23, 42)' },
        children: opts.children || [],
        ...(opts.text !== undefined ? { text: opts.text } : {}),
    });

    const clone = (obj) => JSON.parse(JSON.stringify(obj));

    const cases = [];

    // 1. 5 added nodes
    for (let i = 1; i <= 5; i += 1) {
        const base = mkNode('div', {
            attributes: { id: `add-root-${i}` },
            children: [mkNode('h2', { attributes: { class: 'title' }, text: `Title ${i}` })],
        });
        const act = clone(base);
        act.children.push(mkNode('button', { attributes: { id: `added-btn-${i}`, class: 'btn' }, text: 'Go' }));
        cases.push({
            category: 'added',
            baseline: base,
            actual: act,
            expectedType: 'added',
            expectedXPath: `//button[@id="added-btn-${i}"]`,
        });
    }

    // 2. 5 removed nodes
    for (let i = 1; i <= 5; i += 1) {
        const base = mkNode('div', {
            attributes: { id: `rem-root-${i}` },
            children: [
                mkNode('h2', { attributes: { class: 'title' }, text: `Header ${i}` }),
                mkNode('span', { attributes: { id: `removed-badge-${i}` }, text: 'NEW' }),
            ],
        });
        const act = clone(base);
        act.children.pop();
        cases.push({
            category: 'removed',
            baseline: base,
            actual: act,
            expectedType: 'removed',
            expectedXPath: `//span[@id="removed-badge-${i}"]`,
        });
    }

    // 3. 5 text content changes
    for (let i = 1; i <= 5; i += 1) {
        const base = mkNode('div', {
            attributes: { id: `txt-root-${i}` },
            children: [mkNode('p', { attributes: { id: `price-${i}` }, text: `$${i * 10}.00` })],
        });
        const act = clone(base);
        act.children[0].text = `$${i * 10 + 9}.00`;
        cases.push({
            category: 'content_changed',
            baseline: base,
            actual: act,
            expectedType: 'content_changed',
            expectedXPath: `//p[@id="price-${i}"]`,
        });
    }

    // 4. 5 CSS computedStyle changes
    const styleProps = [
        ['background-color', 'rgb(37, 99, 235)', 'rgb(220, 38, 38)'],
        ['color', 'rgb(15, 23, 42)', 'rgb(226, 232, 240)'],
        ['visibility', 'visible', 'hidden'],
        ['font-size', '16px', '10px'],
        ['opacity', '1', '0.2'],
    ];
    for (let i = 0; i < 5; i += 1) {
        const [prop, fromVal, toVal] = styleProps[i];
        const base = mkNode('div', {
            attributes: { id: `sty-root-${i + 1}` },
            children: [mkNode('div', { attributes: { id: `styled-el-${i + 1}` }, computedStyles: { [prop]: fromVal } })],
        });
        const act = clone(base);
        act.children[0].computedStyles[prop] = toVal;
        cases.push({
            category: 'style_changed',
            baseline: base,
            actual: act,
            expectedType: 'style_changed',
            expectedXPath: `//div[@id="styled-el-${i + 1}"]`,
        });
    }

    // 5. 5 geometry rect shifts > 5px
    for (let i = 1; i <= 5; i += 1) {
        const base = mkNode('div', {
            attributes: { id: `geo-root-${i}` },
            children: [mkNode('section', { attributes: { id: `panel-${i}` }, rect: { x: 20, y: 40, width: 300, height: 120 } })],
        });
        const act = clone(base);
        act.children[0].rect.y += 48;
        cases.push({
            category: 'geometry_changed',
            baseline: base,
            actual: act,
            expectedType: 'geometry_changed',
            expectedXPath: `//section[@id="panel-${i}"]`,
        });
    }

    // 6. 5 repeated sibling list items <ul><li class="row"> where item #2 or #3 changes
    for (let i = 1; i <= 5; i += 1) {
        const targetIdx = i % 2 === 0 ? 1 : 2; // 0-based index -> [2] or [3] in XPath
        const base = mkNode('div', {
            attributes: { id: `list-root-${i}` },
            children: [
                mkNode('ul', {
                    children: [
                        mkNode('li', { attributes: { class: 'row' }, text: 'Row 1', rect: { x: 0, y: 0, width: 200, height: 30 } }),
                        mkNode('li', { attributes: { class: 'row' }, text: 'Row 2', rect: { x: 0, y: 30, width: 200, height: 30 } }),
                        mkNode('li', { attributes: { class: 'row' }, text: 'Row 3', rect: { x: 0, y: 60, width: 200, height: 30 } }),
                    ],
                }),
            ],
        });
        const act = clone(base);
        const targetNode = act.children[0].children[targetIdx];
        let expectedType;
        if (i === 1) {
            targetNode.text = 'Row 3 Updated';
            expectedType = 'content_changed';
        } else if (i === 2) {
            targetNode.computedStyles.color = 'rgb(220, 38, 38)';
            expectedType = 'style_changed';
        } else if (i === 3) {
            targetNode.rect.y += 16;
            expectedType = 'geometry_changed';
        } else if (i === 4) {
            targetNode.computedStyles['background-color'] = 'rgb(254, 226, 226)';
            expectedType = 'style_changed';
        } else {
            targetNode.text = 'Row 3 Mutated';
            expectedType = 'content_changed';
        }
        cases.push({
            category: 'repeated_sibling',
            baseline: base,
            actual: act,
            expectedType,
            expectedXPath: `//div[@id="list-root-${i}"]/ul/li.row[${targetIdx + 1}]`,
        });
    }

    assert.equal(cases.length, 30, 'Expected 30 labeled RCA test cases');
    let correct = 0;
    for (const testCase of cases) {
        const res = diffDOMTrees(testCase.baseline, testCase.actual);
        const matched = res.changes.some(
            (ch) => ch.type === testCase.expectedType && ch.xpath === testCase.expectedXPath,
        );
        if (matched) correct += 1;
    }

    const accuracyPct = round2((correct / cases.length) * 100);
    assert.ok(accuracyPct >= 90, `RCA accuracy ${accuracyPct}% (${correct}/30) below 90%`);
    return { total: cases.length, correct, accuracyPct };
}

async function main() {
    const serverEntry = path.resolve(REPO_ROOT, process.argv[2] || 'packages/syngrisi/dist/server/server.js');
    assert.ok(fs.existsSync(serverEntry), `Server entry not found: ${serverEntry}`);

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-quality-200-'));
    const preloadPath = path.join(tempRoot, 'loopback-preload.cjs');
    const workDir = path.join(tempRoot, 'server');
    const imagesDir = path.join(workDir, 'images');
    const rawApiKey = randomBytes(16).toString('hex');
    const sessionStoreKey = randomBytes(24).toString('hex');

    let mongo = null;
    let server = null;
    let browser = null;

    try {
        writeLoopbackPreload(preloadPath);
        mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
        const dbUri = mongo.getUri('SyngrisiQuality200');
        await seedAdminUser(dbUri, rawApiKey);

        server = await startSyngrisiServer({
            entry: serverEntry,
            preloadPath,
            workDir,
            dbUri,
            imagesDir,
            sessionStoreKey,
        });

        browser = await chromium.launch({
            headless: true,
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
        });
        const browserVersion = browser.version();

        // Render all 200 baseline screens (50 templates x 4 viewports) and 100 defect screens (25 x 4).
        const baselinePngs = Array.from({ length: TEMPLATE_COUNT }, () => new Array(VIEWPORTS.length));
        const defectPngs = Array.from({ length: DEFECT_TEMPLATE_COUNT }, () => new Array(VIEWPORTS.length));

        for (let v = 0; v < VIEWPORTS.length; v += 1) {
            const vp = VIEWPORTS[v];
            const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
            try {
                for (let t = 0; t < TEMPLATE_COUNT; t += 1) {
                    await page.setContent(renderTemplateHtml(t));
                    const baseBuf = await page.screenshot({ animations: 'disabled' });
                    const parsedBase = PNG.sync.read(baseBuf);
                    assert.equal(parsedBase.width, vp.width);
                    assert.equal(parsedBase.height, vp.height);
                    baselinePngs[t][v] = baseBuf;

                    if (t < DEFECT_TEMPLATE_COUNT) {
                        await page.setContent(renderTemplateHtml(t, getDefectCss(t)));
                        const defectBuf = await page.screenshot({ animations: 'disabled' });
                        assert.equal(
                            defectBuf.equals(baseBuf),
                            false,
                            `Mutated PNG matched baseline for template ${t} at ${vp.label}`,
                        );
                        defectPngs[t][v] = defectBuf;
                    }
                }
            } finally {
                await page.close();
            }
        }

        const appName = `AdoptionQuality200-${Date.now()}`;
        const suiteName = 'Quality200Suite';

        async function executeRun(runName, templateCount, useDefects) {
            const records = [];
            for (let v = 0; v < VIEWPORTS.length; v += 1) {
                const vp = VIEWPORTS[v];
                const ident = {
                    app: appName,
                    suite: suiteName,
                    branch: 'main',
                    viewport: vp.label,
                    browserName: 'chromium',
                    browserVersion,
                    browserFullVersion: browserVersion,
                    os: process.platform,
                };
                const session = await apiRequest(
                    server.origin,
                    '/v1/client/startSession',
                    200,
                    {
                        method: 'POST',
                        body: buildForm({
                            app: ident.app,
                            suite: ident.suite,
                            branch: ident.branch,
                            viewport: ident.viewport,
                            browser: ident.browserName,
                            browserVersion: ident.browserVersion,
                            browserFullVersion: ident.browserFullVersion,
                            os: ident.os,
                            name: `${runName}-${vp.label}`,
                            run: runName,
                            runident: `${appName}-${runName}`,
                        }),
                    },
                    rawApiKey,
                );
                try {
                    for (let t = 0; t < templateCount; t += 1) {
                        const checkName = `T${String(t + 1).padStart(2, '0')}-${ARCHETYPES[t % ARCHETYPES.length]}`;
                        const png = useDefects ? defectPngs[t][v] : baselinePngs[t][v];
                        const created = await submitCheck(server.origin, rawApiKey, session._id, checkName, ident, png);
                        records.push({ t, v, check: created });
                    }
                } finally {
                    await apiRequest(
                        server.origin,
                        `/v1/client/stopSession/${session._id}`,
                        200,
                        { method: 'POST', body: buildForm({}) },
                        rawApiKey,
                    );
                }
            }
            return records;
        }

        // Run 1: 200 baselines -> accept all
        const run1 = await executeRun('Run 1 - Baselines', TEMPLATE_COUNT, false);
        assert.equal(run1.length, 200);
        for (const item of run1) {
            const status = Array.isArray(item.check.status) ? item.check.status[0] : item.check.status;
            assert.equal(status, 'new', `Expected 'new' for Run 1 check ${item.check.name}, got ${status}`);
            await apiRequest(
                server.origin,
                `/v1/checks/${item.check._id}/accept`,
                200,
                {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ baselineId: item.check.actualSnapshotId }),
                },
                rawApiKey,
            );
        }

        // Runs 2, 3, 4: 500 unchanged control checks (200 + 200 + 100)
        const run2 = await executeRun('Run 2 - Control', TEMPLATE_COUNT, false);
        const run3 = await executeRun('Run 3 - Control', TEMPLATE_COUNT, false);
        const run4 = await executeRun('Run 4 - Control', 25, false);
        const allControls = [...run2, ...run3, ...run4];
        assert.equal(allControls.length, 500);

        let falseAlarms = 0;
        for (const item of allControls) {
            const status = Array.isArray(item.check.status) ? item.check.status[0] : item.check.status;
            if (status !== 'passed') falseAlarms += 1;
        }
        assert.ok(falseAlarms < 10, `Too many false alarms: ${falseAlarms}/500`);

        // Run 5: 100 injected defect checks (25 templates x 4 viewports)
        const run5 = await executeRun('Run 5 - Defects', DEFECT_TEMPLATE_COUNT, true);
        assert.equal(run5.length, 100);

        let detected = 0;
        for (const item of run5) {
            const status = Array.isArray(item.check.status) ? item.check.status[0] : item.check.status;
            const reasons = Array.isArray(item.check.failReasons) ? item.check.failReasons : [];
            if (status === 'failed' && reasons.includes('different_images')) {
                detected += 1;
            }
        }
        assert.ok(detected >= 95, `Defect detection below threshold: ${detected}/100`);

        // Part 2: AI Match cross-viewport Top-5 recall on 20 failed checks (5 localized defect templates x 4 viewports)
        const byTemplate = new Map();
        for (const item of run5) {
            if (!byTemplate.has(item.t)) byTemplate.set(item.t, new Set());
            byTemplate.get(item.t).add(String(item.check._id));
        }

        const aiQueries = run5.filter((item) => item.t < AI_MATCH_TEMPLATE_COUNT);
        assert.equal(aiQueries.length, 20);

        let clusterHits = 0;
        let siblingsFoundInTop5 = 0;
        const totalSiblingsExpected = aiQueries.length * (VIEWPORTS.length - 1);

        for (const item of aiQueries) {
            const checkId = String(item.check._id);
            const siblingIds = new Set(byTemplate.get(item.t));
            siblingIds.delete(checkId);

            const sim = await apiRequest(
                server.origin,
                `/v1/checks/${checkId}/similar`,
                200,
                {},
                rawApiKey,
            );
            const results = Array.isArray(sim?.results) ? sim.results : [];
            const top5 = results.slice(0, 5);

            const top5Siblings = top5.filter((r) => siblingIds.has(String(r.checkId)));
            siblingsFoundInTop5 += top5Siblings.length;
            if (top5Siblings.length >= 2) clusterHits += 1;

            // Verify true cross-viewport siblings score higher than chromatically distinct templates (when present).
            const siblingScores = results
                .filter((r) => siblingIds.has(String(r.checkId)))
                .map((r) => r.score);
            const otherScores = results
                .filter((r) => !siblingIds.has(String(r.checkId)))
                .map((r) => r.score);
            if (siblingScores.length > 0 && otherScores.length > 0) {
                const minSiblingScore = Math.min(...siblingScores);
                const maxOtherScore = Math.max(...otherScores);
                assert.ok(
                    minSiblingScore >= maxOtherScore || top5Siblings.length >= 2,
                    `Expected sibling similarity (${minSiblingScore}) to outrank unrelated defect (${maxOtherScore}) for template ${item.t}`,
                );
            }
        }

        const top5ClusterHitPct = round2((clusterHits / aiQueries.length) * 100);
        const top5SiblingRecallPct = round2((siblingsFoundInTop5 / totalSiblingsExpected) * 100);

        // Part 3: Labeled RCA (domDiff) root-cause benchmark on 30 DOM mutations
        const rca = await runRcaBenchmark();

        const summary = {
            screens: 200,
            baselines: run1.length,
            controls: allControls.length,
            falseAlarms,
            defects: run5.length,
            detected,
            aiMatch: {
                queries: aiQueries.length,
                top5ClusterHitPct,
                top5SiblingRecallPct,
            },
            rca,
        };
        console.log(JSON.stringify(summary));
    } finally {
        await browser?.close().catch(() => {});
        await stopSyngrisiServer(server).catch(() => {});
        await mongo?.stop().catch(() => {});
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
