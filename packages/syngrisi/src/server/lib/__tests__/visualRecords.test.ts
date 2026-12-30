import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'bson';
import Snapshot from '../../models/Snapshot.model';
import DomSnapshot from '../../models/DomSnapshot.model';
import Suite from '../../models/Suite.model';
import { visualRecord } from '../visualRecords';

const id = new ObjectId();
const date = new Date('2026-07-01T00:00:00.000Z');

test('native writes match legacy BSON fields, casts, omission and API serialization', async () => {
    for (const [model, fields] of [
        [Snapshot, { name: 24, imghash: false, createdDate: String(date.getTime()), vOffset: '-2', hOffset: '', extra: 1 }],
        [DomSnapshot, { checkId: String(id), filename: 12, type: 'actual', hash: 'hash', originalSize: '42', createdDate: date }],
        [Suite, { app: { _id: id }, tags: 42, updatedDate: date, meta: { nested: {}, keep: [0, null, {}] } }],
        [Suite, { app: id, updatedDate: date, description: null, tags: null, meta: {} }],
    ] as const) {
        const input = { _id: id, ...fields };
        const doc = new model(input);
        await doc.validate();
        const expected = { ...doc.toObject({ transform: false, depopulate: true }), __v: 0 };
        const row = visualRecord(model.modelName, input);
        assert.equal(row._id, id);
        assert.deepEqual(JSON.parse(JSON.stringify(row)), JSON.parse(JSON.stringify(expected)));
        assert.deepEqual(JSON.parse(JSON.stringify(model.hydrate(row))), JSON.parse(JSON.stringify(model.hydrate(expected))));
    }
});

test('native writes generate identifiers and timestamps and default suite and DOM fields', () => {
    const start = Date.now();
    const snapshot = visualRecord('VRSSnapshot', { name: 'Page', imghash: 'hash' });
    assert.ok(snapshot._id instanceof ObjectId);
    assert.ok(snapshot.createdDate instanceof Date && snapshot.createdDate.valueOf() >= start);
    assert.equal(snapshot.__v, 0);
    const dom = visualRecord('VRSDomSnapshot', { checkId: id, filename: 'dom', type: 'actual', hash: 'hash', originalSize: 0 });
    assert.equal(dom.compressed, false);
    const suite = visualRecord('VRSSuite', { app: id });
    assert.deepEqual(suite.tags, []);
    assert.equal(suite.name, 'Others');
    assert.ok(suite.updatedDate instanceof Date && suite.updatedDate.valueOf() >= start);
});

test('native validation reports legacy required, enum and cast errors', async () => {
    for (const [model, input] of [
        [Snapshot, { name: '', createdDate: 'bad date', hOffset: ['7'] }],
        [DomSnapshot, { type: 'draft', checkId: 'bad', compressed: 'false-ish', originalSize: 'wrong' }],
        [Suite, { tags: [{}], app: 'bad' }],
    ] as const) {
        try {
            await new model(input).validate();
            assert.fail('Expected legacy validation to fail');
        } catch (legacy) {
            assert.throws(() => visualRecord(model.modelName, input), (native: unknown) => {
                assert.ok(legacy instanceof Error && 'errors' in legacy);
                assert.ok(native instanceof Error && 'errors' in native);
                assert.equal(native.name, legacy.name);
                assert.equal(native.message, legacy.message);
                return true;
            });
        }
    }
});

test('patches validate stored fields, preserve untouched columns and represent unsets', () => {
    const stored = { _id: String(id), imghash: 'hash', name: 'Page', vOffset: 1 };
    const patch = visualRecord('VRSSnapshot', { path: undefined, vOffset: '0', unknown: 1 }, stored);
    assert.deepEqual(patch, { path: undefined, vOffset: 0 });
    assert.throws(() => visualRecord('VRSSnapshot', { vOffset: 2 }, { _id: id }), /imghash/);
    assert.throws(() => visualRecord('VRSSnapshot', { name: undefined }, stored), /"name"/);
});
