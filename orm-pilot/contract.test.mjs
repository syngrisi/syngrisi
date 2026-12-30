import assert from 'node:assert/strict'
import test from 'node:test'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import defaults from '../packages/syngrisi/src/seeds/initialAppSettings.json' with { type: 'json' }
import { mongoose, Setting, Baseline, Check } from './legacy.mjs'
import { AppSettings } from '../packages/syngrisi/src/server/lib/AppSettings/AppSettings.ts'
import { openStore } from './store.mjs'

for (const engine of ['sqlite', 'mongo']) {
    test(engine, async t => {
        const mongo = engine === 'mongo'
        const root = mkdtempSync(join(tmpdir(), 'orm-pilot-'))
        let db, store
        t.after(async () => {
            await store?.orm.close(true)
            if (db) {
                await mongoose.disconnect()
                await db.stop()
            }
            rmSync(root, { recursive: true, force: true })
        })
        const config = {}
        if (mongo) {
            db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
            config.mongoUri = db.getUri('OrmPilotTest')
            await mongoose.connect(config.mongoUri)
            await Promise.all([Setting.init(), Baseline.init(), Check.init()])
            await assert.rejects(openStore(config), /Missing required unique index on vrsbaselines/)
            // The application migration builds the unique index after deduplication.
            await Baseline.createIndexes()
            await Setting.create({ ...defaults[0], value: 'legacy' })
        } else {
            config.file = join(root, 'pilot.sqlite')
        }
        store = await openStore(config)
        if (!mongo) await store.orm.schema.create()
        const { id, em } = store
        const name = defaults[0].name
        await t.test('seed once, preserve types and reject missing keys', async () => {
            await store.loadDefaults(defaults)
            assert.equal(await em().count('Setting', {}), defaults.length)
            assert.equal((await store.get(name)).value, mongo ? 'legacy' : defaults[0].value)
            for (const value of ['true', false, 0, { locales: ['fr', 'ka'] }]) {
                await store.update(name, { value })
                assert.deepEqual((await store.get(name)).value, value)
                if (mongo) assert.deepEqual((await Setting.findOne({ name }).lean()).value, value)
            }
            await Promise.all([store.update(name, { value: 'keep' }), store.update(name, { enabled: false })])
            await store.update(name, { enabled: false })
            await store.loadDefaults(defaults)
            const row = await store.get(name)
            assert.equal(row.value, 'keep')
            assert.equal(row.enabled, false)
            assert.equal(await em().count('Setting', {}), defaults.length)
            const service = await new AppSettings(store).init()
            await service.loadInitialFromFile()
            assert.equal(await service.count(), defaults.length)
            assert.equal(await service.isFirstRun(), false)
            await service.set(name, 'true')
            assert.equal(await service.isFirstRun(), true)
            await service.enable(name)
            assert.equal((await service.get(name)).enabled, true)
            await service.disable(name)
            assert.equal((await service.get(name)).enabled, false)
            await service.set(name, 'keep')
            await assert.rejects(service.set('no-such-setting', 1), /not found/)
            if (mongo) {
                const original = await new AppSettings().init()
                assert.equal((await original.get(name)).value, 'keep')
                await original.set(name, 'legacy-update')
                await service.init()
                assert.equal((await service.get(name)).value, 'legacy-update')
                await service.set(name, 'keep')
            }
        })
        const ident = { name: 'Cart', app: id(), branch: 'main', browserName: 'chromium', os: 'Linux', viewport: '390x844' }
        const first = { ...ident, _id: id(), snapshootId: id(), markedAs: 'accepted', createdDate: new Date(1000) }
        const next = { ...first, _id: id(), snapshootId: id(), createdDate: new Date(2000) }
        await t.test('read existing baseline, enforce snapshot uniqueness, isolate branches', async () => {
            if (mongo) await Baseline.create({ ...first, meta: { preserved: true } })
            else await em().insert('Baseline', first)
            assert.equal(String((await store.latest(ident)).snapshootId), String(first.snapshootId))
            const writers = ['120', '121'].map(browserVersion => fork(
                new URL('./writer.mjs', import.meta.url), [JSON.stringify([config, { ...next, browserVersion }])],
                { execArgv: [], timeout: 15000 }))
            const done = writers.map(child => once(child, 'exit'))
            try {
                await Promise.all(writers.map(async (child, i) => {
                    await Promise.race([
                        once(child, 'message').then(([message]) => assert.equal(message, 'ready')),
                        done[i].then(() => { throw Error('Writer exited before start') }),
                    ])
                }))
                const results = writers.map((child, i) => Promise.race([
                    once(child, 'message').then(([message]) => message),
                    done[i].then(() => { throw Error('Writer exited without result') }),
                ]))
                writers.forEach(child => child.send('start'))
                assert.deepEqual((await Promise.all(results)).sort(), ['duplicate', 'inserted'])
                for (const [code] of await Promise.all(done)) assert.equal(code, 0)
            } finally {
                writers.forEach(child => { if (child.exitCode === null) child.kill() })
            }
            const latest = await store.latest(ident)
            next._id = latest._id
            assert.equal(String(latest.snapshootId), String(next.snapshootId))
            assert.equal(await store.latest({ ...ident, branch: 'feature' }), null)
            if (mongo) {
                assert.equal(await Baseline.countDocuments(ident), 2)
                await em().nativeUpdate('Baseline', { _id: first._id }, { markedAs: 'bug' })
                const legacy = await Baseline.findById(first._id).lean()
                assert.equal(legacy.markedAs, 'bug')
                assert.deepEqual(legacy.meta, { preserved: true })
            }
        })
        await t.test('reopen and distinguish baseline document from snapshot IDs', async () => {
            const check = { ...ident, _id: id(), test: id(), suite: id(), baselineId: next.snapshootId,
                realBaselineId: next._id, actualSnapshotId: id(), createdDate: new Date(3000), status: ['failed'] }
            await em().insert('Check', check)
            await store.orm.close(true)
            store = await openStore(config)
            assert.equal((await store.get(name)).value, 'keep')
            const row = await store.em().findOneOrFail('Check', { _id: check._id })
            assert.deepEqual(row.status, ['failed'])
            const baseline = await store.latest(ident)
            assert.equal(String(row.baselineId), String(baseline.snapshootId))
            assert.equal(String(row.realBaselineId), String(baseline._id))
            assert.equal(row.createdDate.getTime(), 3000)
            if (mongo) {
                const legacy = await Check.findById(check._id).lean()
                assert(legacy.baselineId.equals(next.snapshootId))
                assert(legacy.realBaselineId.equals(next._id))
                await Check.updateOne({ _id: check._id }, { status: ['approved'] })
                assert.deepEqual((await store.em().findOneOrFail('Check', { _id: check._id })).status, ['approved'])
            }
        })
    })
}
