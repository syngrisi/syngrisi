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

test('vertical shift stabilization emits offset and method hint', () => {
    const hints = captureHints(check, null, { vOffset: -48, stabMethod: 'downup' });
    assert.equal(hints.length, 1);
    assert.equal(hints[0].title, 'Vertical shift detected (ΔY 48 px)');
    assert.match(hints[0].action, /Comparison stabilized a vertical offset \(downup\)/);

    const methodOnly = captureHints(check, null, { vOffset: 0, stabMethod: 'updown' });
    assert.equal(methodOnly[0].title, 'Vertical shift detected');
    assert.match(methodOnly[0].action, /\(updown\)/);
});

test('fallback branch provenance warns that accept stays on current branch', () => {
    const branchCheck = { ...check, branch: 'feature/pay' };
    const branchBaseline = { snapshootId: 'a', browserName: 'Chrome', browserVersion: '130', branch: 'main' };
    const hints = captureHints(branchCheck, branchBaseline);
    assert.equal(hints.length, 1);
    assert.equal(hints[0].title, 'Compared against fallback branch');
    assert.match(hints[0].action, /main → feature\/pay/);
    assert.match(hints[0].action, /creates a baseline on "feature\/pay" without modifying "main"/);

    assert.deepEqual(captureHints(branchCheck, { ...branchBaseline, branch: 'feature/pay' }), []);
});

test('unknown font inventory hint appears when environment changed without DOM changes and is suppressed when DOM changes are supplied', () => {
    const withoutDom = captureHints(check, { ...baseline, snapshootId: 'a' });
    assert.equal(withoutDom[0].title, 'Browser version changed');
    assert.equal(withoutDom[1].title, 'Font inventory unknown');
    assert.match(withoutDom[1].action, /document\.fonts\.ready/);

    const withEmptyDomChanges = captureHints(check, { ...baseline, snapshootId: 'a' }, null, []);
    assert.equal(withEmptyDomChanges.length, 1);
    assert.equal(withEmptyDomChanges[0].title, 'Browser version changed');
});
