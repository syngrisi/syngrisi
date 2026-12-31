import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { MongoMemoryServer } from 'mongodb-memory-server-core'

const entry = resolve(process.argv[2] ?? fileURLToPath(new URL('../packages/syngrisi/dist/server/server.js', import.meta.url)))
const root = await mkdtemp(join(tmpdir(), 'syngrisi-housekeeping-'))
const preload = join(root, 'listen.cjs')
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAEElEQVR4nGNgGAWjYBTAAAADEAABPywr7AAAAABJRU5ErkJggg==', 'base64')
const visualTasks = {
    orphan_files: 'execute=true',
    old_checks: 'days=365&dryRun=false',
    old_baselines: 'days=365&dryRun=false',
    database_consistency: 'clean=true',
    orphan_baselines: 'execute=true',
    orphan_snapshots: 'execute=true',
}

await writeFile(preload, `
    const { Server } = require('node:net')
    const listen = Server.prototype.listen
    Server.prototype.listen = function (port, ...args) {
        if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args)
        this.once('listening', () => process.send(this.address().port))
        return listen.call(this, 0, '127.0.0.1', ...args)
    }
`)

function form(fields) {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    return body
}

async function createCheck(request) {
    const common = { branch: 'main', viewport: '16x16', os: 'linux', browserVersion: '125', browserFullVersion: '125.0.6422.142' }
    const app = 'Housekeeping app'
    const suite = 'Housekeeping suite'
    const session = JSON.parse(await request('client/startSession', 200, {
        method: 'POST', body: form({ ...common, app, suite, name: 'Housekeeping test', browser: 'chrome',
            run: 'Housekeeping run', runident: 'housekeeping-smoke' }),
    }))
    const body = form({ ...common, testid: session._id, name: 'Housekeeping check', appName: app, suitename: suite,
        browserName: 'chrome', hashcode: createHash('sha512').update(image).digest('hex') })
    body.append('file', new Blob([image], { type: 'image/png' }), 'check.png')
    return JSON.parse(await request('client/createCheck', 200, { method: 'POST', body }))
}

async function eventually(read, ready) {
    let result
    for (let attempt = 0; attempt < 80; attempt++) {
        result = await read()
        if (ready(result)) return result
        await delay(50)
    }
    assert.fail('State did not become ready: ' + JSON.stringify(result))
}

async function exercise(mongo, name, drivers, { visualSqlite = false, settingsSqlite = false } = {}) {
    const cwd = join(root, name)
    await mkdir(cwd)
    const child = fork(entry, [], {
        cwd, silent: true, execArgv: ['--require', preload],
        env: {
            PATH: process.env.PATH, NODE_ENV: 'test', SYNGRISI_APP_PORT: '3000', SYNGRISI_TEST_MODE: 'true',
            SYNGRISI_DB_URI: mongo.getUri(name), SYNGRISI_AUTH: 'false', SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_ENABLE_SCHEDULERS_IN_TEST_MODE: 'true', SYNGRISI_AUTO_REMOVE_CHECKS_POLL_INTERVAL_MS: '50',
            SYNGRISI_VISUAL_SQLITE_FILE: join(cwd, 'visual.sqlite'),
            SYNGRISI_SETTINGS_SQLITE_FILE: join(cwd, 'settings.sqlite'),
            SYNGRISI_IMAGES_PATH: join(cwd, 'images') + '/', SYNGRISI_LOG_LEVEL: 'info', ...drivers,
        },
    })
    let output = ''
    let sawCleanupWarning = false
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
        output = (output + chunk).slice(-4500)
        sawCleanupWarning ||= output.includes('Check and baseline auto-cleanup require MongoDB visual storage')
    })
    const closed = once(child, 'close')
    try {
        const [port] = await Promise.race([
            once(child, 'message'),
            closed.then(() => { throw new Error('Server exited before listening: ' + output) }),
            delay(20000, null, { ref: false }).then(() => { throw new Error('Startup timed out: ' + output) }),
        ])
        async function request(path, expected, init) {
            const response = await fetch(`http://127.0.0.1:${port}/v1/${path}`, { signal: AbortSignal.timeout(8000), ...init })
            const text = await response.text()
            assert.equal(response.status, expected, path + ': ' + text)
            return text
        }
        const settings = async () => Object.fromEntries(JSON.parse(await request('settings', 200))
            .map(setting => [setting.name, setting.value]))
        for (const task of ['checks', 'baselines']) {
            await request('settings/auto_remove_old_' + task, 200, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: true, value: { days: 365, lastRunAt: null } }),
            })
        }
        const check = await createCheck(request)
        const filename = join(cwd, 'images', check.currentSnapshot.filename)
        if (visualSqlite) {
            for (const [task, query] of Object.entries(visualTasks)) {
                assert.match(await request(`tasks/task_handle_${task}?${query}`, 501), /requires MongoDB visual storage/)
            }
        } else {
            assert.match(await request('tasks/task_handle_orphan_files?execute=false', 200), /orphan files/)
        }
        assert.deepEqual(await readFile(filename), image)
        assert.match(await request('tasks/task_remove_old_logs?days=120&dryRun=true', 200), /count of documents to be removed/)

        if (visualSqlite || settingsSqlite) {
            const uploads = join(cwd, '.tmp', 'uploads')
            const originalUploads = await readdir(uploads)
            for (const action of ['backup', 'restore']) {
                const body = new FormData()
                if (action === 'restore') body.append('file', new Blob(['test']), 'test.tar.gz')
                assert.match(await request('admin/data/db/' + action, 501, { method: 'POST', body }), /require MongoDB visual and settings storage/)
            }
            assert.deepEqual(JSON.parse(await request('admin/data/jobs', 200)).jobs, [])
            assert.deepEqual(await readdir(uploads), originalUploads)
        } else {
            const job = JSON.parse(await request('admin/data/db/backup', 202, { method: 'POST' }))
            const result = await eventually(async () => JSON.parse(await request('admin/data/jobs/' + job.id, 200)),
                row => row.status === 'completed' || row.status === 'failed')
            assert.equal(result.status, 'completed', result.error)
        }

        const runs = await eventually(settings, rows => rows.auto_remove_old_logs.lastRunAt &&
            (visualSqlite || (rows.auto_remove_old_checks.lastRunAt && rows.auto_remove_old_baselines.lastRunAt)))
        if (visualSqlite) {
            assert.equal(runs.auto_remove_old_checks.lastRunAt, null)
            assert.equal(runs.auto_remove_old_baselines.lastRunAt, null)
            assert.ok(sawCleanupWarning)
        }
        console.log(name, 'housekeeping OK')
    } catch (error) {
        throw new Error(name + ' housekeeping failed\n' + output, { cause: error })
    } finally {
        if (child.exitCode === null) child.kill()
        const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
        await closed.finally(() => clearTimeout(timer))
    }
}

let mongo
try {
    mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    await exercise(mongo, 'visualSqlite', { SYNGRISI_VISUAL_DRIVER: 'mikro-sqlite' }, { visualSqlite: true })
    await exercise(mongo, 'settingsSqlite', { SYNGRISI_SETTINGS_DRIVER: 'mikro-sqlite' }, { settingsSqlite: true })
    await exercise(mongo, 'defaultDrivers', {})
    await exercise(mongo, 'mikroMongo', { SYNGRISI_VISUAL_DRIVER: 'mikro-mongo', SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo' })
} finally {
    await mongo?.stop()
    await rm(root, { recursive: true, force: true })
}
