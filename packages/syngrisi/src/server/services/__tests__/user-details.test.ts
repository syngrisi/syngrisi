import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { ObjectId } from '@mikro-orm/mongodb'
import type { UserRole } from '../../models/User.model'

const mongoUri = process.env.SYNGRISI_USER_DETAILS_TEST_MONGO_URI

test('Mongo visual user directory matches the default list, details, and profile update contract', async t => {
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
    const { queryUsers, updateUserById, deleteUserById } = await import('../user.service')
    const { getById } = await import('../../controllers/users.controller')

    await store.openVisual(uri.href)
    const db = store.visual?.mongoDatabase()
    assert.ok(db)
    assert.equal(db.databaseName, dbName)
    const usersCol = db.collection(User.collection.name)

    t.after(async () => {
        try {
            await store.visual?.mongoDatabase()?.dropDatabase()
        } finally {
            await store.visual?.close()
        }
    })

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
        ...(index === 0 && { provider: 'saml', providerId: 'subject', authSource: 'jwt', expiration: updatedDate }),
        meta: index === 0 ? {} : { imported: true, empty: {}, nested: [{ empty: {} }], values: [null, 0] },
        password: 'test-password-hash',
        salt: 'test-salt',
        token: 'test-token',
        apiKey: 'test-api-key',
    }))
    await usersCol.insertMany(users)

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

    const hydrate = t.mock.method(User, 'hydrate', () => assert.fail('Hydration must not run on profile details/list'))
    assert.deepEqual(json(await readUsers()), expected)
    assert.equal(await readUser(missingId), null)
    await assert.rejects(readUser('invalid'), { name: 'CastError', message: /_id/ })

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
    const actualPages = await Promise.all(listCases.map(async args => withoutTimestamp(await queryUsers(...args))))
    assert.equal(actualPages[0].totalResults, 3)
    assert.equal(actualPages[1].totalPages, 2)
    assert.equal(actualPages[2].results[0].username, users[1].username)
    assert.equal(actualPages[3].results.length, 0)

    const roleId = String(users[2]._id)
    const changed = json(await updateUserById(roleId, { role: 'reviewer' }))
    assert.deepEqual(changed, { ...expected[2], role: 'reviewer', updatedDate: changed.updatedDate })
    const raw = await usersCol.findOne({ _id: users[2]._id })
    assert.deepEqual(json(raw), { ...json(users[2]), role: 'reviewer', updatedDate: changed.updatedDate })
    assert.deepEqual(json(await readUser(roleId)), changed)
    await assert.rejects(updateUserById(roleId, { role: 'unknown' as UserRole }), { name: 'ValidationError', message: /role/ })
    await assert.rejects(updateUserById(roleId, { role: null as unknown as UserRole }), { name: 'ValidationError', message: /role/ })
    await assert.rejects(updateUserById(missingId, { role: 'user' }), { statusCode: 404 })
    await assert.rejects(updateUserById('invalid', { firstName: 'Updated' }), { name: 'CastError', message: /_id/ })
    await assert.rejects(updateUserById(roleId, { firstName: 'Unwritten', lastName: '' }), {
        name: 'ValidationError', message: /lastName/,
    })
    assert.deepEqual(json(await readUser(roleId)), changed)

    const mixedId = String(users[1]._id)
    const scalar = json(await updateUserById(mixedId, { firstName: 123 as unknown as string }))
    assert.equal(scalar.firstName, '123')
    const mixed = json(await updateUserById(mixedId, {
        id: mixedId, username: users[1].username, firstName: 'Updated', lastName: users[1].lastName, role: 'user',
    }))
    assert.deepEqual(mixed, { ...expected[1], firstName: 'Updated', role: 'user', updatedDate: mixed.updatedDate })
    assert.deepEqual(json(await readUser(mixedId)), mixed)

    await Promise.all([
        updateUserById(mixedId, { firstName: 'Concurrent first' }),
        updateUserById(mixedId, { lastName: 'Concurrent last' }),
    ])
    const concurrent = json(await readUser(mixedId))
    assert.deepEqual(concurrent, {
        ...mixed, firstName: 'Concurrent first', lastName: 'Concurrent last', updatedDate: concurrent.updatedDate,
    })

    hydrate.mock.restore()
    const { deserializePrincipal } = await import('../principal.service')
    const principal = (username: string) => new Promise<Express.User | null | undefined>((resolve, reject) => {
        deserializePrincipal(username, (error, user) => error ? reject(error) : resolve(user))
    })
    assert.equal(await principal('missing-principal'), null)
    const resolved = await principal(users[2].username)
    assert.ok(resolved)
    assert.equal(json(resolved).role, 'reviewer')
    assert.equal(json(resolved).id, roleId)
    await updateUserById(roleId, { role: 'user' })
    assert.equal(json(await principal(users[2].username)).role, 'user')
    assert.equal(json(await deleteUserById(roleId)).id, roleId)
    assert.equal(await deleteUserById(roleId), null)
    assert.equal(await principal(users[2].username), null)

    const { verifyUserPassword } = await import('../../lib/userPassword')
    const credentialUpdate = json(await updateUserById(mixedId, { firstName: 'With credential', password: 'new-secret' }))
    assert.deepEqual(credentialUpdate, {
        ...concurrent, firstName: 'With credential', updatedDate: credentialUpdate.updatedDate,
    })
    const stored = await usersCol.findOne({ _id: users[1]._id }) as { apiKey?: string; password?: string; salt?: string } | null
    assert.equal(stored?.apiKey, users[1].apiKey)
    assert.notEqual(stored?.password, users[1].password)
    assert.equal(await verifyUserPassword('new-secret', stored?.password, stored?.salt), true)
})
