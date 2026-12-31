const assert = require('node:assert/strict')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { test } = require('node:test')
const { PNG } = require('pngjs')
const { renderReport, writeReport } = require('./report.cjs')

const approvalId = '768c3897-88ae-471f-9ad6-0e308650ecd9'
const time = '2026-01-01T12:30:00.000Z'

function sample(width, changed = false) {
    const image = new PNG({ width, height: 2 })
    image.data.fill(255)
    if (changed) image.data[0] = 128
    return PNG.sync.write(image)
}

function embeddedImages(html) {
    return [...html.matchAll(/data:image\/png;base64,([^"]+)/g)]
        .map(([, data]) => Buffer.from(data, 'base64'))
}

test('a standalone report stores all comparison images and escapes capture text', t => {
    const root = fs.mkdtempSync(join(tmpdir(), 'syngrisi-report-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const name = 'Cart <script>alert(1)</script>'
    const baselinePng = sample(2)
    const png = sample(2, true)
    const path = writeReport({ root, name, png, metadata: { browserName: '<chromium>' } }, {
        status: 'failed', time, baselinePng, approvalId, findings: [{ message: '<img src=x>' }],
    })
    assert.equal(dirname(path), join(root, '.syngrisi', 'runs'))
    const html = fs.readFileSync(path, 'utf8')
    assert.match(html, /Cart &lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.match(html, /&lt;chromium&gt;/)
    assert.match(html, /&lt;img src=x&gt;/)
    assert.doesNotMatch(html, /<script>|<img src=x>/)
    assert.match(html, /1 of 4 pixels changed/)
    assert.ok(html.includes(`syngrisi approve-report ${approvalId}`))
    const [referenceImage, currentImage, diffImage] = embeddedImages(html)
    assert.deepEqual(referenceImage, baselinePng)
    assert.deepEqual(currentImage, png)
    assert.deepEqual([...PNG.sync.read(diffImage).data.subarray(0, 8)], [197, 25, 84, 255, 255, 255, 255, 255])
})

test('a report shows the current screenshot when a baseline is missing', () => {
    const html = renderReport({ name: 'Cart', png: sample(2) }, { status: 'new', time, approvalId })
    assert.equal(embeddedImages(html).length, 1)
    assert.match(html, /Baseline needed/)
    assert.match(html, /No baseline yet/)
})

test('images of different sizes are displayed with their actual dimensions', () => {
    const html = renderReport({ name: 'Cart', png: sample(3) }, {
        status: 'failed', time, baselinePng: sample(2), approvalId,
    })
    assert.equal(embeddedImages(html).length, 2)
    assert.match(html, /2 × 2 px/)
    assert.match(html, /3 × 2 px/)
    assert.match(html, /Image dimensions differ/)
})

test('live reports allow approval only for pending checks on a relative route', () => {
    const report = { name: 'Cart', png: sample(2) }
    const result = { status: 'new', time, approvalId }
    const html = renderReport(report, result, '/report/approve')
    assert.match(html, /data-path="\/report\/approve"/)
    assert.doesNotMatch(html, /approve-report/)
    assert.doesNotMatch(renderReport(report, { ...result, status: 'passed' }, '/report/approve'), /<button/)
    for (const path of ['https://example.com/', '//example.com/', '/"><img src=x>']) {
        assert.throws(() => renderReport(report, result, path), /relative approval path/)
    }
})
