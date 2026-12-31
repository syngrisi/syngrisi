const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { PNG } = require('pngjs')
const { check, history } = require('./local.cjs')

const root = mkdtempSync(join(tmpdir(), 'syngrisi-demo-'))
try {
    const png = readFileSync(join(__dirname, '../assets/screenshots/checkout-preview.png'))
    const image = PNG.sync.read(png)
    image.data[0] ^= 1
    const changed = PNG.sync.write(image)
    const base = { root, name: 'checkout', png }
    const metadata = { browserName: 'chromium', browserVersion: '130', os: 'Linux',
        viewport: { width: image.width, height: image.height }, locale: 'en', timezone: 'UTC',
        deviceScaleFactor: 1, fonts: ['Inter'], fontsReady: true, pendingImages: 0 }
    check({ ...base, metadata, approve: true })
    check({ ...base, metadata })
    check({ ...base, png: changed, metadata: { ...metadata, fontsReady: false } })
    check({ ...base, metadata })
    console.log('Local demo: one pixel changed, simulated font loading, then restored.')
    for (const run of history(root).reverse()) {
        console.log(run.name, run.status)
        for (const finding of run.findings) console.log('  ' + finding.message)
    }
} finally {
    rmSync(root, { recursive: true, force: true })
}
