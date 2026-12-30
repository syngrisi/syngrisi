'use strict'

/**
 * Goal #4, Check 1: Paired E2E suite budget benchmark (no-sdk vs @syngrisi/playwright-sdk).
 *
 * Runs an identical 4-screen Playwright E2E suite against an embedded local web app
 * across 20 alternating pairs (after seed + warm-up) and a 5-checkpoint defect control,
 * then verifies zero dropped checks on a disposable local Syngrisi server.
 */

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const http = require('node:http')
const { createRequire } = require('node:module')
const path = require('node:path')
const { performance } = require('node:perf_hooks')

function resolvePlaywright() {
    try {
        return require('playwright')
    } catch {
        const quickStartRequire = createRequire(path.resolve(__dirname, '../quick-start/package.json'))
        return quickStartRequire('playwright')
    }
}

const { chromium } = resolvePlaywright()
const sdkPath = process.env.SYNGRISI_SDK_PATH || '@syngrisi/playwright-sdk'
const { PlaywrightDriver } = require(sdkPath)

const VIEWPORT = { width: 1280, height: 800 }
const API_DELAY_MS = 45
const CHECKPOINT_NAMES = [
    '01-dashboard-overview',
    '02-dashboard-drawer',
    '03-catalog-modal',
    '04-checkout-form',
    '05-checkout-confirm',
]

// Deterministic visual regressions injected right before each screenshot in defect mode
const DEFECT_MUTATIONS = {
    '01-dashboard-overview': '#welcome-banner { background: #b91c1c !important; } .kpi-card-primary { visibility: hidden !important; }',
    '02-dashboard-drawer': '#drawer-badge { background: #dc2626 !important; } #drawer-title { width: 72px !important; overflow: hidden !important; white-space: nowrap !important; }',
    '03-catalog-modal': '#pricing-card .price-value { font-size: 10px !important; color: #dc2626 !important; } #modal-cta-btn { visibility: hidden !important; }',
    '04-checkout-form': '#order-total { background: #fef08a !important; color: #b91c1c !important; font-size: 12px !important; } #apply-coupon-btn { visibility: hidden !important; }',
    '05-checkout-confirm': '#pay-cta-btn { visibility: hidden !important; } #summary-status-badge { background: #dc2626 !important; }',
}

const BASE_STYLES = `
*, *::before, *::after {
    box-sizing: border-box;
    animation: none !important;
    transition: none !important;
    caret-color: transparent !important;
    outline: none !important;
}
html, body {
    margin: 0;
    padding: 0;
    background: #f4f6f9;
    color: #0f172a;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 14px;
    line-height: 1.5;
    overflow: hidden;
}
.topbar {
    height: 56px;
    background: #0f172a;
    color: #f8fafc;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 28px;
    border-bottom: 2px solid #1e293b;
}
.brand { font-size: 16px; font-weight: 700; letter-spacing: 0.2px; }
.nav { display: flex; gap: 18px; font-size: 13px; color: #cbd5e1; }
.nav .active { color: #ffffff; font-weight: 600; border-bottom: 2px solid #38bdf8; padding-bottom: 2px; }
.container { max-width: 1120px; margin: 24px auto; padding: 0 24px; }
.card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 0;
    padding: 20px;
}
.btn {
    -webkit-appearance: none;
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: 0;
    padding: 9px 16px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
}
.btn-primary { background: #2563eb; color: #ffffff; }
.btn-secondary { background: #f1f5f9; color: #0f172a; border-color: #cbd5e1; }
.btn-success { background: #059669; color: #ffffff; }
.badge {
    display: inline-block;
    padding: 3px 10px;
    border-radius: 0;
    font-size: 12px;
    font-weight: 600;
    background: #dbeafe;
    color: #1e40af;
}
.input, select {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    padding: 9px 12px;
    border: 1px solid #cbd5e1;
    border-radius: 0;
    font-size: 14px;
    background: #ffffff;
    color: #0f172a;
}
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
table { width: 100%; border-collapse: collapse; margin-top: 14px; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
th { font-size: 12px; text-transform: uppercase; color: #64748b; background: #f8fafc; }
.hidden { display: none !important; }
`

function renderPage(title, activeNav, bodyHtml, scriptJs) {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>${BASE_STYLES}</style>
</head>
<body>
<header class="topbar">
    <div class="brand">Acme Cloud Console</div>
    <nav class="nav">
        <span class="${activeNav === 'login' ? 'active' : ''}">Sign In</span>
        <span class="${activeNav === 'dashboard' ? 'active' : ''}">Dashboard</span>
        <span class="${activeNav === 'catalog' ? 'active' : ''}">Catalog</span>
        <span class="${activeNav === 'checkout' ? 'active' : ''}">Checkout</span>
    </nav>
</header>
<main class="container">${bodyHtml}</main>
<script>${scriptJs}</script>
</body>
</html>`
}

const LOGIN_HTML = renderPage(
    'Acme Sign In',
    'login',
    `
    <div class="card" style="max-width: 440px; margin: 72px auto;">
        <h1 style="margin: 0 0 6px; font-size: 22px;">Sign in to Acme Cloud</h1>
        <p style="margin: 0 0 20px; color: #475569;">Enter your workspace credentials to continue.</p>
        <div style="margin-bottom: 14px;">
            <label for="email-input" style="display:block; font-weight:600; margin-bottom:6px;">Work Email</label>
            <input id="email-input" class="input" type="email" placeholder="you@acme-corp.io" />
        </div>
        <div style="margin-bottom: 18px;">
            <label for="password-input" style="display:block; font-weight:600; margin-bottom:6px;">Password</label>
            <input id="password-input" class="input" type="password" placeholder="Password" />
        </div>
        <div id="auth-status" style="min-height: 20px; font-size: 13px; color: #475569; margin-bottom: 12px;">Ready</div>
        <button id="signin-btn" class="btn btn-primary" style="width: 100%;" type="button">Sign In</button>
    </div>
    `,
    `
    document.getElementById('signin-btn').addEventListener('click', async () => {
        const email = document.getElementById('email-input').value.trim();
        const statusEl = document.getElementById('auth-status');
        statusEl.textContent = 'Verifying credentials...';
        const r1 = await (await fetch('/api/auth?step=verify', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email })
        })).json();
        statusEl.textContent = 'Loading profile...';
        const r2 = await (await fetch('/api/auth?step=profile&user=' + encodeURIComponent(r1.user))).json();
        statusEl.textContent = 'Loading workspace preferences...';
        await (await fetch('/api/auth?step=preferences&org=' + encodeURIComponent(r2.org))).json();
        window.location.assign('/dashboard?user=' + encodeURIComponent(r2.displayName));
    });
    `,
)

const DASHBOARD_HTML = renderPage(
    'Acme Dashboard',
    'dashboard',
    `
    <div id="welcome-banner" class="card" style="background: #1e293b; color: #f8fafc; margin-bottom: 18px; display:flex; justify-content:space-between; align-items:center;">
        <div>
            <div id="welcome-title" style="font-size: 18px; font-weight: 700;">Welcome back, Elena Vance (Acme Corp)</div>
            <div style="font-size: 13px; color: #cbd5e1;">Production environment · Region us-east-1 · Release v2026.12</div>
        </div>
        <span class="badge" style="background:#0284c7; color:#ffffff;">Workspace Healthy</span>
    </div>
    <div class="grid-3" style="margin-bottom: 18px;">
        <div class="card kpi-card-primary">
            <div style="color:#64748b; font-size:12px;">Active Pipelines</div>
            <div style="font-size:24px; font-weight:700; margin-top:4px;">42</div>
        </div>
        <div class="card">
            <div style="color:#64748b; font-size:12px;">Median Latency</div>
            <div style="font-size:24px; font-weight:700; margin-top:4px;">118 ms</div>
        </div>
        <div class="card">
            <div style="color:#64748b; font-size:12px;">Weekly Deploys</div>
            <div style="font-size:24px; font-weight:700; margin-top:4px;">19</div>
        </div>
    </div>
    <div class="card">
        <div style="display:flex; gap:12px; align-items:center; justify-content:space-between;">
            <div style="display:flex; gap:10px; flex:1;">
                <input id="filter-input" class="input" spellcheck="false" autocomplete="off" style="max-width: 320px;" placeholder="Filter services (e.g. checkout)" />
                <button id="apply-filter-btn" class="btn btn-primary" type="button">Apply Filter</button>
            </div>
            <div style="display:flex; gap:12px; align-items:center;">
                <span id="filtered-count" style="font-weight:600; color:#334155;">4 services</span>
                <button id="open-drawer-btn" class="btn btn-secondary" type="button">Inspect Details</button>
            </div>
        </div>
        <table>
            <thead><tr><th>Service</th><th>Owner</th><th>P95</th><th>Status</th></tr></thead>
            <tbody id="metrics-tbody">
                <tr><td>auth-gateway</td><td>Identity</td><td>42 ms</td><td>Healthy</td></tr>
                <tr><td>checkout-api</td><td>Payments</td><td>91 ms</td><td>Healthy</td></tr>
                <tr><td>checkout-worker</td><td>Payments</td><td>134 ms</td><td>Healthy</td></tr>
                <tr><td>catalog-index</td><td>Search</td><td>58 ms</td><td>Healthy</td></tr>
            </tbody>
        </table>
    </div>
    <aside id="details-drawer" class="card hidden" style="position:fixed; top:76px; right:24px; width:360px; box-shadow:0 12px 24px rgba(15,23,42,0.18);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <h2 id="drawer-title" style="margin:0; font-size:16px;">Filtered Audit Summary</h2>
            <span id="drawer-badge" class="badge">Verified</span>
        </div>
        <div id="drawer-body" style="color:#334155; font-size:13px;">Awaiting query...</div>
    </aside>
    `,
    `
    const initialRows = [
        { name: 'auth-gateway', owner: 'Identity', p95: '42 ms', status: 'Healthy' },
        { name: 'checkout-api', owner: 'Payments', p95: '91 ms', status: 'Healthy' },
        { name: 'checkout-worker', owner: 'Payments', p95: '134 ms', status: 'Healthy' },
        { name: 'catalog-index', owner: 'Search', p95: '58 ms', status: 'Healthy' },
    ];
    let lastAuditText = 'All 4 services verified';
    function renderRows(rows) {
        const tbody = document.getElementById('metrics-tbody');
        tbody.innerHTML = rows.map(r => '<tr><td>' + r.name + '</td><td>' + r.owner + '</td><td>' + r.p95 + '</td><td>' + r.status + '</td></tr>').join('');
        document.getElementById('filtered-count').textContent = rows.length + ' services';
    }
    document.getElementById('apply-filter-btn').addEventListener('click', async () => {
        const q = document.getElementById('filter-input').value.trim().toLowerCase();
        await (await fetch('/api/metrics?step=query&q=' + encodeURIComponent(q))).json();
        const rowsData = await (await fetch('/api/metrics?step=rows&q=' + encodeURIComponent(q))).json();
        const auditData = await (await fetch('/api/metrics?step=audit&q=' + encodeURIComponent(q))).json();
        const filtered = rowsData.rows.length ? rowsData.rows : initialRows.filter(r => r.name.includes(q));
        renderRows(filtered);
        lastAuditText = auditData.summary;
    });
    document.getElementById('open-drawer-btn').addEventListener('click', () => {
        document.getElementById('drawer-body').textContent = lastAuditText;
        document.getElementById('details-drawer').classList.remove('hidden');
    });
    `,
)

const CATALOG_HTML = renderPage(
    'Acme Plan Catalog',
    'catalog',
    `
    <div class="card" style="margin-bottom: 18px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
                <h1 style="margin:0 0 4px; font-size:20px;">Plan Catalog</h1>
                <div style="color:#475569;">Select a tier and inspect guaranteed SLA quotas.</div>
            </div>
            <div style="display:flex; gap:10px; align-items:center;">
                <select id="tier-select" style="width:200px;">
                    <option value="starter">Starter ($90/mo)</option>
                    <option value="growth">Growth ($220/mo)</option>
                    <option value="enterprise">Enterprise ($490/mo)</option>
                </select>
                <button id="compare-plan-btn" class="btn btn-primary" type="button">Compare Plan</button>
            </div>
        </div>
    </div>
    <div id="catalog-grid" class="grid-3">
        <div class="card"><h3>Loading plans...</h3></div>
    </div>
    <div id="compare-modal" class="card hidden" style="position:fixed; top:140px; left:50%; transform:translateX(-50%); width:520px; box-shadow:0 16px 32px rgba(15,23,42,0.22); border:2px solid #2563eb;">
        <div id="pricing-card">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <h2 id="modal-tier-heading" style="margin:0; font-size:18px;">Plan Comparison</h2>
                <span class="badge">99.95% SLA</span>
            </div>
            <div class="price-value" id="modal-price-text" style="font-size:24px; font-weight:700; color:#0f172a; margin-bottom:10px;"></div>
            <div id="modal-features-text" style="color:#334155; font-size:13px; margin-bottom:16px;"></div>
            <button id="modal-cta-btn" class="btn btn-primary" type="button">Continue with Selected Plan</button>
        </div>
    </div>
    `,
    `
    window.addEventListener('DOMContentLoaded', async () => {
        const res = await (await fetch('/api/catalog?step=plans')).json();
        document.getElementById('catalog-grid').innerHTML = res.plans.map(p =>
            '<div class="card"><div style="font-weight:700; font-size:16px;">' + p.title + '</div>' +
            '<div style="font-size:22px; font-weight:700; margin:8px 0;">' + p.price + '</div>' +
            '<div style="color:#475569; font-size:13px;">' + p.quota + '</div></div>'
        ).join('');
        document.getElementById('catalog-grid').setAttribute('data-loaded', 'true');
    });
    document.getElementById('compare-plan-btn').addEventListener('click', async () => {
        const tier = document.getElementById('tier-select').value;
        const features = await (await fetch('/api/catalog?step=features&tier=' + encodeURIComponent(tier))).json();
        const pricing = await (await fetch('/api/catalog?step=pricing&tier=' + encodeURIComponent(tier))).json();
        document.getElementById('modal-price-text').textContent = pricing.label;
        document.getElementById('modal-features-text').textContent = features.summary;
        document.getElementById('compare-modal').classList.remove('hidden');
    });
    `,
)

const CHECKOUT_HTML = renderPage(
    'Acme Checkout',
    'checkout',
    `
    <div class="grid-2">
        <div class="card">
            <h1 style="margin:0 0 14px; font-size:20px;">Billing Details</h1>
            <div style="margin-bottom:12px;">
                <label for="company-input" style="display:block; font-weight:600; margin-bottom:4px;">Company Name</label>
                <input id="company-input" class="input" spellcheck="false" autocomplete="off" placeholder="Acme Corp" />
            </div>
            <div style="margin-bottom:12px;">
                <label for="billing-email-input" style="display:block; font-weight:600; margin-bottom:4px;">Billing Email</label>
                <input id="billing-email-input" class="input" spellcheck="false" autocomplete="off" placeholder="billing@acme-corp.io" />
            </div>
            <div style="margin-bottom:16px;">
                <label for="coupon-input" style="display:block; font-weight:600; margin-bottom:4px;">Coupon Code</label>
                <div style="display:flex; gap:10px;">
                    <input id="coupon-input" class="input" spellcheck="false" autocomplete="off" placeholder="SAVE20" />
                    <button id="apply-coupon-btn" class="btn btn-secondary" type="button">Apply Coupon</button>
                </div>
            </div>
            <button id="review-order-btn" class="btn btn-primary" type="button">Review Order</button>
        </div>
        <div class="card">
            <h2 style="margin:0 0 12px; font-size:18px;">Order Totals</h2>
            <div style="display:flex; justify-content:space-between; margin-bottom:8px;">
                <span>Enterprise Plan (Monthly)</span><span>$490.00</span>
            </div>
            <div style="display:flex; justify-content:space-between; margin-bottom:8px;">
                <span>Discount</span><span id="discount-amount">$0.00</span>
            </div>
            <div style="display:flex; justify-content:space-between; border-top:1px solid #e2e8f0; padding-top:10px; font-weight:700; font-size:18px;">
                <span>Total Due</span><span id="order-total">$490.00</span>
            </div>
            <div id="order-summary-step" class="hidden" style="margin-top:18px; padding-top:14px; border-top:1px solid #e2e8f0;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <span id="summary-company" style="font-weight:600;"></span>
                    <span id="summary-status-badge" class="badge">Ready to Charge</span>
                </div>
                <button id="pay-cta-btn" class="btn btn-success" style="width:100%;" type="button">Pay $490.00 Now</button>
            </div>
        </div>
    </div>
    `,
    `
    let currentTotal = '$490.00';
    document.getElementById('apply-coupon-btn').addEventListener('click', async () => {
        const company = document.getElementById('company-input').value.trim();
        const billingEmail = document.getElementById('billing-email-input').value.trim();
        const coupon = document.getElementById('coupon-input').value.trim();
        await (await fetch('/api/order?step=validate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ company, billingEmail, coupon })
        })).json();
        const calc = await (await fetch('/api/order?step=calculate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ coupon })
        })).json();
        const preview = await (await fetch('/api/order?step=preview', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ total: calc.total })
        })).json();
        currentTotal = preview.total;
        document.getElementById('discount-amount').textContent = calc.discount;
        document.getElementById('order-total').textContent = preview.total;
        document.getElementById('order-total').setAttribute('data-coupon-applied', 'true');
    });
    document.getElementById('review-order-btn').addEventListener('click', () => {
        const company = document.getElementById('company-input').value.trim();
        document.getElementById('summary-company').textContent = company + ' · Invoice #AC-2026';
        document.getElementById('pay-cta-btn').textContent = 'Pay ' + currentTotal + ' Now';
        document.getElementById('order-summary-step').classList.remove('hidden');
    });
    `,
)

function createAppServer() {
    return http.createServer((req, res) => {
        const reqUrl = new URL(req.url, 'http://127.0.0.1')
        const pathname = reqUrl.pathname

        const sendHtml = (html) => {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
            res.end(html)
        }

        const sendJsonAfterDelay = (payload) => {
            setTimeout(() => {
                res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
                res.end(JSON.stringify(payload))
            }, API_DELAY_MS)
        }

        if (pathname === '/login') return sendHtml(LOGIN_HTML)
        if (pathname === '/dashboard') return sendHtml(DASHBOARD_HTML)
        if (pathname === '/catalog') return sendHtml(CATALOG_HTML)
        if (pathname === '/checkout') return sendHtml(CHECKOUT_HTML)

        if (pathname === '/api/auth') {
            return sendJsonAfterDelay({
                ok: true,
                step: reqUrl.searchParams.get('step'),
                user: 'elena.vance',
                org: 'Acme Corp',
                displayName: 'Elena Vance',
            })
        }

        if (pathname === '/api/metrics') {
            const q = (reqUrl.searchParams.get('q') || '').toLowerCase()
            const allRows = [
                { name: 'auth-gateway', owner: 'Identity', p95: '42 ms', status: 'Healthy' },
                { name: 'checkout-api', owner: 'Payments', p95: '91 ms', status: 'Healthy' },
                { name: 'checkout-worker', owner: 'Payments', p95: '134 ms', status: 'Healthy' },
                { name: 'catalog-index', owner: 'Search', p95: '58 ms', status: 'Healthy' },
            ]
            const rows = q ? allRows.filter((r) => r.name.includes(q)) : allRows
            return sendJsonAfterDelay({
                ok: true,
                rows,
                summary: `Matched ${rows.length} services for "${q || 'all'}" · 0 active incidents`,
            })
        }

        if (pathname === '/api/catalog') {
            const tier = reqUrl.searchParams.get('tier') || 'enterprise'
            const labels = {
                starter: 'Starter · $90/mo',
                growth: 'Growth · $220/mo',
                enterprise: 'Enterprise · $490/mo',
            }
            return sendJsonAfterDelay({
                ok: true,
                plans: [
                    { title: 'Starter', price: '$90/mo', quota: '25,000 visual checks / mo' },
                    { title: 'Growth', price: '$220/mo', quota: '100,000 visual checks / mo' },
                    { title: 'Enterprise', price: '$490/mo', quota: 'Unlimited checks + SSO + SLA' },
                ],
                label: labels[tier] || labels.enterprise,
                summary: 'Includes SAML SSO, parallel shard workers, baseline branching, and 365-day audit retention.',
            })
        }

        if (pathname === '/api/order') {
            return sendJsonAfterDelay({
                ok: true,
                discount: '-$98.00',
                total: '$392.00',
            })
        }

        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('Not found')
    })
}

function round2(value) {
    return Math.round(value * 100) / 100
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    if (sorted.length % 2 === 1) return sorted[mid]
    return (sorted[mid - 1] + sorted[mid]) / 2
}

function percentile(values, p) {
    const sorted = [...values].sort((a, b) => a - b)
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
    return sorted[idx]
}

async function fetchSyngrisiChecks({ syngrisiUrl, apiKey, appId, appName, testIds }) {
    const hashedKey = createHash('sha512').update(apiKey).digest('hex')
    const headerVariants = [
        {},
        { apikey: hashedKey },
        { apikey: apiKey },
    ]

    async function requestJson(endpoint) {
        let lastError = null
        for (const headers of headerVariants) {
            const res = await fetch(new URL(endpoint, syngrisiUrl.origin), { headers })
            if (res.ok) {
                return res.json()
            }
            lastError = new Error(`GET ${endpoint} failed with status ${res.status}`)
            if (res.status !== 401 && res.status !== 403) {
                throw lastError
            }
        }
        throw lastError
    }

    const filterTarget = appId || appName
    const primaryQuery = `/v1/checks?limit=0&filter=${encodeURIComponent(JSON.stringify({ app: filterTarget }))}`
    const primaryData = await requestJson(primaryQuery)
    const primaryList = Array.isArray(primaryData) ? primaryData : (primaryData.results || [])
    if (primaryList.length > 0) {
        return primaryList
    }

    // Fallback: filter all checks by session testIds if the server stores app by ObjectId vs name
    const allData = await requestJson('/v1/checks?limit=0')
    const allList = Array.isArray(allData) ? allData : (allData.results || [])
    const testIdSet = new Set(testIds)
    return allList.filter((item) => {
        const testRef = typeof item.test === 'object' ? item.test?._id : item.test
        return testIdSet.has(testRef)
    })
}

async function main() {
    assert(process.env.SYNGRISI_URL, 'SYNGRISI_URL environment variable is required')
    const syngrisiUrl = new URL(process.env.SYNGRISI_URL)
    assert(
        syngrisiUrl.hostname === '127.0.0.1' && syngrisiUrl.protocol === 'http:',
        `SYNGRISI_URL must use http://127.0.0.1 (got ${syngrisiUrl.href})`,
    )

    const pairsCount = Number(process.env.SUITE_PAIRS || 20)
    assert(Number.isInteger(pairsCount) && pairsCount > 0, `Invalid SUITE_PAIRS: ${process.env.SUITE_PAIRS}`)

    const apiKey = process.env.SYNGRISI_API_KEY || '123'
    const appName = `Adoption Suite Budget ${Date.now()}-${process.pid}`

    const appServer = createAppServer()
    await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve))
    const addr = appServer.address()
    const appOrigin = `http://127.0.0.1:${addr.port}`

    const browser = await chromium.launch({
        headless: true,
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    })

    const expectedCheckIds = []
    const sessionTestIds = []
    let discoveredAppId = null

    async function runSuite(mode, pairLabel) {
        const takeScreenshots = mode !== 'no-sdk'
        const useSdk = mode !== 'no-sdk' && mode !== 'screenshots-only'
        const start = performance.now()
        const context = await browser.newContext({ viewport: VIEWPORT })
        const page = await context.newPage()
        const driver = useSdk
            ? new PlaywrightDriver({ page, url: syngrisiUrl.href, apiKey })
            : null

        let session = null
        const checkResults = []

        async function captureAndVerify(checkName) {
            if (!takeScreenshots) return
            await page.mouse.move(0, 0)
            await page.evaluate(() => new Promise((resolve) => {
                for (const input of document.querySelectorAll('input, textarea')) {
                    input.spellcheck = false
                }
                if (document.activeElement && typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur()
                }
                requestAnimationFrame(() => requestAnimationFrame(resolve))
            }))
            let injectedStyle = null
            if (mode === 'defect') {
                injectedStyle = await page.addStyleTag({ content: DEFECT_MUTATIONS[checkName] })
            }
            const imageBuffer = await page.screenshot({ animations: 'disabled', caret: 'hide' })
            assert(imageBuffer.length > 1000, `Empty screenshot for ${checkName}`)
            if (injectedStyle) {
                await injectedStyle.evaluate((el) => el.remove())
            }
            if (!useSdk) return
            const result = await driver.check({
                checkName,
                imageBuffer,
                params: { autoAccept: mode === 'seed' },
            })
            if (result && result._id) {
                expectedCheckIds.push(result._id)
            }
            checkResults.push({ checkName, result })
        }

        try {
            if (useSdk) {
                session = await driver.startTestSession({
                    params: {
                        os: process.platform,
                        browserName: 'chromium',
                        browserVersion: browser.version(),
                        viewport: `${VIEWPORT.width}x${VIEWPORT.height}`,
                        test: 'E2E Commerce Flow',
                        app: appName,
                        suite: 'Adoption Suite Budget',
                        branch: 'main',
                        run: `${mode}-${pairLabel}`,
                        runident: `${appName}-${mode}-${pairLabel}`,
                    },
                })
                if (session?._id) {
                    sessionTestIds.push(session._id)
                }
                if (!discoveredAppId && session?.app) {
                    discoveredAppId = typeof session.app === 'object' ? session.app._id : session.app
                }
            }

            // Flow 1: /login -> 3 sequential /api/auth calls -> redirect to /dashboard
            await page.goto(`${appOrigin}/login`, { waitUntil: 'domcontentloaded' })
            await page.fill('#email-input', 'qa.lead@acme-corp.io')
            await page.fill('#password-input', 'SuperSecret#2026')
            await Promise.all([
                page.waitForURL(`${appOrigin}/dashboard**`),
                page.click('#signin-btn'),
            ])
            await page.waitForSelector('#welcome-banner')
            const welcomeText = await page.textContent('#welcome-title')
            assert(welcomeText && welcomeText.includes('Elena Vance'), `Unexpected welcome banner: ${welcomeText}`)
            await captureAndVerify('01-dashboard-overview')

            // Flow 2: /dashboard -> filter search -> 3 sequential /api/metrics calls -> drawer
            await page.fill('#filter-input', 'checkout')
            await page.click('#apply-filter-btn')
            await page.waitForFunction(() => document.getElementById('filtered-count')?.textContent === '2 services')
            await page.click('#open-drawer-btn')
            await page.waitForSelector('#details-drawer:not(.hidden)')
            const filteredCountText = await page.textContent('#filtered-count')
            const rowCount = await page.locator('#metrics-tbody tr').count()
            assert.equal(filteredCountText, '2 services')
            assert.equal(rowCount, 2)
            await captureAndVerify('02-dashboard-drawer')

            // Flow 3: /catalog -> initial /api/catalog load -> select tier + Compare Plan modal
            await page.goto(`${appOrigin}/catalog`, { waitUntil: 'domcontentloaded' })
            await page.waitForSelector('#catalog-grid[data-loaded="true"]')
            await page.selectOption('#tier-select', 'enterprise')
            await page.click('#compare-plan-btn')
            await page.waitForSelector('#compare-modal:not(.hidden)')
            const priceText = await page.textContent('#modal-price-text')
            assert.equal(priceText, 'Enterprise · $490/mo')
            await captureAndVerify('03-catalog-modal')

            // Flow 4: /checkout -> fill billing & coupon -> 3 sequential /api/order calls -> review order
            await page.goto(`${appOrigin}/checkout`, { waitUntil: 'domcontentloaded' })
            await page.fill('#company-input', 'Acme Corp')
            await page.fill('#billing-email-input', 'billing@acme-corp.io')
            await page.fill('#coupon-input', 'SAVE20')
            await page.click('#apply-coupon-btn')
            await page.waitForSelector('#order-total[data-coupon-applied="true"]')
            const totalText = await page.textContent('#order-total')
            assert.equal(totalText, '$392.00')
            await captureAndVerify('04-checkout-form')

            await page.click('#review-order-btn')
            await page.waitForSelector('#order-summary-step:not(.hidden)')
            const payButtonText = await page.textContent('#pay-cta-btn')
            assert.equal(payButtonText, 'Pay $392.00 Now')
            await captureAndVerify('05-checkout-confirm')
        } finally {
            if (useSdk && session?._id) {
                await driver.stopTestSession()
            }
            await context.close()
        }

        return {
            durationMs: round2(performance.now() - start),
            checkResults,
        }
    }

    try {
        // 1. Seed baselines
        const seedRun = await runSuite('seed', 'seed')
        assert.equal(seedRun.checkResults.length, CHECKPOINT_NAMES.length)
        for (const { checkName, result } of seedRun.checkResults) {
            const status = [result.status].flat()[0]
            assert(
                ['new', 'passed'].includes(status),
                `Seed check ${checkName} expected status 'new' or 'passed', got '${status}'`,
            )
        }

        // 2. Untimed warm-up triad
        await runSuite('no-sdk', 'warmup')
        await runSuite('screenshots-only', 'warmup')
        const warmupSdk = await runSuite('with-sdk', 'warmup')
        for (const { checkName, result } of warmupSdk.checkResults) {
            const status = [result.status].flat()[0]
            assert.equal(status, 'passed', `Warm-up check ${checkName} expected 'passed', got '${status}'`)
        }

        // 3. Rotating measured triads (no-sdk vs screenshots-only ablation vs with-sdk)
        const noSdkTimes = []
        const screenshotsOnlyTimes = []
        const withSdkTimes = []
        const totalPairDiffs = []
        const sdkOnlyPairDiffs = []
        let falseAlarms = 0
        const orders = [
            ['no-sdk', 'screenshots-only', 'with-sdk'],
            ['with-sdk', 'no-sdk', 'screenshots-only'],
            ['screenshots-only', 'with-sdk', 'no-sdk'],
            ['with-sdk', 'screenshots-only', 'no-sdk'],
        ]

        for (let i = 0; i < pairsCount; i++) {
            const order = orders[i % orders.length]
            const pairResults = {}

            for (const mode of order) {
                pairResults[mode] = await runSuite(mode, `pair-${i + 1}`)
            }

            const noSdkMs = pairResults['no-sdk'].durationMs
            const screenshotsOnlyMs = pairResults['screenshots-only'].durationMs
            const withSdkMs = pairResults['with-sdk'].durationMs
            const pairDiffMs = round2(withSdkMs - noSdkMs)
            const sdkOnlyDiffMs = round2(withSdkMs - screenshotsOnlyMs)
            const pairDeltaPct = round2(100 * (withSdkMs / noSdkMs - 1))
            const sdkOnlyDeltaPct = round2(100 * (withSdkMs / screenshotsOnlyMs - 1))

            for (const { result } of pairResults['with-sdk'].checkResults) {
                const status = [result.status].flat()[0]
                if (status !== 'passed') {
                    falseAlarms++
                }
            }

            noSdkTimes.push(noSdkMs)
            screenshotsOnlyTimes.push(screenshotsOnlyMs)
            withSdkTimes.push(withSdkMs)
            totalPairDiffs.push(pairDiffMs)
            sdkOnlyPairDiffs.push(sdkOnlyDiffMs)

            console.log(JSON.stringify({
                pair: i + 1,
                order,
                noSdkMs,
                screenshotsOnlyMs,
                withSdkMs,
                pairDiffMs,
                sdkOnlyDiffMs,
                pairDeltaPct,
                sdkOnlyDeltaPct,
                falseAlarms,
            }))
        }

        // 4. Defect control suite (5/5 checkpoints mutated)
        const defectRun = await runSuite('defect', 'defect')
        let defectsDetected = 0
        for (const { result } of defectRun.checkResults) {
            const status = [result.status].flat()[0]
            const failReasons = Array.isArray(result.failReasons)
                ? result.failReasons
                : [result.failReasons].filter(Boolean)
            if (status === 'failed' && failReasons.includes('different_images')) {
                defectsDetected++
            }
        }

        // 5. Verify zero dropped checks on the Syngrisi server
        const expectedChecks = (pairsCount + 3) * CHECKPOINT_NAMES.length
        const persistedChecks = await fetchSyngrisiChecks({
            syngrisiUrl,
            apiKey,
            appId: discoveredAppId,
            appName,
            testIds: sessionTestIds,
        })
        const persistedIds = new Set(persistedChecks.map((item) => item._id))
        const matchedExpectedCount = expectedCheckIds.filter((id) => persistedIds.has(id)).length
        const storedChecks = Math.max(persistedChecks.length, matchedExpectedCount)
        const droppedChecks = Math.max(0, expectedChecks - matchedExpectedCount)

        const medianNoSdkMs = round2(median(noSdkTimes))
        const medianScreenshotsOnlyMs = round2(median(screenshotsOnlyTimes))
        const medianWithSdkMs = round2(median(withSdkTimes))
        const p95NoSdkMs = round2(percentile(noSdkTimes, 95))
        const p95ScreenshotsOnlyMs = round2(percentile(screenshotsOnlyTimes, 95))
        const p95WithSdkMs = round2(percentile(withSdkTimes, 95))
        const medianOverheadPct = round2(100 * (medianWithSdkMs / medianNoSdkMs - 1))
        const medianSdkTransportOverheadPct = round2(100 * (medianWithSdkMs / medianScreenshotsOnlyMs - 1))
        const medianPairDiffMs = round2(median(totalPairDiffs))
        const medianSdkOnlyDiffMs = round2(median(sdkOnlyPairDiffs))
        const integrityOk = droppedChecks === 0 && falseAlarms === 0 && defectsDetected === CHECKPOINT_NAMES.length
        const verdict = !integrityOk
            ? 'negative'
            : medianOverheadPct < 20
                ? 'keep'
                : medianSdkTransportOverheadPct < 20
                    ? 'partial'
                    : 'negative'

        const summary = {
            pairs: pairsCount,
            medianNoSdkMs,
            medianScreenshotsOnlyMs,
            medianWithSdkMs,
            p95NoSdkMs,
            p95ScreenshotsOnlyMs,
            p95WithSdkMs,
            medianOverheadPct,
            medianSdkTransportOverheadPct,
            medianPairDiffMs,
            medianSdkOnlyDiffMs,
            falseAlarms,
            defectsDetected,
            expectedChecks,
            storedChecks,
            droppedChecks,
            verdict,
        }
        console.log(JSON.stringify(summary))

        if (!integrityOk || (process.env.STRICT_BUDGET_GATE === '1' && medianOverheadPct >= 20)) {
            process.exitCode = 1
        }
    } finally {
        await browser.close()
        await new Promise((resolve) => appServer.close(resolve))
    }
}

main().catch((error) => {
    console.error(error)
    process.exitCode = 2
})
