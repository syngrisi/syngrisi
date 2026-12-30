import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deserialize, ObjectId, serialize } from 'bson';
import App from '../../models/App.model';
import Baseline from '../../models/Baseline.model';
import Check from '../../models/Check.model';
import Snapshot from '../../models/Snapshot.model';
import DomSnapshot from '../../models/DomSnapshot.model';
import Run from '../../models/Run.model';
import Suite from '../../models/Suite.model';
import Test from '../../models/Test.model';
import { visualRecord } from '../visualRecords';

const id = new ObjectId();
const date = new Date('2026-07-01T00:00:00.000Z');

test('native writes match legacy BSON fields, casts, omission and API serialization', async () => {
    for (const [model, fields] of [
        [Snapshot, { name: 24, imghash: false, createdDate: String(date.getTime()), vOffset: '-2', hOffset: '', extra: 1 }],
        [DomSnapshot, { checkId: String(id), filename: 12, type: 'actual', hash: 'hash', originalSize: '42', createdDate: date }],
        [Suite, { app: { _id: id }, tags: 42, updatedDate: date, meta: { nested: {}, keep: [0, null, {}] } }],
        [Suite, { app: id, updatedDate: date, description: null, tags: null, meta: {} }],
        [App, {
            mainBranch: 44, retentionDays: '30', triageEnabled: 'yes', triagePolicy: {},
            triageVerdicts: { key: 32, autoAcceptable: 'no', severity: '2', _id: id, extra: true },
            triageExamples: [{ verdict: 5, image: 'data:image/png;base64,AA', note: null }, {}, null],
            meta: { nested: { empty: {}, keep: true } },
        }],
        [App, { triagePolicy: null, triageVerdicts: [], triageExamples: null }],
        [Run, { name: 'App run', ident: 'run-id', app: String(id), parameters: 47, commit: 9, updatedDate: date }],
        [Test, {
            name: 'Home', app: { _id: id }, checks: [String(id), null, { _id: String(id) }],
            run: String(id), suite: id, creatorId: id, tags: 42, markedAs: 'Partially', startDate: date,
        }],
        [Check, {
            name: 'Screenshot', test: id, suite: id, app: id, createdDate: date, actualSnapshotId: id,
            status: 'failed', topStablePixels: 0, markedAs: 'bug', toleranceThreshold: false,
            triage: { confidence: '10', pending: 'no', at: String(date.getTime()), _id: id, extra: 0 },
            changeSig: { vector: ['2.5', false, '', null], at: date, version: 2, extra: 0 },
        }],
        [Check, { name: 'Screenshot', test: id, suite: id, app: id, createdDate: date, triage: {}, changeSig: {} }],
        [Baseline, {
            name: 'Screenshot', app: id, snapshootId: String(id), markedAs: 'accepted', matchType: 'colors',
            toleranceThreshold: '100', lastMarkedDate: date, historySummary: { fromBaselineId: String(id), text: 'Old', extra: 1 },
        }],
    ] as const) {
        const input = { _id: id, ...fields };
        const doc = new model(input);
        await doc.validate();
        const expected = { ...doc.toObject({ transform: false, depopulate: true }), __v: 0 };
        const row = visualRecord(model.modelName, input);
        assert.equal(row._id, id);
        assert.deepEqual(deserialize(serialize(row)), deserialize(serialize(expected)));
        assert.deepEqual(JSON.parse(JSON.stringify(model.hydrate(row))), JSON.parse(JSON.stringify(model.hydrate(expected))));
    }
});

test('native writes generate identifiers and timestamps and default visual fields', () => {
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
    const app = visualRecord('VRSApp', {});
    assert.equal(app.name, 'Others');
    assert.equal(app.triageEnabled, false);
    assert.equal(app.branchFallbackEnabled, false);
    assert.equal(app.retentionEnabled, false);
    assert.equal(Object.hasOwn(app, 'triagePolicy'), false);
    const run = visualRecord('VRSRun', { name: 'Run', app: id, ident: 'run' });
    assert.deepEqual(run.parameters, []);
    assert.ok(run.updatedDate instanceof Date && run.updatedDate.valueOf() >= start);
    const testRecord = visualRecord('VRSTest', { name: 'Test', app: id });
    assert.deepEqual(testRecord.checks, []);
    assert.deepEqual(testRecord.tags, []);
    assert.equal(testRecord.blinking, 0);
    const check = visualRecord('VRSCheck', { name: 'Check', test: id, app: id, suite: id });
    assert.deepEqual(check.status, ['new']);
    assert.deepEqual(check.failReasons, []);
    assert.equal(check.result, '{}');
    assert.ok(check.createdDate instanceof Date && check.createdDate.valueOf() >= start);
    assert.equal(visualRecord('VRSBaseline', { name: 'Baseline', app: id }).toleranceThreshold, 0);
});

test('native validation reports legacy required, range, enum and cast errors', async () => {
    for (const [model, input] of [
        [Snapshot, { name: '', createdDate: 'bad date', hOffset: ['7'] }],
        [DomSnapshot, { type: 'draft', checkId: 'bad', compressed: 'false-ish', originalSize: 'wrong' }],
        [Suite, { tags: [42, {}], app: 'bad' }],
        [App, { name: '', triageEnabled: 'sometimes', triagePolicy: { policy: 'unknown', autoAcceptThreshold: 11 } }],
        [App, { triagePolicy: [], triageVerdicts: [{ severity: 'huge' }], triageExamples: ['invalid'] }],
        [Run, { parameters: 'one' }],
        [Test, { name: '', markedAs: 'bug', checks: [String(id), 'bad'] }],
        [Check, { createdDate: null, status: ['new', 'blinking', 'unknown'], markedAs: 'unmarked', toleranceThreshold: -1 }],
        [Check, { triage: { confidence: 11, claimedAt: 'bad date' }, changeSig: { vector: ['bad'] } }],
        [Baseline, { app: id, snapshootId: 'bad', matchType: 'exact', toleranceThreshold: 101 }],
    ] as const) {
        try {
            await new model(input).validate();
            assert.fail('Expected legacy validation to fail');
        } catch (legacy) {
            assert.throws(() => visualRecord(model.modelName, input), (native: unknown) => {
                assert.ok(legacy instanceof Error && 'errors' in legacy);
                assert.ok(native instanceof Error && 'errors' in native);
                assert.equal(native.name, legacy.name);
                // Node versions render the legacy proxy-backed array with or without a Proxy wrapper.
                assert.equal(native.message, legacy.message.replace(/Proxy\((\[[^]*?\])\)"/g, '$1"'));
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

test('native patches match legacy document sets for casts, embedded replacements and unsets', async () => {
    for (const [model, stored, input] of [
        [App, { name: 'App', triagePolicy: { policy: 'auto', autoAcceptThreshold: 5 } },
            { triagePolicy: { autoAcceptVerdicts: ['noise'] }, retentionDays: '20', unknown: 1 }],
        [Run, { name: 'Run', app: id, ident: 'run', commit: '123' }, { commit: undefined, updatedDate: date }],
        [Test, { name: 'Test', app: id, checks: [] }, { markedAs: 'Accepted', checks: String(id) }],
        [Check, { name: 'Check', app: id, suite: id, test: id, triage: { pending: true, attempts: 3 } },
            { triage: { confidence: '9', at: date }, status: 'passed', changeSig: null }],
        [Baseline, { name: 'Baseline', app: id, toleranceThreshold: 42 },
            { toleranceThreshold: '', historySummary: { fromBaselineId: String(id), text: 'Old' } }],
    ] as const) {
        const doc = model.hydrate(stored);
        doc.set(input);
        await doc.validate();
        const expected = doc.toObject<Record<string, unknown>>({ transform: false, depopulate: true });
        const patch = visualRecord(model.modelName, input, stored);
        assert.deepEqual(Object.keys(patch).sort(), doc.directModifiedPaths().sort());
        for (const [path, value] of Object.entries(patch)) {
            assert.deepEqual(deserialize(serialize({ value })), deserialize(serialize({ value: expected[path] })));
        }
    }
});
