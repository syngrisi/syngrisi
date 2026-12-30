import mongoose from 'mongoose';
import { env } from '../../server/envConfig';

const visualUsesSqlite = Boolean(env.SYNGRISI_LOCAL_DIR) || env.SYNGRISI_VISUAL_DRIVER === 'mikro-sqlite';

export function requireMongoVisualStorage() {
    if (visualUsesSqlite) throw new Error('This maintenance task requires MongoDB visual storage');
}

export function requireMongoBackupStorage() {
    if (visualUsesSqlite || env.SYNGRISI_SETTINGS_DRIVER === 'mikro-sqlite') {
        throw new Error('Database backup and restore require MongoDB visual and settings storage');
    }
}

const connect = async () => {
    const { config } = await import('../../server/config');
    const connection = await mongoose.connect(config.connectionString, {});
    console.log(`Mongoose default connection open to: '${config.connectionString}', models: '${Object.keys(connection.models).join(', ')}'`);
    return connection;
};

export const runMongoCode = async (cb: () => Promise<void>) => {
    await connect();
    await cb();
    await mongoose.connection.close();
};
