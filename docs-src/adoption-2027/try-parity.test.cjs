'use strict'

const assert = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { after, describe, it } = require('node:test')
const { pathToFileURL } = require('node:url')

function resolveDependency(name) {
    try {
        return require(name)
    } catch {
        const quickStartRequire = createRequire(path.resolve(__dirname, '../../quick-start/package.json'))
        return quickStartRequire(name)
    }
}

function resolveResemble() {
    const candidates = [
        () => require('@syngrisi/node-resemble.js'),
    ]
    if (process.env.SYNGRISI_NODE_MODULES) {
        const base = path.resolve(process.env.SYNGRISI_NODE_MODULES)
        candidates.push(
            () => createRequire(path.join(base, '_anchor.js'))('@syngrisi/node-resemble.js'),
            () => require(path.join(base, '@syngrisi/node-resemble.js')),
        )
    }
    candidates.push(
        () => createRequire(path.resolve(__dirname, '../../packages/syngrisi/package.json'))('@syngrisi/node-resemble.js'),
    )
    for (const load of candidates) {
        try {
            return load()
        } catch {
            // Try next resolution candidate.
        }
    }
    return null
}

function resolveSyngrisiUrl() {
    const raw = process.env.SYNGRISI_URL
    if (process.env.REQUIRE_SYNGRISI_SERVER === '1' && !raw) {
        assert.fail('REQUIRE_SYNGRISI_SERVER=1 requires SYNGRISI_URL (127.0.0.1 only)')
    }
    if (!raw) return null
    const parsed = new URL(raw)
    assert.ok(
        parsed.protocol === 'http:' || parsed.protocol === 'https:',
        `SYNGRISI_URL must use http or https, got: ${parsed.protocol}`,
    )
    assert.equal(
        parsed.hostname,
        '127.0.0.1',
        `SYNGRISI_URL must target 127.0.0.1 only, got: ${parsed.hostname}`,
    )
    return parsed.origin
}

const { chromium } = resolveDependency('playwright')
const { PNG } = resolveDependency('pngjs')
const quickStartLocal = require('../../quick-start/local.cjs')
const resemble = resolveResemble()
const TRY_HTML_PATH = path.resolve(__dirname, 'try.html')
const TRY_HTML_URL = pathToFileURL(TRY_HTML_PATH).href

function createPng(width, height, rgba) {
    const png = new PNG({ width, height })
    for (let i = 0; i < png.data.length; i += 4) {
        png.data[i] = rgba[0]
        png.data[i + 1] = rgba[1]
        png.data[i + 2] = rgba[2]
        png.data[i + 3] = rgba[3]
    }
    return png
}

function setPixel(png, x, y, rgba) {
    const idx = (y * png.width + x) * 4
    png.data[idx] = rgba[0]
    png.data[idx + 1] = rgba[1]
    png.data[idx + 2] = rgba[2]
    png.data[idx + 3] = rgba[3]
}

function fillRect(png, x0, y0, width, height, rgba) {
    for (let y = y0; y < y0 + height; y++) {
        for (let x = x0; x < x0 + width; x++) {
            setPixel(png, x, y, rgba)
        }
    }
}

function countDifferentPixels(a, b) {
    assert.equal(a.width, b.width)
    assert.equal(a.height, b.height)
    let diff = 0
    for (let i = 0; i < a.data.length; i += 4) {
        if (
            a.data[i] !== b.data[i] ||
            a.data[i + 1] !== b.data[i + 1] ||
            a.data[i + 2] !== b.data[i + 2] ||
            a.data[i + 3] !== b.data[i + 3]
        ) {
            diff++
        }
    }
    return diff
}

function buildEdgeCases() {
    const bg = [240, 244, 255, 255]
    const blue = [48, 79, 227, 255]
    const aa = [144, 162, 241, 255]
    const neutral = [120, 120, 120, 255]
    const neutralShift = [121, 120, 120, 255]

    // 1. identical (64x48)
    const identicalA = createPng(64, 48, bg)
    fillRect(identicalA, 12, 10, 40, 28, blue)
    const identicalB = createPng(64, 48, bg)
    fillRect(identicalB, 12, 10, 40, 28, blue)
    assert.equal(countDifferentPixels(identicalA, identicalB), 0)

    // 2. single-pixel (64x48, 1 pixel changed)
    const singleA = createPng(64, 48, bg)
    const singleB = createPng(64, 48, bg)
    setPixel(singleB, 10, 12, blue)
    assert.equal(countDifferentPixels(singleA, singleB), 1)

    // 3. antialiased-edge (64x48, diagonal 1px edge shifted by 1px horizontally -> 24 changed pixels)
    const aaA = createPng(64, 48, bg)
    const aaB = createPng(64, 48, bg)
    for (let row = 0; row < 12; row++) {
        const y = 18 + row
        const edgeX = 20 + row
        for (let x = 14; x < edgeX; x++) {
            setPixel(aaA, x, y, blue)
            setPixel(aaB, x, y, blue)
        }
        setPixel(aaA, edgeX, y, aa)
        setPixel(aaB, edgeX, y, blue)
        setPixel(aaB, edgeX + 1, y, aa)
    }
    assert.equal(countDifferentPixels(aaA, aaB), 24)

    // 4. alpha-transparency (64x48, 4x4 patch with identical RGB but alpha 255 -> 128)
    const alphaA = createPng(64, 48, bg)
    const alphaB = createPng(64, 48, bg)
    fillRect(alphaA, 20, 20, 4, 4, [48, 79, 227, 255])
    fillRect(alphaB, 20, 20, 4, 4, [48, 79, 227, 128])
    assert.equal(countDifferentPixels(alphaA, alphaB), 16)

    // 5. subtle-1lsb-noise (64x48, 8 pixels shifted by 1 RGB unit)
    const lsbA = createPng(64, 48, bg)
    const lsbB = createPng(64, 48, bg)
    fillRect(lsbA, 8, 8, 8, 1, neutral)
    fillRect(lsbB, 8, 8, 8, 1, neutralShift)
    assert.equal(countDifferentPixels(lsbA, lsbB), 8)

    // 6. dimension-mismatch (64x48 vs 65x48)
    const dimA = createPng(64, 48, bg)
    const dimB = createPng(65, 48, bg)

    return {
        identical: { baseline: PNG.sync.write(identicalA), current: PNG.sync.write(identicalB), width: 64, height: 48 },
        'single-pixel': { baseline: PNG.sync.write(singleA), current: PNG.sync.write(singleB), width: 64, height: 48, changedPixel: [10, 12] },
        'antialiased-edge': { baseline: PNG.sync.write(aaA), current: PNG.sync.write(aaB), width: 64, height: 48 },
        'alpha-transparency': { baseline: PNG.sync.write(alphaA), current: PNG.sync.write(alphaB), width: 64, height: 48 },
        'subtle-1lsb-noise': { baseline: PNG.sync.write(lsbA), current: PNG.sync.write(lsbB), width: 64, height: 48 },
        'dimension-mismatch': { baseline: PNG.sync.write(dimA), current: PNG.sync.write(dimB), width: 64, height: 48 },
    }
}

function buildCheckoutPair() {
    const white = [255, 255, 255, 255]
    const card = [245, 247, 252, 255]
    const header = [17, 29, 54, 255]
    const payButton = [48, 79, 227, 255]

    const baseline = createPng(120, 80, white)
    fillRect(baseline, 8, 8, 104, 64, card)
    fillRect(baseline, 16, 14, 88, 12, header)
    fillRect(baseline, 20, 48, 80, 20, payButton)

    const defect = createPng(120, 80, white)
    fillRect(defect, 8, 8, 104, 64, card)
    fillRect(defect, 16, 14, 88, 12, header)
    // Missing Pay button rectangle (80x20 = 1,600 changed pixels)
    assert.equal(countDifferentPixels(baseline, defect), 1600)

    return {
        baseline: PNG.sync.write(baseline),
        defect: PNG.sync.write(defect),
    }
}

async function compareInTryHtml(page, baselineBuffer, currentBuffer) {
    await page.click('#clear')
    await page.waitForFunction(() => document.querySelector('#report').textContent === '')
    const inputs = page.locator('#compare input[type="file"]')
    await inputs.first().setInputFiles({
        name: 'baseline.png',
        mimeType: 'image/png',
        buffer: baselineBuffer,
    })
    await inputs.last().setInputFiles({
        name: 'current.png',
        mimeType: 'image/png',
        buffer: currentBuffer,
    })
    await page.waitForFunction(() => document.querySelector('#report').textContent.trim().length > 0)
    return page.evaluate(() => {
        const report = document.querySelector('#report').textContent
        const canvas = document.querySelector('canvas')
        return {
            report,
            canvasHidden: canvas.hidden,
            canvasWidth: canvas.width,
            canvasHeight: canvas.height,
        }
    })
}

async function runResembleCompare(baselineBuffer, currentBuffer, opts = {}) {
    assert.ok(resemble, 'Expected @syngrisi/node-resemble.js to be loaded')
    return new Promise((resolve) => {
        const comparison = resemble(baselineBuffer).compareTo(currentBuffer)
        if (opts.ignore === 'exact' || opts.ignore === 'nothing' || !opts.ignore) {
            if (typeof comparison.exact === 'function') comparison.exact()
            else comparison.ignoreNothing()
        } else if (opts.ignore === 'tolerant') {
            comparison.ignoreNothing()
        } else if (opts.ignore === 'colors') {
            comparison.ignoreColors()
        } else if (opts.ignore === 'antialiasing') {
            comparison.ignoreAntialiasing()
        } else if (opts.ignore === 'alpha' && typeof comparison.ignoreAlpha === 'function') {
            comparison.ignoreAlpha()
        }
        comparison.onComplete(resolve)
    })
}

function createSyngrisiClient(baseUrl) {
    const rawKey = process.env.SYNGRISI_API_KEY
    const hashedKey = rawKey ? createHash('sha512').update(rawKey).digest('hex') : undefined
    const headers = hashedKey ? { apikey: hashedKey } : {}
    const sha512 = buf => createHash('sha512').update(buf).digest('hex')

    async function requestJson(urlPath, init = {}) {
        const res = await fetch(`${baseUrl}${urlPath}`, {
            ...init,
            headers: { ...headers, ...(init.headers || {}) },
        })
        const text = await res.text()
        let data
        try {
            data = JSON.parse(text)
        } catch {
            data = text
        }
        assert.ok(res.ok, `Syngrisi HTTP ${res.status} on ${urlPath}: ${text}`)
        return data
    }

    async function startSession({ name, app, run, runident, viewport }) {
        const session = await requestJson('/v1/client/startSession', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                name,
                status: 'Running',
                app,
                branch: 'main',
                suite: 'try-parity',
                run,
                runident,
                viewport,
                browser: 'chromium',
                browserName: 'chromium',
                browserVersion: '1.0',
                browserFullVersion: '1.0.0.0',
                os: process.platform,
            }),
        })
        return session.id || session._id
    }

    async function stopSession(testId) {
        if (!testId) return
        try {
            await fetch(`${baseUrl}/v1/client/stopSession/${testId}`, { method: 'POST', headers })
        } catch {
            // Best-effort cleanup.
        }
    }

    async function createCheck({ testId, name, png, app, viewport, toleranceThreshold }) {
        const form = new FormData()
        form.append('testid', testId)
        form.append('name', name)
        form.append('viewport', viewport)
        form.append('browserName', 'chromium')
        form.append('browserVersion', '1.0')
        form.append('browserFullVersion', '1.0.0.0')
        form.append('os', process.platform)
        form.append('appName', app)
        form.append('branch', 'main')
        form.append('suitename', 'try-parity')
        form.append('hashcode', sha512(png))
        if (toleranceThreshold !== undefined) {
            form.append('toleranceThreshold', String(toleranceThreshold))
        }
        form.append('file', new Blob([png], { type: 'image/png' }), `${name}.png`)
        return requestJson('/v1/client/createCheck', { method: 'POST', body: form })
    }

    async function acceptCheck(check) {
        const checkId = check._id || check.id
        const rawBaseline = check.actualSnapshotId || check.baselineId
        const baselineId = typeof rawBaseline === 'object' && rawBaseline
            ? (rawBaseline._id || rawBaseline.id)
            : rawBaseline
        return requestJson(`/v1/checks/${checkId}/accept`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ baselineId }),
        })
    }

    async function getCheckResult(checkId) {
        const query = encodeURIComponent(JSON.stringify({ _id: checkId }))
        const payload = await requestJson(`/v1/checks?filter=${query}`)
        const list = Array.isArray(payload) ? payload : (payload.results || payload.data || [])
        const record = list.find(item => (item._id || item.id) === checkId) || list[0]
        assert.ok(record, `Check ${checkId} not found in GET /v1/checks`)
        const parsedResult = typeof record.result === 'string' ? JSON.parse(record.result) : record.result
        return { record, parsedResult }
    }

    return { startSession, stopSession, createCheck, acceptCheck, getCheckResult }
}

describe('try.html parity, zero-network CSP, and Quick Start transition', () => {
    let browserPromise
    const tempDirs = []

    function getBrowser() {
        if (!browserPromise) {
            browserPromise = chromium.launch({
                headless: true,
                executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
            })
        }
        return browserPromise
    }

    after(async () => {
        if (browserPromise) {
            const browser = await browserPromise
            await browser.close()
        }
        for (const dir of tempDirs) {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })

    it('Test 1: emits strictly zero non-file: network requests and enforces CSP without errors', async () => {
        const browser = await getBrowser()
        const context = await browser.newContext({
            offline: false,
            viewport: { width: 1280, height: 880 },
        })
        const page = await context.newPage()
        page.setDefaultTimeout(5000)

        const nonFileRequests = []
        const pageErrors = []
        const consoleErrors = []

        page.on('request', req => {
            if (!req.url().startsWith('file:')) {
                nonFileRequests.push(req.url())
            }
        })
        page.on('pageerror', err => pageErrors.push(err.message))
        page.on('console', msg => {
            if (msg.type() === 'error') consoleErrors.push(msg.text())
        })

        try {
            await page.goto(TRY_HTML_URL)

            const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
            assert.ok(csp && csp.includes("default-src 'none'") && csp.includes("connect-src 'none'"))

            // Click through all 3 viewport tabs
            const tabs = page.locator('.tabs button')
            assert.equal(await tabs.count(), 3)
            for (const idx of [0, 1, 2]) {
                await tabs.nth(idx).click()
            }
            assert.equal(await page.innerText('#seen'), '3 of 3 screens viewed')
            assert.equal(await page.innerText('#answer'), 'The Pay button is missing on all three screens.')

            // Toggle #reveal
            await page.click('#reveal')
            assert.equal(await page.locator('#reveal').getAttribute('aria-pressed'), 'false')
            await page.click('#reveal')
            assert.equal(await page.locator('#reveal').getAttribute('aria-pressed'), 'true')

            // Compare two local PNG buffers and clear
            const pair = buildCheckoutPair()
            const res = await compareInTryHtml(page, pair.baseline, pair.defect)
            assert.equal(res.report, 'Changed pixels in pink — 1,600 of 9,600.')
            assert.equal(res.canvasHidden, false)

            await page.click('#clear')
            assert.equal(await page.innerText('#report'), '')
            assert.equal(await page.locator('canvas').evaluate(el => el.hidden), true)

            // Open #setup
            await page.click('a[href="#setup"]')
            assert.equal(await page.locator('#setup').evaluate(el => el.open), true)

            assert.deepEqual(nonFileRequests, [])
            assert.deepEqual(pageErrors, [])
            assert.deepEqual(consoleErrors, [])
        } finally {
            await context.close()
        }
    })

    it('Test 2: matches Syngrisi comparison semantics across all 6 edge-case PNG pairs', async () => {
        const syngrisiUrl = resolveSyngrisiUrl()
        const cases = buildEdgeCases()
        const browser = await getBrowser()
        const context = await browser.newContext({ offline: false, viewport: { width: 1280, height: 880 } })
        const page = await context.newPage()
        page.setDefaultTimeout(5000)

        try {
            await page.goto(TRY_HTML_URL)
            const bodyText = await page.innerText('body')
            assert.ok(bodyText.includes('This preview compares decoded pixels exactly. The Syngrisi server also supports thresholds and ignored regions'))

            // 1. identical
            const identicalRes = await compareInTryHtml(page, cases.identical.baseline, cases.identical.current)
            assert.equal(identicalRes.report, 'The images match.')
            assert.equal(identicalRes.canvasHidden, false)

            // 2. single-pixel
            const singleRes = await compareInTryHtml(page, cases['single-pixel'].baseline, cases['single-pixel'].current)
            assert.equal(singleRes.report, 'Changed pixels in pink — 1 of 3,072.')
            assert.equal(singleRes.canvasHidden, false)
            const [cx, cy] = cases['single-pixel'].changedPixel
            const pixelRgba = await page.evaluate(([x, y]) => {
                const canvas = document.querySelector('canvas')
                return Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data)
            }, [cx, cy])
            assert.deepEqual(pixelRgba, [240, 20, 94, 255])

            // 3. antialiased-edge
            const aaRes = await compareInTryHtml(page, cases['antialiased-edge'].baseline, cases['antialiased-edge'].current)
            assert.equal(aaRes.report, 'Changed pixels in pink — 24 of 3,072.')
            assert.equal(aaRes.canvasHidden, false)

            // 4. alpha-transparency
            const alphaRes = await compareInTryHtml(page, cases['alpha-transparency'].baseline, cases['alpha-transparency'].current)
            assert.equal(alphaRes.report, 'Changed pixels in pink — 16 of 3,072.')
            assert.equal(alphaRes.canvasHidden, false)

            // 5. subtle-1lsb-noise
            const lsbRes = await compareInTryHtml(page, cases['subtle-1lsb-noise'].baseline, cases['subtle-1lsb-noise'].current)
            assert.equal(lsbRes.report, 'Changed pixels in pink — 8 of 3,072.')
            assert.equal(lsbRes.canvasHidden, false)

            // 6. dimension-mismatch
            const dimRes = await compareInTryHtml(page, cases['dimension-mismatch'].baseline, cases['dimension-mismatch'].current)
            assert.equal(dimRes.report, 'Image sizes differ. Choose images with the same dimensions.')
            assert.equal(dimRes.canvasHidden, true)
        } finally {
            await context.close()
        }

        // Cross-check with @syngrisi/node-resemble.js when resolvable
        if (resemble) {
            const rIdentical = await runResembleCompare(cases.identical.baseline, cases.identical.current, { ignore: 'nothing' })
            assert.equal(Number(rIdentical.rawMisMatchPercentage), 0)
            assert.equal(rIdentical.isSameDimensions, true)

            const rSingle = await runResembleCompare(cases['single-pixel'].baseline, cases['single-pixel'].current, { ignore: 'nothing' })
            assert.ok(Number(rSingle.rawMisMatchPercentage) > 0)
            assert.equal(rSingle.isSameDimensions, true)

            const rAa = await runResembleCompare(cases['antialiased-edge'].baseline, cases['antialiased-edge'].current, { ignore: 'nothing' })
            assert.ok(Number(rAa.rawMisMatchPercentage) > 0)

            const rAlpha = await runResembleCompare(cases['alpha-transparency'].baseline, cases['alpha-transparency'].current, { ignore: 'nothing' })
            assert.ok(Number(rAlpha.rawMisMatchPercentage) > 0)

            const rLsbZero = await runResembleCompare(cases['subtle-1lsb-noise'].baseline, cases['subtle-1lsb-noise'].current, { ignore: 'nothing' })
            const rLsbIgnoreColors = await runResembleCompare(cases['subtle-1lsb-noise'].baseline, cases['subtle-1lsb-noise'].current, { ignore: 'tolerant' })
            assert.ok(Number(rLsbZero.rawMisMatchPercentage) > 0)
            assert.ok(Number(rLsbIgnoreColors.rawMisMatchPercentage) <= Number(rLsbZero.rawMisMatchPercentage))

            const rDim = await runResembleCompare(cases['dimension-mismatch'].baseline, cases['dimension-mismatch'].current, { ignore: 'nothing' })
            assert.equal(rDim.isSameDimensions, false)
        }

        // Cross-check with quick-start/local.cjs
        const localDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-parity-edge-'))
        tempDirs.push(localDir)
        for (const [name, expected] of [
            ['identical', 'passed'],
            ['single-pixel', 'failed'],
            ['antialiased-edge', 'failed'],
            ['alpha-transparency', 'failed'],
            ['subtle-1lsb-noise', 'failed'],
            ['dimension-mismatch', 'failed'],
        ]) {
            const first = quickStartLocal.check({ root: localDir, name, png: cases[name].baseline, approve: 'initial' })
            assert.equal(first.status, 'approved')
            const second = quickStartLocal.check({ root: localDir, name, png: cases[name].current })
            assert.equal(second.status, expected)
            if (name === 'dimension-mismatch') {
                assert.ok(second.findings.some(f => f.code === 'image-size'))
            }
        }

        // Cross-check against live Syngrisi server when SYNGRISI_URL is set
        if (syngrisiUrl) {
            const client = createSyngrisiClient(syngrisiUrl)
            const runIdent = `try-parity-${randomUUID()}`
            const app = 'try-parity-app'
            const testId = await client.startSession({
                name: 'try-parity-edge-cases',
                app,
                run: 'try-parity',
                runident: runIdent,
                viewport: '64x48',
            })
            try {
                async function submitPair(caseName, toleranceThreshold) {
                    const checkName = `${runIdent}-${caseName}`
                    const pair = cases[caseName]
                    const baseCheck = await client.createCheck({
                        testId,
                        name: checkName,
                        png: pair.baseline,
                        app,
                        viewport: '64x48',
                        toleranceThreshold,
                    })
                    await client.acceptCheck(baseCheck)
                    const currentCheck = await client.createCheck({
                        testId,
                        name: checkName,
                        png: pair.current,
                        app,
                        viewport: '64x48',
                        toleranceThreshold,
                    })
                    const id = currentCheck._id || currentCheck.id
                    return client.getCheckResult(id)
                }

                // 1. identical
                const { record: r1, parsedResult: p1 } = await submitPair('identical', 0)
                assert.deepEqual(r1.status, ['passed'])
                assert.equal(Number(p1.rawMisMatchPercentage), 0)

                // 2. single-pixel
                const { record: r2, parsedResult: p2 } = await submitPair('single-pixel', 0)
                assert.deepEqual(r2.status, ['failed'])
                assert.ok(r2.failReasons.includes('different_images'))
                assert.ok(Number(p2.rawMisMatchPercentage) > 0)

                // 3. antialiased-edge
                const { record: r3 } = await submitPair('antialiased-edge', 0)
                assert.deepEqual(r3.status, ['failed'])
                assert.ok(r3.failReasons.includes('different_images'))

                // 4. alpha-transparency
                const { record: r4 } = await submitPair('alpha-transparency', 0)
                assert.deepEqual(r4.status, ['failed'])
                assert.ok(r4.failReasons.includes('different_images'))

                // 5. subtle-1lsb-noise: 0 tolerance vs sub-threshold tolerance
                const lsbName = `${runIdent}-subtle-1lsb-noise`
                const lsbBase = await client.createCheck({
                    testId,
                    name: lsbName,
                    png: cases['subtle-1lsb-noise'].baseline,
                    app,
                    viewport: '64x48',
                    toleranceThreshold: 0,
                })
                await client.acceptCheck(lsbBase)

                const lsbZeroCheck = await client.createCheck({
                    testId,
                    name: lsbName,
                    png: cases['subtle-1lsb-noise'].current,
                    app,
                    viewport: '64x48',
                    toleranceThreshold: 0,
                })
                const { record: r5Zero, parsedResult: p5Zero } = await client.getCheckResult(lsbZeroCheck._id || lsbZeroCheck.id)
                assert.deepEqual(r5Zero.status, ['failed'])
                assert.ok(r5Zero.failReasons.includes('different_images'))
                assert.ok(Number(p5Zero.rawMisMatchPercentage) > 0)

                const subThreshold = Number((Number(p5Zero.rawMisMatchPercentage) + 0.1).toFixed(4))
                const lsbSubCheck = await client.createCheck({
                    testId,
                    name: lsbName,
                    png: cases['subtle-1lsb-noise'].current,
                    app,
                    viewport: '64x48',
                    toleranceThreshold: subThreshold,
                })
                const { record: r5Sub, parsedResult: p5Sub } = await client.getCheckResult(lsbSubCheck._id || lsbSubCheck.id)
                assert.deepEqual(r5Sub.status, ['passed'])
                assert.equal(p5Sub.passedByTolerance, true)

                // 6. dimension-mismatch
                const { record: r6 } = await submitPair('dimension-mismatch', 0)
                assert.deepEqual(r6.status, ['failed'])
                assert.ok(r6.failReasons.includes('wrong_dimensions'))
            } finally {
                await client.stopSession(testId)
            }
        }
    })

    it('Test 3: transitions from try.html diff result via #setup to Goal #1 Quick Start onboarding and defect cycle', async () => {
        const syngrisiUrl = resolveSyngrisiUrl()
        const pair = buildCheckoutPair()
        const browser = await getBrowser()
        const context = await browser.newContext({ offline: false, viewport: { width: 1280, height: 880 } })
        const page = await context.newPage()
        page.setDefaultTimeout(5000)

        try {
            await page.goto(TRY_HTML_URL)
            const diffResult = await compareInTryHtml(page, pair.baseline, pair.defect)
            assert.equal(diffResult.report, 'Changed pixels in pink — 1,600 of 9,600.')
            assert.equal(diffResult.canvasHidden, false)

            // Click Quick start ↗ link and verify #setup details & relative docs links
            await page.click('a[href="#setup"]')
            const setupInfo = await page.evaluate(() => {
                const details = document.querySelector('#setup')
                return {
                    open: details.open,
                    text: details.innerText,
                    hrefs: Array.from(details.querySelectorAll('a')).map(a => a.getAttribute('href')),
                }
            })
            assert.equal(setupInfo.open, true)
            assert.ok(setupInfo.text.includes('./quick-start/syngrisi'))
            assert.ok(setupInfo.text.includes('yarn create sy'))
            assert.deepEqual(setupInfo.hrefs, [
                '../../quick-start/README.md',
                '../../packages/playwright-sdk/README.md',
                '../../README.md#-quick-start',
            ])

            for (const href of setupInfo.hrefs) {
                const fileRel = href.split('#')[0]
                const resolved = path.resolve(path.dirname(TRY_HTML_PATH), fileRel)
                assert.ok(fs.statSync(resolved).isFile(), `Expected readable file at ${resolved}`)
                const content = fs.readFileSync(resolved, 'utf8')
                assert.ok(content.length > 0)
                if (fileRel.includes('playwright-sdk')) {
                    assert.match(content, /playwright/i)
                } else {
                    assert.match(content, /quick start/i)
                }
            }
        } finally {
            await context.close()
        }

        // Goal #1 local onboarding cycle via quick-start/local.cjs
        const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-quickstart-cycle-'))
        tempDirs.push(projectDir)

        const step1 = quickStartLocal.check({ root: projectDir, name: 'checkout-pay-button', png: pair.baseline, approve: 'initial' })
        assert.equal(step1.status, 'approved')

        const step2 = quickStartLocal.check({ root: projectDir, name: 'checkout-pay-button', png: pair.baseline })
        assert.equal(step2.status, 'passed')

        const step3 = quickStartLocal.check({ root: projectDir, name: 'checkout-pay-button', png: pair.defect })
        assert.equal(step3.status, 'failed')

        const step4 = quickStartLocal.check({ root: projectDir, name: 'checkout-pay-button', png: pair.baseline })
        assert.equal(step4.status, 'passed')

        const hist = quickStartLocal.history(projectDir)
        assert.deepEqual(hist.map(item => item.status), ['passed', 'failed', 'passed', 'approved'])

        // Also verify same onboarding -> passed -> failed -> passed cycle on live Syngrisi server when SYNGRISI_URL is set
        if (syngrisiUrl) {
            const client = createSyngrisiClient(syngrisiUrl)
            const runIdent = `try-quickstart-${randomUUID()}`
            const app = 'try-parity-quickstart'
            const checkName = `${runIdent}-checkout`
            const testId = await client.startSession({
                name: 'try-quickstart-cycle',
                app,
                run: 'try-quickstart',
                runident: runIdent,
                viewport: '120x80',
            })
            try {
                const c1 = await client.createCheck({ testId, name: checkName, png: pair.baseline, app, viewport: '120x80', toleranceThreshold: 0 })
                assert.equal([c1.status].flat()[0], 'new')
                await client.acceptCheck(c1)

                const c2 = await client.createCheck({ testId, name: checkName, png: pair.baseline, app, viewport: '120x80', toleranceThreshold: 0 })
                const { record: r2 } = await client.getCheckResult(c2._id || c2.id)
                assert.deepEqual(r2.status, ['passed'])

                const c3 = await client.createCheck({ testId, name: checkName, png: pair.defect, app, viewport: '120x80', toleranceThreshold: 0 })
                const { record: r3 } = await client.getCheckResult(c3._id || c3.id)
                assert.deepEqual(r3.status, ['failed'])
                assert.ok(r3.failReasons.includes('different_images'))

                const c4 = await client.createCheck({ testId, name: checkName, png: pair.baseline, app, viewport: '120x80', toleranceThreshold: 0 })
                const { record: r4 } = await client.getCheckResult(c4._id || c4.id)
                assert.deepEqual(r4.status, ['passed'])
            } finally {
                await client.stopSession(testId)
            }
        }
    })
})
