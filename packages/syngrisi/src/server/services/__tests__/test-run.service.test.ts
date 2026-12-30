import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Check, Test } from '@models';
import { endSession } from '../test-run.service';
import { webhookService } from '../webhook.service';

test('endSession derives the test result from the last check status read', async (t) => {
    const cases: { name: string; reads: string[][]; status: string; blinking: number }[] = [
        { name: 'completed checks finish immediately', reads: [['blinking', 'new']], status: 'Passed', blinking: 1 },
        { name: 'mixed pending checks can finish later', reads: [['passed', 'pending'], ['passed', 'failed']], status: 'Failed', blinking: 0 },
        { name: 'an initially empty session can receive a check', reads: [[], ['new']], status: 'New', blinking: 0 },
        { name: 'a check can finish on the final read', reads: [...Array(6).fill(['pending']), ['blinking']], status: 'Passed', blinking: 1 },
        { name: 'an empty session uses the full retry budget', reads: Array(7).fill([]), status: 'New', blinking: 0 },
        { name: 'a pending session uses the full retry budget', reads: Array(7).fill(['pending']), status: 'not set', blinking: 0 },
        { name: 'mixed checks retain completed results on timeout', reads: Array(7).fill(['blinking', 'pending']), status: 'Passed', blinking: 1 },
    ];

    for (const { name, reads, status, blinking } of cases) {
        await t.test(name, async ({ mock }) => {
            let read = 0;
            const waits: number[] = [];
            mock.method(globalThis, 'setTimeout', (callback: () => void, delay: number) => {
                waits.push(delay);
                callback();
            });
            mock.method(Check, 'find', (filter: unknown, projection: unknown) => {
                assert.deepEqual(filter, { test: 'test-id' });
                assert.deepEqual(projection, { _id: 0, status: 1 });
                return {
                    lean: () => ({
                        exec: async () => {
                            assert.ok(read < reads.length, 'unexpected status read');
                            return reads[read++].map((value) => ({ status: [value] }));
                        },
                    }),
                };
            });
            mock.method(Date, 'now', () => 123);
            const result = { _id: 'test-id' };
            mock.method(Test, 'findByIdAndUpdate', (id: string, update: object) => {
                assert.equal(id, 'test-id');
                assert.deepEqual(update, { status, blinking, updatedDate: 123 }, 'test status update');
                return { exec: async () => ({ save: async () => {}, toObject: () => result }) };
            });
            const webhook = mock.method(webhookService, 'triggerWebhooks', async () => {});

            assert.deepEqual(await endSession('test-id', 'tester'), result);
            assert.equal(read, reads.length);
            assert.deepEqual(waits, Array(reads.length - 1).fill(700));
            assert.deepEqual(webhook.mock.calls.map(({ arguments: args }) => args), [['test.finished', result]]);
        });
    }
});
