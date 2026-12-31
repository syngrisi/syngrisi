const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { PNG } = require('pngjs')

test('a clone replays CLI baselines and rejects an approval after a Git update', t => {
    const fixture = mkdtempSync(join(tmpdir(), 'syngrisi git '))
    t.after(() => rmSync(fixture, { recursive: true, force: true }))
    const source = join(fixture, 'source')
    const clone = join(fixture, 'clone')
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
    env.GIT_CONFIG_NOSYSTEM = '1'
    env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
    const cli = (cwd, expectedExit, ...args) => {
        const result = spawnSync(process.execPath, [join(__dirname, 'syngrisi'), ...args], { cwd, encoding: 'utf8' })
        assert.ifError(result.error)
        assert.equal(result.status, expectedExit, result.stderr)
        return expectedExit === 2 ? result.stderr : JSON.parse(result.stdout)
    }
    const saveImage = (filename, red) => {
        const png = new PNG({ width: 2, height: 2 })
        png.data.fill(255)
        png.data[0] = red
        const bytes = PNG.sync.write(png)
        const path = join(fixture, filename)
        writeFileSync(path, bytes)
        return { path, bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
    }
    const manifestPath = '.syngrisi/baselines.json'
    const storedImage = image => '.syngrisi/baselines/' + image.sha256 + '.png'
    const commit = message => git(source, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
        'commit', '--quiet', '-m', message)
    const before = saveImage('before.png', 255)
    const candidate = saveImage('candidate.png', 50)
    const updated = saveImage('updated.png', 120)
    const name = 'checkout mobile'

    git(fixture, 'init', '--quiet', '--template=', source)
    assert.equal(cli(source, 0, 'approve', name, before.path).status, 'approved')
    const sourceReport = cli(source, 1, 'check', name, candidate.path)
    assert.equal(sourceReport.status, 'failed')
    assert.ok(existsSync(sourceReport.report))
    for (const path of ['state.sqlite', 'state.sqlite-wal', 'state.sqlite-shm', 'baselines.json.fixture.tmp']) {
        assert.equal(git(source, 'check-ignore', '.syngrisi/' + path), '.syngrisi/' + path)
    }
    git(source, 'add', '.syngrisi')
    assert.deepEqual(git(source, 'ls-files').split('\n').sort(),
        ['.syngrisi/.gitignore', manifestPath, storedImage(before)].sort())
    commit('Seed baseline')

    git(fixture, 'clone', '--quiet', '--local', '--template=', source, clone)
    assert.equal(existsSync(join(clone, '.syngrisi/state.sqlite')), false)
    assert.equal(existsSync(join(clone, '.syngrisi/runs')), false)
    assert.deepEqual(cli(clone, 0, 'history'), [])
    assert.deepEqual(readFileSync(join(clone, storedImage(before))), before.bytes)
    assert.equal(cli(clone, 0, 'check', name, before.path).status, 'passed')
    const stale = cli(clone, 1, 'check', name, candidate.path)
    assert.equal(stale.status, 'failed')
    assert.equal(git(clone, 'status', '--porcelain'), '')

    assert.equal(cli(source, 0, 'approve', name, updated.path).status, 'approved')
    git(source, 'add', manifestPath, storedImage(updated))
    commit('Update baseline')
    git(clone, 'pull', '--quiet', '--ff-only')
    const manifest = readFileSync(join(clone, manifestPath), 'utf8')
    const history = cli(clone, 0, 'history')
    assert.equal(JSON.parse(manifest).baselines[0].sha256, updated.sha256)
    assert.deepEqual(readFileSync(join(clone, storedImage(updated))), updated.bytes)

    assert.match(cli(clone, 2, 'approve-report', stale.approvalId), /approved baseline changed/i)
    assert.equal(readFileSync(join(clone, manifestPath), 'utf8'), manifest)
    assert.equal(existsSync(join(clone, storedImage(candidate))), false)
    assert.deepEqual(cli(clone, 0, 'history'), history)
    assert.equal(cli(clone, 1, 'check', name, before.path).status, 'failed')
    assert.equal(cli(clone, 0, 'check', name, updated.path).status, 'passed')
    assert.equal(git(clone, 'status', '--porcelain'), '')
})
