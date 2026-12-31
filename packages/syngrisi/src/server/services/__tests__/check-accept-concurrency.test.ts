import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ObjectId } from '@mikro-orm/mongodb';
import type { RequestUser } from '@root/src/types';

const tmpDir = mkdtempSync(join(tmpdir(), 'syngrisi-check-accept-concurrency-'));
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
let checkService: typeof import('../check.service');
let ApiErrorClass: typeof import('@utils/ApiError')['default'];

before(async () => {
    visualModule = await import('@lib/visual');
    models = await import('@models');
    checkService = await import('../check.service');
    ({ default: ApiErrorClass } = await import('@utils/ApiError'));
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

async function seedCheckFixture(suffix: string) {
    const store = visualModule.requireVisual();
    const userId = new ObjectId();
    const user = { _id: userId, username: `reviewer-${suffix}` } as unknown as RequestUser;

    const app = await store.insert(models.App, { name: `ConcurrencyApp-${suffix}` });
    const suite = await store.insert(models.Suite, { name: `Suite-${suffix}`, app: app._id });
    const run = await store.insert(models.Run, {
        name: `Run-${suffix}`,
        ident: `run-ident-${suffix}-${Date.now()}`,
        app: app._id,
    });

    const ident = {
        name: `Checkout-${suffix}`,
        viewport: '1280x800',
        browserName: 'chromium',
        os: 'linux',
        app: app._id,
        branch: 'main',
    };

    const snapV1 = new ObjectId();
    const snapV2 = new ObjectId();
    const snapV3 = new ObjectId();

    const baselineV1 = await store.insert(models.Baseline, {
        ...ident,
        snapshootId: snapV1,
        markedAs: 'accepted',
        markedById: userId,
        markedByUsername: user.username,
        createdDate: new Date(Date.now() - 10_000),
        lastMarkedDate: new Date(Date.now() - 10_000),
    });

    const createCheckWithTest = async (actualSnapId: ObjectId, label: string) => {
        const testDoc = await store.insert(models.Test, {
            name: `Test-${suffix}-${label}`,
            browserName: ident.browserName,
            browserVersion: '130',
            viewport: ident.viewport,
            os: ident.os,
            branch: ident.branch,
            app: app._id,
            suite: suite._id,
            run: run._id,
            startDate: new Date(),
            updatedDate: new Date(),
            status: 'Failed',
            markedAs: 'Unaccepted',
        });
        const checkDoc = await store.insert(models.Check, {
            ...ident,
            test: testDoc._id,
            suite: suite._id,
            run: run._id,
            baselineId: snapV1,
            actualSnapshotId: actualSnapId,
            status: ['failed'],
            failReasons: ['different_images'],
            createdDate: new Date(),
            updatedDate: new Date(),
        });
        return checkDoc;
    };

    return {
        store,
        user,
        ident,
        snapV1,
        snapV2,
        snapV3,
        baselineV1,
        createCheckWithTest,
    };
}

test('accept without expectedBaselineId succeeds even after baseline advances (backward compatibility)', async () => {
    const { store, user, ident, snapV2, snapV3, createCheckWithTest } = await seedCheckFixture('legacy');
    const checkA = await createCheckWithTest(snapV2, 'A');
    const checkB = await createCheckWithTest(snapV3, 'B');

    await visualModule.visualWrite(() => checkService.accept(String(checkA._id), snapV2.toHexString(), user));
    await delay(5);

    const acceptedB = await visualModule.visualWrite(() => checkService.accept(String(checkB._id), snapV3.toHexString(), user));
    assert.equal(acceptedB.markedAs, 'accepted');
    assert.equal(acceptedB.isCurrentlyAccepted, true);

    const latest = await store.one(models.Baseline, { ...ident, markedAs: 'accepted' }, { createdDate: -1 });
    assert.equal(String(latest?.snapshootId), snapV3.toHexString());
});

test('accept with matching expectedBaselineId succeeds', async () => {
    const { store, user, ident, snapV1, snapV2, createCheckWithTest } = await seedCheckFixture('match');
    const checkA = await createCheckWithTest(snapV2, 'A');

    const accepted = await visualModule.visualWrite(() =>
        checkService.accept(String(checkA._id), snapV2.toHexString(), user, snapV1.toHexString()),
    );
    assert.equal(accepted.markedAs, 'accepted');
    assert.equal(accepted.isCurrentlyAccepted, true);

    const latest = await store.one(models.Baseline, { ...ident, markedAs: 'accepted' }, { createdDate: -1 });
    assert.equal(String(latest?.snapshootId), snapV2.toHexString());
});

test('accept with stale expectedBaselineId rejects with 409 and preserves latest baseline', async () => {
    const { store, user, ident, snapV1, snapV2, snapV3, createCheckWithTest } = await seedCheckFixture('stale');
    const checkA = await createCheckWithTest(snapV2, 'A');
    const checkB = await createCheckWithTest(snapV3, 'B');

    // Reviewer A accepts Check A first, advancing the active baseline from snapV1 to snapV2.
    await visualModule.visualWrite(() =>
        checkService.accept(String(checkA._id), snapV2.toHexString(), user, snapV1.toHexString()),
    );
    await delay(5);

    // Reviewer B tries to accept Check B while still expecting snapV1.
    await assert.rejects(
        () => visualModule.visualWrite(() =>
            checkService.accept(String(checkB._id), snapV3.toHexString(), user, snapV1.toHexString()),
        ),
        (err: unknown) => {
            assert.ok(err instanceof ApiErrorClass, 'expected an ApiError');
            assert.equal(err.statusCode, 409);
            assert.match(err.message, /active baseline changed/i);
            return true;
        },
    );

    const latest = await store.one(models.Baseline, { ...ident, markedAs: 'accepted' }, { createdDate: -1 });
    assert.equal(String(latest?.snapshootId), snapV2.toHexString());

    const reloadedCheckB = await store.one(models.Check, { _id: checkB._id });
    assert.equal(reloadedCheckB?.markedAs, undefined);
    assert.deepEqual(reloadedCheckB?.status, ['failed']);
});
