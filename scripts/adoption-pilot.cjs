// Run only against a disposable local instance. Each run creates its own project.
const { chromium } = require('playwright')
const { PlaywrightDriver } = require('@syngrisi/playwright-sdk')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')

const mutations = [
    '.btn-primary { visibility: hidden }',
    '.header h1 { transform: translateX(12px) }',
    '#status-badge { background: #c00 }',
    '#tasks-count { font-size: 10px }',
    '.header h1 { width: 96px; overflow: hidden; white-space: nowrap }',
]
const fixture = pathToFileURL(resolve(__dirname, '../packages/syngrisi/e2e/fixtures/rca-test-app/index.html')).href
const median = values => {
    const sorted = [...values].sort((a, b) => a - b)
    return (sorted[9] + sorted[10]) / 2
}

async function main() {
    const url = new URL(process.env.SYNGRISI_URL)
    assert(url.hostname === '127.0.0.1' && url.protocol === 'http:' && url.pathname === '/')
    const browser = await chromium.launch()
    const app = 'Adoption pilot ' + Date.now()
    const counts = { defects: 0, detected: 0, controls: 0, falseAlarms: 0, other: 0 }
    const times = { capture: [], sdk: [] }
    try {
        for (let i = 0; i < 20; i++) {
            const viewport = { width: 800 + i * 25, height: 900 }
            const page = await browser.newPage({ viewport })
            const driver = new PlaywrightDriver({ page, url: url.href, apiKey: process.env.SYNGRISI_API_KEY || '123' })
            const params = { os: process.platform, browserName: 'chromium', browserVersion: browser.version(),
                viewport: viewport.width + 'x900', test: 'Dashboard', app, suite: 'Pilot', branch: 'main' }
            await page.goto(fixture)
            await driver.waitForFonts()
            const screenshot = () => page.screenshot({ fullPage: true, animations: 'disabled' })
            const baselines = []
            async function run(mode) {
                const start = performance.now()
                const submit = mode !== 'capture'
                if (submit) await driver.startTestSession({ params: { ...params, run: mode, runident: app + mode + i } })
                try {
                    for (let j = 0; j < mutations.length; j++) {
                        await page.evaluate(n => { document.getElementById('projects-count').textContent = String(n) }, 20 + j)
                        const style = mode === 'defect' ? await page.addStyleTag({ content: mutations[j] }) : null
                        const repeats = mode === 'sdk' || mode === 'capture' ? 5 : 1
                        for (let k = 0; k < repeats; k++) {
                            const imageBuffer = await screenshot()
                            if (mode === 'baseline') baselines.push(imageBuffer)
                            if (style) assert(!imageBuffer.equals(baselines[j]), 'Mutation invisible: ' + j)
                            if (!submit) continue
                            const result = await driver.check({ checkName: 'Case ' + j, imageBuffer,
                                params: { autoAccept: mode === 'baseline' } })
                            const status = [result.status].flat()[0]
                            if (mode === 'baseline') assert(['new', 'passed'].includes(status))
                            else {
                                if (!['passed', 'failed'].includes(status)) counts.other++
                                if (style) {
                                    counts.defects++
                                    if (status === 'failed' && result.failReasons?.includes('different_images')) counts.detected++
                                } else {
                                    counts.controls++
                                    if (status === 'failed') counts.falseAlarms++
                                }
                            }
                        }
                        if (style) await style.evaluate(el => el.remove())
                    }
                } finally {
                    if (submit) await driver.stopTestSession()
                }
                if (times[mode]) times[mode].push(Math.round(performance.now() - start))
            }
            await run('baseline')
            for (const mode of i % 2 ? ['sdk', 'capture'] : ['capture', 'sdk']) await run(mode)
            await run('defect')
            await page.close()
            console.log(JSON.stringify({ pair: i + 1, ...counts }))
        }
        const overhead = 100 * (median(times.sdk) / median(times.capture) - 1)
        console.log(JSON.stringify({ counts, times, overhead }))
        if (counts.detected < 95 || counts.falseAlarms >= 10 || counts.other || overhead >= 20) process.exitCode = 1
    } finally {
        await browser.close()
    }
}
main().catch(error => { console.error(error); process.exitCode = 2 })
