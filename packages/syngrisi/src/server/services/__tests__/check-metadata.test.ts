import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ObjectId } from '@mikro-orm/mongodb';

const tmpDir = mkdtempSync(join(tmpdir(), 'syngrisi-check-metadata-'));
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
let updateItemDate: typeof import('@lib/dbItems/updateItemDate')['updateItemDate'];
let calculateAcceptedStatus: typeof import('@utils/calculateAcceptedStatus')['calculateAcceptedStatus'];

before(async () => {
    visualModule = await import('@lib/visual');
    models = await import('@models');
    ({ updateItemDate } = await import('@lib/dbItems/updateItemDate'));
    ({ calculateAcceptedStatus } = await import('@utils/calculateAcceptedStatus'));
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

test('test acceptance uses only marks, including checks without a mark', async ({ mock }) => {
    const store = visualModule.requireVisual();
    const testId = new ObjectId().toHexString();
    let rows: { markedAs?: string }[] = [];

    mock.method(store, 'many', async (model: { modelName: string }, filter: unknown, _sort: unknown, fields: unknown) => {
        assert.equal(model.modelName, 'VRSCheck');
        assert.deepEqual(filter, { test: testId });
        assert.deepEqual(fields, ['markedAs']);
        return rows;
    });

    assert.equal(await calculateAcceptedStatus(testId), 'Unaccepted');
    rows = [{}, { markedAs: 'bug' }];
    assert.equal(await calculateAcceptedStatus(testId), 'Unaccepted');
    rows = [{}, { markedAs: 'accepted' }];
    assert.equal(await calculateAcceptedStatus(testId), 'Partially');
    rows = [{ markedAs: 'accepted' }, { markedAs: 'accepted' }];
    assert.equal(await calculateAcceptedStatus(testId), 'Accepted');
});

test('timestamp writes update VisualStore for document and scalar IDs without reading the item', async ({ mock }) => {
    const store = visualModule.requireVisual();
    const app = await store.insert(models.App, { name: 'CheckMetaApp' });
    const run = await store.insert(models.Run, {
        name: 'CheckMetaRun',
        ident: 'check-meta-run-1',
        app: app._id,
        updatedDate: new Date(0),
    });

    mock.method(Date, 'now', () => 123);
    mock.method(store, 'one', () => assert.fail('unexpected read'));
    const patchSpy = mock.method(store, 'patch');

    await updateItemDate('VRSRun', run.id);
    await updateItemDate('VRSRun', { _id: run._id });
    await updateItemDate('VRSRun', null);

    assert.equal(patchSpy.mock.callCount(), 2);
    assert.equal(patchSpy.mock.calls[0].arguments[0].modelName, 'VRSRun');
    assert.equal(String(patchSpy.mock.calls[0].arguments[1]), run.id);
    assert.deepEqual(patchSpy.mock.calls[0].arguments[2], { updatedDate: new Date(123) });
});
