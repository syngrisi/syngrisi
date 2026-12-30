const assert = require('node:assert/strict')
const { chromium } = require('playwright')

// Use a seeded local instance. Intercept all decisions so the fixture stays reusable.
async function run() {
    const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000')
    assert(['127.0.0.1', 'localhost'].includes(origin.hostname))
    const browser = await chromium.launch()
    try {
        const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 950 } })
        page.setDefaultTimeout(10000)
        const errors = []
        let inherited = false
        const decisions = []
        const resolved = new Set()
        page.on('pageerror', error => errors.push(error.message))
        await page.route('**/*', async route => {
            const request = route.request()
            const url = new URL(request.url())
            if (url.origin !== origin.origin) return route.abort()
            if (request.method() === 'PUT') {
                decisions.push({ path: url.pathname, body: request.postDataJSON() })
                if (decisions.length === 1) return route.fulfill({ status: 409, json: { message: 'Conflict' } })
                resolved.add(url.pathname.split('/')[3])
                return route.fulfill({ json: {} })
            }
            if (request.method() !== 'GET') return route.abort()
            if (url.searchParams.get('queryID') === 'initial_check_for_check_details_modal') {
                const response = await route.fetch()
                const json = await response.json()
                const check = json.results[0]
                if (check?.status[0] === 'failed') {
                    check.markedAs = 'accepted'
                    inherited = true
                }
                return route.fulfill({ response, json })
            }
            if (url.searchParams.get('queryID') === 'review_queue') {
                const response = await route.fetch()
                const json = await response.json()
                json.results = json.results.filter(item => !resolved.has(item._id))
                json.totalResults = json.results.length
                return route.fulfill({ response, json })
            }
            return route.continue()
        })
        const button = name => page.getByRole('button', { name, exact: true }).first()
        const current = () => new URL(page.url()).searchParams.get('checkId')
        const ready = async previous => {
            await page.waitForURL(url => url.searchParams.has('checkId') && url.searchParams.get('checkId') !== previous)
            await page.locator(`[data-review-id="${current()}"] button:enabled`).filter({ hasText: 'Accept baseline' }).waitFor()
            return current()
        }
        await page.goto(origin.href)
        await page.getByRole('link', { name: 'Review Queue', exact: true }).first().click()
        await page.getByText('Failed', { exact: true }).first().click()
        await button('Start review').click()
        const first = await ready()
        await page.keyboard.press('j')
        const second = await ready(first)
        await page.keyboard.press('k')
        assert.equal(await ready(second), first)
        assert.equal(decisions.length, 0)
        await button('Mark as bug').click()
        await page.getByText(/Could not save the decision/).first().waitFor()
        assert.equal(current(), first)
        await button('Mark as bug').click()
        assert.equal(await ready(first), second)
        assert.deepEqual(decisions[1], { path: '/v1/checks/' + first, body: { markedAs: 'bug' } })
        await button('Accept baseline').click()
        assert.notEqual(await ready(second), first)
        assert.equal(decisions[2].path, '/v1/checks/' + second + '/accept')
        assert.ok(decisions[2].body.baselineId)
        await page.keyboard.press('Escape')
        await page.locator('[role=dialog]').waitFor({ state: 'hidden' })
        assert.equal(current(), null)
        await page.getByText('New', { exact: true }).first().click()
        await button('Start review').click()
        await ready()
        assert.deepEqual(errors, [])
        assert.equal(inherited, true)
        assert.equal(decisions.length, 3)
        console.log('Review Queue navigation, write failure, decisions and new checks passed')
    } finally {
        await browser.close()
    }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
