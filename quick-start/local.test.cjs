const assert = require('node:assert/strict')
const { test } = require('node:test')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { PNG } = require('pngjs')
const { check, history, status } = require('./local.cjs')

function fixture(t) {
    const root = fs.mkdtempSync(join(tmpdir(), 'syngrisi-quick-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    return root
}

function sample(value) {
    const image = new PNG({ width: 3, height: 2 })
    image.data.fill(255)
    image.data[0] = value
    return PNG.sync.write(image)
}

test('A clean Git clone restores ten approvals without local history or a DB service', t => {
    const root = fixture(t)
    const clone = fixture(t)
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
    env.GIT_CONFIG_NOSYSTEM = '1'
    env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
    const git = (...args) => execFileSync('git', args, { cwd: root, env })
    git('init', '--quiet', '--template=')
    for (let i = 0; i < 10; i++) {
        const args = { root, name: 'checkout-' + i, png: sample(i) }
        assert.equal(check(args).status, 'new')
        assert.equal(check({ ...args, approve: true }).status, 'approved')
    }
    assert.equal(history(root).length, 20)
    git('add', '.syngrisi')
    const tree = git('write-tree').toString().trim()
    const files = git('ls-tree', '-r', '--name-only', tree).toString().trim().split('\n')
    assert.equal(files.length, 12)
    for (const file of files) {
        assert.match(file, /^\.syngrisi\/(\.gitignore|baselines\.json|baselines\/[0-9a-f]{64}\.png)$/)
    }
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '-m', 'Local fixture')
    git('clone', '--quiet', '--local', '--template=', root, clone)
    assert.equal(fs.existsSync(join(clone, '.syngrisi', 'state.sqlite')), false)
    for (let i = 0; i < 10; i++) {
        assert.equal(check({ root: clone, name: 'checkout-' + i, png: sample(i) }).status, 'passed')
    }
    assert.equal(history(clone).length, 10)
    const cli = (...args) => spawnSync(process.execPath, [join(__dirname, 'cli.cjs'), ...args], { cwd: clone })
    fs.writeFileSync(join(clone, 'change.png'), sample(99))
    const result = cli('check', 'checkout-0', 'change.png')
    assert.equal(result.status, 1)
    assert.equal(JSON.parse(result.stdout).status, 'failed')
    assert.equal(JSON.parse(cli('history').stdout)[0].status, 'failed')
})

test('a possible environment mismatch never passes or replaces a regression', t => {
    const root = fixture(t)
    const args = { root, name: 'test', approve: 'initial', png: sample(2), metadata: { locale: 'en' } }
    check(args)
    const result = check({ ...args, png: sample(3), metadata: { locale: 'fr', brokenImages: 1 } })
    assert.equal(result.status, 'failed')
    assert.deepEqual(result.findings.map(f => f.code), ['locale', 'broken-images', 'missing-metadata'])
    assert.equal(check(args).status, 'passed')
})

test('corruption and unresolved Git conflicts stop the check', t => {
    const root = fixture(t)
    const args = { root, name: 'test', png: sample(1), approve: true }
    check(args)
    const dir = join(root, '.syngrisi')
    const manifest = join(dir, 'baselines.json')
    const data = JSON.parse(fs.readFileSync(manifest))
    fs.writeFileSync(join(dir, 'baselines', data.baselines[0].sha256 + '.png'), sample(2))
    assert.throws(() => check(args), /checksum/)
    data.baselines.push(data.baselines[0])
    fs.writeFileSync(manifest, JSON.stringify(data))
    assert.throws(() => check(args), /duplicate/)
    fs.writeFileSync(manifest, '<<<<<<< HEAD')
    assert.throws(() => check(args), SyntaxError)
    assert.equal(history(root).length, 1)
})

test('status inspects baseline footprint and superseded PNGs without initializing storage', t => {
    const emptyRoot = fixture(t)
    const emptyStatus = status(emptyRoot)
    assert.equal(fs.existsSync(join(emptyRoot, '.syngrisi')), false)
    assert.equal(emptyStatus.baselineCount, 0)
    assert.equal(emptyStatus.referencedPngCount, 0)
    assert.equal(emptyStatus.totalGitBytes, 0)
    assert.deepEqual(emptyStatus.stageFiles, [])
    assert.deepEqual(emptyStatus.unreferencedPngFiles, [])
    assert.equal(emptyStatus.unreferencedPngBytes, 0)
    assert.deepEqual(emptyStatus.missingPngFiles, [])
    assert.equal(emptyStatus.recommendServer, false)

    const root = fixture(t)
    assert.equal(check({ root, name: 'checkout', png: sample(1), approve: true }).status, 'approved')
    const manifestPath = join(root, '.syngrisi', 'baselines.json')
    const v1Sha = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).baselines[0].sha256

    assert.equal(check({ root, name: 'checkout', png: sample(2), approve: true }).status, 'approved')
    const v2Sha = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).baselines[0].sha256
    assert.notEqual(v1Sha, v2Sha)

    const report = status(root)
    assert.equal(report.baselineCount, 1)
    assert.equal(report.referencedPngCount, 1)
    assert.ok(report.totalGitBytes > 0)
    assert.deepEqual(report.stageFiles, [
        '.syngrisi/.gitignore',
        '.syngrisi/baselines.json',
        `.syngrisi/baselines/${v2Sha}.png`,
    ])
    assert.deepEqual(report.unreferencedPngFiles, [`.syngrisi/baselines/${v1Sha}.png`])
    assert.ok(report.unreferencedPngBytes > 0)
    assert.deepEqual(report.missingPngFiles, [])
    assert.equal(report.recommendServer, false)

    assert.equal(status(root, { maxBaselines: 1 }).recommendServer, true)
    assert.equal(status(root, { maxGitBytes: report.totalGitBytes }).recommendServer, true)
})
