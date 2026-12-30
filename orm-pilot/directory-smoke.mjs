import assert from 'node:assert/strict'
import { MongoClient } from 'mongodb'

// Only the disposable database created by cycle-smoke may receive this fixture.
export async function directorySmoke(api, uri, reopened) {
    const target = new URL(uri)
    assert.equal(target.hostname, '127.0.0.1')
    assert.match(target.pathname, /^\/VisualCycleTest_/)
    const client = new MongoClient(uri)
    try {
        const users = client.db().collection('vrsusers')
        const username = 'directory-fixture'
        const profile = { firstName: 'Visual', lastName: 'Reviewer', role: 'reviewer' }
        if (!reopened) {
            await users.insertOne({ username, firstName: 'Test', lastName: 'User', role: 'user' })
        }
        const row = await users.findOne({ username })
        assert.ok(row)
        const id = row._id.toHexString()
        const path = 'users/' + id
        const before = await api(path, 200)
        assert.equal(before.id, id)
        assert.equal(before.username, username)
        if (!reopened) {
            assert.equal(before.role, 'user')
            const updated = await api(path, 200, {
                method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, username, ...profile }),
            })
            assert.deepEqual(updated, { ...before, ...profile, updatedDate: updated.updatedDate })
            assert.ok(Number.isFinite(Date.parse(updated.updatedDate)))
        }
        const detail = await api(path, 200)
        const query = new URLSearchParams({ filter: JSON.stringify({ username, role: 'reviewer' }), limit: '1' })
        const page = await api('users?' + query, 200)
        assert.equal(page.totalResults, 1)
        assert.equal(page.results[0].id, id)
        for (const record of [detail, page.results[0], await users.findOne({ _id: row._id })]) {
            for (const [field, value] of Object.entries(profile)) assert.equal(record[field], value)
        }
    } finally {
        await client.close()
    }
}
