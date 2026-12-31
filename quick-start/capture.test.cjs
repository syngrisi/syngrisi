const assert = require('node:assert/strict')
const { test } = require('node:test')
const { mkdtempSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
const { capture } = require('./capture.cjs')
const { check, readManifest } = require('./local.cjs')

function launchBrowser(t) {
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
    return chromium.launch({ headless: true, executablePath }).then(browser => {
        t.after(() => browser.close())
        return browser
    })
}

function makeTempRoot(t) {
    const root = mkdtempSync(join(tmpdir(), 'capture-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    return root
}

function createSolidPng(width, height, [r, g, b, a = 255]) {
    const png = new PNG({ width, height })
    for (let i = 0; i < png.data.length; i += 4) {
        png.data[i] = r
        png.data[i + 1] = g
        png.data[i + 2] = b
        png.data[i + 3] = a
    }
    return PNG.sync.write(png)
}

function countMismatchedPixels(a, b, { yStart = 0, yEnd = a.height, yOffsetB = 0 } = {}) {
    let mismatches = 0
    for (let y = yStart; y < yEnd; y += 1) {
        const bY = y + yOffsetB
        for (let x = 0; x < a.width; x += 1) {
            const idxA = (y * a.width + x) * 4
            const idxB = (bY * b.width + x) * 4
            if (
                a.data[idxA] !== b.data[idxB] ||
                a.data[idxA + 1] !== b.data[idxB + 1] ||
                a.data[idxA + 2] !== b.data[idxB + 2] ||
                a.data[idxA + 3] !== b.data[idxB + 3]
            ) {
                mismatches += 1
            }
        }
    }
    return mismatches
}

test('captures a PNG with browser settings and document readiness metadata', async t => {
    const browser = await launchBrowser(t)
    const page = await browser.newPage({
        viewport: { width: 560, height: 300 },
        deviceScaleFactor: 2,
        locale: 'fr-FR',
        timezoneId: 'Europe/Paris',
    })
    const origin = 'http://capture.test'
    let finishPending
    const pending = new Promise(resolve => { finishPending = resolve })
    t.after(finishPending)
    await page.route(origin + '/**', async route => {
        switch (new URL(route.request().url()).pathname) {
            case '/':
                await route.fulfill({
                    contentType: 'text/html',
                    body: '<img src="/good.svg"><img src="/broken"><img src="/pending"><img>',
                })
                break
            case '/good.svg':
                await route.fulfill({
                    contentType: 'image/svg+xml',
                    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1"/></svg>',
                })
                break
            case '/broken':
                await route.abort()
                break
            case '/pending':
                await pending
                await route.abort().catch(() => {})
                break
        }
    })

    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.images[0].complete && document.images[1].complete)
    const result = await capture(page)
    finishPending()

    assert.ok(Buffer.isBuffer(result.png))
    assert.deepEqual([...result.png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
    assert.equal(result.png.readUInt32BE(16), 1120)
    assert.equal(result.png.readUInt32BE(20), 600)
    assert.deepEqual(result.metadata, {
        browserName: 'chromium',
        browserVersion: browser.version(),
        os: result.metadata.os,
        viewport: { width: 560, height: 300 },
        deviceScaleFactor: 2,
        locale: 'fr-FR',
        timezone: 'Europe/Paris',
        fonts: [],
        fontsReady: true,
        pendingImages: 1,
        brokenImages: 1,
    })
    assert.ok(result.metadata.os)
})

test('a missing asset and a changed screen produce clues without approving the change', async t => {
    const root = makeTempRoot(t)
    const browser = await launchBrowser(t)
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } })
    await page.setContent('<button>Pay</button>')
    const original = await capture(page)
    check({ root, name: 'checkout', ...original, approve: true })
    await page.setViewportSize({ width: 390, height: 300 })
    await page.setContent('<img src="data:image/png,invalid">')
    const result = check({ root, name: 'checkout', ...await capture(page) })
    assert.equal(result.status, 'failed')
    assert.deepEqual(result.findings.map(item => item.code), ['image-size', 'viewport', 'broken-images'])
    assert.equal(check({ root, name: 'checkout', ...original }).status, 'passed')
})

test('detects environment differences across scale factor, locale, timezone, browser version, and fonts without overwriting baseline', async t => {
    const root = makeTempRoot(t)
    const browser = await launchBrowser(t)
    const html = '<!doctype html><html><body style="margin:0;padding:16px;font-family:sans-serif"><h1>Total</h1></body></html>'

    const baselinePage = await browser.newPage({
        viewport: { width: 420, height: 260 },
        deviceScaleFactor: 1,
        locale: 'en-US',
        timezoneId: 'UTC',
    })
    await baselinePage.setContent(html)
    const baseline = await capture(baselinePage)
    const baselineMeta = { ...baseline.metadata, fonts: ['Inter'] }
    const approved = check({ root, name: 'env-drift', png: baseline.png, metadata: baselineMeta, approve: true })
    assert.equal(approved.status, 'approved')
    const manifestBefore = readManifest(join(root, '.syngrisi', 'baselines.json'))

    const currentPage = await browser.newPage({
        viewport: { width: 420, height: 260 },
        deviceScaleFactor: 2,
        locale: 'de-DE',
        timezoneId: 'Europe/Berlin',
    })
    await currentPage.setContent(html)
    const current = await capture(currentPage)
    const result = check({
        root,
        name: 'env-drift',
        png: current.png,
        metadata: {
            ...current.metadata,
            browserVersion: '0.0-ci-runner',
            fonts: ['Liberation Sans'],
        },
    })

    assert.equal(result.status, 'failed')
    const codes = result.findings.map(item => item.code)
    for (const expectedCode of ['image-size', 'browser-version', 'device-scale-factor', 'locale', 'timezone', 'fonts']) {
        assert.ok(codes.includes(expectedCode), `Expected finding code "${expectedCode}", got ${JSON.stringify(codes)}`)
    }
    assert.deepEqual(readManifest(join(root, '.syngrisi', 'baselines.json')), manifestBefore)
    assert.equal(check({ root, name: 'env-drift', png: baseline.png, metadata: baselineMeta }).status, 'passed')
})

test('detects unready below-the-fold lazy-loaded image and passes once scrolled and decoded', async t => {
    const root = makeTempRoot(t)
    const browser = await launchBrowser(t)
    const origin = 'http://lazy.test'
    const belowPng = createSolidPng(160, 120, [34, 197, 94, 255])
    const html = [
        '<!doctype html>',
        '<html>',
        '<body style="margin:0;height:1800px;background:#ffffff">',
        '<header style="height:60px;background:#1e293b"></header>',
        '<img id="hero-lazy" loading="lazy" src="/below.png" width="160" height="120" style="margin-top:1400px;display:block">',
        '</body>',
        '</html>',
    ].join('')

    let releaseBelow = null
    let belowGate = null
    t.after(() => { if (releaseBelow) releaseBelow() })

    async function mountRoutes(page) {
        await page.route(origin + '/**', async route => {
            const { pathname } = new URL(route.request().url())
            if (pathname === '/') {
                await route.fulfill({ contentType: 'text/html', body: html })
                return
            }
            if (pathname === '/below.png') {
                if (belowGate) await belowGate
                await route.fulfill({ contentType: 'image/png', body: belowPng })
                return
            }
            await route.abort()
        })
    }

    const baselinePage = await browser.newPage({ viewport: { width: 400, height: 300 } })
    await mountRoutes(baselinePage)
    await baselinePage.goto(origin, { waitUntil: 'domcontentloaded' })
    await baselinePage.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await baselinePage.waitForFunction(() => {
        const img = document.getElementById('hero-lazy')
        return Boolean(img && img.complete && img.naturalWidth === 160)
    })
    await baselinePage.evaluate(() => window.scrollTo(0, 0))
    const baseline = await capture(baselinePage, { fullPage: true })
    assert.equal(baseline.metadata.pendingImages, 0)
    assert.equal(baseline.metadata.brokenImages, 0)
    const approved = check({ root, name: 'lazy-below-fold', ...baseline, approve: true })
    assert.equal(approved.status, 'approved')

    belowGate = new Promise(resolve => { releaseBelow = resolve })
    const freshPage = await browser.newPage({ viewport: { width: 400, height: 300 } })
    await mountRoutes(freshPage)
    await freshPage.goto(origin, { waitUntil: 'domcontentloaded' })

    // Capture without scrolling while the below-the-fold lazy image is still pending.
    const unready = await capture(freshPage, { fullPage: true })
    assert.equal(unready.metadata.pendingImages, 1)
    const failed = check({ root, name: 'lazy-below-fold', ...unready })
    assert.equal(failed.status, 'failed')
    assert.ok(failed.findings.some(item => item.code === 'pending-images'))

    // Release the pending image request, scroll to trigger/finish lazy loading, and return to top.
    belowGate = null
    releaseBelow()
    releaseBelow = null
    await freshPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await freshPage.waitForFunction(() => {
        const img = document.getElementById('hero-lazy')
        return Boolean(img && img.complete && img.naturalWidth === 160)
    })
    await freshPage.evaluate(() => window.scrollTo(0, 0))

    const ready = await capture(freshPage, { fullPage: true })
    assert.equal(ready.metadata.pendingImages, 0)
    const passed = check({ root, name: 'lazy-below-fold', ...ready })
    assert.equal(passed.status, 'passed')
    assert.equal(passed.findings.length, 0)
})

test('distinguishes pure +48px vertical banner shift from a missing button below the banner', async t => {
    const root = makeTempRoot(t)
    const browser = await launchBrowser(t)
    const page = await browser.newPage({ viewport: { width: 440, height: 420 }, deviceScaleFactor: 1 })

    const renderLayout = ({ withBanner = false, hideButton = false } = {}) => [
        '<!doctype html>',
        '<html>',
        '<body style="margin:0;background:#ffffff;overflow:hidden">',
        withBanner ? '<div id="promo-banner" style="width:440px;height:48px;background:#ffb464"></div>' : '',
        '<div style="padding:24px 24px 0 24px">',
        '<div id="card" style="width:392px;height:336px;background:#f1f5f9;padding:24px;box-sizing:border-box">',
        '<div style="width:220px;height:20px;background:#0f172a;margin-bottom:16px"></div>',
        '<div style="width:300px;height:14px;background:#64748b;margin-bottom:24px"></div>',
        `<div id="pay-btn" style="width:180px;height:44px;background:#304fe3;${hideButton ? 'visibility:hidden;' : ''}"></div>`,
        '</div>',
        '</div>',
        '</body>',
        '</html>',
    ].join('')

    const screenshotOptions = { animations: 'disabled', caret: 'hide' }

    await page.setContent(renderLayout({ withBanner: false, hideButton: false }))
    const baseline = await capture(page, screenshotOptions)
    assert.equal(check({ root, name: 'banner-shift', ...baseline, approve: true }).status, 'approved')
    const baselinePng = PNG.sync.read(baseline.png)

    // Control: +48px promo banner shifts card and #pay-btn down, with #pay-btn still visible.
    await page.setContent(renderLayout({ withBanner: true, hideButton: false }))
    const control = await capture(page, screenshotOptions)
    const controlResult = check({ root, name: 'banner-shift', ...control })
    assert.equal(controlResult.status, 'failed')
    const shiftedControlPng = PNG.sync.read(control.png)
    assert.equal(
        countMismatchedPixels(baselinePng, shiftedControlPng, { yStart: 0, yEnd: 420 - 48, yOffsetB: 48 }),
        0
    )

    // Defect: same +48px promo banner plus hidden #pay-btn below the banner.
    await page.setContent(renderLayout({ withBanner: true, hideButton: true }))
    const defect = await capture(page, screenshotOptions)
    const defectResult = check({ root, name: 'banner-shift', ...defect })
    assert.equal(defectResult.status, 'failed')
    const shiftedDefectPng = PNG.sync.read(defect.png)

    // Masking only the top 48px banner still leaves changed pixels below the banner.
    assert.ok(countMismatchedPixels(baselinePng, shiftedDefectPng, { yStart: 48, yEnd: 420, yOffsetB: 0 }) > 0)

    // Compensating for the +48px shift still isolates the missing 180x44 button (>= 7920 pixels).
    const shiftCompensatedMismatches = countMismatchedPixels(baselinePng, shiftedDefectPng, {
        yStart: 0,
        yEnd: 420 - 48,
        yOffsetB: 48,
    })
    assert.ok(
        shiftCompensatedMismatches >= 180 * 44,
        `Expected at least ${180 * 44} mismatched pixels after shift compensation, got ${shiftCompensatedMismatches}`
    )
})
