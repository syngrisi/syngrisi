const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { dirname, join } = require('node:path')
const { capture } = require('./capture.cjs')

const installHint = 'From quick-start, run: corepack yarn playwright install --only-shell chromium'
const captureTimeout = 15000

function parseArgs([address, ...flags]) {
    let url
    try {
        url = new URL(address)
    } catch {
        throw Error('Expected an absolute HTTP or HTTPS URL')
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw Error('Expected an absolute HTTP or HTTPS URL')
    if (url.username || url.password) throw Error('URL credentials are not supported')

    const options = {}
    for (let index = 0; index < flags.length; index += 2) {
        const flag = flags[index]
        const value = flags[index + 1]
        if (!['--name', '--viewport'].includes(flag)) throw Error('Expected --name or --viewport')
        if (!value || value.startsWith('--') || Object.hasOwn(options, flag)) {
            throw Error(`Expected one value for ${flag}`)
        }
        options[flag] = value
    }
    const name = options['--name']
    if (name !== undefined && (!name.trim() || name.length > 500)) {
        throw Error('Expected a check name of 1–500 characters')
    }

    const viewportSize = options['--viewport'] ?? '1280x720'
    const dimensions = /^([1-9][0-9]*)x([1-9][0-9]*)$/.exec(viewportSize)
    const width = Number(dimensions?.[1])
    const height = Number(dimensions?.[2])
    if (!dimensions || width * height > 4000000) throw Error('Expected viewport WxH up to 4 MP')

    const id = createHash('sha256').update(url.origin + url.pathname).digest('hex').slice(0, 16)
    return { url, name: name ?? `url-${id}-${viewportSize}`, viewport: { width, height } }
}

async function launchChromium() {
    const { chromium } = require('playwright')
    const launch = () => chromium.launch({ headless: true, timeout: captureTimeout })

    try {
        return await launch()
    } catch (error) {
        if (!error.message.includes('Executable doesn\'t exist')) {
            throw Error('Could not launch headless Chromium. ' + installHint)
        }
    }

    const cli = join(dirname(require.resolve('playwright/package.json')), 'cli.js')
    const install = spawnSync(process.execPath, [cli, 'install', '--only-shell', 'chromium'], {
        stdio: ['ignore', 2, 2],
        timeout: 120000,
    })
    if (install.status !== 0) throw Error('Could not install headless Chromium. ' + installHint)
    try {
        return await launch()
    } catch {
        throw Error('Could not launch headless Chromium after installation. ' + installHint)
    }
}

async function captureUrl(args) {
    const { url, name, viewport } = parseArgs(args)
    const browser = await launchChromium()
    try {
        const page = await browser.newPage({
            viewport,
            deviceScaleFactor: 1,
            locale: 'en-US',
            timezoneId: 'UTC',
            reducedMotion: 'reduce',
            colorScheme: 'light',
        })
        let response
        try {
            response = await page.goto(url.href, { waitUntil: 'load', timeout: captureTimeout })
        } catch (error) {
            if (error.name === 'TimeoutError') throw Error('Timed out loading the URL')
            throw Error('Could not load the URL. Check the address and that the page is reachable.')
        }
        if (!response) throw Error('URL navigation did not return an HTTP response')
        if (!response.ok()) throw Error(`URL navigation returned HTTP ${response.status()}`)

        try {
            const screenshot = await capture(page, { animations: 'disabled', timeout: captureTimeout })
            return { name, ...screenshot }
        } catch {
            throw Error('Could not capture a screenshot of the page')
        }
    } finally {
        await browser.close()
    }
}

module.exports = { captureUrl }
