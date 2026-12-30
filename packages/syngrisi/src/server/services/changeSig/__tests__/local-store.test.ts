import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Types } from 'mongoose';
import { PNG } from 'pngjs';
import type { CheckDocument } from '@models';

test('local similarity computes, ranks, and stores descriptors in SQLite', async () => {
    const root = await mkdtemp(join(tmpdir(), 'syngrisi-change-sig-'));
    const overrides = {
        SYNGRISI_LOCAL_DIR: '',
        SYNGRISI_TEST_MODE: 'true',
        SYNGRISI_VISUAL_DRIVER: 'mikro-sqlite',
        SYNGRISI_VISUAL_SQLITE_FILE: join(root, 'visual.sqlite'),
        SYNGRISI_IMAGES_PATH: join(root, 'images'),
        SYNGRISI_DOM_SNAPSHOTS_PATH: join(root, 'dom'),
        SYNGRISI_ADMIN_DATA_JOBS_PATH: join(root, 'jobs'),
        SYNGRISI_DISABLE_LOGS: 'true',
    };
    const previousEnv = Object.entries(overrides).map(([key]) => [key, process.env[key]] as const);
    Object.assign(process.env, overrides);

    try {
        const { App, Check, Snapshot } = await import('@models');
        const visualStore = await import('../../../lib/visual');
        const { config } = await import('@config');
        const { computeForId, findChecksNeedingSig, findSimilar } = await import('..');
        await visualStore.openVisual('');
        const store = visualStore.visual;
        assert.ok(store);

        try {
            const snapshot = async (name: string, red: number, green: number, blue: number) => {
                const png = new PNG({ width: 8, height: 8 });
                for (let offset = 0; offset < png.data.length; offset += 4) {
                    png.data.set([red, green, blue, 255], offset);
                }
                const filename = `${name}.png`;
                await writeFile(join(config.defaultImagesPath, filename), PNG.sync.write(png));
                return store.save(new Snapshot({ name, filename, imghash: name }));
            };
            const baseline = await snapshot('baseline', 220, 20, 20);
            const actual = await snapshot('actual', 20, 200, 20);
            const diff = await snapshot('diff', 255, 0, 255);
            const app = await store.save(new App({ name: 'similarity', changeSimGate: 0.1 }));
            const params = {
                app: app._id,
                test: new Types.ObjectId(),
                suite: new Types.ObjectId(),
                run: new Types.ObjectId(),
                status: ['failed'],
                baselineId: baseline._id,
                actualSnapshotId: actual._id,
                diffId: diff._id,
            };
            const query = await store.save(new Check({ ...params, name: 'query' }));
            const sibling = await store.save(new Check({ ...params, name: 'sibling' }));
            const otherRun = await store.save(new Check({ ...params, run: new Types.ObjectId(), name: 'other run' }));
            await store.save(new Check({ ...params, status: ['passed'], name: 'passed' }));
            await store.save(new Check({ ...params, diffId: undefined, name: 'no diff' }));

            assert.deepEqual(await findChecksNeedingSig(0), []);
            const first = await findChecksNeedingSig(1);
            assert.equal(first.length, 1);
            const claimed = [...first, ...await findChecksNeedingSig(10)];
            assert.deepEqual(new Set(claimed), new Set([query.id, sibling.id, otherRun.id]));
            assert.deepEqual(await findChecksNeedingSig(10), []);

            await store.patch(Check, query.id, { changeSig: { claimedAt: new Date(0) } });
            assert.deepEqual(await findChecksNeedingSig(1), [query.id]);
            const result = await findSimilar(query.id);
            assert.equal(result.gate, 0.1);
            assert.deepEqual(result.results.map(row => [row.checkId, row.score]), [[sibling.id, 1]]);
            for (const id of [query.id, sibling.id]) {
                const saved: CheckDocument | null = await store.one(Check, { _id: id });
                assert.ok(saved?.changeSig);
                assert.ok(saved.changeSig.vector.some(value => value > 0));
                assert.equal(saved.changeSig.claimedAt, undefined);
            }
            assert.equal((await computeForId(otherRun.id)).failed, false);
            assert.deepEqual(await findChecksNeedingSig(10), []);
        } finally {
            await store.close();
        }
    } finally {
        for (const [key, value] of previousEnv) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        await rm(root, { recursive: true, force: true });
    }
});
