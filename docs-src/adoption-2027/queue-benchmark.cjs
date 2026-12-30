const assert = require('node:assert/strict')
const { performance } = require('node:perf_hooks')
const { chromium } = require('playwright')

const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000')
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Use a local seeded instance')
const pairCount = 5
const expectedCount = Number(process.argv[3] || '12')
assert(Number.isInteger(expectedCount) && expectedCount > 1, 'Enter the expected number of failed checks')

async function withResultsPage(browser, run) {
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 950 } })
    page.setDefaultTimeout(6000)
    const errors = []
    const writes = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
        const request = route.request()
        const sameOrigin = new URL(request.url()).origin === origin.origin
        if (sameOrigin && !['GET', 'HEAD'].includes(request.method())) {
            writes.push([request.method(), new URL(request.url()).pathname])
        }
        if (!sameOrigin || !['GET', 'HEAD'].includes(request.method())) return route.abort()
        return route.continue()
    })
    try {
        await page.goto(origin.href)
        await page.locator('tr[data-row-name]').first().waitFor()
        const result = await run(page)
        assert.deepEqual(writes, [], 'No writes may be attempted')
        assert.deepEqual(errors, [], 'The viewer must run without JavaScript exceptions')
        return result
    } finally {
        await page.context().close()
    }
}

async function openFailedQueue(page) {
    await page.getByRole('link', { name: 'Review Queue', exact: true }).first().click()
    await page.getByText('Failed', { exact: true }).first().click()
}

async function readFixture(browser) {
    return withResultsPage(browser, async page => {
        const failed = page.waitForResponse(response => {
            const url = new URL(response.url())
            return url.searchParams.get('queryID') === 'review_queue' &&
                JSON.parse(url.searchParams.get('filter')).status === 'failed'
        })
        await openFailedQueue(page)
        const data = await (await failed).json()
        assert.equal(data.totalResults, expectedCount, 'Seed the Demo Web App fixture first')
        assert.equal(data.results.length, expectedCount)
        assert.equal(new Set(data.results.map(item => item._id)).size, expectedCount)
        return data.results.map(item => ({
            id: item._id,
            test: item.test.name,
            actual: item.actualSnapshotId.filename,
            diff: item.diffId.filename,
        }))
    })
}

async function waitForDiff(page, item) {
    const state = await page.waitForFunction(({ id, actual, diff }) => {
        const current = new URL(location.href).searchParams.get('checkId')
        const view = window.mainView
        const canvas = view?.canvas
        if (current !== id || view?.currentView !== 'diff' || !canvas?.lowerCanvasEl?.isConnected) return false
        const actualImage = view.actualImage?.getElement()
        const baselineImage = view.expectedImage?.getElement()
        const diffImage = view.diffImage?.getElement()
        const isLoaded = image => image?.complete && image.naturalWidth > 0
        const filename = image => new URL(image.src).pathname.split('/').at(-1)
        return isLoaded(actualImage) && filename(actualImage) === actual &&
            isLoaded(baselineImage) && isLoaded(diffImage) && filename(diffImage) === diff &&
            canvas.getObjects().includes(view.diffImage) && !canvas.isRendering
    }, item)
    await state.dispose()
}

async function timeRoute(browser, fixture, route) {
    return withResultsPage(browser, async page => {
        const start = performance.now()
        const steps = []
        let interactionStart = start
        if (route === 'queue') {
            await openFailedQueue(page)
            await page.getByRole('button', { name: 'Start review', exact: true }).click()
        } else {
            await page.locator('button[aria-label^="New status"]').click()
            await page.locator('button[aria-label^="Passed status"]').click()
            const first = fixture[0]
            const row = page.locator('tr[data-row-name]').filter({ hasText: first.test }).filter({ hasText: 'Failed' })
            await row.locator('td').nth(1).click()
            await row.locator('xpath=following-sibling::tr[1]').locator(`a[href*="checkId=${first.id}"]`).click()
        }
        for (const [index, item] of fixture.entries()) {
            if (index > 0) {
                if (route === 'queue') {
                    await page.keyboard.press('j')
                } else {
                    await page.getByTitle('Next Test', { exact: true }).click()
                }
            }
            const interactionEnd = performance.now()
            try {
                await waitForDiff(page, item)
            } catch (error) {
                const actualId = new URL(page.url()).searchParams.get('checkId')
                throw new Error(`${route}, check ${index + 1}: expected ${item.id}, opened ${actualId}`, { cause: error })
            }
            const ready = performance.now()
            steps.push({
                actionMs: Math.round(interactionEnd - interactionStart),
                renderWaitMs: Math.round(ready - interactionEnd),
            })
            interactionStart = ready
        }
        return { elapsedMs: interactionStart - start, steps }
    })
}

function median(values) {
    const sorted = values.toSorted((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]
}

async function run() {
    const browser = await chromium.launch({ headless: true })
    try {
        const fixture = await readFixture(browser)
        console.log(JSON.stringify({ chromium: browser.version(), checks: fixture.length }))
        for (const route of ['results', 'queue']) {
            await timeRoute(browser, fixture, route)
        }
        const pairs = []
        for (let index = 0; index < pairCount; index++) {
            const order = index % 2 === 0 ? ['results', 'queue'] : ['queue', 'results']
            const pair = { order }
            for (const route of order) {
                const measured = await timeRoute(browser, fixture, route)
                pair[route] = measured.elapsedMs
                pair[`${route}Steps`] = measured.steps
            }
            pairs.push(pair)
            console.log(JSON.stringify(pair))
        }
        const transitions = pairs.flatMap(pair => pair.resultsSteps.slice(1))
        const stalls = transitions.filter(step => step.renderWaitMs > 1000)
        const reduction = median(pairs.map(pair => 1 - pair.queue / pair.results))
        console.log(JSON.stringify({
            resultsTransitions: transitions.length,
            resultsStalls: stalls.length,
            maxResultsWaitMs: Math.max(...transitions.map(step => step.renderWaitMs)),
            medianResultsMs: median(pairs.map(pair => pair.results)),
            medianQueueMs: median(pairs.map(pair => pair.queue)),
            medianPairedReduction: reduction,
            verdict: reduction >= 0.2 ? 'keep' : 'negative',
        }))
        assert.equal(stalls.length, 0, 'Test Results took over one second after a navigation action')
    } finally {
        await browser.close()
    }
}

run().catch(error => {
    console.error(error)
    process.exitCode = 1
})
