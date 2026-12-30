import { getMongoDb, type ActiveMongoDb } from '../mongoStorage';
import log from '../logger';
import { migrations as bundledMigrations } from '../../migrations';
import type { Migration } from './types';

const MIGRATIONS_COLLECTION = 'migrations';

const getCollection = (db: ActiveMongoDb) => db.collection<{ name: string; appliedAt: Date }>(MIGRATIONS_COLLECTION);

const readAppliedMigrationNames = async (db: ActiveMongoDb): Promise<Set<string>> => {
    const collection = getCollection(db);
    await collection.createIndex({ name: 1 }, { unique: true });
    const items = await collection.find({}, { projection: { name: 1, _id: 0 } }).toArray();
    return new Set(items.map((item) => item.name));
};

const markMigrationApplied = async (db: ActiveMongoDb, name: string) => {
    const collection = getCollection(db);
    await collection.insertOne({ name, appliedAt: new Date() });
};

export const runMigrations = async (
    customMigrations?: Migration[],
): Promise<void> => {
    const migrations = customMigrations || bundledMigrations;
    const db = getMongoDb();
    if (!db) {
        throw new Error('Cannot run migrations, MongoDB connection is not ready');
    }

    // Skip migrations for fresh test databases (optimization for E2E tests)
    // Fresh DBs don't need migrations and checking them adds overhead
    const isTestDb = db.databaseName.includes('Test');
    if (isTestDb && process.env.SYNGRISI_TEST_MODE === 'true') {
        // Quick check: if no collections exist, skip migrations entirely
        const collections = await db.listCollections().toArray();
        if (!collections || collections.length === 0) {
            log.debug('Skipping migrations for fresh test database', { scope: 'migration' });
            return;
        }
    }

    const applied = await readAppliedMigrationNames(db);

    for (const migration of migrations) {
        if (applied.has(migration.name)) {
            log.debug(`migration '${migration.name}' already applied, skipping`, { scope: 'migration' });
            continue;
        }

        log.info(`running migration '${migration.name}'`, { scope: 'migration' });
        await migration.up({ db });
        await markMigrationApplied(db, migration.name);
        log.info(`migration '${migration.name}' completed`, { scope: 'migration' });
    }
};
