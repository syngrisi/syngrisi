import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { MongoClient, ObjectId } from 'mongodb'
import { MongoMemoryServer } from 'mongodb-memory-server-core'

// Run with Node 22.19+. See the usage string for arguments.
// One isolated server and database at a time. Mixed mode overlaps reads with writes.
const [server, sizeArg = '10000', driverArg = 'both', samplesArg = '20', mode = 'read'] = process.argv.slice(2)
const usage = 'Usage: node orm-pilot/scale.mjs SERVER [10000|100000] [both|local|mikro-mongo] [samples] [read|mixed]'
const size = Number(sizeArg)
const samples = Number(samplesArg)
assert.ok(server && ['read', 'mixed'].includes(mode) && [10000, 100000].includes(size) && ['both', 'local', 'mikro-mongo'].includes(driverArg)
    && Number.isInteger(samples) && samples > 0 && samples <= 100, usage)
const entry = resolve(server)
const black = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAEElEQVR4nGNgGAWjYBTAAAADEAABPywr7AAAAABJRU5ErkJggg==', 'base64')
const white = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR4nGP4TyJgGNUwqmH4agAAr639H708R/EAAAAASUVORK5CYII=', 'base64')
const branch = 'main'
const app = 'Scale app'
const suite = 'Scale suite'
const checkName = 'Scale comparison'
const newName = 'Scale unreviewed'
const context = { branch, viewport: '16x16', browserVersion: '125', browserFullVersion: '125.0.6422.142', os: 'linux' }
const groups = size / 4
const runs = 10
const checkId = (group, slot) => ('200000000000' + (group * 4 + slot).toString(16).padStart(12, '0'))
const testId = group => ('100000000000' + group.toString(16).padStart(12, '0'))
const runId = index => ('300000000000' + index.toString(16).padStart(12, '0'))
const tables = { check: 'vrschecks', test: 'vrstests', run: 'vrsruns' }

function form(fields) {
    const body = new FormData()
    for (const [key, value] of Object.entries(fields)) body.append(key, value)
    return body
}

async function createTemplates(api) {
    const session = await api('client/startSession', 200, {
        method: 'POST', body: form({
            ...context, name: 'Scale template', app, suite, browser: 'chrome', run: 'Scale template', runident: 'scale-template',
        }),
    })
    async function check(name, image, upload) {
        const hashcode = createHash('sha512').update(image).digest('hex')
        const body = form({
            ...context, testid: session._id, name, appName: app, suitename: suite, browserName: 'chrome', hashcode,
        })
        if (upload) body.append('file', new Blob([image], { type: 'image/png' }), 'check.png')
        return api('client/createCheck', 200, { method: 'POST', body })
    }
    const initial = await check(checkName, black, true)
    const accepted = await api('checks/' + initial._id + '/accept', 200, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baselineId: initial.actualSnapshotId }),
    })
    assert.equal(accepted.markedAs, 'accepted')
    const passed = await check(checkName, black, false)
    const failed = await check(checkName, white, true)
    const unreviewed = await check(newName, black, false)
    assert.deepEqual([passed.status, failed.status, unreviewed.status], ['passed', 'failed', 'new'])
    assert.ok(failed.diffId)
    await api('client/stopSession/' + session._id, 200, { method: 'POST', body: form({}) })
    return { ...session, checks: [initial._id, passed._id, failed._id, unreviewed._id] }
}

async function writeFixtures({ get, clear, insert, id, refs }, template) {
    const baseRun = await get(tables.run, template.run)
    const baseTest = await get(tables.test, template._id)
    const checkTemplates = []
    for (const key of template.checks) checkTemplates.push(await get(tables.check, key))
    assert.ok(baseRun && baseTest && checkTemplates.every(Boolean))
    // Keep the API-generated app, suite, baseline, and real content-addressed snapshots.
    for (const table of Object.values(tables)) await clear(table)
    await insert(tables.run, Array.from({ length: runs }, (_, index) => ({
        ...baseRun, _id: id(runId(index)), name: 'Scale run ' + index, ident: 'scale-run-' + index,
    })))
    for (let start = 0; start < groups; start += 250) {
        const tests = []
        const checks = []
        for (let group = start; group < Math.min(groups, start + 250); group++) {
            const run = id(runId(group % runs))
            const test = id(testId(group))
            tests.push({
                ...baseTest, _id: test, run, name: 'Scale test ' + group,
                checks: refs(checkTemplates.map((_, slot) => checkId(group, slot))),
            })
            for (const [slot, row] of checkTemplates.entries()) checks.push({ ...row, _id: id(checkId(group, slot)), test, run })
        }
        await insert(tables.test, tests)
        await insert(tables.check, checks)
    }
}

async function seedSqlite(file, template) {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file)
    const columns = Object.fromEntries(Object.values(tables).map(table => [
        table, db.prepare('PRAGMA table_info(' + table + ')').all().map(row => row.name),
    ]))
    const inserts = Object.fromEntries(Object.entries(columns).map(([table, keys]) => [
        table, db.prepare('INSERT INTO ' + table + ' (' + keys.map(key => '"' + key + '"').join(',')
            + ') VALUES (' + keys.map(() => '?').join(',') + ')'),
    ]))
    try {
        db.exec('BEGIN IMMEDIATE')
        await writeFixtures({
            get: (table, id) => db.prepare('SELECT * FROM ' + table + ' WHERE _id = ?').get(id),
            clear: table => db.exec('DELETE FROM ' + table),
            insert: (table, rows) => {
                for (const row of rows) inserts[table].run(...columns[table].map(key => row[key]))
            },
            id: key => key,
            refs: keys => JSON.stringify(keys),
        }, template)
        db.exec('COMMIT')
    } finally {
        db.close()
    }
}

async function seedMongo(uri, template) {
    const mongo = new MongoClient(uri)
    const db = mongo.db()
    try {
        await writeFixtures({
            get: (table, id) => db.collection(table).findOne({ _id: new ObjectId(id) }),
            clear: table => db.collection(table).deleteMany({}),
            insert: (table, rows) => db.collection(table).insertMany(rows),
            id: key => new ObjectId(key),
            refs: keys => keys.map(key => new ObjectId(key)),
        }, template)
    } finally {
        await mongo.close()
    }
}

async function measure(api, template) {
    const scope = { app: template.app, run: runId(0), branch }
    const open = {
        $or: [{ status: 'failed', markedAs: { $ne: 'bug' } }, { status: 'new', markedAs: { $nin: ['accepted', 'bug'] } }],
    }
    const queueIds = []
    const searchIds = []
    for (let group = groups - 1; group >= 0; group--) {
        if (group % runs === 0) queueIds.push(checkId(group, 3), checkId(group, 2))
        searchIds.push(checkId(group, 3))
    }
    const populate = 'app,run,test,diffId,actualSnapshotId'
    const scenarios = [
        { name: 'queueFirst', filter: { ...scope, ...open }, ids: queueIds, page: 1, populate },
        { name: 'queueLast', filter: { ...scope, ...open }, ids: queueIds, page: Math.ceil(queueIds.length / 50), populate },
        { name: 'queueFirstWithoutPopulate', filter: { ...scope, ...open }, ids: queueIds, page: 1 },
        { name: 'unscopedStatusAndName', filter: { status: 'new', name: { $regex: 'unreviewed', $options: 'i' } }, ids: searchIds, page: 1 },
    ]
    const count = await api('checks?limit=1', 200)
    assert.equal(count.totalResults, size, 'Fixture size')
    const timings = Object.fromEntries(scenarios.map(({ name }) => [name, []]))
    const limit = 50
    for (let iteration = -3; iteration < samples; iteration++) {
        for (const scenario of scenarios) {
            const { name, filter, ids, page, populate } = scenario
            const query = new URLSearchParams({
                filter: JSON.stringify(filter), page: String(page), limit: String(limit), sortBy: '_id:desc',
                queryID: name.startsWith('queue') ? 'review_queue' : 'scale_unscoped_search',
                ...(populate ? { populate } : {}),
            })
            const start = performance.now()
            const list = await api('checks?' + query, 200)
            const elapsed = performance.now() - start
            assert.equal(list.totalResults, ids.length, name)
            assert.equal(list.totalPages, Math.ceil(ids.length / limit), name)
            assert.equal(list.limit, limit, name)
            assert.equal(list.page, page, name)
            assert.deepEqual(list.results.map(row => row._id), ids.slice((page - 1) * limit, page * limit), name)
            if (populate) {
                for (const row of list.results) {
                    const ordinal = parseInt(row._id.slice(12), 16)
                    const failed = ordinal % 4 === 2
                    assert.deepEqual(row.status, [failed ? 'failed' : 'new'])
                    assert.equal(row.app._id, template.app)
                    assert.equal(row.run._id, runId(0))
                    assert.equal(row.test._id, testId(Math.floor(ordinal / 4)))
                    assert.match(row.actualSnapshotId.filename, /\.png$/)
                    if (failed) assert.match(row.diffId.filename, /\.png$/)
                }
            }
            if (iteration >= 0) timings[name].push(elapsed)
        }
    }
    // Exercise the test filter separately so the queue measurements stay comparable.
    timings.browserNames = []
    for (let i = -3; i < samples; i++) {
        const start = performance.now()
        const names = await api('tests/distinct/browserName?limit=1', 200)
        const elapsed = performance.now() - start
        assert.deepEqual(names.results, [{ name: 'chrome' }])
        assert.equal(names.totalResults, 1)
        assert.equal(names.totalPages, 1)
        if (i >= 0) timings.browserNames.push(elapsed)
    }
    scenarios.push({ name: 'browserNames', ids: ['chrome'], page: 1 })
    const rounded = value => Number(value.toFixed(2))
    return Object.fromEntries(scenarios.map(({ name, ids, page }) => {
        const ordered = timings[name].slice().sort((a, b) => a - b)
        return [name, { totalResults: ids.length, page, p50Ms: rounded(ordered[Math.ceil(samples * 0.5) - 1]),
            p95Ms: rounded(ordered[Math.ceil(samples * 0.95) - 1]), samplesMs: timings[name].map(rounded) }]
    }))
}

// Reuse a known PNG so this exercises concurrent database writes, independently of upload deduplication.
async function mixedTraffic(api, writers) {
    const name = 'Mixed traffic ' + writers
    const session = await api('client/startSession', 200, {
        method: 'POST', body: form({
            ...context, name, app, suite, browser: 'chrome', run: name, runident: name,
        }),
    })
    const hashcode = createHash('sha512').update(black).digest('hex')
    const query = new URLSearchParams({ filter: JSON.stringify({ test: session._id }), limit: '50' })
    const getChecks = () => api('checks?' + query, 200)
    const count = 24
    const ids = []
    const started = performance.now()
    for (let index = 0; index < count; index += writers) {
        const tasks = Array.from({ length: writers }, (_, slot) => api('client/createCheck', 200, {
            method: 'POST', body: form({
                ...context, testid: session._id, name: name + '-' + (index + slot),
                appName: app, suitename: suite, browserName: 'chrome', hashcode,
            }),
        }))
        const [pages, created] = await Promise.all([
            Promise.all(Array.from({ length: writers }, getChecks)), Promise.all(tasks),
        ])
        for (const page of pages) {
            assert.ok(page.results.length >= index && page.results.length <= index + writers)
            for (const row of page.results) assert.equal(row.test, session._id)
        }
        for (const row of created) {
            assert.equal(row.status, 'new')
            ids.push(row._id)
        }
    }
    const elapsedMs = Math.round(performance.now() - started)
    await api('client/stopSession/' + session._id, 200, { method: 'POST', body: form({}) })
    const checks = await getChecks()
    const tests = await api('tests?' + new URLSearchParams({ filter: JSON.stringify({ _id: session._id }) }), 200)
    assert.equal(tests.totalResults, 1)
    assert.equal(checks.totalResults, count)
    assert.equal(new Set(ids).size, count)
    assert.equal(new Set(checks.results.map(row => row.name)).size, count)
    assert.deepEqual(checks.results.map(row => row._id).sort(), ids.sort())
    assert.deepEqual(tests.results[0].checks.sort(), ids)
    assert.equal(tests.results[0].status, 'New')
    for (const row of checks.results) {
        assert.equal(row.test, session._id)
        assert.equal(row.app, session.app)
        assert.equal(row.run, session.run)
        assert.equal(row.suite, session.suite)
        assert.deepEqual(row.status, ['new'])
    }
    return { writers, writes: count, reads: count, elapsedMs }
}

async function exercise(driver, root, preload, log) {
    const local = driver === 'local'
    let mongo
    let child
    let closed
    try {
        if (!local) mongo = await MongoMemoryServer.create({
            instance: { ip: '127.0.0.1', args: ['--wiredTigerCacheSizeGB', '0.25'] },
        })
        const uri = mongo?.getUri('ScaleBenchmark')
        const logFd = openSync(log, 'w')
        try {
            child = fork(entry, [], {
                cwd: root, stdio: ['ignore', logFd, logFd, 'ipc'],
                execArgv: ['--max-old-space-size=512', '--require', preload],
                env: {
                    PATH: process.env.PATH, SYNGRISI_APP_PORT: '3000', SYNGRISI_LOG_LEVEL: 'warn', SYNGRISI_RCA: 'false',
                    ...(local ? { SYNGRISI_LOCAL_DIR: root } : {
                        SYNGRISI_DB_URI: uri, SYNGRISI_IMAGES_PATH: join(root, 'images') + '/',
                        SYNGRISI_AUTH: 'false', SYNGRISI_TEST_MODE: 'true', SYNGRISI_AI_TRIAGE_ENABLED: 'false',
                        SYNGRISI_VISUAL_DRIVER: driver,
                    }),
                },
            })
        } finally {
            closeSync(logFd)
        }
        closed = once(child, 'close')
        const [port] = await Promise.race([
            once(child, 'message'),
            closed.then(() => { throw Error('Server exited before listening') }),
            delay(20000, null, { ref: false }).then(() => { throw Error('Server startup timed out') }),
        ])
        const api = async (path, status, init) => {
            const response = await fetch('http://127.0.0.1:' + port + '/v1/' + path, {
                signal: AbortSignal.timeout(10000), ...init,
            })
            const body = await response.text()
            assert.equal(response.status, status, path + ' HTTP ' + response.status + ': ' + body.slice(0, 1000))
            return JSON.parse(body)
        }
        const started = performance.now()
        const template = await createTemplates(api)
        if (local) await seedSqlite(join(root, 'visual.sqlite'), template)
        else await seedMongo(uri, template)
        const seedMs = Math.round(performance.now() - started)
        if (mode === 'mixed') {
            const traffic = []
            for (const writers of [1, 4]) traffic.push(await mixedTraffic(api, writers))
            return { driver, size, seedMs, traffic }
        }
        return { driver, size, samples, seedMs, queries: await measure(api, template) }
    } finally {
        try {
            if (child) {
                child.kill()
                const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
                await closed.finally(() => clearTimeout(timer))
            }
        } finally {
            await mongo?.stop()
        }
    }
}

const logDir = mkdtempSync(join(tmpdir(), 'syngrisi-scale-logs-'))
const work = mkdtempSync(join(tmpdir(), 'syngrisi-scale-work-'))
const preload = join(work, 'loopback.cjs')
console.log(JSON.stringify({ sha256: createHash('sha256').update(readFileSync(entry)).digest('hex'), logDir }))
try {
    writeFileSync(preload, `
        const { Server } = require('node:net')
        const listen = Server.prototype.listen
        Server.prototype.listen = function (port, ...args) {
            if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args)
            if (process.env.SYNGRISI_LOCAL_DIR && args.shift() !== '127.0.0.1') throw Error('Expected loopback')
            this.once('listening', () => process.send(this.address().port))
            return listen.call(this, 0, '127.0.0.1', ...args)
        }
    `)
    for (const driver of driverArg === 'both' ? ['local', 'mikro-mongo'] : [driverArg]) {
        const root = join(work, driver)
        mkdirSync(root)
        try {
            console.log(JSON.stringify(await exercise(driver, root, preload, join(logDir, driver + '.log'))))
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    }
} finally {
    rmSync(work, { recursive: true, force: true })
}
