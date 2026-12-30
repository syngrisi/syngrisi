import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { UserRole } from '../../models/User.model'

const mongoUri = process.env.SYNGRISI_USER_DETAILS_TEST_MONGO_URI

test('Mongo visual user details match the default public projection', async t => {
    if (!mongoUri) return t.skip('Set SYNGRISI_USER_DETAILS_TEST_MONGO_URI to a temporary loopback MongoDB')
    const uri = new URL(mongoUri)
    assert.equal(uri.protocol, 'mongodb:')
    assert.equal(uri.hostname, '127.0.0.1')
    const dbName = 'SyngrisiUserDetailsTest_' + randomUUID()
    uri.pathname = '/' + dbName
    process.env.SYNGRISI_LOCAL_DIR = ''
    process.env.SYNGRISI_TEST_MODE = 'true'
    process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-mongo'
    process.env.SYNGRISI_DISABLE_LOGS = 'true'
    const store = await import('../../lib/visual')
    const { default: User } = await import('../../models/User.model')
    const { getById } = await import('../../controllers/users.controller')
    const { ObjectId } = User.base.Types
    t.after(async () => {
        try {
            await store.visual?.close()
            if (User.db.readyState === 1) await User.db.dropDatabase()
        } finally {
            await User.db.close()
        }
    })
    await User.db.openUri(uri.href)

    const roles: UserRole[] = ['admin', 'reviewer', 'user']
    const createdDate = new Date('2026-01-01T10:00:00Z')
    const updatedDate = new Date('2026-01-02T10:00:00Z')
    const users = roles.map((role, index) => ({
        _id: new ObjectId(),
        username: 'test-' + role,
        firstName: 'Test',
        lastName: 'User',
        role,
        ...(index === 0 && { createdDate, updatedDate }),
        provider: 'local',
        meta: { imported: true },
    }))
    await User.collection.insertMany(users)

    const json = (value: unknown) => JSON.parse(JSON.stringify(value))
    const readUser = (id: string) => new Promise((resolve, reject) => {
        getById(
            { params: { userId: id } } as unknown as Parameters<typeof getById>[0],
            { send: resolve } as Parameters<typeof getById>[1],
            reject,
        )
    })
    const expected = users.map(({ _id, username, firstName, lastName, role, createdDate, updatedDate }) => json({
        _id,
        id: String(_id),
        username,
        firstName,
        lastName,
        role,
        createdDate,
        updatedDate,
    }))
    const readUsers = () => Promise.all(users.map(({ _id }) => readUser(String(_id))))
    const missingId = String(new ObjectId())
    assert.deepEqual(json(await readUsers()), expected)
    assert.equal(await readUser(missingId), null)

    await store.openVisual(uri.href)
    assert.equal(store.visual?.mongoDatabase()?.databaseName, dbName)
    t.mock.method(User, 'findById', () => assert.fail('Mongoose fallback used for a MikroORM read'))
    assert.deepEqual(json(await readUsers()), expected)
    assert.equal(await readUser(missingId), null)

    await User.updateOne({ _id: users[1]._id }, { $set: { lastName: 'Updated' } })
    assert.deepEqual(json(await readUser(String(users[1]._id))), { ...expected[1], lastName: 'Updated' })
})
