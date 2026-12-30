import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { CheckDocument, TestDocument } from '@models';

interface RecordedFetchCall {
    url: string;
    method: string;
    body: Record<string, unknown>;
}

test('github-status and AI triage services work through mikro-sqlite visual store without Mongoose', async (t) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'syngrisi-visual-integrations-'));
    mkdirSync(join(tempDir, 'images'), { recursive: true });
    mkdirSync(join(tempDir, 'dom'), { recursive: true });
    mkdirSync(join(tempDir, 'jobs'), { recursive: true });

    const overrides: Record<string, string> = {
        SYNGRISI_TEST_MODE: 'true',
        SYNGRISI_LOCAL_DIR: '',
        SYNGRISI_VISUAL_DRIVER: 'mikro-sqlite',
        SYNGRISI_SETTINGS_DRIVER: 'mikro-sqlite',
        SYNGRISI_VISUAL_SQLITE_FILE: join(tempDir, 'visual.sqlite'),
        SYNGRISI_SETTINGS_SQLITE_FILE: join(tempDir, 'settings.sqlite'),
        SYNGRISI_IMAGES_PATH: join(tempDir, 'images') + '/',
        SYNGRISI_DOM_SNAPSHOTS_PATH: join(tempDir, 'dom'),
        SYNGRISI_ADMIN_DATA_JOBS_PATH: join(tempDir, 'jobs'),
        SYNGRISI_DISABLE_LOGS: 'true',
        SYNGRISI_GITHUB_TOKEN: 'gh-test-token',
        SYNGRISI_GITHUB_REPO: 'owner/repo',
        SYNGRISI_PUBLIC_URL: 'http://127.0.0.1:3000',
        SYNGRISI_AI_TRIAGE_PROVIDER_JSON: JSON.stringify({ type: 'fake', model: 'fake-v1' }),
        SYNGRISI_AI_TRIAGE_ENABLED: 'true',
    };
    const previousEnv = Object.entries(overrides).map(([key]) => [key, process.env[key]] as const);
    Object.assign(process.env, overrides);

    const closers: { visual?: () => Promise<void>; settings?: () => Promise<void> } = {};

    t.after(async () => {
        try {
            if (closers.visual) await closers.visual();
        } finally {
            if (closers.settings) await closers.settings();
            for (const [key, value] of previousEnv) {
                if (value === undefined) delete process.env[key];
                else process.env[key] = value;
            }
            rmSync(tempDir, { recursive: true, force: true });
        }
    });

    const { openSettings } = await import('../../lib/AppSettings/openSettings');
    const { appSettings } = await import('@settings');
    const visualStore = await import('../../lib/visual');
    const { App, Check, Run, Snapshot, Suite, Test } = await import('@models');
    const { config } = await import('@config');
    const { githubStatusService } = await import('../github-status.service');
    const { cancelCheck, findUntriagedCheckIds, requeueCheck, triageCheck } = await import('../triage');
    const { triageScheduler } = await import('../../lib/schedulers/triageScheduler');
    t.mock.method(triageScheduler, 'kick', () => {});

    const settings = await openSettings({
        driver: 'mikro-sqlite',
        mongoUri: '',
        sqliteFile: overrides.SYNGRISI_SETTINGS_SQLITE_FILE,
        testMode: true,
    });
    assert.ok(settings);
    closers.settings = () => settings.close();
    await appSettings.init(settings.store);
    await appSettings.loadInitialFromFile();
    await appSettings.set('ai_triage_provider', { type: 'fake', model: 'fake-v1', fakeVerdict: 'uncertain' });

    await visualStore.openVisual('');
    const store = visualStore.visual;
    assert.ok(store);
    closers.visual = () => store.close();

    const failMongoose = (): never => assert.fail('Mongoose must not be used when visual is active');
    t.mock.method(Test, 'find', failMongoose);
    t.mock.method(Check, 'findById', failMongoose);
    t.mock.method(Check, 'find', failMongoose);
    t.mock.method(Check, 'findOneAndUpdate', failMongoose);
    t.mock.method(App, 'findById', failMongoose);
    t.mock.method(App, 'find', failMongoose);

    await t.test('githubStatusService.notifyRunStatus aggregates tests from visual store and posts commit status', async (st) => {
        const ghApp = await store.insert(App, { name: 'gh-status-app' });
        const run = await store.insert(Run, {
            name: 'gh-run',
            app: ghApp._id,
            ident: 'gh-run-ident-1',
            commit: 'abc1234',
        });
        await store.insert(Test, { name: 'test-passed', app: ghApp._id, run: run._id, status: 'Passed' });
        await store.insert(Test, { name: 'test-failed', app: ghApp._id, run: run._id, status: 'Failed' });
        await store.insert(Test, { name: 'test-new', app: ghApp._id, run: run._id, status: 'New' });

        const fetchCalls: RecordedFetchCall[] = [];
        type FetchParams = Parameters<typeof globalThis.fetch>;
        type FetchReturn = ReturnType<typeof globalThis.fetch>;
        st.mock.method(globalThis, 'fetch', async (...args: FetchParams): FetchReturn => {
            const [input, init] = args;
            const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
            const bodyText = typeof init?.body === 'string' ? init.body : '';
            const body = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
            fetchCalls.push({
                url,
                method: init?.method ?? 'GET',
                body,
            });
            return new Response(JSON.stringify({ state: 'ok' }), { status: 201 });
        });

        await githubStatusService.notifyRunStatus(run);

        assert.equal(fetchCalls.length, 1);
        assert.equal(fetchCalls[0].method, 'POST');
        assert.ok(fetchCalls[0].url.endsWith('/repos/owner/repo/statuses/abc1234'));
        assert.equal(fetchCalls[0].body.state, 'failure');
        assert.equal(fetchCalls[0].body.description, '1 passed, 1 failed, 1 new');
    });

    await t.test('AI triage claims, classifies, cancels, and requeues checks in visual store', async () => {
        const writePngSnapshot = async (name: string) => {
            const png = new PNG({ width: 1, height: 1 });
            png.data.set([255, 0, 0, 255], 0);
            const filename = `${name}.png`;
            writeFileSync(join(config.defaultImagesPath, filename), PNG.sync.write(png));
            return store.insert(Snapshot, { name, filename, imghash: `hash-${name}` });
        };

        const baseline = await writePngSnapshot('triage-baseline');
        const actual = await writePngSnapshot('triage-actual');
        const diff = await writePngSnapshot('triage-diff');

        const triageApp = await store.insert(App, { name: 'triage-app', triageEnabled: true });
        const suite = await store.insert(Suite, { name: 'triage-suite', app: triageApp._id });
        const triageTest = await store.insert(Test, {
            name: 'triage-test',
            app: triageApp._id,
            suite: suite._id,
            status: 'Failed',
        });
        const check = await store.insert(Check, {
            name: 'triage-check',
            app: triageApp._id,
            suite: suite._id,
            test: triageTest._id,
            status: ['failed'],
            baselineId: baseline._id,
            actualSnapshotId: actual._id,
            diffId: diff._id,
        });

        const claimedFirst = await findUntriagedCheckIds(5);
        assert.deepEqual(claimedFirst, [String(check._id)]);
        const claimedSecond = await findUntriagedCheckIds(5);
        assert.deepEqual(claimedSecond, []);

        const triageResult = await triageCheck(String(check._id));
        assert.equal(triageResult.verdict, 'uncertain');
        assert.equal(triageResult.model, 'fake-v1');

        const triagedCheck: CheckDocument | null = await store.one(Check, { _id: check._id });
        assert.equal(triagedCheck?.triage?.verdict, 'uncertain');
        assert.equal(triagedCheck?.triage?.model, 'fake-v1');

        const triagedTest: TestDocument | null = await store.one(Test, { _id: triageTest._id });
        assert.equal(triagedTest?.worstTriageVerdict, 'uncertain');

        const cancelledResult = await cancelCheck(String(check._id));
        assert.equal(cancelledResult.verdict, 'cancelled');
        const cancelledCheck: CheckDocument | null = await store.one(Check, { _id: check._id });
        assert.equal(cancelledCheck?.triage?.verdict, 'cancelled');
        const cancelledTest: TestDocument | null = await store.one(Test, { _id: triageTest._id });
        assert.equal(cancelledTest?.worstTriageVerdict, 'cancelled');

        const requeuedResult = await requeueCheck(String(check._id));
        assert.equal(requeuedResult.pending, true);
        assert.equal(requeuedResult.verdict, undefined);
        const requeuedCheckDoc: CheckDocument | null = await store.one(Check, { _id: check._id });
        assert.equal(requeuedCheckDoc?.triage?.pending, true);
        assert.equal(requeuedCheckDoc?.triage?.verdict, undefined);
        const requeuedTest: TestDocument | null = await store.one(Test, { _id: triageTest._id });
        assert.equal(requeuedTest?.worstTriageVerdict, undefined);

        const reclaimed = await findUntriagedCheckIds(5);
        assert.deepEqual(reclaimed, [String(check._id)]);
    });
});
