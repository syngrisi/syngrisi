'use strict';

/**
 * Deterministic generator for the 200-task synthetic UI diff review pack used by
 * scripts/adoption-vision.cjs and scripts/adoption-score.py (Goal #6).
 *
 * Generates 100 screenshot pairs (5 realistic CSS changes across 20 viewport widths)
 * rendered in headless Chromium, plus 200 tasks (2 per pair: 1 matching Scope -> non_defect,
 * 1 mismatched Scope -> defect) in <outDir>/review-pack/index.html, <outDir>/review-pack/png/,
 * and <outDir>/truth.csv.
 *
 * Usage:
 *   node scripts/adoption-vision-pack.cjs <outDir>
 */

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const qsRequire = createRequire(path.resolve(REPO_ROOT, 'quick-start/package.json'));
const { chromium } = qsRequire('playwright');
const { PNG } = qsRequire('pngjs');

const WIDTHS = [
    360, 390, 412, 480, 540,
    600, 680, 768, 840, 900,
    960, 1024, 1100, 1180, 1280,
    1366, 1440, 1536, 1600, 1720,
];
const HEIGHT = 720;

const CHANGES = [
    {
        key: 'hide-pay-cta',
        scope: 'Hide the primary Pay $129.00 checkout button while keeping the order total and Apply Coupon button unchanged',
        css: '#pay-btn { visibility: hidden !important; }',
    },
    {
        key: 'green-pay-cta',
        scope: 'Change the primary Pay $129.00 button background color from blue to emerald green without changing its text or layout',
        css: '#pay-btn { background: #059669 !important; border-color: #047857 !important; }',
    },
    {
        key: 'show-promo-banner',
        scope: 'Display the yellow top promotional notice banner above the checkout summary card',
        css: '#promo-banner { display: flex !important; }',
    },
    {
        key: 'red-stock-badge',
        scope: 'Change the header status badge background from blue to red alert styling with white text',
        css: '#stock-badge { background: #dc2626 !important; color: #ffffff !important; }',
    },
    {
        key: 'clip-order-total',
        scope: 'Clip the order total price width to 34px and color the price text red',
        css: '#order-total { width: 34px !important; overflow: hidden !important; white-space: nowrap !important; display: inline-block !important; color: #dc2626 !important; }',
    },
];

function deterministicUuid(seedText) {
    const hex = createHash('sha256').update(seedText).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function seededShuffle(items, seedText) {
    const arr = [...items];
    let state = createHash('sha256').update(seedText).digest();
    for (let i = arr.length - 1; i > 0; i--) {
        state = createHash('sha256').update(state).digest();
        const j = state.readUInt32BE(0) % (i + 1);
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }
    return arr;
}

function buildHtml(extraCss = '') {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
*, *::before, *::after {
    box-sizing: border-box;
    animation: none !important;
    transition: none !important;
    -webkit-font-smoothing: antialiased;
}
html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #f1f5f9;
    color: #0f172a;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 14px;
}
button, input {
    -webkit-appearance: none;
    appearance: none;
    border-radius: 0;
    font-family: inherit;
}
.topbar {
    height: 50px;
    background: #0f172a;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 20px;
    font-weight: 700;
}
.wrap {
    max-width: 760px;
    margin: 22px auto;
    padding: 0 16px;
}
#promo-banner {
    display: none;
    align-items: center;
    justify-content: space-between;
    height: 44px;
    padding: 0 14px;
    margin-bottom: 12px;
    background: #fef08a;
    color: #713f12;
    border: 2px solid #eab308;
    font-weight: 700;
}
.card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    padding: 18px;
}
.row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
}
.badge {
    padding: 5px 12px;
    background: #dbeafe;
    color: #1e40af;
    font-size: 12px;
    font-weight: 700;
}
.preview {
    margin: 14px 0;
    height: 96px;
    background: #e2e8f0;
    border-left: 6px solid #2563eb;
    display: flex;
    align-items: center;
    padding: 0 16px;
    font-weight: 700;
}
.btn-secondary {
    padding: 9px 14px;
    background: #f8fafc;
    color: #0f172a;
    border: 1px solid #94a3b8;
    font-weight: 700;
}
.btn-primary {
    padding: 11px 22px;
    background: #2563eb;
    color: #ffffff;
    border: 2px solid #1d4ed8;
    font-size: 14px;
    font-weight: 700;
}
${extraCss}
</style>
</head>
<body>
    <div class="topbar">
        <span>Studio Store · Express Checkout</span>
        <span>Order #2027</span>
    </div>
    <div class="wrap">
        <div id="promo-banner"><span>Holiday Flash Offer · Free Express Shipping Applied</span><span>ACTIVE</span></div>
        <div class="card">
            <div class="row">
                <h1 style="margin:0;font-size:19px;">Studio Headphones Pro</h1>
                <span id="stock-badge" class="badge">IN STOCK</span>
            </div>
            <div class="preview">1 × Acoustic Studio Headphones · Matte Slate</div>
            <div class="row" style="padding:10px 0;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin-bottom:14px;">
                <button id="coupon-btn" class="btn-secondary">Apply Coupon</button>
                <div>Total Due: <strong id="order-total" style="font-size:22px;">$129.00</strong></div>
            </div>
            <div class="row">
                <span style="color:#475569;font-size:12px;">Encrypted local payment</span>
                <button id="pay-btn" class="btn-primary">Pay $129.00</button>
            </div>
        </div>
    </div>
</body>
</html>`;
}

async function main() {
    const outDir = path.resolve(process.argv[2] || '');
    assert.ok(process.argv[2], 'Usage: node scripts/adoption-vision-pack.cjs <outDir>');

    const packDir = path.join(outDir, 'review-pack');
    const pngDir = path.join(packDir, 'png');
    fs.mkdirSync(pngDir, { recursive: true });

    const browser = await chromium.launch({
        headless: true,
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    });

    const articles = [];
    const truthRows = [];

    try {
        for (let wIdx = 0; wIdx < WIDTHS.length; wIdx++) {
            const width = WIDTHS[wIdx];
            const page = await browser.newPage({ viewport: { width, height: HEIGHT } });
            try {
                await page.setContent(buildHtml(''));
                const beforeBuf = await page.screenshot({ animations: 'disabled' });
                const beforePng = PNG.sync.read(beforeBuf);
                assert.equal(beforePng.width, width);
                assert.equal(beforePng.height, HEIGHT);

                for (let cIdx = 0; cIdx < CHANGES.length; cIdx++) {
                    const change = CHANGES[cIdx];
                    const pairId = deterministicUuid(`syngrisi-vision-pair-v1-${wIdx}-${cIdx}`);

                    await page.setContent(buildHtml(change.css));
                    const afterBuf = await page.screenshot({ animations: 'disabled' });
                    assert.equal(afterBuf.equals(beforeBuf), false, `Expected visible diff for ${change.key} at width ${width}`);

                    fs.writeFileSync(path.join(pngDir, `${pairId}-before.png`), beforeBuf);
                    fs.writeFileSync(path.join(pngDir, `${pairId}-after.png`), afterBuf);

                    const matchTaskId = deterministicUuid(`syngrisi-vision-task-match-v1-${wIdx}-${cIdx}`);
                    const mismatchChange = CHANGES[(cIdx + 1 + (wIdx % (CHANGES.length - 1))) % CHANGES.length];
                    const mismatchTaskId = deterministicUuid(`syngrisi-vision-task-defect-v1-${wIdx}-${cIdx}`);

                    articles.push({
                        taskId: matchTaskId,
                        pairId,
                        scope: change.scope,
                    });
                    truthRows.push({ id: matchTaskId, truth: 'non_defect' });

                    articles.push({
                        taskId: mismatchTaskId,
                        pairId,
                        scope: mismatchChange.scope,
                    });
                    truthRows.push({ id: mismatchTaskId, truth: 'defect' });
                }
            } finally {
                await page.close();
            }
        }
    } finally {
        await browser.close();
    }

    assert.equal(articles.length, 200);
    assert.equal(truthRows.length, 200);

    const shuffledArticles = seededShuffle(articles, 'syngrisi-vision-pack-order-2027');
    const shuffledTruth = seededShuffle(truthRows, 'syngrisi-vision-truth-order-2027');

    const htmlLines = [
        '<!doctype html>',
        '<html lang="en"><meta charset="utf-8"><title>Syngrisi Synthetic Vision Review Pack</title><body>',
        ...shuffledArticles.map(
            (a) => `<article><h2>${a.taskId}</h2><p>Scope: ${a.scope}</p><a href="png/${a.pairId}-before.png">Before</a> <a href="png/${a.pairId}-after.png">After</a></article>`,
        ),
        '</body></html>',
        '',
    ];
    fs.writeFileSync(path.join(packDir, 'index.html'), htmlLines.join('\n'));

    const csvLines = [
        'id,truth',
        ...shuffledTruth.map((r) => `${r.id},${r.truth}`),
        '',
    ];
    fs.writeFileSync(path.join(outDir, 'truth.csv'), csvLines.join('\n'));

    console.log(JSON.stringify({
        ok: true,
        pairs: 100,
        tasks: 200,
        packDir,
        truthCsv: path.join(outDir, 'truth.csv'),
    }));
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
