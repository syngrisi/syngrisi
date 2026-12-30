import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import { mongoose, Setting, Baseline } from './legacy.mjs'
import App from '../packages/syngrisi/src/server/models/App.model.ts'
import Suite from '../packages/syngrisi/src/server/models/Suite.model.ts'
import Run from '../packages/syngrisi/src/server/models/Run.model.ts'
import Test from '../packages/syngrisi/src/server/models/Test.model.ts'
import Snapshot from '../packages/syngrisi/src/server/models/Snapshot.model.ts'
import { openStore } from './store.mjs'

const models = { App, Suite, Run, Test, Snapshot }

function catalog(id, name) {
    const app = id()
    const suite = id()
    const run = id()
    const createdDate = new Date(1000)
    return {
        App: { _id: app, name, createdDate, changeSimGate: 0.75, branchFallbackEnabled: true, mainBranch: 'main',
            triagePolicy: { policy: 'auto', autoAcceptThreshold: 9, autoAcceptVerdicts: ['noise'] },
            meta: { branch: 'main' } },
        Suite: { _id: suite, name, app, createdDate, tags: ['smoke'] },
        Run: { _id: run, name, app, ident: name + '-ci-1', commit: 'a1b2c3', createdDate, parameters: ['shard=1'] },
        Test: { _id: id(), name, app, suite, run, startDate: createdDate, checks: [id()],
            branch: 'main', viewport: '1280x720', markedAs: 'Accepted' },
        Snapshot: { _id: id(), name, createdDate, path: '/images', filename: name + '.png', imghash: 'ab123',
            vOffset: -0.5, hOffset: 2 },
    }
}

function checkFields(row, fields) {
    assert.ok(row)
    for (const [key, value] of Object.entries(fields)) {
        // Mongoose and MikroORM can use ObjectIds from different MongoDB driver instances.
        const summarize = entry => entry?._bsontype === 'ObjectId' ? entry.toHexString() : entry
        if (Array.isArray(value)) {
            assert.deepEqual(row[key].map(summarize), value.map(summarize), key)
        } else {
            assert.deepEqual(summarize(row[key]), summarize(value), key)
        }
    }
}

for (const engine of ['sqlite', 'mongo']) {
    test(engine + ' catalog fields and references survive a round trip', async t => {
        const mongo = engine === 'mongo'
        const root = mkdtempSync(join(tmpdir(), 'orm-catalog-'))
        let db, store
        t.after(async () => {
            try {
                await store?.orm.close(true)
            } finally {
                try {
                    if (db) await mongoose.disconnect()
                } finally {
                    await db?.stop()
                    rmSync(root, { recursive: true, force: true })
                }
            }
        })
        const config = { file: join(root, 'pilot.sqlite') }
        if (mongo) {
            db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
            delete config.file
            config.mongoUri = db.getUri('OrmPilotTest')
            await mongoose.connect(config.mongoUri)
            await Promise.all([Setting.init(), Baseline.init(), ...Object.values(models).map(model => model.init())])
            await Baseline.createIndexes()
        }
        store = await openStore(config)
        if (!mongo) await store.orm.schema.create()

        if (mongo) {
            for (const [entity, row] of Object.entries(catalog(store.id, 'legacy'))) {
                await models[entity].create(row)
                checkFields(await store.em().findOne(entity, { _id: row._id }), row)
            }
        }

        const rows = catalog(store.id, 'pilot')
        for (const [entity, row] of Object.entries(rows)) {
            await store.em().insert(entity, row)
            if (mongo) checkFields(await models[entity].findById(row._id).lean(), row)
        }
        const check = {
            _id: rows.Test.checks[0], name: rows.Test.name, app: rows.App._id, suite: rows.Suite._id,
            test: rows.Test._id, actualSnapshotId: rows.Snapshot._id, baselineId: store.id(), realBaselineId: store.id(),
            branch: rows.Test.branch, viewport: rows.Test.viewport, browserName: 'chromium', os: 'Linux',
            status: ['passed'], createdDate: rows.Snapshot.createdDate,
        }
        await store.em().insert('Check', check)
        await store.orm.close(true)
        store = await openStore(config)
        const em = store.em()
        for (const [entity, row] of Object.entries(rows)) {
            checkFields(await em.findOne(entity, { _id: row._id }), row)
        }
        const run = await em.findOneOrFail('Run', { ident: rows.Run.ident })
        const tests = await em.find('Test', { app: run.app, run: run._id, suite: rows.Suite._id })
        assert.deepEqual(tests.map(row => String(row._id)), [String(rows.Test._id)])
        const savedCheck = await em.findOneOrFail('Check', { _id: tests[0].checks[0], test: tests[0]._id })
        const snapshot = await em.findOneOrFail('Snapshot', { _id: savedCheck.actualSnapshotId })
        assert.equal(snapshot.filename, rows.Snapshot.filename)
        for (const [entity, unique] of [['App', 'name'], ['Suite', 'name'], ['Run', 'ident']]) {
            const row = { ...rows[entity], _id: store.id() }
            await assert.rejects(store.em().insert(entity, row), new RegExp(unique + '|duplicate', 'i'))
        }
    })
}
