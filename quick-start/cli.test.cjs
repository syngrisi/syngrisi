const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { mkdtempSync, readdirSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')

test('launcher initializes the caller project and isolates the sample runs', t => {
    const root = mkdtempSync(join(tmpdir(), 'syngrisi cli project '))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const launcher = join(__dirname, 'syngrisi')
    const run = (...args) => spawnSync(process.execPath, [launcher, ...args], { cwd: root, encoding: 'utf8' })

    const first = run()
    assert.equal(first.status, 0, first.stderr)
    assert.match(first.stdout, /checkout approved\ncheckout passed\ncheckout failed\n[\s\S]+checkout passed/)
    assert.deepEqual(readdirSync(root), ['.syngrisi'])
    assert.deepEqual(readdirSync(join(root, '.syngrisi')).sort(), ['.gitignore', 'state.sqlite'])
    assert.match(readFileSync(join(root, '.syngrisi', '.gitignore'), 'utf8'), /^\/state\.sqlite\*/)
    const empty = run('history')
    assert.equal(empty.status, 0, empty.stderr)
    assert.deepEqual(JSON.parse(empty.stdout), [])

    const image = join(__dirname, '../assets/screenshots/checkout-preview.png')
    const approved = run('approve', 'project checkout', image)
    assert.equal(approved.status, 0, approved.stderr)
    assert.equal(JSON.parse(approved.stdout).status, 'approved')
    const checked = run('check', 'project checkout', image)
    assert.equal(checked.status, 0, checked.stderr)
    assert.equal(JSON.parse(checked.stdout).status, 'passed')
    const repeated = run()
    assert.equal(repeated.status, 0, repeated.stderr)
    const saved = run('history')
    assert.equal(saved.status, 0, saved.stderr)
    assert.deepEqual(JSON.parse(saved.stdout).map(({ name, status }) => [name, status]), [
        ['project checkout', 'passed'], ['project checkout', 'approved'],
    ])
})

test('migration rejects ambiguous target names and damaged PNGs before contacting a server', t => {
    const { check } = require('./local.cjs')
    const { writeFileSync } = require('node:fs')
    const root = mkdtempSync(join(tmpdir(), 'syngrisi preview '))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const png = readFileSync(join(__dirname, '../assets/screenshots/checkout-preview.png'))
    const sdkIdentity = { app: 'Store', branch: 'main', browserName: 'chromium', os: 'Linux', viewport: '390x844' }
    const sample = { root, name: 'checkout', png, approve: true }
    check(sample)
    check({ ...sample, sdkIdentity })
    const run = () => spawnSync(process.execPath, [
        join(__dirname, 'syngrisi'), 'migrate', '--url', 'http://127.0.0.1:1', '--apply',
        '--app', 'Store', '--branch', 'main', '--browser', 'chromium', '--os', 'Linux', '--viewport', '390x844',
    ], { cwd: root, encoding: 'utf8' })
    const duplicate = run()
    assert.equal(duplicate.status, 2)
    assert.match(duplicate.stderr, /Duplicate target identity/)
    const images = join(root, '.syngrisi', 'baselines')
    writeFileSync(join(images, readdirSync(images)[0]), 'damaged')
    const corrupt = run()
    assert.equal(corrupt.status, 2)
    assert.match(corrupt.stderr, /checksum mismatch/)
})
