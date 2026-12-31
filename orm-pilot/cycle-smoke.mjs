import { directorySmoke } from './directory-smoke.mjs'
import { shareSmoke } from './share-smoke.mjs'
import { workflows } from './workflows.mjs'
import { queueSmoke } from './queue-smoke.mjs'
import { cleanupSmoke } from './cleanup-smoke.mjs'
import { reviewFailedCheck } from './browser-smoke.mjs'
import { mongoose, Setting, Baseline, Check } from './legacy.mjs'
import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, mkdirSync, renameSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { MongoClient } from 'mongodb'
import { MongoMemoryServer, MongoMemoryReplSet } from 'mongodb-memory-server-core'

const entry = resolve(process.argv[2] ?? fileURLToPath(new URL('../packages/syngrisi/dist/server/server.js', import.meta.url)))
const drivers = ['mikro-mongo', 'mikro-sqlite', 'local']
const requestedDriver = process.argv[3]
assert.ok(!requestedDriver || drivers.includes(requestedDriver), 'Unknown visual driver: ' + requestedDriver)

// Opaque black and white 16×16 PNGs exercise identical and different pixel content.
const black = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAEElEQVR4nGNgGAWjYBTAAAADEAABPywr7AAAAABJRU5ErkJggg==', 'base64')
const white = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGP4TyJgGNUwqmH4agAAr639H708R/EAAAAASUVORK5CYII=', 'base64')
const viewport = '16x16'
const browser = 'chrome'
const browserVersion = '125'
const browserFullVersion = '125.0.6422.142'
const os = 'linux'
const app = 'Cycle smoke app'
const suite = 'Cycle smoke suite'
const branch = 'main'
const testName = 'Cycle smoke test'
const checkName = 'Cycle smoke check'
const collections = ['vrsapps', 'vrssuites', 'vrsruns', 'vrstests', 'vrssnapshots', 'vrschecks', 'vrsbaselines']

function form(fields) {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    return body
}

async function cycle(api, rollbackFile, origin) {
    const start = () => api('client/startSession', 200, {
        method: 'POST',
        body: form({
            name: testName, app, suite, branch, viewport, browser, browserVersion, browserFullVersion, os,
            run: 'Cycle smoke run', runident: 'visual-cycle', tags: '["@smoke"]',
        }),
    })
    const session = await start()
    assert.match(session._id, /^[a-f0-9]{24}$/)
    assert.equal(session.status, 'Running')
    assert.deepEqual(session.tags, ['@smoke'])

    async function check(image, needsUpload, testid = session._id) {
        const hashcode = createHash('sha512').update(image).digest('hex')
        const body = form({
            testid, name: checkName, appName: app, suitename: suite, branch,
            viewport, browserName: browser, browserVersion, browserFullVersion, os, hashcode,
        })
        const request = { method: 'POST', body }
        const response = await api('client/createCheck', needsUpload ? 206 : 200, request)
        if (!needsUpload) return response
        assert.equal(response.status, 'requiredFileData')
        assert.equal(response.hashCode, hashcode)
        body.append('file', new Blob([image], { type: 'image/png' }), 'check.png')
        return api('client/createCheck', 200, request)
    }

    const initial = await check(black, true)
    assert.equal(initial.status, 'new')
    assert.match(initial.actualSnapshotId, /^[a-f0-9]{24}$/)
    await queueSmoke(api, { session, initial })
    if (rollbackFile) {
        const { DatabaseSync } = await import('node:sqlite')
        const sqlite = new DatabaseSync(rollbackFile)
        try {
            sqlite.exec(`CREATE TRIGGER fail_accept BEFORE UPDATE ON vrschecks
                WHEN NEW.markedAs='accepted' BEGIN SELECT RAISE(ABORT, 'forced approval failure'); END`)
            await api('checks/' + initial._id + '/accept', 500, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baselineId: initial.actualSnapshotId }),
            })
            assert.equal(sqlite.prepare('SELECT count(*) n FROM vrsbaselines').get().n, 0)
            assert.equal(sqlite.prepare('SELECT markedAs FROM vrschecks').get().markedAs, null)
            sqlite.exec('DROP TRIGGER fail_accept')
        } finally {
            sqlite.close()
        }
    }
    const accepted = await api('checks/' + initial._id + '/accept', 200, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baselineId: initial.actualSnapshotId }),
    })
    assert.equal(accepted.markedAs, 'accepted')
    assert.equal(accepted.isCurrentlyAccepted, true)

    const same = await check(black, false)
    assert.equal(same.status, 'passed')
    assert.equal(same.currentSnapshot.imghash, initial.currentSnapshot.imghash)
    assert.equal(JSON.parse(same.result).rawMisMatchPercentage, 0)
    assert.equal(same.baselineId, initial.actualSnapshotId)
    assert.deepEqual(same.failReasons, [])

    const different = await check(white, true)
    assert.equal(different.status, 'failed')
    assert.match(different.actualSnapshotId, /^[a-f0-9]{24}$/)
    assert.notEqual(different.actualSnapshotId, initial.actualSnapshotId)
    assert.equal(different.baselineId, initial.actualSnapshotId)
    assert.deepEqual(different.failReasons, ['different_images'])
    assert.match(different.diffId, /^[a-f0-9]{24}$/)
    const mismatch = JSON.parse(different.result).rawMisMatchPercentage
    assert.equal(mismatch, 100)

    const stopped = await api('client/stopSession/' + session._id, 200, { method: 'POST', body: form({}) })
    assert.equal(stopped._id, session._id)

    async function list(resource, filter, count) {
        const query = new URLSearchParams({ filter: JSON.stringify(filter) })
        const page = await api(resource + '?' + query, 200)
        assert.equal(page.totalResults, count, resource)
        assert.equal(page.results.length, count, resource)
        return page.results
    }

    const checks = await list('checks', { test: session._id }, 3)
    const test = (await list('tests', { _id: session._id }, 1))[0]
    const baseline = (await list('baselines', { name: checkName, branch, markedAs: 'accepted' }, 1))[0]
    assert.equal(test.status, 'Failed')
    assert.deepEqual(test.checks, [initial._id, same._id, different._id])
    assert.equal(baseline.snapshootId, initial.actualSnapshotId)
    assert.equal(baseline.app, session.app)
    const populated = await api('checks?' + new URLSearchParams({
        filter: JSON.stringify({ test: session._id }), limit: '1', page: '2',
        sortBy: '_id:asc', populate: 'actualSnapshotId,test',
    }), 200)
    assert.equal(populated.totalResults, 3)
    assert.equal(populated.totalPages, 3)
    assert.equal(populated.results.length, 1)
    assert.equal(populated.results[0]._id, same._id)
    assert.equal(populated.results[0].test._id, session._id)
    assert.equal(populated.results[0].actualSnapshotId._id, same.actualSnapshotId)
    const statuses = [initial, same, different].map(created => {
        const row = checks.find(check => check._id === created._id)
        assert.ok(row, 'Check was not found in the session')
        assert.equal(row.name, checkName)
        assert.equal(row.test, session._id)
        assert.equal(row.run, session.run)
        assert.equal(row.actualSnapshotId, created.actualSnapshotId)
        assert.equal(row.baselineId, initial.actualSnapshotId)
        assert.deepEqual(row.status, [created.status])
        assert.deepEqual(row.failReasons, created.failReasons)
        assert.equal(row.isCurrentlyAccepted, created._id === initial._id)
        return { status: row.status, failReasons: row.failReasons, accepted: row.isCurrentlyAccepted }
    })

    const context = { session, initial, same, different }
    await queueSmoke(api, context)
    if (process.env.VISUAL_SMOKE_BROWSER === '1') {
        await reviewFailedCheck({ origin, checkName, checkId: different._id, actualSnapshotId: different.actualSnapshotId })
        const saved = await list('baselines', { name: checkName, branch, markedAs: 'accepted' }, 2)
        assert.ok(saved.some(row => row.snapshootId === different.actualSnapshotId))
        const [approved] = await list('checks', { _id: different._id }, 1)
        assert.equal(approved.markedAs, 'accepted')
        assert.equal(approved.baselineId, different.actualSnapshotId)
        console.log('Browser review and PNG pixels OK')
    }

    // Repeated approval must keep one baseline per identity and snapshot.
    for (let attempt = 0; attempt < 2; attempt++) {
        const approved = await api('checks/' + different._id + '/accept', 200, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ baselineId: different.actualSnapshotId }),
        })
        assert.equal(approved.markedAs, 'accepted')
        assert.equal(approved.isCurrentlyAccepted, true)
    }
    const history = await list('baselines', { name: checkName, branch, markedAs: 'accepted' }, 2)
    assert.deepEqual(history.map(item => item.snapshootId).sort(),
        [initial.actualSnapshotId, different.actualSnapshotId].sort())
    const updated = await list('checks', { test: session._id }, 3)
    // A check matching its own accepted snapshot retains its review badge.
    assert.deepEqual(updated.filter(row => row.isCurrentlyAccepted).map(row => row._id).sort(),
        [initial._id, different._id].sort())
    const next = await start()
    assert.equal(next.app, session.app)
    assert.equal(next.run, session.run)
    assert.equal(next.suite, session.suite)
    const rechecked = await check(white, false, next._id)
    assert.equal(rechecked.status, 'passed')
    assert.equal(rechecked.baselineId, different.actualSnapshotId)
    await api('client/stopSession/' + next._id, 200, { method: 'POST', body: form({}) })
    return { context, keys: [session, initial, accepted, same, different, stopped, test, baseline, ...checks]
        .map(item => Object.keys(item).sort()), statuses, mismatch, stopResponse: stopped.status, test: test.status, baseline: baseline.markedAs }
}

async function verifySqlite(file, uri) {
    const { DatabaseSync } = await import('node:sqlite')
    const sqlite = new DatabaseSync(file, { readOnly: true })
    try {
        for (const table of collections) {
            const { count } = sqlite.prepare('SELECT count(*) AS count FROM ' + table).get()
            assert.ok(count > 0, table + ' is empty in SQLite')
        }
    } finally {
        sqlite.close()
    }

    if (!uri) return
    const mongo = new MongoClient(uri)
    try {
        await mongo.connect()
        for (const collection of [...collections, 'vrsdomsnapshots']) {
            assert.equal(await mongo.db().collection(collection).countDocuments(), 0, collection + ' was written to MongoDB')
        }
    } finally {
        await mongo.close()
    }
}

async function exercise(driver, root, preload, uri, reopen = null) {
    const local = driver === 'local'
    const sqliteFile = join(root, 'visual.sqlite')
    const sqlite = local || driver === 'mikro-sqlite'
    const child = fork(entry, [], {
        cwd: root, silent: true, execArgv: ['--require', preload],
        env: {
            PATH: process.env.PATH, SYNGRISI_APP_PORT: '3000',
            ...(local ? { SYNGRISI_LOCAL_DIR: root } : {
                SYNGRISI_DB_URI: uri, SYNGRISI_IMAGES_PATH: join(root, 'images') + '/',
                SYNGRISI_AUTH: 'false', SYNGRISI_TEST_MODE: 'true', SYNGRISI_AI_TRIAGE_ENABLED: 'false',
                SYNGRISI_VISUAL_DRIVER: driver, SYNGRISI_VISUAL_SQLITE_FILE: sqliteFile,
            }),
        },
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', chunk => { output = (output + chunk).slice(-3500) })
    }
    const closed = once(child, 'close')
    try {
        const [port] = await Promise.race([
            once(child, 'message'),
            closed.then(() => { throw Error('Server exited before listening') }),
            delay(20000, null, { ref: false }).then(() => { throw Error('Server startup timed out') }),
        ])
        const api = async (path, status, init) => {
            const response = await fetch('http://127.0.0.1:' + port + '/v1/' + path, {
                signal: AbortSignal.timeout(8000), ...init,
            })
            const body = await response.text()
            assert.equal(response.status, status, path + ' HTTP ' + response.status + ': ' + body)
            return status >= 400 ? body : JSON.parse(body)
        }
        if (local) {
            await api('admin/data', 501)
            await api('settings/public', 200)
            await api('users/current', 200)
            await api('webhooks', 501)
            await api('checks?share=unsupported', 501)
            await api('app/info', 403, { headers: { Origin: 'https://example.invalid' } })
        }
        if (!local) await directorySmoke(api, uri, Boolean(reopen))
        if (reopen) {
            const baselines = await api('baselines?sortBy=createdDate:desc', 200)
            assert.equal(baselines.totalResults, 2)
            const checks = await api('checks?sortBy=_id:desc', 200)
            assert.equal(checks.totalResults, 4)
            assert.equal(checks.results[0].baselineId, baselines.results[0].snapshootId)
            assert.equal(baselines.results[0].snapshootId, reopen.different.actualSnapshotId)
            const reopenedTest = await api('tests?' + new URLSearchParams({
                filter: JSON.stringify({ _id: reopen.session._id }), populate: 'checks',
            }), 200)
            assert.deepEqual(reopenedTest.results[0].checks.map(row => row._id),
                [reopen.initial._id, reopen.same._id, reopen.different._id])
            for (const [check, png] of [[reopen.initial, black], [reopen.different, white]]) {
                const response = await fetch('http://127.0.0.1:' + port + '/snapshoots/' + check.currentSnapshot.filename,
                    { signal: AbortSignal.timeout(5000) })
                assert.equal(response.status, 200)
                assert.deepEqual(Buffer.from(await response.arrayBuffer()), png)
            }
            if (reopen.readOnly) return
            await cleanupSmoke(api, { ...reopen, driver, imagesPath: join(root, 'images'), sqliteFile: sqlite ? sqliteFile : undefined })
            await workflows(api, driver, black, white, local ? root : undefined)
            if (local) {
                // Independent SDK clients can start the same run concurrently.
                const sessions = await Promise.all(Array.from({ length: 4 }, (_, index) =>
                    api('client/startSession', 200, { method: 'POST', body: form({
                        name: 'Parallel ' + index, app, suite, branch, viewport, browser, browserVersion,
                        browserFullVersion, os, run: 'Parallel', runident: 'local-parallel',
                    }) })))
                assert.equal(new Set(sessions.map(item => item.run)).size, 1)
                assert.equal(new Set(sessions.map(item => item._id)).size, 4)
                const filter = new URLSearchParams({ filter: JSON.stringify({ run: sessions[0].run }) })
                assert.equal((await api('tests?' + filter, 200)).totalResults, 4)
            }
            return
        }
        const result = await cycle(api, sqlite ? sqliteFile : null, 'http://127.0.0.1:' + port)
        if (local) await api('share/checks/' + result.context.initial._id + '/share', 501, { method: 'POST' })
        else await shareSmoke(api, result.context.initial._id)
        if (sqlite) await verifySqlite(sqliteFile, uri)
        return result
    } catch (error) {
        throw new Error(driver + ' visual cycle failed\n' + output, { cause: error })
    } finally {
        if (child.exitCode === null) child.kill()
        const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
        await closed.finally(() => clearTimeout(timer))
    }
}

const root = mkdtempSync(join(tmpdir(), 'syngrisi-cycle-'))
const preload = join(root, 'loopback.cjs')
let db
try {
    writeFileSync(preload, `
        const { Server, Socket } = require('node:net')
        if (process.env.SYNGRISI_LOCAL_DIR) {
            Socket.prototype.connect = function () {
                throw Error('Local mode attempted an outbound connection')
            }
        }
        const listen = Server.prototype.listen
        Server.prototype.listen = function (port, ...args) {
            if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args)
            if (process.env.SYNGRISI_LOCAL_DIR && args.shift() !== '127.0.0.1') throw Error('Expected loopback')
            this.once('listening', () => process.send(this.address().port))
            return listen.call(this, 0, '127.0.0.1', ...args)
        }
    `)
    if (requestedDriver !== 'local') db = process.env.VISUAL_SMOKE_REPLICA === '1'
        ? await MongoMemoryReplSet.create({ replSet: { count: 1, ip: '127.0.0.1' } })
        : await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    let reference
    for (const driver of requestedDriver ? [requestedDriver] : drivers) {
        const dir = join(root, driver)
        mkdirSync(dir)
        if (driver === 'local') {
            for (const [key, value, message] of [
                ['SYNGRISI_AUTH', 'true', 'single-user guest access'],
                ['SYNGRISI_DB_URI', 'mongodb://127.0.0.1:1/Unused', 'cannot be combined'],
                ['SYNGRISI_VISUAL_DRIVER', 'mikro-mongo', 'cannot be combined'],
            ]) {
                const invalid = spawnSync(process.execPath, ['--require', preload, entry], {
                    cwd: dir, timeout: 10000, encoding: 'utf8',
                    env: { PATH: process.env.PATH, SYNGRISI_LOCAL_DIR: dir, [key]: value },
                })
                assert.equal(invalid.status, 1, 'Expected startup refusal for ' + key)
                assert.ok((invalid.stdout + invalid.stderr).includes(message), key + ' refused for unexpected reason')
            }
        }
        const uri = driver === 'local' ? undefined : db.getUri('VisualCycleTest_' + driver)
        const { context, ...result } = await exercise(driver, dir, preload, uri)
        if (driver === 'mikro-mongo') {
            await mongoose.connect(uri)
            try {
                const [settings, baselines, checks] = await Promise.all([
                    Setting.find({}).lean(),
                    Baseline.find({ name: checkName, branch, markedAs: 'accepted' }).lean(),
                    Check.find({ test: context.session._id }).sort({ _id: 1 }).lean(),
                ])
                assert.ok(settings.length > 0)
                assert.equal(baselines.length, 2)
                assert.equal(checks.length, 3)
                assert.equal(String(checks[0]._id), context.initial._id)
                assert.equal(String(checks[2]._id), context.different._id)
            } finally {
                await mongoose.disconnect()
            }
            console.log('Mongoose readback of MikroORM Setting, Baseline and Check rows OK')
        }
        if (driver === 'local') {
            // The server is stopped. Move the source out of reach so stale paths cannot pass.
            const restored = join(root, 'restored')
            cpSync(dir, restored, { recursive: true })
            const original = join(root, 'offline')
            renameSync(dir, original)
            try {
                await exercise(driver, restored, preload, uri, { ...context, readOnly: true })
            } finally {
                renameSync(original, dir)
            }
            console.log('Offline directory restore with original folder unavailable OK')
        }
        await exercise(driver, dir, preload, uri, context)
        reference ??= result
        assert.deepEqual(result, reference, driver + ' diverged from the baseline visual cycle')
        console.log(driver, 'visual cycle OK', result.statuses.map(row => row.status[0]).join(', '))
    }
} finally {
    try {
        await db?.stop()
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}
