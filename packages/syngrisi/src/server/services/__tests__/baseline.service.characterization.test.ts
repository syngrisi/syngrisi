import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObjectId } from '@mikro-orm/mongodb';

const tmpDir = mkdtempSync(join(tmpdir(), 'syngrisi-baseline-char-'));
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
let baselineService: typeof import('../baseline.service');

before(async () => {
    visualModule = await import('@lib/visual');
    models = await import('@models');
    baselineService = await import('../baseline.service');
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

// --- isBaselineValid ---

const REQUIRED_KEYS = [
    'name', 'app', 'branch', 'browserName', 'viewport', 'os',
    'createdDate', 'lastMarkedDate', 'markedAs', 'markedById', 'markedByUsername', 'snapshootId',
];

const makeValidBaseline = () => ({
    name: 'a-check',
    app: new ObjectId(),
    branch: 'main',
    browserName: 'chromium',
    viewport: '1280x720',
    os: 'darwin',
    createdDate: new Date(),
    lastMarkedDate: new Date(),
    markedAs: 'accepted',
    markedById: new ObjectId(),
    markedByUsername: 'u',
    snapshootId: new ObjectId(),
} as any);

test('isBaselineValid returns true when every required key is present', () => {
    assert.equal(baselineService.isBaselineValid(makeValidBaseline()), true);
});

for (const key of REQUIRED_KEYS) {
    test(`isBaselineValid returns false when '${key}' is missing`, () => {
        const baseline = makeValidBaseline();
        delete baseline[key];
        assert.equal(baselineService.isBaselineValid(baseline), false);
    });
}

// --- updateCheckParamsFromBaseline ---

test('updateCheckParamsFromBaseline maps baseline fields onto a copy of params, leaving the input untouched', () => {
    const snapshotId = new ObjectId();
    const lastMarkedDate = new Date('2026-01-01T00:00:00.000Z');
    const baseline = {
        snapshootId: snapshotId,
        markedAs: 'accepted',
        lastMarkedDate,
        markedByUsername: 'alice',
    } as any;
    const params = { name: 'a-check', failReasons: [] } as any;

    const updated = baselineService.updateCheckParamsFromBaseline(params, baseline);

    assert.equal(updated.baselineId, snapshotId.toString());
    assert.equal(updated.markedAs, 'accepted');
    assert.equal(updated.markedDate, lastMarkedDate.toString());
    assert.equal(updated.markedByUsername, 'alice');
    assert.equal((params as any).baselineId, undefined);
    assert.equal((params as any).markedAs, undefined);
    assert.notEqual(updated, params);
});

// --- promoteRun guard branches ---

test('promoteRun throws NOT_FOUND when the run does not exist', async () => {
    await assert.rejects(
        () => baselineService.promoteRun({ runId: new ObjectId().toHexString(), user: { _id: 'u1', username: 'u' } }),
        (err: any) => {
            assert.equal(err.statusCode, 404);
            assert.match(err.message, /run not found/);
            return true;
        },
    );
});

test('promoteRun throws NOT_FOUND when the run exists but its app does not', async () => {
    const store = visualModule.requireVisual();
    const missingAppId = new ObjectId();
    const run = await store.insert(models.Run, {
        name: 'Orphan Run',
        ident: `orphan-run-${Date.now()}`,
        app: missingAppId,
    });

    await assert.rejects(
        () => baselineService.promoteRun({ runId: run.id, user: { _id: 'u1', username: 'u' } }),
        (err: any) => {
            assert.equal(err.statusCode, 404);
            assert.match(err.message, /app not found/);
            return true;
        },
    );
});

test('promoteRun throws BAD_REQUEST when the app has no mainBranch configured', async () => {
    const store = visualModule.requireVisual();
    const app = await store.insert(models.App, { name: `NoMainBranch-${Date.now()}` });
    const run = await store.insert(models.Run, {
        name: 'Run Without Main Branch',
        ident: `run-no-main-${Date.now()}`,
        app: app._id,
    });

    await assert.rejects(
        () => baselineService.promoteRun({ runId: run.id, user: { _id: 'u1', username: 'u' } }),
        (err: any) => {
            assert.equal(err.statusCode, 400);
            assert.match(err.message, /project has no main branch configured/);
            return true;
        },
    );
});

test('promotion preserves browser versions without adding them to the identity', async (t) => {
    const store = visualModule.requireVisual();
    const appId = new ObjectId();
    const snapshootId = new ObjectId();
    const source = await store.insert(models.Baseline, {
        ...makeValidBaseline(),
        name: `promo-check-${Date.now()}`,
        app: appId,
        browserVersion: '130',
        browserFullVersion: '130.0.1',
        snapshootId,
    });

    const ensureSpy = t.mock.method(store, 'ensure');
    await baselineService.promoteBaselines({
        appId: appId.toHexString(),
        fromBranch: 'main',
        toBranch: 'release',
        user: { _id: new ObjectId().toHexString(), username: 'u' },
    });

    assert.equal(ensureSpy.mock.callCount(), 1);
    const [, filter, defaults] = ensureSpy.mock.calls[0].arguments;
    for (const field of ['browserVersion', 'browserFullVersion'] as const) {
        assert.equal(field in filter, false);
        assert.equal(defaults[field], source[field]);
    }

    const promoted = await store.one(models.Baseline, {
        app: appId,
        branch: 'release',
        name: source.name,
        snapshootId,
    });
    assert.ok(promoted);
    assert.equal(promoted.browserVersion, '130');
    assert.equal(promoted.browserFullVersion, '130.0.1');
});
