const assert = require('node:assert/strict')
const { execFile, spawn } = require('node:child_process')
const { once } = require('node:events')
const { mkdtempSync, readFileSync, realpathSync, rmSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { test } = require('node:test')
const { promisify } = require('node:util')
const { chromium } = require('playwright')

test('URL review approves the exact capture and rejects a stale report', { timeout: 60000 }, async t => {
    const cwd = mkdtempSync(join(tmpdir(), 'syngrisi review '))
    t.after(() => rmSync(cwd, { recursive: true, force: true }))
    const launcher = join(__dirname, 'syngrisi')
    const run = async (...args) => {
        try {
            return JSON.parse((await promisify(execFile)(process.execPath, [launcher, ...args], { cwd })).stdout)
        } catch (error) {
            if (error.code !== 1) throw error
            return JSON.parse(error.stdout)
        }
    }
    let text = 'Buy now'
    const fixture = createServer((req, res) => res.end('<button>' + text + '</button>'))
    fixture.listen(0, '127.0.0.1')
    await once(fixture, 'listening')
    t.after(() => fixture.close())
    const capture = () => run('check', 'http://127.0.0.1:' + fixture.address().port, '--name', 'cart')
    const first = await capture()
    assert.equal(first.status, 'new')
    assert.equal(dirname(first.report), realpathSync(join(cwd, '.syngrisi', 'runs')))
    const child = spawn(process.execPath, [launcher, 'report'], { cwd })
    t.after(() => child.kill())
    const url = (await once(child.stdout, 'data'))[0].toString().trim()
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\//)
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(url)
    const assertReopened = async id => {
        const reopened = spawn(process.execPath, [launcher, 'report', id], { cwd })
        try {
            const link = (await once(reopened.stdout, 'data'))[0].toString().trim()
            await page.goto(link)
            assert.equal(await page.locator('.status').getAttribute('data-status'), 'approved')
            assert.equal(await page.locator('#approve').count(), 0)
        } finally {
            reopened.kill()
        }
    }
    const action = await page.locator('#approve').getAttribute('data-path')
    const response = await fetch(new URL(action, url), { method: 'POST', headers: { 'Content-Type': 'application/json' } })
    assert.equal(response.status, 403)
    text = 'Sold out'
    await page.locator('#approve').click()
    await page.locator('[data-status=approved]').waitFor()
    child.kill()
    await assertReopened(first.approvalId)
    const changed = await capture()
    assert.equal(changed.status, 'failed')
    assert.match(readFileSync(changed.report, 'utf8'), /pixels changed/)
    await assert.rejects(run('approve-report', first.approvalId), /baseline changed/)
    assert.equal((await run('approve-report', changed.approvalId)).status, 'approved')
    await assertReopened(changed.approvalId)
    assert.equal((await capture()).status, 'passed')
})
