import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { UserRole } from '../../models/User.model'

const mongoUri = process.env.SYNGRISI_USER_DETAILS_TEST_MONGO_URI

test('Mongo visual user directory matches the default list, details, and role update contract', async t => {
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
    const { queryUsers, updateUserById } = await import('../user.service')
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

    const listCases: Parameters<typeof queryUsers>[] = [
        [{}, {}],
        [{ role: { $in: ['admin', 'reviewer'] } }, { sortBy: 'firstName:asc,role:desc', limit: 1, page: 2 }],
        [{ _id: String(users[1]._id) }, { limit: 10 }],
        [{ username: { $regex: '^test-', $options: 'i' } }, { sortBy: 'firstName:desc', limit: 1, page: 4 }],
    ]
    const withoutTimestamp = ({ timestamp, ...page }: Awaited<ReturnType<typeof queryUsers>>) => {
        assert.equal(typeof timestamp, 'number')
        return json(page)
    }
    const referencePages = await Promise.all(listCases.map(async args => withoutTimestamp(await queryUsers(...args))))
    assert.equal(referencePages[0].totalResults, 3)
    assert.equal(referencePages[1].totalPages, 2)
    assert.equal(referencePages[2].results[0].username, users[1].username)

    const roleId = String(users[2]._id)
    const baselineUpdate = json(await updateUserById(roleId, { role: 'reviewer' }))
    assert.deepEqual(baselineUpdate, { ...expected[2], role: 'reviewer', updatedDate: baselineUpdate.updatedDate })
    await User.updateOne({ _id: users[2]._id }, { $set: { role: 'user' }, $unset: { updatedDate: 1 } })

    await store.openVisual(uri.href)
    assert.equal(store.visual?.mongoDatabase()?.databaseName, dbName)
    const findById = t.mock.method(User, 'findById', () => assert.fail('Mongoose fallback used for a MikroORM read'))
    assert.deepEqual(json(await readUsers()), expected)
    assert.equal(await readUser(missingId), null)

    t.mock.method(User, 'paginate', () => assert.fail('Mongoose fallback used for a MikroORM list'))
    const save = t.mock.method(User.prototype, 'save', () => assert.fail('Mongoose fallback used for a MikroORM role update'))
    const actualPages = await Promise.all(listCases.map(async args => withoutTimestamp(await queryUsers(...args))))
    assert.deepEqual(actualPages, referencePages)

    const changed = json(await updateUserById(roleId, { role: 'reviewer' }))
    assert.deepEqual(changed, { ...baselineUpdate, updatedDate: changed.updatedDate })
    const raw = await User.collection.findOne({ _id: users[2]._id })
    assert.deepEqual(json(raw), { ...json(users[2]), role: 'reviewer', updatedDate: changed.updatedDate })
    assert.deepEqual(json(await readUser(roleId)), changed)
    await assert.rejects(updateUserById(roleId, { role: 'unknown' as UserRole }), { name: 'ValidationError', message: /role/ })
    await assert.rejects(updateUserById(roleId, { role: null as unknown as UserRole }), { name: 'ValidationError', message: /role/ })
    await assert.rejects(updateUserById(missingId, { role: 'user' }), { statusCode: 404 })
    assert.deepEqual(json(await readUser(roleId)), changed)

    findById.mock.restore()
    save.mock.restore()
    const mixedId = String(users[1]._id)
    const mixed = json(await updateUserById(mixedId, { firstName: 'Updated', role: 'user' }))
    assert.deepEqual(mixed, { ...expected[1], firstName: 'Updated', role: 'user', updatedDate: mixed.updatedDate })
    assert.deepEqual(json(await readUser(mixedId)), mixed)
})
