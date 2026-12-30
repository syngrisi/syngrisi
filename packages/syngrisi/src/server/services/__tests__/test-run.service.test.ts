import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ObjectId } from '@mikro-orm/mongodb';

const tmpDir = mkdtempSync(join(tmpdir(), 'syngrisi-test-run-'));
const savedEnv = {
    SYNGRISI_LOCAL_DIR: process.env.SYNGRISI_LOCAL_DIR,
    SYNGRISI_TEST_MODE: process.env.SYNGRISI_TEST_MODE,
    SYNGRISI_VISUAL_DRIVER: process.env.SYNGRISI_VISUAL_DRIVER,
    SYNGRISI_VISUAL_SQLITE_FILE: process.env.SYNGRISI_VISUAL_SQLITE_FILE,
    SYNGRISI_DISABLE_LOGS: process.env.SYNGRISI_DISABLE_LOGS,
};

process.env.SYNGRISI_LOCAL_DIR = '';
process.env.SYNGRISI_TEST_MODE = 'true';
process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-sqlite';
process.env.SYNGRISI_VISUAL_SQLITE_FILE = join(tmpDir, 'visual.sqlite');
process.env.SYNGRISI_DISABLE_LOGS = 'true';

let visualModule: typeof import('@lib/visual');
let models: typeof import('@models');
let endSession: typeof import('../test-run.service')['endSession'];
let webhookService: typeof import('../webhook.service')['webhookService'];

before(async () => {
    visualModule = await import('@lib/visual');
    models = await import('@models');
    ({ endSession } = await import('../test-run.service'));
    ({ webhookService } = await import('../webhook.service'));
    await visualModule.openVisual('');
});

after(async () => {
    try {
        await visualModule?.visual?.close();
    } finally {
        for (const [key, value] of Object.entries(savedEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('endSession derives the test result from the last check status read', async (t) => {
    const store = visualModule.requireVisual();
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
            const testDoc = await store.insert(models.Test, {
                name: `Session-${name}`,
                app: new ObjectId(),
            });
            let read = 0;
            const waits: number[] = [];
            mock.method(globalThis, 'setTimeout', (callback: () => void, delay: number) => {
                waits.push(delay);
                callback();
            });
            mock.method(store, 'many', async (model: { modelName: string }, filter: unknown, _sort: unknown, fields: unknown) => {
                assert.equal(model.modelName, 'VRSCheck');
                assert.deepEqual(filter, { test: testDoc.id });
                assert.deepEqual(fields, ['status']);
                assert.ok(read < reads.length, 'unexpected status read');
                return reads[read++].map((value) => ({ status: [value] }));
            });
            mock.method(Date, 'now', () => 123);
            const patchSpy = mock.method(store, 'patch');
            const webhook = mock.method(webhookService, 'triggerWebhooks', async () => {});

            const result = await endSession(testDoc.id, 'tester');
            assert.equal(String(result._id), testDoc.id);
            const stored = await store.one(models.Test, { _id: testDoc.id });
            assert.equal(stored?.status, status);
            assert.equal(stored?.blinking, blinking);
            assert.equal(patchSpy.mock.callCount(), 1);
            assert.deepEqual(patchSpy.mock.calls[0].arguments[2], { status, blinking, updatedDate: 123 });
            assert.equal(read, reads.length);
            assert.deepEqual(waits, Array(reads.length - 1).fill(700));
            assert.deepEqual(webhook.mock.calls.map(({ arguments: args }) => args), [['test.finished', result]]);
        });
    }
});
