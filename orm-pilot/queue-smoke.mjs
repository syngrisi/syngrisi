import assert from 'node:assert/strict'

const failed = { status: 'failed', markedAs: { $ne: 'bug' } }
const unreviewed = { status: 'new', markedAs: { $nin: ['accepted', 'bug'] } }
const open = { $or: [failed, unreviewed] }

function list(api, resource, filter, options = {}) {
    const query = new URLSearchParams({ filter: JSON.stringify(filter), ...options })
    return api(resource + '?' + query, 200)
}

export async function queueSmoke(api, { session, initial, same, different }) {
    const scope = { app: session.app, run: session.run, branch: session.branch }
    const queue = (filter, options = {}) => list(api, 'checks', { ...scope, ...filter }, {
        queryID: 'review_queue',
        limit: '50',
        sortBy: '_id:desc',
        populate: 'app,run,test,diffId,actualSnapshotId',
        ...options,
    })

    // Before the first acceptance, the freshly captured check belongs to New.
    if (!different) {
        for (const filter of [open, unreviewed]) {
            const page = await queue(filter)
            assert.equal(page.totalResults, 1)
            assert.deepEqual(page.results.map(row => row._id), [initial._id])
            assert.deepEqual(page.results[0].status, ['new'])
            assert.match(page.results[0].actualSnapshotId.filename, /\.png$/)
        }
        assert.equal((await queue(failed)).totalResults, 0)
        return
    }

    // After the initial acceptance, only the failed check remains in the queue.
    const firstPage = await queue(open, { limit: '1' })
    const failedPage = await queue(failed, { limit: '1' })
    for (const page of [firstPage, failedPage]) {
        assert.equal(page.limit, 1)
        assert.equal(page.page, 1)
        assert.equal(page.totalPages, 1)
        assert.equal(page.totalResults, 1)
        assert.deepEqual(page.results.map(row => row._id), [different._id])
    }

    const [row] = firstPage.results
    assert.deepEqual(row.status, ['failed'])
    assert.equal(row.app._id, session.app)
    assert.equal(row.run._id, session.run)
    assert.equal(row.test._id, session._id)
    assert.equal(row.test.name, session.name)
    assert.equal(row.branch, session.branch)
    assert.equal(row.actualSnapshotId._id, different.actualSnapshotId)
    assert.equal(row.diffId._id, different.diffId)
    assert.match(row.diffId.filename, /\.png$/)

    for (const [resource, field] of [['app', 'app'], ['runs', 'run']]) {
        const link = await list(api, resource, { _id: row[field]._id })
        assert.equal(link.totalResults, 1)
        assert.equal(link.results[0].name, row[field].name)
    }

    assert.equal((await queue(unreviewed)).totalResults, 0)
    assert.equal((await queue({ ...open, app: session._id })).totalResults, 0)
    assert.equal((await queue({ ...open, run: session._id })).totalResults, 0)
    assert.equal((await queue({ ...open, branch: session.branch + '-other' })).totalResults, 0)
    const beyondLast = await queue(open, { limit: '1', page: '2' })
    assert.equal(beyondLast.totalResults, 1)
    assert.deepEqual(beyondLast.results, [])

    const modal = await list(api, 'checks', { _id: different._id }, {
        queryID: 'initial_check_for_check_details_modal',
        limit: '1',
        populate: 'baselineId,actualSnapshotId,diffId,test,suite,app,run',
    })
    assert.equal(modal.totalResults, 1)
    const [comparison] = modal.results
    assert.equal(comparison.baselineId._id, initial.actualSnapshotId)
    assert.equal(comparison.suite._id, session.suite)
    assert.match(comparison.baselineId.filename, /\.png$/)
    const sidebarFilter = { app: session.app, name: { $regex: 'cycle smoke', $options: 'im' } }
    const runs = await list(api, 'runs', sidebarFilter, { sortBy: 'createdDate:desc' })
    assert.deepEqual(runs.results.map(run => run._id), [session.run])
    const suite = await list(api, 'suites', sidebarFilter, { sortBy: 'createdDate:desc' })
    assert.deepEqual(suite.results.map(row => row._id), [session.suite])
    assert.equal(suite.results[0].name, comparison.suite.name)
    const literalSearch = { ...sidebarFilter, name: { $regex: 'cycle\\.smoke', $options: 'im' } }
    assert.equal((await list(api, 'runs', literalSearch)).totalResults, 0)
    // Table filters escape whitespace and punctuation, including browser names such as safari-1.
    for (const [pattern, expected] of [
        ['cycle\\ smoke', 1],
        ['safari\\-1', 0],
        ['^((?!cycle\\ smoke).)*$', 0],
        ['^((?!safari\\-1).)*$', 1],
    ]) {
        const filter = { app: session.app, _id: session.run, name: { $regex: pattern, $options: 'im' } }
        assert.equal((await list(api, 'runs', filter)).totalResults, expected, pattern)
        const projectFilter = { $and: [{ app: { $oid: session.app } }, { name: filter.name }, { _id: session.run }] }
        assert.equal((await list(api, 'runs', projectFilter)).totalResults, expected, 'project: ' + pattern)
    }

    const selectedRun = await list(api, 'tests', { run: { $in: [session.run] } }, {
        limit: '0', populate: 'app,run,suite,checks',
    })
    assert.equal(selectedRun.totalResults, 1)
    assert.equal(selectedRun.results[0].run._id, session.run)
    assert.deepEqual(selectedRun.results[0].checks.map(check => check._id), [initial._id, same._id, different._id])

    const quickFilter = await list(api, 'test-distinct/browserName', {})
    assert.deepEqual(quickFilter.results, [{ name: session.browserName }])
    const scopedFilter = await list(api, 'tests/distinct/status', { status: { $regex: '^fail', $options: 'i' } }, {
        limit: '1', sortBy: '_id:asc',
    })
    assert.deepEqual(scopedFilter.results, [{ name: 'Failed' }])
    assert.equal(scopedFilter.totalResults, 1)
    assert.equal((await list(api, 'tests/distinct/status', { status: 'Running' })).totalResults, 0)
}
