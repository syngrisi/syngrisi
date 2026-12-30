import { env } from '../../server/envConfig';
import { closeMongoStorage, openMongoStorage } from '../../server/lib/mongoStorage';

const visualUsesSqlite = Boolean(env.SYNGRISI_LOCAL_DIR) || env.SYNGRISI_VISUAL_DRIVER === 'mikro-sqlite';

export function requireMongoVisualStorage() {
    if (visualUsesSqlite) throw new Error('This maintenance task requires MongoDB visual storage');
}

export function requireMongoBackupStorage() {
    if (visualUsesSqlite || env.SYNGRISI_SETTINGS_DRIVER === 'mikro-sqlite') {
        throw new Error('Database backup and restore require MongoDB visual and settings storage');
    }
}

export const runMongoCode = async (cb: () => Promise<void>) => {
    const { config } = await import('../../server/config');
    await openMongoStorage(config.connectionString);
    console.log(`MongoDB connection open to: '${config.connectionString}'`);
    try {
        await cb();
    } finally {
        await closeMongoStorage();
    }
};
