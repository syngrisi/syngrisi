import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BSONRegExp, ObjectId } from 'bson';
import { getVisualModelDescriptor } from '../../models';
import type { ModelDescriptor, StoredDocument } from '../../models/modelDescriptor';
import { visualReadDocument } from '../visualReadDocument';
import { visualReadFilter } from '../visualReadFilter';

const id = new ObjectId('600000000000000000000001');
const date = new Date('2026-07-01T00:00:00.000Z');
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

test('read filters cast ObjectIds and scalars without touching the caller filter', () => {
    const filter = { $or: [{ run: String(id) }, { app: { $in: [String(id)] } }],
        'triage.confidence': { $gte: '5' }, createdDate: { $lt: date.toISOString() }, status: 'failed' };
    assert.deepEqual(visualReadFilter('VRSCheck', filter), {
        $or: [{ run: id }, { app: { $in: [id] } }],
        'triage.confidence': { $gte: 5 }, createdDate: { $lt: date }, status: 'failed',
    });
    assert.equal(filter.$or[0].run, String(id));
    assert.throws(() => visualReadFilter('VRSCheck', { _id: 'invalid' }), { name: 'CastError', path: '_id' });
    assert.throws(() => visualReadFilter('VRSCheck', { $or: [null, { app: id }] }), /Invalid \$or clauses/);
    assert.deepEqual(visualReadFilter('VRSTest', { unknown: true, $or: [{ unknown: 1 }, { app: String(id) }] }),
        { $or: [{ app: id }] });
});

test('SQLite queries use visual metadata for filters, counts, projections and population', async () => {
    const root = await mkdtemp(join(tmpdir(), 'syngrisi-visual-reads-'));
    const overrides = {
        SYNGRISI_LOCAL_DIR: '', SYNGRISI_TEST_MODE: 'true', SYNGRISI_VISUAL_DRIVER: 'mikro-sqlite',
        SYNGRISI_VISUAL_SQLITE_FILE: join(root, 'visual.sqlite'), SYNGRISI_DISABLE_LOGS: 'true',
    };
    const previousEnv = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
    Object.assign(process.env, overrides);
    const model = (modelName: string) => {
        const descriptor = getVisualModelDescriptor(modelName);
        assert.ok(descriptor, `Missing descriptor for ${modelName}`);
        return descriptor as ModelDescriptor<StoredDocument>;
    };
    try {
        const lib = await import('../visual');
        await lib.openVisual('');
        const store = lib.visual;
        assert.ok(store);
        try {
            const checkModel = model('VRSCheck');
            const snapshotModel = model('VRSSnapshot');
            const testModel = model('VRSTest');
            const snapshot = await store.insert(snapshotModel, { name: 'capture', imghash: 'image' });
            const first = await store.insert(checkModel, { name: 'Login 100%', test: id, suite: id, app: id,
                status: ['failed', 'approved'], actualSnapshotId: snapshot._id, createdDate: date });
            const second = await store.insert(checkModel, { name: 'Login 100x', test: id, suite: id, app: id,
                status: ['failed'], actualSnapshotId: new ObjectId(), createdDate: date });
            await store.insert(checkModel, { name: 'Search', test: id, suite: id, app: id, status: ['passed'] });
            await store.insert(testModel, { name: 'first', app: id, tags: ['a', 'b'], checks: [second._id, first._id] });
            await store.insert(testModel, { name: 'second', app: id, branch: 'main', tags: ['a', 'b'] });

            const page = await store.page(checkModel, {
                app: String(id), status: { $in: ['failed'] }, name: new BSONRegExp('^login 100', 'i'),
                $or: [{ markedAs: { $ne: 'bug' } }, { creatorUsername: 'someone' }],
            }, { sortBy: 'createdDate:asc', page: 2, limit: 1, populate: 'actualSnapshotId,unknown' });
            assert.equal(page.totalResults, 2);
            assert.equal(page.totalPages, 2);
            assert.equal(page.results[0].id, second.id);
            assert.equal(page.results[0].get('actualSnapshotId'), null);

            const value = await store.page(checkModel, { name: { $regex: '100%' } }, { populate: 'actualSnapshotId' });
            assert.equal((value.results[0].get('actualSnapshotId') as { id: string }).id, snapshot.id);
            assert.equal(String((value.results[0].toObject({ depopulate: true }) as Record<string, unknown>).actualSnapshotId), snapshot.id);
            assert.equal(json(value.results[0]).actualSnapshotId.id, snapshot.id);
            const projected = await store.many(checkModel, { name: 'Login 100%' }, {}, ['status']);
            assert.deepEqual(projected[0].get('status'), ['failed', 'approved']);
            assert.equal(projected[0].get('name'), undefined);

            const populated = await store.page(testModel, { name: 'first' }, { populate: 'checks' });
            assert.deepEqual(json(populated.results[0]).checks.map((check: { id: string }) => check.id), [second.id, first.id]);
            const unpopulated = await store.one(testModel, { name: 'first' });
            assert.deepEqual((unpopulated?.get('checks') as ObjectId[] | undefined)?.map((check: ObjectId) => check.toHexString()), [second.id, first.id]);
            assert.deepEqual(await store.distinctValues(testModel, {}, 'tags'), [['a', 'b']]);
            assert.deepEqual(new Set(await store.distinctValues(testModel, {}, 'branch')), new Set([null, 'main']));
        } finally {
            await store.close();
        }
    } finally {
        for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        await rm(root, { recursive: true, force: true });
    }
});

test('record serialization formats ids, defaults and modified paths for all eight models', () => {
    const fixtures = {
        VRSApp: { triagePolicy: { policy: 'auto' }, meta: { keep: [0, null, {}] }, previousConfig: { enabled: true } },
        VRSSuite: { app: id, updatedDate: date },
        VRSRun: { name: 'run', app: id, ident: 'r', updatedDate: date },
        VRSTest: { name: 'test', app: id, checks: [id] },
        VRSSnapshot: { name: 'snapshot', imghash: 'hash', createdDate: date },
        VRSCheck: { name: 'check', test: id, suite: id, app: id, createdDate: date,
            triage: { at: date }, changeSig: { claimedAt: date } },
        VRSBaseline: { name: 'baseline', app: id, snapshootId: id },
        VRSDomSnapshot: { checkId: id, type: 'actual', filename: 'a', hash: 'hash', originalSize: 10, createdDate: date },
    };
    for (const [name, fields] of Object.entries(fixtures)) {
        const row = { _id: id, __v: 0, ...fields };
        const native = visualReadDocument<StoredDocument>(name, json(row));
        assert.equal(native.id, id.toHexString());
        const serialized = json(native);
        assert.equal(serialized.id, id.toHexString());
        assert.equal(Object.hasOwn(serialized, '__v'), false);
        assert.equal(serialized._id, id.toHexString());
        const obj = native.toObject({ virtuals: true });
        assert.equal(obj.id, id.toHexString());
        assert.ok(obj._id instanceof ObjectId);
        if ('createdDate' in fields && fields.createdDate instanceof Date) {
            assert.ok(obj.createdDate instanceof Date);
        }
    }
    const checkDoc = visualReadDocument<StoredDocument>('VRSCheck', json({ _id: id, name: 'c', test: id, suite: id, app: id, createdDate: date }));
    assert.deepEqual(checkDoc.get('status'), ['new']);
    assert.equal(checkDoc.get('result'), '{}');

    const snapshot = visualReadDocument<StoredDocument & { vOffset?: number }>('VRSSnapshot', { _id: id });
    assert.deepEqual(snapshot.directModifiedPaths(), []);
    snapshot.vOffset = 4;
    assert.deepEqual(snapshot.directModifiedPaths(), ['vOffset']);
    assert.equal(snapshot.get('vOffset'), 4);
});
