import { randomBytes } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { SettingsStore } from './AppSettings';
import { mikroRepository, settingFields, Setting } from './mikroRepository';

type Options = {
    driver: string;
    mongoUri: string;
    dbName: string;
    sqliteFile: string;
    testMode: boolean;
};

export async function openSettings(options: Options): Promise<{ store: SettingsStore; close: () => Promise<void> }> {
    if (options.driver === 'mongoose') {
        const { mongooseSettings } = await import('./mongooseSettings');
        return { store: mongooseSettings, close: async () => {} };
    }
    const mongo = options.driver === 'mikro-mongo';
    if (!mongo && options.driver !== 'mikro-sqlite') throw Error('Unknown settings driver');
    if (!mongo && (!options.testMode || !isAbsolute(options.sqliteFile))) {
        throw Error('SQLite settings require test mode and an absolute SYNGRISI_SETTINGS_SQLITE_FILE');
    }
    const { EntitySchema, MikroORM } = await import('@mikro-orm/core');
    const entities = [new EntitySchema({
        class: Setting, collection: 'vrsappsettings',
        properties: { _id: { type: mongo ? 'ObjectId' : 'string', primary: true }, ...settingFields },
    })];
    if (mongo) {
        const { MongoDriver, ObjectId } = await import('@mikro-orm/mongodb');
        const orm = await MikroORM.init({
            entities, driver: MongoDriver, clientUrl: options.mongoUri, dbName: options.dbName, ensureIndexes: false,
        });
        try {
            const db = orm.em.getConnection().getDb();
            const collection = orm.em.getCollection('Setting');
            if (!await db.listCollections({ name: collection.collectionName }, { nameOnly: true }).hasNext()) {
                await collection.createIndex({ name: 1 }, { unique: true });
            }
            const indexes = await collection.indexes();
            if (!indexes.some(i => i.unique && !i.partialFilterExpression && !i.sparse &&
                i.key.name === 1 && Object.keys(i.key).length === 1)) {
                throw Error('Missing unique index on vrsappsettings.name');
            }
            return { store: mikroRepository(orm, true, () => new ObjectId()), close: () => orm.close(true) };
        } catch (error) {
            await orm.close(true);
            throw error;
        }
    }
    const { SqliteDriver, NodeSqliteDialect } = await import('@mikro-orm/sql');
    const orm = await MikroORM.init({
        entities, driver: SqliteDriver, dbName: options.sqliteFile, driverOptions: new NodeSqliteDialect(options.sqliteFile),
    });
    try {
        await orm.em.getConnection().execute('PRAGMA busy_timeout = 3000');
        const tables = await orm.em.getConnection().execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        );
        if (!tables.length) await orm.schema.create();
        else if (!tables.some(table => table.name === 'vrsappsettings')) {
            throw Error('Expected a dedicated SQLite settings file');
        }
        return { store: mikroRepository(orm, false, () => randomBytes(12).toString('hex')), close: () => orm.close(true) };
    } catch (error) {
        await orm.close(true);
        throw error;
    }
}
