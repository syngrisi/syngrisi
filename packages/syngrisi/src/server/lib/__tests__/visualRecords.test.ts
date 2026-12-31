import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deserialize, ObjectId, serialize } from 'bson';
import { App, Baseline, Check, DomSnapshot, Run, Snapshot, Suite, Test } from '../../models';
import { visualReadDocument } from '../visualReadDocument';
import { visualRecord } from '../visualRecords';

const id = new ObjectId();
const date = new Date('2026-07-01T00:00:00.000Z');

test('native writes cast BSON fields, omit unknown paths and serialize cleanly', () => {
    const cases = [
        [Snapshot, { name: 24, imghash: false, createdDate: String(date.getTime()), vOffset: '-2', hOffset: '', extra: 1 }, {
            name: '24', imghash: 'false', createdDate: date, vOffset: -2, hOffset: null,
        }],
        [DomSnapshot, { checkId: String(id), filename: 12, type: 'actual', hash: 'hash', originalSize: '42', createdDate: date }, {
            checkId: id, filename: '12', type: 'actual', hash: 'hash', originalSize: 42, compressed: false, createdDate: date,
        }],
        [Suite, { app: { _id: id }, tags: 42, updatedDate: date, meta: { nested: {}, keep: [0, null, {}] } }, {
            app: id, name: 'Others', tags: ['42'], updatedDate: date, meta: { keep: [0, null, {}] },
        }],
        [Suite, { app: id, updatedDate: date, description: null, tags: null, meta: {} }, {
            app: id, name: 'Others', updatedDate: date, description: null, tags: null,
        }],
        [App, {
            mainBranch: 44, retentionDays: '30', triageEnabled: 'yes', triagePolicy: {},
            triageVerdicts: { key: 32, autoAcceptable: 'no', severity: '2', _id: id, extra: true },
            triageExamples: [{ verdict: 5, image: 'data:image/png;base64,AA', note: null }, {}, null],
            meta: { nested: { empty: {}, keep: true } },
        }, {
            name: 'Others', mainBranch: '44', retentionDays: 30, triageEnabled: true,
            branchFallbackEnabled: false, retentionEnabled: false,
            triagePolicy: { policy: 'suggest', autoAcceptThreshold: 9, autoAcceptVerdicts: ['intended_change', 'noise'] },
            triageVerdicts: [{ key: '32', autoAcceptable: false, severity: 2 }],
            triageExamples: [{ verdict: '5', image: 'data:image/png;base64,AA', note: null }, null, null],
            meta: { nested: { keep: true } },
        }],
        [App, { triagePolicy: null, triageVerdicts: [], triageExamples: null }, {
            name: 'Others', triageEnabled: false, branchFallbackEnabled: false, retentionEnabled: false,
            triagePolicy: null, triageVerdicts: [], triageExamples: null,
        }],
        [Run, { name: 'App run', ident: 'run-id', app: String(id), parameters: 47, commit: 9, updatedDate: date }, {
            name: 'App run', ident: 'run-id', app: id, parameters: ['47'], commit: '9', updatedDate: date,
        }],
        [Test, {
            name: 'Home', app: { _id: id }, checks: [String(id), null, { _id: String(id) }],
            run: String(id), suite: id, creatorId: id, tags: 42, markedAs: 'Partially', startDate: date,
        }, {
            name: 'Home', app: id, checks: [id, null, id], run: id, suite: id, creatorId: id,
            tags: ['42'], markedAs: 'Partially', startDate: date, blinking: 0,
        }],
        [Check, {
            name: 'Screenshot', test: id, suite: id, app: id, createdDate: date, actualSnapshotId: id,
            status: 'failed', topStablePixels: 0, markedAs: 'bug', toleranceThreshold: false,
            triage: { confidence: '10', pending: 'no', at: String(date.getTime()), _id: id, extra: 0 },
            changeSig: { vector: ['2.5', false, '', null], at: date, version: 2, extra: 0 },
        }, {
            name: 'Screenshot', test: id, suite: id, app: id, createdDate: date, actualSnapshotId: id,
            status: ['failed'], result: '{}', failReasons: [], topStablePixels: '0', markedAs: 'bug', toleranceThreshold: 0,
            triage: { confidence: 10, pending: false, at: date },
            changeSig: { vector: [2.5, 0, null, null], at: date, version: '2' },
        }],
        [Check, { name: 'Screenshot', test: id, suite: id, app: id, createdDate: date, triage: {}, changeSig: {} }, {
            name: 'Screenshot', test: id, suite: id, app: id, createdDate: date,
            status: ['new'], result: '{}', failReasons: [], changeSig: { vector: [] },
        }],
        [Baseline, {
            name: 'Screenshot', app: id, snapshootId: String(id), markedAs: 'accepted', matchType: 'colors',
            toleranceThreshold: '100', lastMarkedDate: date, historySummary: { fromBaselineId: String(id), text: 'Old', extra: 1 },
        }, {
            name: 'Screenshot', app: id, snapshootId: id, markedAs: 'accepted', matchType: 'colors',
            toleranceThreshold: 100, lastMarkedDate: date, historySummary: { fromBaselineId: String(id), text: 'Old', extra: 1 },
        }],
    ] as const;

    for (const [model, fields, expectedFields] of cases) {
        const input = { _id: id, ...fields };
        const row = visualRecord(model.modelName, input);
        assert.equal(row._id, id);
        assert.equal(row.__v, 0);
        assert.equal(Object.hasOwn(row, 'extra'), false);
        assert.deepEqual(deserialize(serialize(row)), deserialize(serialize({ _id: id, __v: 0, ...expectedFields })), model.modelName);

        const doc = visualReadDocument<Record<string, unknown>>(model.modelName, row);
        const json = JSON.parse(JSON.stringify(doc));
        assert.equal(json.id, id.toHexString());
        assert.equal(Object.hasOwn(json, '__v'), false);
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

test('native validation reports required, range, enum and cast errors', () => {
    const cases = [
        [Snapshot, { name: '', createdDate: 'bad date', hOffset: ['7'] }, ['name', 'imghash', 'createdDate', 'hOffset']],
        [DomSnapshot, { type: 'draft', checkId: 'bad', compressed: 'false-ish', originalSize: 'wrong' }, ['type', 'checkId', 'compressed', 'originalSize', 'filename', 'hash']],
        [Suite, { tags: [42, {}], app: 'bad' }, ['tags.1', 'app']],
        [App, { name: '', triageEnabled: 'sometimes', triagePolicy: { policy: 'unknown', autoAcceptThreshold: 11 } }, ['name', 'triageEnabled', 'triagePolicy.policy', 'triagePolicy.autoAcceptThreshold']],
        [App, { triagePolicy: [], triageVerdicts: [{ severity: 'huge' }], triageExamples: ['invalid'] }, ['triagePolicy', 'triageVerdicts.0.severity', 'triageExamples']],
        [Run, { parameters: 'one' }, ['name', 'app', 'ident']],
        [Test, { name: '', markedAs: 'bug', checks: [String(id), 'bad'] }, ['name', 'app', 'markedAs', 'checks.1']],
        [Check, { createdDate: null, status: ['new', 'blinking', 'unknown'], markedAs: 'unmarked', toleranceThreshold: -1 }, ['name', 'test', 'suite', 'app', 'createdDate', 'status.1', 'status.2', 'markedAs', 'toleranceThreshold']],
        [Check, { triage: { confidence: 11, claimedAt: 'bad date' }, changeSig: { vector: ['bad'] } }, ['name', 'test', 'suite', 'app', 'triage.confidence', 'triage.claimedAt', 'changeSig.vector.0']],
        [Baseline, { app: id, snapshootId: 'bad', matchType: 'exact', toleranceThreshold: 101 }, ['name', 'snapshootId', 'matchType', 'toleranceThreshold']],
    ] as const;

    for (const [model, input, expectedErrorPaths] of cases) {
        assert.throws(() => visualRecord(model.modelName, input), (err: unknown) => {
            assert.ok(err instanceof Error && 'errors' in err);
            assert.equal(err.name, 'ValidationError');
            const errors = (err as Error & { errors: Record<string, Error> }).errors;
            for (const path of expectedErrorPaths) {
                assert.ok(Object.hasOwn(errors, path), `${model.modelName} missing error path ${path}: ${Object.keys(errors).join(', ')}`);
            }
            return true;
        });
    }
});

test('patches validate stored fields, preserve untouched columns and represent unsets', () => {
    const stored = { _id: String(id), imghash: 'hash', name: 'Page', vOffset: 1 };
    const patch = visualRecord('VRSSnapshot', { path: undefined, vOffset: '0', unknown: 1 }, stored);
    assert.deepEqual(patch, { path: undefined, vOffset: 0 });
    assert.throws(() => visualRecord('VRSSnapshot', { vOffset: 2 }, { _id: id }), /imghash/);
    assert.throws(() => visualRecord('VRSSnapshot', { name: undefined }, stored), /"name"/);
});

test('native patches cast embedded replacements, arrays and unsets consistently', () => {
    const cases = [
        [App, { name: 'App', triagePolicy: { policy: 'auto', autoAcceptThreshold: 5 } },
            { triagePolicy: { autoAcceptVerdicts: ['noise'] }, retentionDays: '20', unknown: 1 },
            {
                triagePolicy: { policy: 'suggest', autoAcceptThreshold: 9, autoAcceptVerdicts: ['noise'] },
                retentionDays: 20,
            }],
        [Run, { name: 'Run', app: id, ident: 'run', commit: '123' }, { commit: undefined, updatedDate: date },
            { commit: undefined, updatedDate: date }],
        [Test, { name: 'Test', app: id, checks: [] }, { markedAs: 'Accepted', checks: String(id) },
            { markedAs: 'Accepted', checks: [id] }],
        [Check, { name: 'Check', app: id, suite: id, test: id, triage: { pending: true, attempts: 3 } },
            { triage: { confidence: '9', at: date }, status: 'passed', changeSig: null },
            { triage: { confidence: 9, at: date }, status: ['passed'], changeSig: null }],
        [Baseline, { name: 'Baseline', app: id, toleranceThreshold: 42 },
            { toleranceThreshold: '', historySummary: { fromBaselineId: String(id), text: 'Old' } },
            { toleranceThreshold: null, historySummary: { fromBaselineId: String(id), text: 'Old' } }],
    ] as const;

    for (const [model, stored, input, expectedPatch] of cases) {
        const patch = visualRecord(model.modelName, input, stored);
        assert.deepEqual(Object.keys(patch).sort(), Object.keys(expectedPatch).sort(), model.modelName);
        for (const [path, value] of Object.entries(patch)) {
            assert.deepEqual(
                deserialize(serialize({ value })),
                deserialize(serialize({ value: expectedPatch[path as keyof typeof expectedPatch] })),
                `${model.modelName}.${path}`,
            );
        }
    }
});
