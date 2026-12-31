import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [mode, target] = process.argv.slice(2)
const seed = { name: 'sample', type: 'String', label: 'Sample', value: '0' }
const key = { name: seed.name }

async function run() {
    const start = performance.now()
    let cycle, close
    if (mode === 'drizzle') {
        const { drizzle } = await import('drizzle-orm/node-sqlite')
        const { sqliteTable, text } = await import('drizzle-orm/sqlite-core')
        const { eq } = await import('drizzle-orm')
        const db = drizzle(target)
        const rows = sqliteTable('settings', { name: text().primaryKey(), value: text({ mode: 'json' }) })
        db.$client.exec('CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)')
        db.insert(rows).values({ ...key, value: seed.value }).run()
        const match = eq(rows.name, seed.name)
        cycle = value => {
            db.update(rows).set({ value }).where(match).run()
            return db.select().from(rows).where(match).get()
        }
        close = () => db.$client.close()
    } else if (mode === 'mongoose') {
        assert.match(target, /^mongodb:\/\/127\.0\.0\.1:\d+\/OrmPilotTest$/)
        const { default: mongoose } = await import('mongoose')
        await mongoose.connect(target)
        const settings = mongoose.model('VRSAppSettings', new mongoose.Schema({ name: String, value: String }))
        cycle = value => settings.findOneAndUpdate(key, { value }, { returnDocument: 'after' }).lean().exec()
        close = () => mongoose.disconnect()
    } else {
        const { openStore } = await import('./store.mjs')
        const sqlite = mode === 'sqlite'
        const store = await openStore(sqlite ? { file: target } : { mongoUri: target })
        if (sqlite) {
            await store.orm.schema.create()
            await store.loadDefaults([seed])
        }
        cycle = value => store.update(key.name, { value })
        close = () => store.orm.close(true)
    }
    const initMs = Math.round(performance.now() - start)
    try {
        const times = []
        for (let i = 0; i < 110; i++) {
            const before = performance.now()
            const row = await cycle(String(i))
            assert.equal(row.value, String(i))
            if (i >= 10) times.push(performance.now() - before)
        }
        times.sort((a, b) => a - b)
        console.log(JSON.stringify({ mode, initMs, p50: +times[49].toFixed(3), p95: +times[94].toFixed(3),
            rssMiB: Math.round(process.memoryUsage().rss / 2 ** 20) }))
    } finally {
        await close()
    }
}

if (mode) {
    await run()
} else {
    const { MongoMemoryServer } = await import('mongodb-memory-server-core')
    const { MongoClient } = await import('mongodb')
    const db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    const uri = db.getUri('OrmPilotTest')
    const client = new MongoClient(uri)
    const dir = mkdtempSync(join(tmpdir(), 'orm-measure-'))
    try {
        const settings = client.db().collection('vrsappsettings')
        await settings.createIndex({ name: 1 }, { unique: true })
        await settings.insertOne(seed)
        await client.db().collection('vrsbaselines').createIndex(
            { name: 1, app: 1, branch: 1, browserName: 1, viewport: 1, os: 1, snapshootId: 1 }, { unique: true })
        for (const variant of ['drizzle', 'sqlite', 'mongoose', 'mongo']) {
            const location = ['mongo', 'mongoose'].includes(variant) ? uri : join(dir, variant + '.sqlite')
            execFileSync(process.execPath, [process.argv[1], variant, location], { stdio: 'inherit' })
        }
    } finally {
        await client.close()
        await db.stop()
        rmSync(dir, { recursive: true, force: true })
    }
}
