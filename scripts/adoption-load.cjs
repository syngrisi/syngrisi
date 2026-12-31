// Each invocation creates a project on a disposable local Syngrisi instance.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { PlaywrightDriver } = require('@syngrisi/playwright-sdk')

const pairCount = 20
const jobCount = 8
const levels = [1, 4, 8]
const viewport = { width: 96, height: 64 }
const screenshot = page => page.screenshot({ animations: 'disabled' })

function stats(values) {
    const sorted = [...values].sort((a, b) => a - b)
    const round = value => Math.round(value * 10) / 10
    const middle = sorted.length / 2
    return {
        p50: round((sorted[Math.ceil(middle) - 1] + sorted[Math.floor(middle)]) / 2),
        p95: round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
    }
}

async function submit(job, params, run, seed, results) {
    const { page, driver, test } = job
    const imageBuffer = await screenshot(page)
    const session = await driver.startTestSession({ params: { ...params, run, runident: run, test } })
    try {
        assert(session?._id && session.status === 'Running', 'Expected a running session')
        const check = await driver.check({ checkName: test, imageBuffer, params: { autoAccept: seed } })
        const status = [check?.status].flat()[0] ?? 'missing'
        results.statuses[status] = (results.statuses[status] || 0) + 1
        assert(check?._id, 'Expected a check ID')
        assert(!results.checkIds.has(check._id), 'Duplicate check ID')
        results.checkIds.add(check._id)
        assert(seed ? ['new', 'passed'].includes(status) : status === 'passed', 'Unexpected check status: ' + status)
    } finally {
        const stopped = await driver.stopTestSession()
        assert.equal(stopped?._id, session._id, 'Expected the stopped session ID')
    }
}

async function main() {
    const url = new URL(process.env.SYNGRISI_URL)
    assert(url.hostname === '127.0.0.1' && url.protocol === 'http:' && url.pathname === '/')
    assert(!url.search && !url.hash && !url.username && !url.password)
    const browser = await chromium.launch()
    const app = 'Adoption load ' + Date.now()
    const params = {
        app, suite: 'Load', branch: 'main', os: process.platform,
        browserName: 'chromium', browserVersion: browser.version(),
        viewport: viewport.width + 'x' + viewport.height,
    }
    try {
        const jobs = []
        const seed = { statuses: {}, checkIds: new Set() }
        for (let i = 0; i < jobCount; i++) {
            const page = await browser.newPage({ viewport })
            await page.setContent(`<div style="width:${24 + i}px;height:24px;background:#315a87"></div>`)
            const driver = new PlaywrightDriver({ page, url: url.href, apiKey: process.env.SYNGRISI_API_KEY || '123' })
            const job = { page, driver, test: 'Fixture ' + (i + 1) }
            jobs.push(job)
            await submit(job, params, app + ' seed', true, seed)
        }
        console.log(JSON.stringify({ app, seeded: seed.checkIds.size }))

        for (const concurrency of levels) {
            const results = { statuses: {}, checkIds: new Set() }
            const errors = { control: 0, sdk: 0 }
            const timings = { control: [], sdk: [] }
            for (let i = 0; i < pairCount; i++) {
                for (const mode of i % 2 ? ['sdk', 'control'] : ['control', 'sdk']) {
                    const run = `${app} / workers ${concurrency} / build ${i + 1}`
                    const start = performance.now()
                    await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
                        for (let j = worker; j < jobs.length; j += concurrency) {
                            try {
                                if (mode === 'sdk') await submit(jobs[j], params, run, false, results)
                                else await screenshot(jobs[j].page)
                            } catch (error) {
                                errors[mode]++
                                console.error(JSON.stringify({ run, mode, test: jobs[j].test, error: String(error) }))
                            }
                        }
                    }))
                    timings[mode].push(performance.now() - start)
                }
            }
            const expected = pairCount * jobCount
            const dropped = expected - results.checkIds.size
            console.log(JSON.stringify({
                concurrency, pairs: pairCount, jobsPerBuild: jobCount, expected, received: results.checkIds.size,
                dropped, errors, statuses: results.statuses, milliseconds: {
                    control: stats(timings.control),
                    sdk: stats(timings.sdk),
                },
            }))
            if (dropped || errors.control || errors.sdk) process.exitCode = 1
        }
    } finally {
        await browser.close()
    }
}

main().catch(error => { console.error(error); process.exitCode = 2 })
