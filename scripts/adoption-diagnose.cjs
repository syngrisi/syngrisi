const fs = require('node:fs')

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = value => typeof value === 'string' && value.trim().length > 0
const isPositive = value => Number.isFinite(value) && value > 0
const isViewport = value => isObject(value) && isPositive(value.width) && isPositive(value.height)
const isFontList = value => Array.isArray(value) && value.every(isText)
const isCount = value => Number.isSafeInteger(value) && value >= 0
const isBoolean = value => typeof value === 'boolean'

const fields = [
    ['browserName', isText],
    ['browserVersion', isText],
    ['os', isText],
    ['viewport', isViewport],
    ['deviceScaleFactor', isPositive],
    ['locale', isText],
    ['timezone', isText],
    ['fonts', isFontList],
    ['pendingImages', isCount],
    ['fontsReady', isBoolean],
]

function diagnose(baseline, current) {
    if (!isObject(baseline) || !isObject(current)) {
        throw new TypeError('Baseline and current metadata must be JSON objects.')
    }

    const findings = []
    const add = (code, message) => findings.push({ code, message })
    const missing = []
    const comparable = new Set()
    for (const [field, valid] of fields) {
        const unavailable = [
            ...(!valid(baseline[field]) ? ['baseline'] : []),
            ...(!valid(current[field]) ? ['current'] : []),
        ]
        if (unavailable.length) {
            missing.push(`${field} (${unavailable.join(' and ')})`)
        } else {
            comparable.add(field)
        }
    }

    const comparisons = [
        ['browserName', 'browser-name', 'Browser', 'Re-run both captures with the same browser.'],
        ['browserVersion', 'browser-version', 'Browser version', 'Pin the same browser version for both captures.'],
        ['os', 'os', 'Operating system', 'Capture both images on the same OS and runner image.'],
        ['viewport', 'viewport', 'Viewport', 'Use the same viewport width and height for both captures.',
            value => `${value.width} × ${value.height}`],
        ['deviceScaleFactor', 'device-scale-factor', 'Device scale factor', 'Set the same device scale factor for both captures.'],
        ['locale', 'locale', 'Locale', 'Use the same browser locale for both captures.'],
        ['timezone', 'timezone', 'Time zone', 'Use the same time zone for both captures.'],
        ['fonts', 'fonts', 'Font inventory', 'Use the same font files in both environments and confirm which fonts the page uses.',
            value => JSON.stringify([...new Set(value)].sort())],
    ]
    for (const [field, code, label, action, format = String] of comparisons) {
        if (!comparable.has(field)) continue
        const before = format(baseline[field])
        const after = format(current[field])
        if (before !== after) add(code, `${label} changed from ${before} to ${after}. ${action}`)
    }

    for (const [label, metadata] of [['Baseline', baseline], ['Current', current]]) {
        if (isCount(metadata.pendingImages) && metadata.pendingImages > 0) {
            add('pending-images', `${label} reported ${metadata.pendingImages} pending image(s). Wait for the relevant images to load and decode before capturing again.`)
        }
        if (isCount(metadata.brokenImages) && metadata.brokenImages > 0) {
            add('broken-images', `${label} reported ${metadata.brokenImages} broken image(s). Check asset requests and image decoding.`)
        }
        if (metadata.fontsReady === false) {
            add('fonts-not-ready', `${label} reported that fonts were still loading. Wait for document.fonts.ready before capturing again.`)
        }
    }
    if (missing.length) {
        add('missing-metadata', `Metadata is missing or invalid for ${missing.join(', ')}. Record these fields at capture time to check the remaining possible causes.`)
    }

    return findings
}

function readMetadata(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (error) {
        throw new Error(`Could not read metadata from ${file}: ${error.message}`)
    }
}

if (require.main === module) {
    try {
        const files = process.argv.slice(2)
        if (files.length !== 2) {
            throw new Error('Usage: node scripts/adoption-diagnose.cjs <baseline.json> <current.json>')
        }
        const findings = diagnose(...files.map(readMetadata))
        console.log(JSON.stringify(findings, null, 2))
    } catch (error) {
        console.error(error.message)
        process.exitCode = 1
    }
}

module.exports = { diagnose }
