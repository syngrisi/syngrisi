const assert = require('node:assert/strict')
const { test } = require('node:test')
const { chromium } = require('playwright')
const { capture } = require('./capture.cjs')

test('captures a PNG with browser settings and document readiness metadata', async t => {
    const browser = await chromium.launch({ headless: true })
    t.after(() => browser.close())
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
    const { mkdtempSync, rmSync } = require('node:fs')
    const { check } = require('./local.cjs')
    const root = mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'capture-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const browser = await chromium.launch()
    t.after(() => browser.close())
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
