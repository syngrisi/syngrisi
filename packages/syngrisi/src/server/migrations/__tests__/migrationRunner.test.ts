process.env.SYNGRISI_TEST_MODE = 'true';

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from '@mikro-orm/mongodb';
import { closeMongoStorage, openMongoStorage, requireMongoDb } from '../../lib/mongoStorage';
import { runMigrations } from '../../lib/migrations';
import type { Migration } from '../../lib/migrations/types';
import { ensureBaselineUniqueness } from '../2025-11-ensure-baseline-uniqueness';

const dbUri = process.env.SYNGRISI_DB_URI || 'mongodb://127.0.0.1:27017/SyngrisiMigrationTest';

before(async () => {
    await openMongoStorage(dbUri);
});

afterEach(async () => {
    const db = requireMongoDb();
    await db.dropDatabase();
    await db.collection('migrations').deleteMany({});
});

after(async () => {
    await closeMongoStorage();
    setImmediate(() => process.exit(0));
});

test('runs pending migrations once and records progress', async () => {
    // runMigrations() skips everything when a *Test DB in TEST_MODE has zero
    // collections (src/server/lib/migrations/index.ts). Seed one so this test
    // exercises the real migration-running path instead of the skip.
    const db = requireMongoDb();
    await db.createCollection('_migration_test_seed');
    let counter = 0;
    const fakeMigrations: Migration[] = [
        { name: '0001-test-migration', up: async () => { counter += 1; } },
        { name: '0002-test-migration', up: async () => { counter += 1; } },
    ];

    await runMigrations(fakeMigrations);
    assert.equal(counter, 2);

    // second run should be a no-op because of the recorded migrations
    await runMigrations(fakeMigrations);
    assert.equal(counter, 2);

    const applied = await db.collection('migrations').find({}, { projection: { name: 1 } }).toArray();
    assert.deepEqual(applied.map((m) => m.name).sort(), ['0001-test-migration', '0002-test-migration']);
});

test('baseline migration removes duplicates and keeps the newest record', async () => {
    const sharedFields = {
        name: 'dup-baseline',
        app: new ObjectId(),
        branch: 'main',
        browserName: 'chromium',
        viewport: '1280x720',
        os: 'darwin',
        snapshootId: new ObjectId(),
        markedAs: 'accepted' as const,
        markedById: new ObjectId(),
        markedByUsername: 'tester',
        lastMarkedDate: new Date('2023-01-01'),
        createdDate: new Date('2023-01-01'),
    };

    const baselinesCollection = requireMongoDb().collection('vrsbaselines');
    await baselinesCollection.insertOne({
        ...sharedFields,
        lastMarkedDate: new Date('2023-01-01'),
        createdDate: new Date('2023-01-01'),
    });

    const newestId = new ObjectId();
    await baselinesCollection.insertOne({
        _id: newestId,
        ...sharedFields,
        lastMarkedDate: new Date('2024-05-01'),
        createdDate: new Date('2024-05-01'),
    });

    await runMigrations([ensureBaselineUniqueness]);

    const baselines = await baselinesCollection.find({
        name: sharedFields.name,
        app: sharedFields.app,
        snapshootId: sharedFields.snapshootId,
    }).toArray();

    assert.equal(baselines.length, 1);
    assert.equal(baselines[0]._id.toString(), newestId.toString());
});
