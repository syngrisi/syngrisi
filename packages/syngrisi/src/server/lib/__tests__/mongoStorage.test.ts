import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { mongoDatabaseName } from '../mongoStorage';
import { visualSchemas } from '../visualSchemas';

type IndexInfo = {
    name?: string;
    key: Record<string, unknown>;
    unique?: boolean;
};

const listIndexes = (
    db: { collection(name: string): { indexes(): Promise<IndexInfo[]> } },
    collectionName: string,
): Promise<IndexInfo[]> => db.collection(collectionName).indexes();

test('mongoDatabaseName resolves URI pathnames and defaults identically to the MongoDB driver', () => {
    const cases: Array<[string, string]> = [
        ['mongodb://127.0.0.1:27017/SyngrisiDb', 'SyngrisiDb'],
        ['mongodb://127.0.0.1:27017', 'test'],
        ['mongodb://127.0.0.1:27017/', 'test'],
        ['mongodb://127.0.0.1:27017/?replicaSet=rs0', 'test'],
        ['mongodb://127.0.0.1:27017?tlsCAFile=/etc/ssl/ca.pem', 'test'],
        ['mongodb://user:p%40ss%2Fw%3Ford@h1:27017,h2:27017/My%20Db?authSource=admin', 'My Db'],
        ['mongodb://user:@127.0.0.1:27017/team@db', 'team@db'],
        ['mongodb://[::1]:27017/Ipv6Db', 'Ipv6Db'],
        ['mongodb://%2Ftmp%2Fmongodb-27017.sock/SocketDb', 'SocketDb'],
        ['mongodb+srv://cluster0.example.mongodb.net/SrvDb?retryWrites=true', 'SrvDb'],
        ['mongodb+srv://cluster0.example.mongodb.net/?retryWrites=true', 'test'],
    ];
    for (const [uri, expected] of cases) {
        assert.equal(mongoDatabaseName(uri), expected, uri);
    }
    for (const invalid of ['', 'http://127.0.0.1:27017/Db', 'mongodb://', 'mongodb:///Db', 'mongodb://user@/Db', 'mongodb://127.0.0.1:27017/a/b']) {
        assert.throws(() => mongoDatabaseName(invalid), invalid);
    }
});

test('MikroORM Mongo initializes database name and indexes without Mongoose and preserves legacy index names', async t => {
    const baseUri = process.env.SYNGRISI_MONGO_STORAGE_TEST_URI
        || process.env.SYNGRISI_SESSION_TEST_MONGO_URI
        || process.env.SYNGRISI_USER_DETAILS_TEST_MONGO_URI;
    if (!baseUri) return t.skip('Set SYNGRISI_MONGO_STORAGE_TEST_URI to a temporary loopback MongoDB');

    const parsed = new URL(baseUri);
    assert.equal(parsed.protocol, 'mongodb:');
    assert.equal(parsed.hostname, '127.0.0.1');

    const savedEnv = {
        SYNGRISI_LOCAL_DIR: process.env.SYNGRISI_LOCAL_DIR,
        SYNGRISI_TEST_MODE: process.env.SYNGRISI_TEST_MODE,
        SYNGRISI_VISUAL_DRIVER: process.env.SYNGRISI_VISUAL_DRIVER,
    };
    process.env.SYNGRISI_LOCAL_DIR = '';
    process.env.SYNGRISI_TEST_MODE = 'true';
    process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-mongo';

    const { default: mongoose } = await import('mongoose');
    await import('../../models');
    const { openSettings } = await import('../AppSettings/openSettings');

    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
    }

    const visualModule = await import('../visual');
    const tempRoot = mkdtempSync(join(tmpdir(), 'syngrisi-mongo-storage-'));
    const createdDbs: string[] = [];

    const dbUri = (name: string) => {
        const next = new URL(baseUri);
        next.pathname = '/' + name;
        createdDbs.push(name);
        return next.href;
    };

    t.after(async () => {
        try {
            await visualModule.visual?.close();
            if (createdDbs.length > 0) {
                const { MikroORM } = await import('@mikro-orm/core');
                const { MongoDriver, EntitySchema } = await import('@mikro-orm/mongodb');
                const cleanupOrm = await MikroORM.init({
                    entities: [new EntitySchema({ name: 'Cleanup', collection: '_cleanup', properties: { _id: { type: 'ObjectId', primary: true } } })],
                    driver: MongoDriver,
                    clientUrl: dbUri('SyngrisiCleanup_' + randomUUID()),
                    dbName: 'test',
                    ensureIndexes: false,
                });
                try {
                    const client = cleanupOrm.em.getConnection().getClient();
                    for (const name of new Set(createdDbs)) {
                        await client.db(name).dropDatabase();
                    }
                } finally {
                    await cleanupOrm.close(true);
                }
            }
        } finally {
            for (const [key, value] of Object.entries(savedEnv)) {
                if (value === undefined) delete process.env[key];
                else process.env[key] = value;
            }
            rmSync(tempRoot, { recursive: true, force: true });
        }
    });

    for (const schema of visualSchemas) {
        t.mock.method(mongoose.model(schema.name), 'init', () => {
            assert.fail(`Mongoose Model.init() must not be called for ${schema.name}`);
        });
    }

    assert.equal(mongoose.connection.readyState, 0);

    // 1. Fresh database without Mongoose connection: builds every visual & settings index directly.
    const freshDbName = 'SyngrisiFreshIdxTest_' + randomUUID();
    const freshUri = dbUri(freshDbName);
    const freshSettings = await openSettings({
        driver: 'mikro-mongo',
        mongoUri: freshUri,
        sqliteFile: join(tempRoot, 'unused.sqlite'),
        testMode: true,
    });
    try {
        await visualModule.openVisual(freshUri);
        const db = visualModule.visual?.mongoDatabase();
        assert(db);
        assert.equal(db.databaseName, freshDbName);

        const settingsIndexes = await listIndexes(db, 'vrsappsettings');
        assert(settingsIndexes.some(idx => idx.unique === true && idx.key.name === 1));

        for (const schema of visualSchemas) {
            const expected = [...(schema.mongoIndexes ?? []), ...schema.indexes];
            if (!expected.length) continue;
            const actual = await listIndexes(db, schema.collection);
            for (const spec of expected) {
                const match = actual.find(idx => {
                    const entries = Object.entries(idx.key);
                    return entries.length === spec.properties.length &&
                        spec.properties.every((prop, i) => entries[i][0] === prop && entries[i][1] === 1);
                });
                assert(match, `Missing index ${spec.properties.join(',')} on ${schema.collection}`);
                assert.equal(Boolean(match.unique), Boolean(spec.unique), `${schema.collection} unique mismatch`);
                if (spec.name) assert.equal(match.name, spec.name);
            }
        }
    } finally {
        await freshSettings.close();
        await visualModule.visual?.close();
    }

    // 2. Database with legacy auto-generated index names: starts cleanly without IndexOptionsConflict.
    const legacyDbName = 'SyngrisiLegacyIdxTest_' + randomUUID();
    const legacyUri = dbUri(legacyDbName);
    await visualModule.openVisual(freshUri);
    const sharedClient = visualModule.visual?.mongoDatabase()?.client;
    assert(sharedClient);
    const legacyDb = sharedClient.db(legacyDbName);
    await legacyDb.collection('vrsappsettings').createIndex({ name: 1 }, { unique: true, name: 'legacy_settings_name_unique' });
    await legacyDb.collection('vrsapps').createIndex({ name: 1 }, { unique: true, name: 'legacy_app_name_unique' });
    await legacyDb.collection('vrssnapshots').createIndex({ filename: 1 }, { name: 'filename_1' });
    await legacyDb.collection('vrschecks').createIndex({ baselineId: 1 }, { name: 'baselineId_1' });
    await legacyDb.collection('vrschecks').createIndex({ actualSnapshotId: 1 }, { name: 'actualSnapshotId_1' });
    await legacyDb.collection('vrschecks').createIndex({ diffId: 1 }, { name: 'diffId_1' });
    await legacyDb.collection('vrsbaselines').createIndex({ snapshootId: 1 }, { name: 'snapshootId_1' });
    await legacyDb.collection('vrsbaselines').createIndex(
        { name: 1, app: 1, branch: 1, browserName: 1, viewport: 1, os: 1, snapshootId: 1 },
        { unique: true, name: 'legacy_baseline_ident_unique' },
    );

    const legacySettings = await openSettings({
        driver: 'mikro-mongo',
        mongoUri: legacyUri,
        sqliteFile: join(tempRoot, 'unused.sqlite'),
        testMode: true,
    });
    try {
        await visualModule.openVisual(legacyUri);
        const db = visualModule.visual?.mongoDatabase();
        assert(db);
        assert.equal(db.databaseName, legacyDbName);

        const snapshotIdx = await listIndexes(db, 'vrssnapshots');
        assert(snapshotIdx.some(idx => idx.name === 'filename_1'));
        assert(!snapshotIdx.some(idx => idx.name === 'snapshot_filename_idx'));

        const baselineIdx = await listIndexes(db, 'vrsbaselines');
        assert(baselineIdx.some(idx => idx.name === 'legacy_baseline_ident_unique' && idx.unique === true));
        assert(baselineIdx.some(idx => idx.name === 'snapshootId_1'));

        // Missing indexes on the legacy DB (like nested triage.verdict and dom snapshots) are still added.
        const checkIdx = await listIndexes(db, 'vrschecks');
        assert(checkIdx.some(idx => idx.key.run === 1 && idx.key['triage.verdict'] === 1));
        assert(checkIdx.some(idx => idx.key.app === 1 && idx.key['triage.verdict'] === 1));
        assert(checkIdx.some(idx => idx.key.run === 1 && idx.key.status === 1));
    } finally {
        await legacySettings.close();
        await visualModule.visual?.close();
    }

    // 3. Broken non-unique or sparse index on a required unique key fails closed.
    const brokenDbName = 'SyngrisiBrokenIdxTest_' + randomUUID();
    const brokenUri = dbUri(brokenDbName);
    await visualModule.openVisual(freshUri);
    const brokenClient = visualModule.visual?.mongoDatabase()?.client;
    assert(brokenClient);
    const brokenDb = brokenClient.db(brokenDbName);
    await brokenDb.collection('vrsapps').createIndex({ name: 1 }, { name: 'non_unique_name' });
    await brokenDb.collection('vrsappsettings').createIndex({ name: 1 }, { unique: true, sparse: true, name: 'sparse_name' });
    await visualModule.visual?.close();

    await assert.rejects(
        openSettings({
            driver: 'mikro-mongo',
            mongoUri: brokenUri,
            sqliteFile: join(tempRoot, 'unused.sqlite'),
            testMode: true,
        }),
        /Missing unique index on vrsappsettings/,
    );
    await assert.rejects(
        visualModule.openVisual(brokenUri),
        /Missing unique index on vrsapps/,
    );
    assert.equal(visualModule.visual, null);
});
