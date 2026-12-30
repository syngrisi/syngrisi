import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { MongoClient } from 'mongodb'
import { MongoMemoryServer } from 'mongodb-memory-server-core'

const entry = resolve(process.argv[2] ?? '../packages/syngrisi/dist/server/server.js')
const root = mkdtempSync(join(tmpdir(), 'syngrisi-settings-'))
const preload = join(root, 'loopback.cjs')
writeFileSync(preload, `
    const { Server } = require('node:net')
    const listen = Server.prototype.listen
    Server.prototype.listen = function (port, ...args) {
        if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args)
        this.once('listening', () => process.send(this.address().port))
        return listen.call(this, 0, '127.0.0.1', ...args)
    }
`)

const db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
let reference
async function exercise(driver, expected, change, dbName = 'OrmPilotTest', extraEnv = {}) {
    const server = fork(entry, [], {
        cwd: root, silent: true, execArgv: ['--require', preload],
        env: {
            PATH: process.env.PATH, SYNGRISI_DB_URI: db.getUri(dbName),
            SYNGRISI_APP_PORT: '3000', SYNGRISI_IMAGES_PATH: join(root, 'images') + '/',
            SYNGRISI_AUTH: 'false', SYNGRISI_TEST_MODE: 'true', SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_SETTINGS_SQLITE_FILE: join(root, 'settings.sqlite'),
            ...(driver && { SYNGRISI_SETTINGS_DRIVER: driver }),
            ...extraEnv,
        },
    })
    let output = ''
    for (const stream of [server.stdout, server.stderr]) {
        stream.on('data', chunk => { output = (output + chunk).slice(-2500) })
    }
    const closed = once(server, 'close')
    try {
        const [port] = await Promise.race([
            once(server, 'message'),
            closed.then(() => { throw Error('Server exited before listening: ' + output) }),
            delay(20000, null, { ref: false }).then(() => { throw Error('Startup timeout: ' + output) }),
        ])
        async function api(path, init) {
            const response = await fetch('http://127.0.0.1:' + port + '/v1/' + path, { signal: AbortSignal.timeout(8000), ...init })
            assert.equal(response.status, 200, path + ' HTTP ' + response.status)
            return response.json()
        }
        const rows = await api('settings')
        const row = rows.find(item => item.name === 'share_enabled')
        assert.equal(row.value, expected)
        const normalized = rows.map(({ _id, ...item }) => {
            assert.match(_id, /^[a-f0-9]{24}$/)
            if (item.name === 'share_enabled') item.value = 'tested separately'
            return item
        }).sort((a, b) => a.name.localeCompare(b.name))
        reference ??= normalized
        assert.deepEqual(normalized, reference)
        assert.equal((await api('cors-embed')).name, 'cors_embed')
        assert.match(row._id, /^[a-f0-9]{24}$/)
        assert.equal(typeof row.__v, 'number')
        assert.equal(typeof (await api('auth/sso/status')).ssoEnabled, 'boolean')
        if (change) {
            await api('settings/share_enabled', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ value: change, enabled: true }),
            })
        }
        assert.equal((await api('settings/public')).find(item => item.name === row.name).value, change ?? expected)
        console.log(driver || 'default', 'settings OK')
        return row._id
    } finally {
        if (server.exitCode === null) server.kill()
        const timer = setTimeout(() => server.kill('SIGKILL'), 12000)
        await closed
        clearTimeout(timer)
    }
}

try {
    const id = await exercise(null, 'true', 'false')
    assert.equal(await exercise('mikro-mongo', 'false', 'true'), id)
    assert.equal(await exercise('mongoose', 'true'), id)
    await exercise('mikro-mongo', 'true', undefined, 'OrmFreshTest')
    const legacyDbName = 'OrmLegacyIndexesTest'
    const client = new MongoClient(db.getUri(legacyDbName))
    try {
        await client.connect()
        const legacyDb = client.db(legacyDbName)
        await legacyDb.collection('vrsappsettings').createIndex({ name: 1 }, { unique: true, name: 'legacy_settings_name_unique' })
        await legacyDb.collection('vrsapps').createIndex({ name: 1 }, { unique: true, name: 'legacy_app_name_unique' })
        await legacyDb.collection('vrssnapshots').createIndex({ filename: 1 }, { name: 'filename_1' })
        await legacyDb.collection('vrschecks').createIndex({ baselineId: 1 }, { name: 'baselineId_1' })
        await legacyDb.collection('vrschecks').createIndex({ actualSnapshotId: 1 }, { name: 'actualSnapshotId_1' })
        await legacyDb.collection('vrschecks').createIndex({ diffId: 1 }, { name: 'diffId_1' })
        await legacyDb.collection('vrsbaselines').createIndex({ snapshootId: 1 }, { name: 'snapshootId_1' })
        await legacyDb.collection('vrsbaselines').createIndex(
            { name: 1, app: 1, branch: 1, browserName: 1, viewport: 1, os: 1, snapshootId: 1 },
            { unique: true, name: 'legacy_baseline_ident_unique' },
        )
        await exercise('mikro-mongo', 'true', undefined, legacyDbName, { SYNGRISI_VISUAL_DRIVER: 'mikro-mongo' })
        const snapshotIndexes = await legacyDb.collection('vrssnapshots').indexes()
        assert.ok(snapshotIndexes.some(idx => idx.name === 'filename_1'))
        assert.ok(!snapshotIndexes.some(idx => idx.name === 'snapshot_filename_idx'))
        const checkIndexes = await legacyDb.collection('vrschecks').indexes()
        assert.ok(checkIndexes.some(idx => idx.key.run === 1 && idx.key['triage.verdict'] === 1))
    } finally {
        await client.close()
    }
    const sqliteId = await exercise('mikro-sqlite', 'true', 'false')
    assert.equal(await exercise('mikro-sqlite', 'false'), sqliteId)
    assert.equal(await exercise('mikro-mongo', 'true'), id)
} finally {
    await db.stop()
    rmSync(root, { recursive: true, force: true })
}
