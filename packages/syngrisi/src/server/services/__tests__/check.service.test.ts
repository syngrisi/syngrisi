import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from '@mikro-orm/mongodb';
import { collectCheckSnapshotIds } from '../check.service';

test('collectCheckSnapshotIds includes actual and diff when baselineId is absent', () => {
    const actualId = new ObjectId();
    const diffId = new ObjectId();
    const ids = collectCheckSnapshotIds({ actualSnapshotId: actualId, diffId } as any);
    assert.deepEqual(ids, [actualId.toString(), diffId.toString()]);
});

test('collectCheckSnapshotIds includes all three in baseline/actual/diff order', () => {
    const baselineId = new ObjectId();
    const actualId = new ObjectId();
    const diffId = new ObjectId();
    const ids = collectCheckSnapshotIds({ baselineId, actualSnapshotId: actualId, diffId } as any);
    assert.deepEqual(ids, [baselineId.toString(), actualId.toString(), diffId.toString()]);
});

test('collectCheckSnapshotIds returns empty when no snapshot ids are present', () => {
    assert.deepEqual(collectCheckSnapshotIds({} as any), []);
});
