import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import { AppSettings } from '../packages/syngrisi/src/server/lib/AppSettings/AppSettings.ts'
import { openSettings } from '../packages/syngrisi/src/server/lib/AppSettings/openSettings.ts'
import { mongoose, Setting } from './legacy.mjs'

test('settings reject invalid driver configuration without fallback', async () => {
    await assert.rejects(openSettings({ driver: 'unknown' }), /Unknown settings driver/)
    await assert.rejects(openSettings({ driver: 'mikro-sqlite', testMode: false, sqliteFile: '/tmp/settings' }), /test mode/)
    await assert.rejects(openSettings({ driver: 'mikro-sqlite', testMode: true, sqliteFile: 'relative' }), /absolute/)
})

test('server settings switch drivers across restarts and preserve the MongoDB rollback path', async t => {
    const root = mkdtempSync(join(tmpdir(), 'settings drivers '))
    const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    const dbName = 'OrmPilotTest'
    const options = { dbName, mongoUri: mongo.getUri(dbName), sqliteFile: join(root, 'settings.sqlite'), testMode: true }
    let active
    const service = new AppSettings()
    const open = async driver => {
        await active?.close()
        active = await openSettings({ ...options, driver })
        await service.init(active.store)
    }
    const envKeys = ['SYNGRISI_AUTH', 'SYNGRISI_AUTH_OVERRIDE']
    const saved = envKeys.map(key => process.env[key])
    t.after(async () => {
        envKeys.forEach((key, i) => {
            if (saved[i] === undefined) delete process.env[key]
            else process.env[key] = saved[i]
        })
        await active?.close()
        await mongoose.disconnect()
        await mongo.stop()
        rmSync(root, { recursive: true, force: true })
    })
    await mongoose.connect(options.mongoUri)
    await Setting.init()
    await open('mongoose')
    await service.loadInitialFromFile()
    await service.set('first_run', 'false')
    const id = String((await service.get('first_run'))._id)
    await open('mikro-mongo')
    assert.equal(await service.isFirstRun(), false)
    assert.equal(String((await service.get('first_run'))._id), id)
    await service.set('first_run', 'true')
    await open('mongoose')
    assert.equal(await service.isFirstRun(), true)
    assert.equal(String((await service.get('first_run'))._id), id)

    for (const driver of ['mongoose', 'mikro-mongo', 'mikro-sqlite']) {
        await open(driver)
        await service.ensureDefault('cors_embed')
        const cors = { enabled: false, allowedOrigins: ['https://example.org'] }
        await service.set('cors_embed', cors)
        await service.loadInitialFromFile()
        assert.deepEqual((await service.get('cors_embed')).value, cors)
        await service.set('authentication', 'true')
        process.env.SYNGRISI_AUTH = 'false'
        process.env.SYNGRISI_AUTH_OVERRIDE = 'true'
        assert.equal(await service.isAuthEnabled(), true)
        delete process.env.SYNGRISI_AUTH_OVERRIDE
        assert.equal(await service.isAuthEnabled(), false)
        delete process.env.SYNGRISI_AUTH
        assert.equal(await service.isAuthEnabled(), true)
        await service.set('sso_enabled', 'false')
        await service.init()
        const now = Date.now()
        await active.store.update('sso_enabled', { value: 'true' })
        assert.equal((await service.get('sso_enabled')).value, 'false')
        assert.equal((await service.readCurrent('sso_enabled')).value, 'true')
        const clock = t.mock.method(Date, 'now', () => now + 30001)
        try {
            assert.equal((await service.list()).find(row => row.name === 'sso_enabled').value, 'true')
        } finally {
            clock.mock.restore()
        }
        await open(driver)
        assert.deepEqual((await service.get('cors_embed')).value, cors)
    }
    await service.set('first_run', 'false')
    await open('mikro-mongo')
    assert.equal(await service.isFirstRun(), true)
    await open('mikro-sqlite')
    assert.equal(await service.isFirstRun(), false)
})
