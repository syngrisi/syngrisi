import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const app = 'Workflow smoke app'
const fromBranch = 'workflow-feature'
const toBranch = 'workflow-release'
const checkName = 'Workflow comparison'
const environment = { viewport: '16x16', browserVersion: '125', browserFullVersion: '125.0.6422.142', os: 'linux' }
const browserName = 'chrome'

function form(fields) {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    return body
}

function domDump(text) {
    return { tag: 'html', children: [{ tag: 'body', children: [{ tag: 'main', text }] }] }
}

export async function workflows(api, driver, black, white, localRoot) {
    const filter = value => new URLSearchParams({ filter: JSON.stringify(value) })
    const list = async (resource, criteria) => (await api(resource + '?' + filter(criteria), 200)).results
    const json = (method, body) => ({
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })

    const start = (label, branch = fromBranch) => {
        const name = 'Workflow ' + label
        return api('client/startSession', 200, {
            method: 'POST',
            body: form({
                ...environment, name, app, branch, suite: name, browser: browserName,
                run: name, runident: 'workflow-' + label,
            }),
        })
    }
    const stop = session => api('client/stopSession/' + session._id, 200, { method: 'POST', body: form({}) })

    async function capture(session, name, image, dom) {
        const body = form({
            ...environment, testid: session._id, name, appName: app, suitename: session.name,
            branch: session.branch, browserName, hashcode: createHash('sha512').update(image).digest('hex'),
            domdump: JSON.stringify(dom),
        })
        body.append('file', new Blob([image], { type: 'image/png' }), 'workflow.png')
        return api('client/createCheck', 200, { method: 'POST', body })
    }

    const accept = async (session, checkIds) => {
        const result = await api('tests/accept/' + session._id, 200, json('PUT', checkIds ? { checkIds } : {}))
        assert.equal(result.message, 'success')
    }
    const checkById = async id => (await list('checks', { _id: id }))[0]
    const baselineFor = async (session, check) => {
        const baselines = await list('baselines', {
            app: session.app, branch: session.branch, snapshootId: check.actualSnapshotId,
        })
        assert.equal(baselines.length, 1)
        assert.equal(baselines[0].markedAs, 'accepted')
        return baselines[0]
    }
    const assertDom = async (resource, id, dom) =>
        assert.deepEqual(await api(resource + '/' + id + '/dom', 200), dom, resource + ' DOM content')
    const history = (session, branch = session.branch) => api('baselines/history?' + filter({
        name: checkName, app: session.app, branch, browserName, viewport: environment.viewport, os: environment.os,
    }), 200)

    const testSession = await start('test')
    const initialDom = domDump('Before')
    const updatedDom = domDump('After')
    const initial = await capture(testSession, checkName, black, initialDom)
    const updated = await capture(testSession, checkName, white, updatedDom)
    await stop(testSession)
    await assertDom('checks', initial._id, initialDom)
    await assertDom('checks', updated._id, updatedDom)

    const runSession = await start('run')
    const runDom = domDump('Run deletion')
    const runCheck = await capture(runSession, 'Workflow run baseline', black, runDom)
    await stop(runSession)

    if (localRoot) {
        const { DatabaseSync } = await import('node:sqlite')
        const db = new DatabaseSync(join(localRoot, 'visual.sqlite'))
        try {
            // Fail on the second baseline after the first check has been accepted.
            db.exec(`CREATE TRIGGER fail_batch BEFORE INSERT ON vrsdomsnapshots
                WHEN NEW.type='baseline' AND (SELECT count(*) FROM vrsdomsnapshots WHERE type='baseline') = 1
                BEGIN SELECT RAISE(ABORT, 'forced DOM link failure'); END`)
            await api('tests/accept/' + testSession._id, 500, json('PUT', {}))
            assert.deepEqual(await history(testSession), [])
            assert.equal((await checkById(initial._id)).markedAs, undefined)
            assert.equal((await checkById(updated._id)).markedAs, undefined)
            assert.equal(db.prepare("SELECT count(*) n FROM vrsdomsnapshots WHERE type='baseline'").get().n, 0)
        } finally {
            db.exec('DROP TRIGGER IF EXISTS fail_batch')
            db.close()
        }
    }

    // Scoped acceptance honors test ownership as well as the selected check IDs.
    await accept(testSession, [initial._id, runCheck._id])
    assert.equal((await checkById(initial._id)).markedAs, 'accepted')
    assert.equal((await checkById(updated._id)).markedAs, undefined)
    assert.equal((await checkById(runCheck._id)).markedAs, undefined)
    assert.equal((await list('tests', { _id: testSession._id }))[0].markedAs, 'Partially')
    const initialBaseline = await baselineFor(testSession, initial)
    await assertDom('baselines', initialBaseline._id, initialDom)
    assert.deepEqual((await history(testSession)).map(item => item.id), [initialBaseline._id])

    await accept(testSession)
    assert.equal((await checkById(initial._id)).markedAs, 'accepted')
    assert.equal((await checkById(updated._id)).markedAs, 'accepted')
    assert.equal((await list('tests', { _id: testSession._id }))[0].markedAs, 'Accepted')
    const updatedBaseline = await baselineFor(testSession, updated)
    await assertDom('baselines', updatedBaseline._id, updatedDom)
    const sourceHistory = await history(testSession)
    assert.deepEqual(sourceHistory.map(item => item.id), [initialBaseline._id, updatedBaseline._id])
    assert.deepEqual(sourceHistory.map(item => item.imageUrl), [initial, updated].map(check =>
        '/snapshoots/' + check.currentSnapshot.filename))

    const promote = await api('baselines/promote', 200, json('POST', {
        app: testSession.app, fromBranch, toBranch,
    }))
    assert.deepEqual(promote, { promoted: 2, fromBranch, toBranch })
    const targetHistory = await history(testSession, toBranch)
    assert.deepEqual(targetHistory.map(item => item.imageUrl), sourceHistory.map(item => item.imageUrl))
    assert.ok(targetHistory.every(item => !sourceHistory.some(source => source.id === item.id)))
    await assertDom('baselines', targetHistory[0].id, initialDom)
    await assertDom('baselines', targetHistory[1].id, updatedDom)

    const suiteSession = await start('suite', toBranch)
    const promotedCheck = await capture(suiteSession, checkName, white, domDump('Promoted comparison'))
    assert.equal(promotedCheck.status, 'passed')
    assert.equal(promotedCheck.baselineId, updated.actualSnapshotId)
    const suiteDom = domDump('Suite deletion')
    const suiteCheck = await capture(suiteSession, 'Workflow suite baseline', white, suiteDom)
    await stop(suiteSession)
    await accept(runSession)
    await accept(suiteSession, [suiteCheck._id])
    const runBaseline = await baselineFor(runSession, runCheck)
    const suiteBaseline = await baselineFor(suiteSession, suiteCheck)

    // Database-side grouping must preserve page counts, filter scope and ordering.
    const names = [runSession.name, suiteSession.name, testSession.name].sort()
    for (const order of ['asc', 'desc']) {
        const expected = order === 'asc' ? names : [...names].reverse()
        for (const page of [1, 2, 3]) {
            const params = filter({ app: testSession.app })
            params.set('page', String(page))
            params.set('limit', '2')
            params.set('sortBy', '_id:' + order)
            const group = await api('tests/distinct/name?' + params, 200)
            assert.deepEqual(group.results, expected.slice((page - 1) * 2, page * 2).map(name => ({ name })))
            assert.equal(group.totalPages, 2)
            assert.equal(group.totalResults, 3)
        }
    }
    const branches = await list('tests/distinct/branch', { app: testSession.app })
    assert.deepEqual(branches, [fromBranch, toBranch].sort().reverse().map(name => ({ name })))

    // Cascades remove check-owned DOM while the accepted baseline keeps its copy.
    const cases = [
        ['tests', testSession._id, testSession, [[initial, initialBaseline, initialDom], [updated, updatedBaseline, updatedDom]]],
        ['runs', runSession.run, runSession, [[runCheck, runBaseline, runDom]]],
        ['suites', suiteSession.suite, suiteSession, [[suiteCheck, suiteBaseline, suiteDom]]],
    ]
    for (const [resource, id, session, snapshots] of cases) {
        const removed = await api(resource + '/' + id, 200, { method: 'DELETE' })
        assert.equal(removed._id, id, resource + ' deletion')
        assert.deepEqual(await list(resource, { _id: id }), [])
        assert.deepEqual(await list('tests', { _id: session._id }), [])
        assert.deepEqual(await list('checks', { test: session._id }), [])
        for (const [check, baseline, dom] of snapshots) {
            await api('checks/' + check._id + '/dom', 404)
            await assertDom('baselines', baseline._id, dom)
        }
    }
    await api('checks/' + promotedCheck._id + '/dom', 404)
    assert.deepEqual(await history(testSession), sourceHistory)
    assert.deepEqual(await history(testSession, toBranch), targetHistory)
    await assertDom('baselines', targetHistory[0].id, initialDom)
    await assertDom('baselines', targetHistory[1].id, updatedDom)
    // Removing a source reference must not unlink a promoted copy.
    for (const [index, dom] of [initialDom, updatedDom].entries()) {
        await api('baselines/' + sourceHistory[index].id, 200, { method: 'DELETE' })
        await assertDom('baselines', targetHistory[index].id, dom)
        await api('baselines/' + targetHistory[index].id, 200, { method: 'DELETE' })
        await api('baselines/' + targetHistory[index].id + '/dom', 404)
    }
    for (const baseline of [runBaseline, suiteBaseline]) {
        await api('baselines/' + baseline._id, 200, { method: 'DELETE' })
    }
    if (localRoot) assert.deepEqual(await readdir(join(localRoot, 'dom')), [])
    console.log(driver, 'workflow acceptance, DOM, history, promotion and cascades OK')
}
