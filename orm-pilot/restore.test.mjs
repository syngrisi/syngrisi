import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BSON, MongoClient } from 'mongodb'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import { mongoose, Setting, Baseline, Check } from './legacy.mjs'
import Snapshot from '../packages/syngrisi/src/server/models/Snapshot.model.ts'
import { openStore } from './store.mjs'

const collections = [
    ['vrsappsettings', Setting], ['vrsbaselines', Baseline],
    ['vrschecks', Check], ['vrssnapshots', Snapshot],
]
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

async function createBackup(dir, pngPath) {
    const db = mongoose.connection.db
    for (const [name] of collections) {
        const docs = await db.collection(name).find({}).toArray()
        writeFileSync(join(dir, `${name}.bson`), BSON.serialize({ docs }))
    }
    copyFileSync(pngPath, join(dir, 'baseline.png'))
    const manifest = Object.fromEntries([...collections.map(([name]) => {
        const file = `${name}.bson`
        return [file, hash(readFileSync(join(dir, file)))]
    }), ['baseline.png', hash(readFileSync(join(dir, 'baseline.png')))]])
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
}

async function restoreBackup(dir, targetDb, images) {
    // Validate every artifact and decode every BSON file before the first target write.
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    const decoded = collections.map(([name]) => {
        const filename = `${name}.bson`
        const bytes = readFileSync(join(dir, filename))
        if (hash(bytes) !== manifest[filename]) throw Error(`Backup checksum mismatch: ${filename}`)
        return [name, BSON.deserialize(bytes).docs]
    })
    const png = readFileSync(join(dir, 'baseline.png'))
    if (hash(png) !== manifest['baseline.png']) throw Error('Backup checksum mismatch: baseline.png')
    for (const [name, docs] of decoded) {
        if (docs.length) await targetDb.collection(name).insertMany(docs)
    }
    writeFileSync(join(images, 'baseline.png'), png, { flag: 'wx' })
}

test('MikroORM change can be reversed from isolated BSON and PNG backup', async t => {
    const root = mkdtempSync(join(tmpdir(), 'orm-pilot-restore-'))
    const source = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    const target = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    const client = new MongoClient(target.getUri('OrmPilotTest'))
    let store
    t.after(async () => {
        await store?.orm.close(true)
        await mongoose.disconnect()
        await client.close()
        await source.stop()
        await target.stop()
        rmSync(root, { recursive: true, force: true })
    })
    const sourceUri = source.getUri('OrmPilotTest')
    await mongoose.connect(sourceUri)
    await Promise.all([Setting.init(), Baseline.init(), Check.init(), Snapshot.init()])
    await Baseline.createIndexes()

    const oid = () => new mongoose.Types.ObjectId()
    const originalPng = join(root, 'fixture.png')
    const fixturePng = new URL('../seed-data/files/baseline.png', import.meta.url)
    copyFileSync(fixturePng, originalPng)
    const pngHash = hash(readFileSync(originalPng))
    const snapshotId = oid(), baselineId = oid(), appId = oid(), checkId = oid()
    const setting = await Setting.create({ name: 'restore-probe', label: 'Restore probe', type: 'string', value: 'original' })
    await Snapshot.create({ _id: snapshotId, name: 'baseline', filename: 'baseline.png', path: originalPng, imghash: pngHash })
    const baseline = await Baseline.create({ _id: baselineId, name: 'Cart', app: appId, branch: 'main', browserName: 'chromium', viewport: '390x844', os: 'Linux', snapshootId: snapshotId, markedAs: 'accepted', createdDate: new Date(1000), meta: { keep: 'baseline-meta' } })
    await Check.create({ _id: checkId, name: 'Cart', app: appId, test: oid(), suite: oid(), branch: 'main', realBaselineId: baselineId, baselineId: snapshotId, actualSnapshotId: snapshotId, status: ['failed'], createdDate: new Date(2000) })

    const backup = join(root, 'backup')
    mkdirSync(backup)
    await createBackup(backup, originalPng)
    store = await openStore({ mongoUri: sourceUri })
    await store.em().nativeUpdate('Setting', { _id: setting._id }, { value: 'changed' })
    await store.em().nativeUpdate('Baseline', { _id: baselineId }, { markedAs: 'bug', meta: { keep: 'mutated' } })
    await store.em().nativeUpdate('Check', { _id: checkId }, { status: ['approved'] })

    assert.equal((await Setting.findById(setting._id)).value, 'changed')
    assert.equal((await Baseline.findById(baselineId)).markedAs, 'bug')
    assert.deepEqual((await Check.findById(checkId).lean()).status, ['approved'])
    const images = join(root, 'restored')
    mkdirSync(images)
    await client.connect()
    const db = client.db('OrmPilotTest')
    const bad = join(root, 'bad-backup')
    cpSync(backup, bad, { recursive: true })
    rmSync(join(bad, 'baseline.png'))
    await assert.rejects(restoreBackup(bad, db, images))
    assert.equal(await db.collection('vrsbaselines').countDocuments(), 0)
    cpSync(backup, bad, { recursive: true })
    writeFileSync(join(bad, 'vrschecks.bson'), 'broken bson')
    await assert.rejects(restoreBackup(bad, db, images))
    assert.equal(await db.collection('vrsbaselines').countDocuments(), 0)

    assert.equal(existsSync(join(images, 'baseline.png')), false)
    await restoreBackup(backup, db, images)
    await store.orm.close(true)
    store = undefined
    await mongoose.disconnect()
    await mongoose.connect(target.getUri('OrmPilotTest'))
    const oldSetting = await Setting.findById(setting._id).lean()
    const oldBaseline = await Baseline.findById(baseline._id).lean()
    const oldCheck = await Check.findById(checkId).lean()
    const oldSnapshot = await Snapshot.findById(snapshotId).lean()
    assert.equal(String(oldSetting._id), String(setting._id))
    assert.equal(oldSetting.value, 'original')
    assert.equal(String(oldBaseline._id), String(baselineId))
    assert.equal(oldBaseline.markedAs, 'accepted')
    assert.deepEqual(oldBaseline.meta, { keep: 'baseline-meta' })
    assert(oldBaseline.snapshootId.equals(snapshotId))
    assert(oldCheck.realBaselineId.equals(baselineId))
    assert(oldCheck.baselineId.equals(snapshotId))
    assert.deepEqual(oldCheck.status, ['failed'])
    assert.equal(String(oldSnapshot._id), String(snapshotId))
    assert.equal(hash(readFileSync(join(images, oldSnapshot.filename))), oldSnapshot.imghash)
    assert.equal(existsSync(originalPng), true)
})
