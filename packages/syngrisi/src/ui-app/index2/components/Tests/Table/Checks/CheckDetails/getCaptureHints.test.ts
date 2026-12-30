import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureHints } from './getCaptureHints';

const check = { status: ['failed'], baselineId: { _id: 'a' }, browserName: 'Chrome', browserVersion: '130' };
const baseline = { snapshootId: 'a', browserName: 'Chrome', browserVersion: '129' };

test('only failed checks show hints', () => {
    for (const status of ['passed', 'new']) assert.deepEqual(captureHints({ ...check, status }, baseline), []);
});

test('dimension differences use absolute pixel offsets', () => {
    const result = { isSameDimensions: false, dimensionDifference: { width: -10, height: 4 } };
    assert.match(captureHints(check, null, result)[0].title, /10 × 4 px/);
});

test('ignore stale snapshots and versions that cannot be compared', () => {
    assert.deepEqual(captureHints(check, { ...baseline, snapshootId: 'b' }), []);
    assert.deepEqual(captureHints(check, { ...baseline, browserVersion: '130', browserFullVersion: '130.0' }), []);
});

test('version changes use the displayed baseline', () => {
    assert.match(captureHints(check, { ...baseline, snapshootId: { _id: 'a' } })[0].action, /129 → 130/);
});

test('font changes are evidence about the DOM', () => {
    const changes = [{ changedProperties: [{ property: 'font-family' }] }];
    assert.match(captureHints(check, null, null, changes)[0].title, /DOM/);
});

test('comparison errors take priority and omit raw error details', () => {
    const hints = captureHints(check, baseline, { server_error: 'private details' });
    assert.equal(hints.length, 1);
    assert.doesNotMatch(JSON.stringify(hints), /private/);
});

test('threshold fallback requires a measured excess', () => {
    const result = { rawMisMatchPercentage: 2, appliedToleranceThreshold: 2 };
    assert.deepEqual(captureHints(check, null, result), []);
    assert.match(captureHints(check, null, { ...result, appliedToleranceThreshold: 0 })[0].action, /limit 0%/);
});
