import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { access, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { backupLocal, checkLocal, restoreLocal, verifyLocalBackup } from '../packages/syngrisi/src/server/lib/localBackup.ts'

const entry = resolve(process.argv[2] ?? fileURLToPath(new URL('../packages/syngrisi/dist/server/server.js', import.meta.url)))
const root = await mkdtemp(join(tmpdir(), 'syngrisi-backup-smoke-'))
const live = join(root, 'live')
const preload = join(root, 'listen.cjs')
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAEElEQVR4nGNgGAWjYBTAAAADEAABPywr7AAAAABJRU5ErkJggg==', 'base64')
const clean = { missingFiles: [], orphanFiles: [], invalidReferences: [] }

await writeFile(preload, `
    const { Server } = require('node:net')
    const listen = Server.prototype.listen
    Server.prototype.listen = function (port, ...args) {
        if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args)
        this.once('listening', () => process.send(this.address().port))
        return listen.call(this, 0, ...args)
    }
`)

async function withServer(directory, use, signal = 'SIGTERM') {
    const child = fork(entry, [], {
        cwd: root, silent: true, execArgv: ['--require', preload],
        env: { PATH: process.env.PATH, SYNGRISI_APP_PORT: '3000', SYNGRISI_LOCAL_DIR: directory },
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-4000) })
    const closed = once(child, 'close')
    try {
        const [port] = await Promise.race([
            once(child, 'message'),
            closed.then(() => { throw new Error('Server exited before listening: ' + output) }),
            delay(20000, null, { ref: false }).then(() => { throw new Error('Startup timed out: ' + output) }),
        ])
        return await use('http://127.0.0.1:' + port)
    } finally {
        if (child.exitCode === null) child.kill(signal)
        const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
        const [code, stoppedBy] = await closed.finally(() => clearTimeout(timer))
        if (signal === 'SIGKILL') assert.equal(stoppedBy, 'SIGKILL', output)
        else assert.equal(code, 0, output)
    }
}

async function json(origin, path, status = 200, init) {
    const response = await fetch(`${origin}/v1/${path}`, { signal: AbortSignal.timeout(8000), ...init })
    const body = await response.text()
    assert.equal(response.status, status, path + ': ' + body)
    return JSON.parse(body)
}

function form(fields) {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    return body
}

async function createCheck(origin) {
    const app = 'Backup smoke app'
    const suite = 'Backup smoke suite'
    const branch = 'main'
    const viewport = '16x16'
    const browserVersion = '125'
    const browserFullVersion = '125.0.6422.142'
    const session = await json(origin, 'client/startSession', 200, {
        method: 'POST', body: form({ name: 'Backup smoke test', app, suite, branch, viewport, browser: 'chrome',
            browserVersion, browserFullVersion, os: 'linux', run: 'Backup smoke run', runident: 'backup-smoke' }),
    })
    const body = form({ testid: session._id, name: 'Backup smoke check', appName: app, suitename: suite,
        branch, viewport, browserName: 'chrome', browserVersion, browserFullVersion, os: 'linux',
        hashcode: createHash('sha512').update(image).digest('hex'),
        domdump: JSON.stringify({ tagName: 'main', textContent: 'Restored DOM', children: [] }) })
    body.append('file', new Blob([image], { type: 'image/png' }), 'check.png')
    const check = await json(origin, 'client/createCheck', 200, { method: 'POST', body })
    await json(origin, 'checks/' + check._id + '/accept', 200, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baselineId: check.actualSnapshotId }),
    })
    await json(origin, 'client/stopSession/' + session._id, 200, { method: 'POST', body: form({}) })
    return check
}

function committedWal(directory) {
    const file = join(directory, 'settings.sqlite')
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import { DatabaseSync } from 'node:sqlite'
        const db = new DatabaseSync(process.argv[1])
        db.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0')
        db.prepare('UPDATE vrsappsettings SET value = ? WHERE name = ?').run('false', 'share_enabled')
        process.kill(process.pid, 'SIGKILL')
    `, file], { encoding: 'utf8' })
    assert.equal(child.signal, 'SIGKILL', child.stderr)
    return file + '-wal'
}

function hotJournal(directory, check) {
    const file = join(directory, 'visual.sqlite')
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import { DatabaseSync } from 'node:sqlite'
        const db = new DatabaseSync(process.argv[1])
        db.exec('PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; BEGIN IMMEDIATE')
        db.prepare('UPDATE vrschecks SET name = ? WHERE _id = ?').run('x'.repeat(512 * 1024), process.argv[2])
        process.kill(process.pid, 'SIGKILL')
    `, file, check._id], { encoding: 'utf8' })
    assert.equal(child.signal, 'SIGKILL', child.stderr)
    return file + '-journal'
}

async function expectMissing(path) {
    await assert.rejects(access(path), { code: 'ENOENT' })
}

try {
    const { check, dom, baseline } = await withServer(live, async origin => {
        const check = await createCheck(origin)
        const dom = await json(origin, 'checks/' + check._id + '/dom')
        assert.match(JSON.stringify(dom), /Restored DOM/)
        const baseline = (await json(origin, 'baselines')).results[0]
        assert.equal(baseline.snapshootId, check.actualSnapshotId)
        const settings = await json(origin, 'settings/public')
        assert.notEqual(settings.find(item => item.name === 'share_enabled').value, false)
        await assert.rejects(backupLocal(live, join(root, 'busy')), /in use/)
        await assert.rejects(checkLocal(live), /in use/)
        await expectMissing(join(root, 'busy'))
        await writeFile(join(live, 'images', 'orphan.png'), image)
        return { check, dom, baseline }
    }, 'SIGKILL')

    const wal = committedWal(live)
    const originalWal = await readFile(wal)
    const journal = hotJournal(live, check)
    const originalJournal = await readFile(journal)
    assert.equal(originalJournal.subarray(0, 8).toString('hex'), 'd9d505f920a163d7')
    const orphan = { ...clean, orphanFiles: ['images/orphan.png'] }
    assert.deepEqual(await checkLocal(live), orphan)
    assert.deepEqual(await readFile(wal), originalWal)

    const backup = join(root, 'backup')
    assert.deepEqual(await backupLocal(live, backup), orphan)
    assert.deepEqual(await verifyLocalBackup(backup), orphan)
    assert.deepEqual(await readFile(wal), originalWal)
    assert.deepEqual(await readFile(journal), originalJournal)
    await expectMissing(join(backup, 'settings.sqlite-wal'))
    await expectMissing(join(backup, 'visual.sqlite-journal'))
    await assert.rejects(backupLocal(live, backup), /already exists/)
    await assert.rejects(backupLocal(live, join(live, 'inside')), /outside/)

    // Also exercise the packaged entry point. A source-only test cannot detect
    // a bundler stripping the required node: prefix from node:sqlite.
    if (process.argv[3]) {
        const cli = resolve(process.argv[3])
        const copy = join(root, 'CLI backup')
        const target = join(root, 'CLI restore')
        for (const args of [['check', live], ['backup', live, copy], ['verify', copy],
            ['restore', copy, target], ['check', target]]) {
            const run = spawnSync(process.execPath, [cli, ...args], {
                cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 10000,
            })
            assert.equal(run.status, args[0] === 'check' ? 2 : 0, args[0] + ': ' + run.stderr)
            assert.deepEqual(JSON.parse(run.stdout), orphan)
        }
    }

    const existing = join(root, 'existing')
    await mkdir(existing)
    await writeFile(join(existing, 'keep.txt'), 'existing user data')
    await assert.rejects(restoreLocal(backup, existing), /already exists/)
    assert.equal(await readFile(join(existing, 'keep.txt'), 'utf8'), 'existing user data')

    const restored = join(root, 'restored')
    assert.deepEqual(await restoreLocal(backup, restored), orphan)
    await withServer(restored, async origin => {
        const checks = await json(origin, 'checks')
        assert.equal(checks.results[0]._id, check._id)
        assert.equal(checks.results[0].name, check.name)
        assert.equal(checks.results[0].markedAs, 'accepted')
        assert.equal((await json(origin, 'baselines')).results[0]._id, baseline._id)
        assert.deepEqual(await json(origin, 'checks/' + check._id + '/dom'), dom)
        const settings = await json(origin, 'settings/public')
        assert.equal(settings.find(item => item.name === 'share_enabled').value, false)
        const png = await fetch(origin + '/snapshoots/' + check.currentSnapshot.filename, { signal: AbortSignal.timeout(8000) })
        assert.equal(png.status, 200)
        assert.deepEqual(Buffer.from(await png.arrayBuffer()), image)
    })

    // Reopen the original independently after proving the offline recovery.
    await withServer(live, async origin => {
        const original = (await json(origin, 'checks')).results[0]
        assert.equal(original._id, check._id)
        assert.equal(original.markedAs, 'accepted')
        assert.deepEqual(await json(origin, 'baselines/' + baseline._id + '/dom'), dom)
        const settings = await json(origin, 'settings/public')
        assert.equal(settings.find(item => item.name === 'share_enabled').value, false)
    })

    const corruptBackup = join(root, 'corrupt')
    const refused = join(root, 'refused')
    await cp(backup, corruptBackup, { recursive: true })
    const backupImage = join(corruptBackup, 'images', check.currentSnapshot.filename)
    await writeFile(backupImage, 'corrupted image bytes')
    await assert.rejects(verifyLocalBackup(corruptBackup), /Checksum mismatch/)
    await assert.rejects(restoreLocal(corruptBackup, refused), /Checksum mismatch/)
    await expectMissing(refused)
    await rm(backupImage)
    await symlink(join(live, 'images', check.currentSnapshot.filename), backupImage)
    await assert.rejects(restoreLocal(corruptBackup, refused), /Unexpected item/)
    await expectMissing(refused)
    await rm(backupImage)
    await writeFile(backupImage, image)

    const settings = join(corruptBackup, 'settings.sqlite')
    const manifestPath = join(corruptBackup, 'manifest.json')
    await writeFile(settings, 'corrupted SQLite bytes')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    manifest.files['settings.sqlite'] = createHash('sha256').update(await readFile(settings)).digest('hex')
    await writeFile(manifestPath, JSON.stringify(manifest))
    await assert.rejects(restoreLocal(corruptBackup, refused), /Cannot verify settings.sqlite/)
    await expectMissing(refused)

    const imagePath = join(restored, 'images', check.currentSnapshot.filename)
    const saved = join(root, 'held.png')
    await rename(imagePath, saved)
    const missingFiles = ['images/' + check.currentSnapshot.filename]
    assert.deepEqual(await checkLocal(restored), { ...orphan, missingFiles })
    assert.deepEqual(await readFile(join(restored, 'images', 'orphan.png')), image)
    await assert.rejects(backupLocal(restored, refused), /references are incomplete/)
    await expectMissing(refused)
    await rename(saved, imagePath)

    const legacy = new DatabaseSync(join(restored, 'visual.sqlite'))
    try { legacy.exec('DROP TABLE vrsdomsnapshots') } finally { legacy.close() }
    await rm(join(restored, 'dom'), { recursive: true })
    const legacyBackup = join(root, 'legacy-backup')
    const legacyRestore = join(root, 'legacy-restore')
    await backupLocal(restored, legacyBackup)
    await restoreLocal(legacyBackup, legacyRestore)
    assert.deepEqual(await checkLocal(legacyRestore), orphan)
    assert.deepEqual(await readdir(join(legacyRestore, 'dom')), [])

    await withServer(legacyRestore, async origin => {
        assert.equal((await json(origin, 'baselines')).results[0]._id, baseline._id)
        const next = await createCheck(origin)
        assert.notEqual(next._id, check._id)
        assert.deepEqual(await json(origin, 'checks/' + next._id + '/dom'), dom)
    })

    console.log('Local backup/restore smoke OK (server, WAL and hot journal recovery, PNG, DOM, locks, orphans, corruption, legacy)')
} finally {
    await rm(root, { recursive: true, force: true })
}
