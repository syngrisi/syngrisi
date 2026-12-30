import assert from 'node:assert/strict'
import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function cleanupSmoke(api, { session, initial, same, different, imagesPath, sqliteFile, driver }) {
    const only = (resource, id) => resource + '?' + new URLSearchParams({ filter: JSON.stringify({ _id: id }) })
    const update = (id, values) => api('checks/' + id, 200, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    })
    const recompare = (status = 200) => api('checks/' + different._id + '/recompare', status, { method: 'POST' })
    const remove = (resource, id, status = 200) => api(resource + '/' + id, status, { method: 'DELETE' })
    const checkById = async (id) => (await api(only('checks', id), 200)).results[0]
    const snapshotCount = async (id) => (await api(only('snapshots', id), 200)).totalResults
    const test = async () => (await api(only('tests', session._id), 200)).results[0]
    const baselines = async () => {
        const page = await api('baselines?includeUsage=true', 200)
        return Object.fromEntries(page.results.map(item => [item.snapshootId, item]))
    }
    const assertImage = async (filename, present) => {
        if (!imagesPath) return
        const file = join(imagesPath, filename)
        if (present) await access(file)
        else await assert.rejects(access(file), { code: 'ENOENT' })
    }

    // The default driver schedules old-diff cleanup asynchronously.
    async function assertDiffRemoved(id) {
        for (let attempt = 0; attempt < 50; attempt++) {
            if (await snapshotCount(id) === 0) break
            await delay(20)
        }
        assert.equal(await snapshotCount(id), 0)
        await assertImage(id + '.png', false)
    }

    const before = await baselines()
    assert.equal(before[initial.actualSnapshotId].usageCount, 2)
    assert.equal(before[different.actualSnapshotId].usageCount, 2)
    assert.equal(initial.currentSnapshot.filename, same.currentSnapshot.filename)
    const baseline = before[initial.actualSnapshotId]
    const changeThreshold = async value => {
        await api('baselines/' + baseline._id, 200, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ toleranceThreshold: value }),
        })
        assert.equal((await baselines())[initial.actualSnapshotId].toleranceThreshold, value)
    }
    await changeThreshold(2.5)
    await changeThreshold(0)
    const blackImage = initial.currentSnapshot.filename
    const whiteImage = different.currentSnapshot.filename
    const originalDiff = different.diffId

    const marked = await update(different._id, { markedAs: 'bug', baselineId: initial.actualSnapshotId })
    assert.equal(marked.markedAs, 'bug')
    assert.equal((await checkById(different._id)).markedAs, 'bug')

    if (sqliteFile && imagesPath) {
        const { DatabaseSync } = await import('node:sqlite')
        const db = new DatabaseSync(sqliteFile)
        try {
            const files = (await readdir(imagesPath)).sort()
            db.exec(`CREATE TRIGGER fail_recompare BEFORE UPDATE ON vrschecks
                BEGIN SELECT RAISE(ABORT, 'forced recompare failure'); END`)
            try {
                await recompare(500)
                assert.deepEqual((await readdir(imagesPath)).sort(), files)
                assert.equal((await checkById(different._id)).diffId, originalDiff)
                assert.equal(await snapshotCount(originalDiff), 1)
            } finally {
                db.exec('DROP TRIGGER fail_recompare')
            }
            db.exec(`CREATE TRIGGER fail_snapshot_remove BEFORE DELETE ON vrssnapshots
                BEGIN SELECT RAISE(ABORT, 'forced snapshot removal failure'); END`)
            try {
                await remove('checks', same._id, 500)
                assert.ok(await checkById(same._id))
                assert.ok((await test()).checks.includes(same._id))
                assert.equal(await snapshotCount(same.actualSnapshotId), 1)
                assert.deepEqual((await readdir(imagesPath)).sort(), files)
            } finally {
                db.exec('DROP TRIGGER fail_snapshot_remove')
            }
        } finally {
            db.close()
        }
    }

    const failed = await recompare()
    assert.deepEqual(failed.status, ['failed'])
    assert.deepEqual(failed.failReasons, ['different_images'])
    assert.equal(JSON.parse(failed.result).rawMisMatchPercentage, 100)
    assert.match(failed.diffId, /^[a-f0-9]{24}$/)
    assert.notEqual(failed.diffId, originalDiff)
    assert.equal((await test()).status, 'Failed')
    await assertImage(failed.diffId + '.png', true)
    await assertDiffRemoved(originalDiff)

    await update(different._id, { baselineId: different.actualSnapshotId })
    const passed = await recompare()
    assert.deepEqual(passed.status, ['passed'])
    assert.deepEqual(passed.failReasons, [])
    assert.equal(passed.diffId, undefined)
    assert.equal((await checkById(different._id)).diffId, undefined)
    assert.equal((await test()).status, 'Passed')
    await assertDiffRemoved(failed.diffId)

    assert.equal((await remove('checks', same._id))._id, same._id)
    assert.equal(await checkById(same._id), undefined)
    if (driver && driver !== 'mongoose') assert.ok(!(await test()).checks.includes(same._id))
    assert.equal(await snapshotCount(same.actualSnapshotId), 0)
    assert.equal(await snapshotCount(initial.actualSnapshotId), 1)
    await assertImage(blackImage, true)
    assert.equal((await baselines())[initial.actualSnapshotId].usageCount, 1)

    const removedBaseline = await remove('baselines', before[initial.actualSnapshotId]._id)
    assert.equal(removedBaseline.snapshootId, initial.actualSnapshotId)
    await remove('baselines', removedBaseline._id, 404)
    assert.equal((await baselines())[initial.actualSnapshotId], undefined)
    await assertImage(blackImage, true)

    assert.equal((await remove('checks', initial._id))._id, initial._id)
    assert.equal(await snapshotCount(initial.actualSnapshotId), 0)
    await assertImage(blackImage, false)
    const optIn = driver && driver !== 'mongoose'
    if (optIn) await remove('baselines', before[different.actualSnapshotId]._id)
    assert.equal((await remove('checks', different._id))._id, different._id)
    assert.equal((await test()).status, 'New')
    assert.equal((await test()).markedAs, 'Unaccepted')
    assert.equal(await snapshotCount(different.actualSnapshotId), 1)
    await assertImage(whiteImage, true)

    if (optIn) {
        // The next session still uses this snapshot after its baseline record is removed.
        assert.equal((await baselines())[different.actualSnapshotId], undefined)
        const checks = await api('checks?' + new URLSearchParams({
            filter: JSON.stringify({ baselineId: different.actualSnapshotId }),
        }), 200)
        assert.equal(checks.totalResults, 1)
        const last = checks.results[0]
        assert.equal(await snapshotCount(different.actualSnapshotId), 1)
        assert.equal(await snapshotCount(last.actualSnapshotId), 1)
        await assertImage(whiteImage, true)
        await remove('checks', last._id)
        assert.equal(await snapshotCount(different.actualSnapshotId), 0)
        assert.equal(await snapshotCount(last.actualSnapshotId), 0)
        await assertImage(whiteImage, false)
    } else {
        assert.equal((await baselines())[different.actualSnapshotId].usageCount, 1)
    }
}
