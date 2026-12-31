import assert from 'node:assert/strict';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import type { ActiveMongoDb } from '../../../server/lib/mongoStorage';

let suiteRoot = '';
let testImagesDir = '';
let originalImagesPath = '';

let configModule: typeof import('../../../server/config');
let mongoStorageModule: typeof import('../../../server/lib/mongoStorage');
let snapshotFileServiceModule: typeof import('../../../server/services/snapshot-file.service');
let orphanTaskModule: typeof import('../handle-orphan-files.task');
let outputWriterModule: typeof import('../../lib/output-writer');

function createFakeMongoDb(options: {
    initialFilenames?: string[];
    onFindOne?: (query: Record<string, unknown>) => Promise<{ _id: string } | null>;
}): ActiveMongoDb {
    const initialFilenames = options.initialFilenames ?? [];
    return {
        collection(name: string) {
            if (name !== 'vrssnapshots') {
                throw new Error(`Unexpected collection: ${name}`);
            }
            return {
                find() {
                    return {
                        async *[Symbol.asyncIterator]() {
                            for (const filename of initialFilenames) {
                                yield { filename };
                            }
                        },
                    };
                },
                async findOne(query: Record<string, unknown>) {
                    if (options.onFindOne) {
                        return options.onFindOne(query);
                    }
                    const filename = typeof query.filename === 'string' ? query.filename : '';
                    return initialFilenames.includes(filename) ? { _id: filename } : null;
                },
            };
        },
    } as unknown as ActiveMongoDb;
}

async function exists(filePath: string): Promise<boolean> {
    try {
        await fsp.access(filePath);
        return true;
    } catch {
        return false;
    }
}

before(async () => {
    suiteRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'syngrisi-orphan-race-'));
    process.env.SYNGRISI_DISABLE_LOGS = 'true';
    if (!process.env.SYNGRISI_IMAGES_PATH) {
        process.env.SYNGRISI_IMAGES_PATH = path.join(suiteRoot, 'default-images');
    }
    if (!process.env.SYNGRISI_TMP_DIR) {
        process.env.SYNGRISI_TMP_DIR = path.join(suiteRoot, 'tmp');
    }
    if (!process.env.SYNGRISI_ADMIN_DATA_JOBS_PATH) {
        process.env.SYNGRISI_ADMIN_DATA_JOBS_PATH = path.join(suiteRoot, 'jobs');
    }

    configModule = await import('../../../server/config');
    mongoStorageModule = await import('../../../server/lib/mongoStorage');
    snapshotFileServiceModule = await import('../../../server/services/snapshot-file.service');
    orphanTaskModule = await import('../handle-orphan-files.task');
    outputWriterModule = await import('../../lib/output-writer');

    originalImagesPath = configModule.config.defaultImagesPath;
});

beforeEach(async () => {
    testImagesDir = await fsp.mkdtemp(path.join(suiteRoot, 'case-'));
    configModule.config.defaultImagesPath = testImagesDir;
});

afterEach(async () => {
    mongoStorageModule.registerVisualMongoDb(null);
    snapshotFileServiceModule.unmarkStagingSnapshotFile('inflight.png');
    if (originalImagesPath) {
        configModule.config.defaultImagesPath = originalImagesPath;
    }
    if (testImagesDir) {
        await fsp.rm(testImagesDir, { recursive: true, force: true });
        testImagesDir = '';
    }
});

after(async () => {
    if (suiteRoot) {
        await fsp.rm(suiteRoot, { recursive: true, force: true });
    }
});

test('dryRun reports unreferenced files immediately regardless of age and deletes nothing', async () => {
    const freshPath = path.join(testImagesDir, 'brand-new.png');
    await fsp.writeFile(freshPath, Buffer.from('png-data'));

    mongoStorageModule.registerVisualMongoDb(createFakeMongoDb({ initialFilenames: [] }));
    const output = new outputWriterModule.MockOutputWriter();

    await orphanTaskModule.handleOrphanFilesTask({ dryRun: true }, output);

    const text = output.getOutput();
    assert.match(text, /Orphan files \(not referenced\)\s*\|\s*1/);
    assert.match(text, /DRY RUN MODE/);
    assert.equal(await exists(freshPath), true);
});

test('execute with minAgeMs preserves fresh unreferenced PNG while deleting stale orphan PNG', async () => {
    const freshPath = path.join(testImagesDir, 'fresh-orphan.png');
    const stalePath = path.join(testImagesDir, 'stale-orphan.png');
    await fsp.writeFile(freshPath, Buffer.from('fresh'));
    await fsp.writeFile(stalePath, Buffer.from('stale'));

    const staleTime = new Date(Date.now() - 120_000);
    await fsp.utimes(stalePath, staleTime, staleTime);

    mongoStorageModule.registerVisualMongoDb(createFakeMongoDb({ initialFilenames: [] }));
    const output = new outputWriterModule.MockOutputWriter();

    await orphanTaskModule.handleOrphanFilesTask({ dryRun: false, minAgeMs: 60_000 }, output);

    const text = output.getOutput();
    assert.equal(await exists(freshPath), true);
    assert.equal(await exists(stalePath), false);
    assert.match(text, />> successfully removed: 1 files/);
    assert.match(text, />> skipped protected\/recent\/newly-referenced files: 1/);
});

test('execute with minAgeMs=0 preserves active staging snapshot file until unmarked', async () => {
    const inflightPath = path.join(testImagesDir, 'inflight.png');
    await fsp.writeFile(inflightPath, Buffer.from('staging'));
    const oldTime = new Date(Date.now() - 120_000);
    await fsp.utimes(inflightPath, oldTime, oldTime);

    snapshotFileServiceModule.markStagingSnapshotFile('inflight.png');
    mongoStorageModule.registerVisualMongoDb(createFakeMongoDb({ initialFilenames: [] }));

    const firstOutput = new outputWriterModule.MockOutputWriter();
    await orphanTaskModule.handleOrphanFilesTask({ dryRun: false, minAgeMs: 0 }, firstOutput);

    assert.equal(await exists(inflightPath), true);
    assert.match(firstOutput.getOutput(), />> skipped protected\/recent\/newly-referenced files: 1/);

    snapshotFileServiceModule.unmarkStagingSnapshotFile('inflight.png');

    const secondOutput = new outputWriterModule.MockOutputWriter();
    await orphanTaskModule.handleOrphanFilesTask({ dryRun: false, minAgeMs: 0 }, secondOutput);

    assert.equal(await exists(inflightPath), false);
    assert.match(secondOutput.getOutput(), />> successfully removed: 1 files/);
});

test('execute with minAgeMs=0 preserves file inserted into vrssnapshots after STAGE #1 scan', async () => {
    const lateCommitPath = path.join(testImagesDir, 'late-commit.png');
    const realOrphanPath = path.join(testImagesDir, 'real-orphan.png');
    await fsp.writeFile(lateCommitPath, Buffer.from('late'));
    await fsp.writeFile(realOrphanPath, Buffer.from('orphan'));

    const oldTime = new Date(Date.now() - 120_000);
    await fsp.utimes(lateCommitPath, oldTime, oldTime);
    await fsp.utimes(realOrphanPath, oldTime, oldTime);

    mongoStorageModule.registerVisualMongoDb(createFakeMongoDb({
        initialFilenames: [],
        onFindOne: async (query) => (query.filename === 'late-commit.png' ? { _id: 'late-commit' } : null),
    }));

    const output = new outputWriterModule.MockOutputWriter();
    await orphanTaskModule.handleOrphanFilesTask({ dryRun: false, minAgeMs: 0 }, output);

    const text = output.getOutput();
    assert.equal(await exists(lateCommitPath), true);
    assert.equal(await exists(realOrphanPath), false);
    assert.match(text, />> successfully removed: 1 files/);
    assert.match(text, />> skipped protected\/recent\/newly-referenced files: 1/);
});
