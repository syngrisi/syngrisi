const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { diagnose } = require('./adoption-diagnose.cjs')

const baseline = {
    browserName: 'Chromium',
    browserVersion: '130',
    os: 'Linux',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezone: 'UTC',
    fonts: ['Inter', 'Arial'],
    pendingImages: 0,
    fontsReady: true,
}

test('reports changes in capture environment as possible causes', () => {
    const current = {
        browserName: 'Firefox',
        browserVersion: '131',
        os: 'macOS',
        viewport: { width: 1024, height: 720 },
        deviceScaleFactor: 2,
        locale: 'fr-FR',
        timezone: 'Europe/Paris',
        fonts: ['Arial'],
        pendingImages: 0,
        fontsReady: true,
    }
    const findings = diagnose(baseline, current)
    assert.deepEqual(findings.map(({ code }) => code), [
        'browser-name', 'browser-version', 'os', 'viewport', 'device-scale-factor', 'locale', 'timezone', 'fonts',
    ])
    assert.match(findings[3].message, /1280 × 720.*1024 × 720/)
})

test('compares viewport dimensions and font sets independent of order', () => {
    const current = { ...baseline, viewport: { height: 720, width: 1280 }, fonts: ['Arial', 'Inter', 'Arial'] }
    assert.deepEqual(diagnose(baseline, current), [])
})

test('reports readiness problems even when both captures report the same values', () => {
    const metadata = { ...baseline, pendingImages: 2, fontsReady: false }
    const findings = diagnose(metadata, metadata)
    assert.deepEqual(findings.map(({ code }) => code), [
        'pending-images', 'fonts-not-ready', 'pending-images', 'fonts-not-ready',
    ])
    assert.match(findings[0].message, /^Baseline reported 2/)
    assert.match(findings[2].message, /^Current reported 2/)
})

test('reports missing and invalid values alongside known readiness problems', () => {
    const findings = diagnose(
        { ...baseline, viewport: undefined, fontsReady: undefined },
        { ...baseline, viewport: { width: 0, height: 720 }, fontsReady: false, pendingImages: -1 },
    )
    assert.deepEqual(findings.map(({ code }) => code), ['fonts-not-ready', 'missing-metadata'])
    assert.match(findings[1].message, /viewport \(baseline and current\)/)
    assert.match(findings[1].message, /pendingImages \(current\)/)
    assert.match(findings[1].message, /fontsReady \(baseline\)/)
    assert.throws(() => diagnose([], baseline), TypeError)
})

test('CLI prints JSON findings and rejects malformed JSON', t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'adoption-diagnose-'))
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
    const before = path.join(folder, 'baseline.json')
    const after = path.join(folder, 'current.json')
    const cli = path.join(__dirname, 'adoption-diagnose.cjs')
    const current = { ...baseline, browserVersion: '131' }
    fs.writeFileSync(before, JSON.stringify(baseline))
    fs.writeFileSync(after, JSON.stringify(current))
    const output = execFileSync(process.execPath, [cli, before, after], { encoding: 'utf8' })
    assert.deepEqual(JSON.parse(output), diagnose(baseline, current))
    fs.writeFileSync(after, '{')
    const result = spawnSync(process.execPath, [cli, before, after], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Could not read metadata/)
    assert.equal(result.stdout, '')
})
