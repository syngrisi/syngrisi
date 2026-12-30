import { EntitySchema, MikroORM } from '@mikro-orm/core'
import { randomBytes } from 'node:crypto'

const key = ['name', 'app', 'branch', 'browserName', 'viewport', 'os', 'snapshootId']

function entities(mongo) {
    const ref = mongo ? 'ObjectId' : 'string'
    const ident = { name: 'string', app: ref, branch: 'string', browserName: 'string', viewport: 'string', os: 'string' }
    const schema = (name, collection, fields, uniques = []) => new EntitySchema({
        name, collection, uniques,
        properties: { _id: { type: ref, primary: true }, ...Object.fromEntries(
            Object.entries(fields).map(([field, spec]) => [field, typeof spec === 'string' ? { type: spec } : spec])
        ) },
    })
    return [
        schema('Setting', 'vrsappsettings', {
            name: { type: 'string', unique: true }, label: 'string', type: 'string', value: 'json',
            enabled: { type: 'boolean', nullable: true },
            description: { type: 'string', nullable: true }, env_variable: { type: 'string', nullable: true },
        }),
        schema('Baseline', 'vrsbaselines', {
            ...ident, snapshootId: ref, createdDate: 'Date', markedAs: 'string',
            browserVersion: { type: 'string', nullable: true },
        }, [{ name: 'baseline_ident_snapshot_idx', properties: key }]),
        schema('Check', 'vrschecks', {
            ...ident, test: ref, suite: ref, baselineId: ref, realBaselineId: ref, actualSnapshotId: ref,
            status: 'json', createdDate: 'Date',
        }),
    ]
}

// Only callers with an explicit disposable test database can select MongoDB.
export async function openStore({ file, mongoUri }) {
    if (Boolean(file) === Boolean(mongoUri)) throw Error('Choose one test store')
    let options, id
    if (mongoUri) {
        if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/OrmPilotTest$/.test(mongoUri)) throw Error('Expected isolated MongoDB')
        const { MongoDriver, ObjectId } = await import('@mikro-orm/mongodb')
        options = { driver: MongoDriver, clientUrl: mongoUri, dbName: 'OrmPilotTest', ensureIndexes: false }
        id = value => new ObjectId(value)
    } else {
        const { SqliteDriver, NodeSqliteDialect } = await import('@mikro-orm/sql')
        options = { driver: SqliteDriver, dbName: file, driverOptions: new NodeSqliteDialect(file) }
        id = value => value ?? randomBytes(12).toString('hex')
    }
    const orm = await MikroORM.init({ ...options, entities: entities(Boolean(mongoUri)) })
    if (mongoUri) {
        try {
            const db = orm.em.getConnection().getDb()
            for (const [collection, fields] of [['vrsbaselines', key], ['vrsappsettings', ['name']]]) {
                const indexes = await db.collection(collection).indexes()
                const valid = indexes.some(index => index.unique && !index.sparse && !index.partialFilterExpression &&
                    Object.keys(index.key).join() === fields.join() && fields.every(field => index.key[field] === 1))
                if (!valid) throw Error('Missing required unique index on ' + collection)
            }
        } catch (error) {
            await orm.close(true)
            throw error
        }
    }
    if (file) await orm.em.getConnection().execute('PRAGMA busy_timeout = 3000')
    const em = () => orm.em.fork()
    return {
        orm, id, em,
        all: () => em().find('Setting', {}),
        count: () => em().count('Setting', {}),
        async loadDefaults(rows) {
            for (const row of rows) {
                await em().upsert('Setting', { ...row, _id: id() }, {
                    onConflictFields: ['name'], onConflictAction: 'ignore',
                })
            }
        },
        async update(name, patch) {
            if (mongoUri) {
                // Keep the same atomic post-update read as Mongoose.
                return em().getCollection('Setting').findOneAndUpdate({ name }, { $set: patch }, { returnDocument: 'after' })
            }
            const manager = em()
            const row = await manager.createQueryBuilder('Setting').update(patch).where({ name })
                .returning('*').execute('get', false)
            return row ? manager.map('Setting', row) : null
        },
        get: name => em().findOne('Setting', { name }),
        latest: ident => em().findOne('Baseline', { ...ident, markedAs: 'accepted' }, { orderBy: { createdDate: 'desc' } }),
    }
}
