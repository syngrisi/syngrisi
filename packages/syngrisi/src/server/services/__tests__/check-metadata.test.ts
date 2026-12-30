import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Check, Run } from '@models';
import { updateItemDate } from '@lib/dbItems/updateItemDate';
import { calculateAcceptedStatus } from '@utils/calculateAcceptedStatus';

test('test acceptance uses only marks, including checks without a mark', async ({ mock }) => {
    let rows: { markedAs?: string }[] = [];
    mock.method(Check, 'find', (filter: unknown, fields: unknown) => {
        assert.deepEqual(filter, { test: 'test-id' });
        assert.deepEqual(fields, { _id: 0, markedAs: 1 });
        return { lean: () => ({ exec: async () => rows }) };
    });
    assert.equal(await calculateAcceptedStatus('test-id'), 'Unaccepted');
    rows = [{}, { markedAs: 'bug' }];
    assert.equal(await calculateAcceptedStatus('test-id'), 'Unaccepted');
    rows = [{}, { markedAs: 'accepted' }];
    assert.equal(await calculateAcceptedStatus('test-id'), 'Partially');
    rows = [{ markedAs: 'accepted' }, { markedAs: 'accepted' }];
    assert.equal(await calculateAcceptedStatus('test-id'), 'Accepted');
});

test('timestamp writes preserve the session for document and scalar IDs without reading the item', async ({ mock }) => {
    const session = {};
    mock.method(Date, 'now', () => 123);
    mock.method(Run, 'findById', () => assert.fail('unexpected read'));
    const write = mock.method(Run, 'updateOne', (filter: unknown, update: unknown, options: { session: unknown }) => {
        assert.deepEqual(filter, { _id: 'run-id' });
        assert.deepEqual(update, { $set: { updatedDate: 123 } });
        assert.equal(options.session, session);
        return { exec: async () => ({ matchedCount: 1 }) };
    });
    await updateItemDate('VRSRun', 'run-id', session);
    await updateItemDate('VRSRun', { _id: 'run-id' }, session);
    await updateItemDate('VRSRun', null, session);
    assert.equal(write.mock.callCount(), 2);
});
