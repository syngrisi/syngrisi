import { promises as fsp } from 'fs';
import path from 'path';
import { ObjectId } from '@mikro-orm/mongodb';
import { config } from '@config';
import { remove as removeSnapshot } from '@services/snapshot.service';
import {
    User,
    Snapshot,
    Check,
    Test,
    Run,
    App,
    Suite,
    Baseline,
    Log,
} from '../../server/models';
import { requireMongoDb } from '../../server/lib/mongoStorage';
import { visual } from '../../server/lib/visual';

export type MongoModelAdapter = {
    countDocuments: (filter?: Record<string, unknown>) => Promise<number>;
    find: (
        filter?: Record<string, unknown>,
        projection?: Record<string, 0 | 1>,
    ) => {
        lean: <T = Record<string, unknown>>() => {
            exec: () => Promise<T>;
            cursor: () => AsyncIterable<T extends Array<infer U> ? U : T>;
        };
    };
    deleteMany: (filter: Record<string, unknown>) => Promise<{ deletedCount?: number }>;
    distinct: (field: string, filter?: Record<string, unknown>) => Promise<unknown[]>;
    aggregate: (pipeline: Record<string, unknown>[]) => {
        exec: () => Promise<Array<{ _id: unknown } & Record<string, unknown>>>;
    };
};

/**
 * Create a lightweight MongoDB collection adapter matching the query surface
 * expected by maintenance tasks and their unit test mocks.
 */
export function createMongoModelAdapter(collectionName: string): MongoModelAdapter {
    const getCollection = () => requireMongoDb().collection(collectionName);
    return {
        countDocuments: (filter: Record<string, unknown> = {}) =>
            getCollection().countDocuments(filter),
        find: (filter: Record<string, unknown> = {}, projection?: Record<string, 0 | 1>) => {
            const options = projection ? { projection } : undefined;
            return {
                lean: <T = Record<string, unknown>>() => ({
                    exec: () => getCollection().find(filter, options).toArray() as unknown as Promise<T>,
                    cursor: () => getCollection().find(filter, options) as unknown as AsyncIterable<T extends Array<infer U> ? U : T>,
                }),
            };
        },
        deleteMany: (filter: Record<string, unknown>) =>
            getCollection().deleteMany(filter),
        distinct: (field: string, filter: Record<string, unknown> = {}) =>
            getCollection().distinct(field, filter),
        aggregate: (pipeline: Record<string, unknown>[]) => ({
            exec: () =>
                getCollection().aggregate(pipeline).toArray() as Promise<
                    Array<{ _id: unknown } & Record<string, unknown>>
                >,
        }),
    };
}

/**
 * Default snapshot removal handler for maintenance tasks.
 * Delegates to snapshot.service when visual storage is initialized (HTTP server),
 * or deletes directly from vrssnapshots + unlinks unreferenced PNG in standalone CLI mode.
 */
export async function removeSnapshotDefault(id: string): Promise<void> {
    if (visual) {
        await removeSnapshot(id);
        return;
    }
    if (!ObjectId.isValid(id)) return;
    const snapshotsCol = requireMongoDb().collection('vrssnapshots');
    const deleted = await snapshotsCol.findOneAndDelete({ _id: new ObjectId(id) });
    const filename = deleted && typeof deleted.filename === 'string' ? deleted.filename : null;
    if (!filename) return;
    const shared = await snapshotsCol.findOne({ filename }, { projection: { _id: 1 } });
    if (shared) return;
    try {
        await fsp.unlink(path.join(config.defaultImagesPath, filename));
    } catch (error) {
        const err = error as NodeJS.ErrnoException;
        if (err?.code !== 'ENOENT') {
            throw error;
        }
    }
}

export {
    User,
    Snapshot,
    Check,
    Test,
    Run,
    App,
    Suite,
    Baseline,
    Log,
};
