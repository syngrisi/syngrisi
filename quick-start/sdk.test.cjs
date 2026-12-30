const assert = require('node:assert/strict')
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { chromium } = require('playwright')
const { PlaywrightDriver } = require('@syngrisi/playwright-sdk')
const { history } = require('./local.cjs')
const { startSdkAdapter } = require('./sdk.cjs')

test('published Playwright SDK uses local checks and only seeds by explicit opt-in', async t => {
    const root = mkdtempSync(join(tmpdir(), 'syngrisi-sdk-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const browser = await chromium.launch({ headless: true })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 64, height: 64 } })
    const params = {
        test: 'home', app: 'demo', suite: 'smoke', branch: 'main',
        run: 'local', runident: 'local-1', os: process.platform,
    }
    const baselinePath = join(root, '.syngrisi', 'baselines.json')
    const run = async (seed, exercise) => {
        const { url, headers, close } = await startSdkAdapter({ root, seed })
        try {
            const driver = new PlaywrightDriver({ page, url, headers })
            const started = await driver.startTestSession({ params })
            assert.ok(started._id)
            await exercise(driver, url, headers)
            assert.equal((await driver.stopTestSession())._id, started._id)
        } finally {
            await close()
        }
    }
    await page.setContent('<body style="background: red;"></body>')
    const screenshot = await page.screenshot()
    const submit = (driver, imageBuffer = screenshot) => driver.check({
        checkName: 'home / desktop', imageBuffer, params: {},
    })

    await run(false, async (driver, url, headers) => {
        assert.deepEqual((await submit(driver)).status, ['new'])
        assert.equal(existsSync(baselinePath), false)
        const error = await driver.check({
            checkName: 'home / desktop',
            imageBuffer: screenshot,
            params: { toleranceThreshold: 0.1 },
            suppressErrors: true,
        })
        assert.match(error.errorMsg, /Unsupported local SDK field: toleranceThreshold/)

        const noHeader = await fetch(url + 'v1/client/startSession', { method: 'POST' })
        assert.equal(noHeader.status, 403)
        const browserOrigin = await fetch(url + 'v1/client/startSession', {
            method: 'POST', headers: { ...headers, origin: 'https://example.test' },
        })
        assert.equal(browserOrigin.status, 403)
        assert.equal(browserOrigin.headers.get('access-control-allow-origin'), null)
        const accept = await fetch(url + 'v1/checks/id/accept', { method: 'POST', headers })
        assert.equal(accept.status, 404)
    })

    await run(true, async driver => {
        assert.deepEqual((await submit(driver)).status, ['new'])
        const baseline = readFileSync(baselinePath, 'utf8')
        assert.deepEqual((await submit(driver)).status, ['passed'])
        await page.setContent('<body style="background: blue;"></body>')
        assert.deepEqual((await submit(driver, await page.screenshot())).status, ['failed'])
        assert.equal(readFileSync(baselinePath, 'utf8'), baseline)
    })

    assert.deepEqual(history(root).map(run => run.status), ['failed', 'passed', 'approved', 'new'])
})
