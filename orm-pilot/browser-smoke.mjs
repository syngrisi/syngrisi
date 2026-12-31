import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(new URL('../packages/syngrisi/e2e/package.json', import.meta.url))

// The visual cycle uses 16×16 solid PNGs. The viewer draws each image at the
// horizontal center of its Fabric canvas, starting at the top edge.
async function waitForCanvasPixel(page, expected) {
    await page.waitForFunction(expected => {
        const canvas = document.querySelector('canvas.lower-canvas')
        if (!canvas?.clientWidth) return false
        const scale = canvas.width / canvas.clientWidth
        const pixel = canvas.getContext('2d').getImageData(
            Math.floor(canvas.width / 2), Math.floor(8 * scale), 1, 1,
        ).data
        return pixel[3] === 255 && (expected === null || pixel.slice(0, 3).every(value => value === expected))
    }, expected)
}

export async function reviewFailedCheck({
    origin, checkId, checkName, actualSnapshotId, playwright = process.env.VISUAL_SMOKE_PLAYWRIGHT,
}) {
    const { chromium } = require(playwright ? resolve(playwright) : 'playwright')
    const browser = await chromium.launch({ headless: true })
    let page
    const pageErrors = []
    const snapshots = new Set()

    try {
        page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
        page.setDefaultTimeout(10000)
        page.on('pageerror', error => pageErrors.push(error.message))
        page.on('response', response => {
            const url = new URL(response.url())
            if (url.origin === origin && response.status() >= 400) pageErrors.push(response.status() + ' ' + url.pathname)
            if (url.origin === origin && url.pathname.startsWith('/snapshoots/') &&
                response.ok() && response.headers()['content-type']?.startsWith('image/png')) {
                snapshots.add(url.pathname)
            }
        })
        const home = await page.goto(origin)
        assert.equal(home?.status(), 200, 'Server did not serve the built UI')
        await page.getByRole('link', { name: 'Review Queue', exact: true }).first().click()
        await page.getByRole('heading', { name: 'Review Queue', exact: true }).waitFor()
        await page.getByText('1 to review', { exact: true }).waitFor()
        await page.getByText(checkName, { exact: true }).waitFor()
        await page.getByRole('button', { name: 'Start review', exact: true }).click()
        await page.waitForURL(url => url.searchParams.get('checkId') === checkId)

        const dialog = page.getByRole('dialog')
        const accept = dialog.getByRole('button', { name: 'Accept baseline', exact: true })
        await dialog.locator(`[data-review-id="${checkId}"]`).waitFor()
        await dialog.locator('[data-segment-value="diff"][data-segment-active="true"]').waitFor()
        await waitForCanvasPixel(page, null)
        assert.equal(snapshots.size, 3, 'Viewer should load the expected, actual and diff PNGs')
        await dialog.locator('[data-check="expected-view"]').click()
        await waitForCanvasPixel(page, 0)
        await dialog.locator('[data-check="actual-view"]').click()
        await waitForCanvasPixel(page, 255)

        const [response] = await Promise.all([
            page.waitForResponse(response =>
                response.url() === `${origin}/v1/checks/${checkId}/accept` &&
                response.request().method() === 'PUT',
            ),
            accept.click(),
        ])
        assert.equal(response.status(), 200, 'Browser baseline approval failed')
        if (actualSnapshotId) assert.equal(response.request().postDataJSON().baselineId, actualSnapshotId)
        assert.equal((await response.json()).markedAs, 'accepted')
        await dialog.waitFor({ state: 'hidden' })
        await page.getByText('0 to review', { exact: true }).waitFor()
        assert.deepEqual(pageErrors, [], 'Review Queue emitted browser errors')
    } catch (error) {
        throw new Error(`Browser review failed at ${page?.url() ?? origin}`, {
            cause: pageErrors.length ? new AggregateError([error, ...pageErrors]) : error,
        })
    } finally {
        await browser.close()
    }
}
