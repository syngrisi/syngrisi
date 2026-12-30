import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { MongoClient } from 'mongodb'
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server-core'
import { openStore } from './store.mjs'

async function openTestStore(t, engine) {
    if (engine === 'sqlite') {
        const root = await mkdtemp(join(tmpdir(), 'orm-pilot-transaction-'))
        let store
        t.after(async () => {
            await store?.orm.close(true)
            await rm(root, { recursive: true, force: true })
        })
        store = await openStore({ file: join(root, 'pilot.sqlite') })
        await store.orm.schema.create()
        return store
    }

    const server = engine === 'replica set'
        ? await MongoMemoryReplSet.create({ replSet: { count: 1, ip: '127.0.0.1' } })
        : await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    let store
    t.after(async () => {
        try {
            await store?.orm.close(true)
        } finally {
            await server.stop()
        }
    })

    const mongoUri = server.getUri('OrmPilotTest')
    const client = new MongoClient(mongoUri)
    try {
        const db = client.db('OrmPilotTest')
        await db.collection('vrsbaselines').createIndex(
            { name: 1, app: 1, branch: 1, browserName: 1, viewport: 1, os: 1, snapshootId: 1 },
            { unique: true },
        )
        await db.collection('vrsappsettings').createIndex({ name: 1 }, { unique: true })
    } finally {
        await client.close()
    }
    store = await openStore({ mongoUri })
    return store
}

async function prepareApproval(store) {
    const { id, em } = store
    const ident = {
        name: 'Cart', app: id(), branch: 'main', browserName: 'chromium', os: 'Linux', viewport: '390x844',
    }
    const previousBaseline = { ...ident, _id: id(), snapshootId: id(), markedAs: 'accepted', createdDate: new Date(1000) }
    const baseline = { ...previousBaseline, _id: id(), snapshootId: id(), createdDate: new Date(2000) }
    const check = {
        ...ident, _id: id(), test: id(), suite: id(), status: ['failed'],
        baselineId: previousBaseline.snapshootId, realBaselineId: previousBaseline._id,
        actualSnapshotId: baseline.snapshootId, createdDate: new Date(2000),
    }
    await em().insert('Baseline', previousBaseline)
    await em().insert('Check', check)
    return { baseline, check, ident, previousBaseline }
}

async function approve(manager, { baseline, check }, afterBaseline = () => {}) {
    // Keep the same baseline ID on retries and leave any existing document intact.
    await manager.upsert('Baseline', { ...baseline }, { onConflictAction: 'ignore' })
    await afterBaseline(manager)
    await manager.nativeUpdate('Check', { _id: check._id }, {
        baselineId: baseline.snapshootId, realBaselineId: baseline._id, status: ['approved'],
    })
}

async function assertApprovalState(store, fixture, expectedBaseline, approved) {
    const { baseline, check, ident, previousBaseline } = fixture
    assert.equal(await store.em().count('Baseline', ident), expectedBaseline === baseline ? 2 : 1)
    assert.equal(String((await store.latest(ident))._id), String(expectedBaseline._id))

    const storedCheck = await store.em().findOneOrFail('Check', { _id: check._id })
    const referencedBaseline = approved ? baseline : previousBaseline
    assert.equal(String(storedCheck.baselineId), String(referencedBaseline.snapshootId))
    assert.equal(String(storedCheck.realBaselineId), String(referencedBaseline._id))
    assert.deepEqual(storedCheck.status, approved ? ['approved'] : ['failed'])
}

for (const engine of ['sqlite', 'replica set']) {
    test(`${engine} rolls back baseline and check writes and commits a retry`, async t => {
        const store = await openTestStore(t, engine)
        const fixture = await prepareApproval(store)
        const failure = new Error('Injected failure after check update')

        await assert.rejects(store.em().transactional(async manager => {
            await approve(manager, fixture)
            assert.equal(await manager.count('Baseline', { _id: fixture.baseline._id }), 1)
            const check = await manager.findOneOrFail('Check', { _id: fixture.check._id })
            assert.deepEqual(check.status, ['approved'])
            throw failure
        }), error => error === failure)
        await assertApprovalState(store, fixture, fixture.previousBaseline, false)

        await store.em().transactional(manager => approve(manager, fixture))
        await assertApprovalState(store, fixture, fixture.baseline, true)
    })
}

test('standalone MongoDB replays a partially written approval using the same baseline ID', async t => {
    const store = await openTestStore(t, 'standalone')
    const fixture = await prepareApproval(store)
    const failure = new Error('Injected failure before check update')

    await assert.rejects(
        store.em().transactional(manager => approve(manager, fixture)),
        /does not support retryable writes|Transaction numbers are only allowed on a replica set member or mongos/,
    )
    await assertApprovalState(store, fixture, fixture.previousBaseline, false)

    await assert.rejects(approve(store.em(), fixture, () => { throw failure }), error => error === failure)
    await assertApprovalState(store, fixture, fixture.baseline, false)

    await approve(store.em(), fixture)
    await assertApprovalState(store, fixture, fixture.baseline, true)
    await approve(store.em(), fixture)
    await assertApprovalState(store, fixture, fixture.baseline, true)
})
