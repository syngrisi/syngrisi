import { BSONRegExp } from 'bson';
import { ObjectId } from '@mikro-orm/mongodb';
import type { MikroORM } from '@mikro-orm/core';
import type { MongoEntityManager } from '@mikro-orm/mongodb';

export type MongoIndexSpec = {
    properties: string[];
    name?: string;
    unique?: boolean;
};

type MongoIndexRecord = {
    name?: string;
    key: Record<string, unknown>;
    unique?: boolean;
    sparse?: boolean;
    partialFilterExpression?: unknown;
    expireAfterSeconds?: number;
    hidden?: boolean;
};

export type MongoDatabaseLike = {
    listCollections(filter: { name: string }, options: { nameOnly: true }): { hasNext(): Promise<boolean> };
    collection(name: string): {
        indexes(): Promise<MongoIndexRecord[]>;
        createIndex(keys: Record<string, 1>, options?: { unique?: boolean; name?: string }): Promise<unknown>;
    };
};

type MongoConnection = ReturnType<MongoEntityManager['getConnection']>;
export type ActiveMongoDb = ReturnType<MongoConnection['getDb']>;
export type ActiveMongoClient = ReturnType<MongoConnection['getClient']>;

let visualMongoDb: ActiveMongoDb | null = null;
let sharedMongoOrm: MikroORM | null = null;
let sharedMongoUri = '';

export function registerVisualMongoDb(db: ActiveMongoDb | null): void {
    visualMongoDb = db;
}

export function getMongoDb(): ActiveMongoDb | null {
    if (visualMongoDb) return visualMongoDb;
    if (sharedMongoOrm) {
        return (sharedMongoOrm.em as MongoEntityManager).getConnection().getDb();
    }
    return null;
}

export function requireMongoDb(): ActiveMongoDb {
    const db = getMongoDb();
    if (!db) throw new Error('MongoDB connection is not available');
    return db;
}

async function initMongoOrm(uri: string): Promise<MikroORM> {
    const { EntitySchema, MikroORM: CoreMikroORM } = await import('@mikro-orm/core');
    const { MongoDriver } = await import('@mikro-orm/mongodb');
    const anchor = new EntitySchema({
        name: 'SyngrisiMongoAnchor',
        collection: '_syngrisi_anchor',
        properties: { _id: { type: 'ObjectId', primary: true } },
    });
    return CoreMikroORM.init({
        entities: [anchor],
        driver: MongoDriver,
        clientUrl: uri,
        dbName: mongoDatabaseName(uri),
        ensureIndexes: false,
    });
}

export async function openMongoStorage(uri: string): Promise<ActiveMongoDb> {
    if (visualMongoDb && (!sharedMongoUri || sharedMongoUri === uri)) {
        return visualMongoDb;
    }
    if (sharedMongoOrm && sharedMongoUri === uri) {
        return (sharedMongoOrm.em as MongoEntityManager).getConnection().getDb();
    }
    if (sharedMongoOrm) {
        await closeMongoStorage();
    }
    sharedMongoOrm = await initMongoOrm(uri);
    sharedMongoUri = uri;
    return (sharedMongoOrm.em as MongoEntityManager).getConnection().getDb();
}

export async function closeMongoStorage(): Promise<void> {
    const current = sharedMongoOrm;
    sharedMongoOrm = null;
    sharedMongoUri = '';
    if (current) {
        await current.close(true);
    }
}

export async function withMongoStorage<T>(
    uri: string,
    fn: (db: ActiveMongoDb, client: ActiveMongoClient) => Promise<T>,
): Promise<T> {
    const orm = await initMongoOrm(uri);
    try {
        const conn = (orm.em as MongoEntityManager).getConnection();
        return await fn(conn.getDb(), conn.getClient());
    } finally {
        await orm.close(true);
    }
}

// Match the official MongoDB connection string parser without opening a client or SRV lookup.
export function mongoDatabaseName(uri: string): string {
    const scheme = /^mongodb(?:\+srv)?:\/\//.exec(uri);
    if (!scheme) throw new Error('Expected a MongoDB connection URI');
    const rest = uri.slice(scheme[0].length).split(/[?#]/, 1)[0];
    const slash = rest.indexOf('/');
    const authority = slash === -1 ? rest : rest.slice(0, slash);
    const hosts = authority.slice(authority.lastIndexOf('@') + 1);
    if (!hosts) throw new Error('Expected a MongoDB host in connection URI');
    if (slash === -1) return 'test';
    const raw = rest.slice(slash + 1);
    if (!raw) return 'test';
    if (raw.includes('/')) throw new Error('Invalid MongoDB database name in URI');
    return decodeURIComponent(raw) || 'test';
}

function hasSameAscendingKeys(candidate: MongoIndexRecord, properties: string[]): boolean {
    const entries = Object.entries(candidate.key);
    return entries.length === properties.length &&
        properties.every((field, index) => entries[index][0] === field && entries[index][1] === 1);
}

function isFullStandardIndex(candidate: MongoIndexRecord): boolean {
    return !candidate.sparse &&
        !candidate.partialFilterExpression &&
        candidate.expireAfterSeconds === undefined &&
        !candidate.hidden;
}

export async function ensureMongoIndexes(
    db: MongoDatabaseLike,
    collectionName: string,
    indexes: readonly MongoIndexSpec[],
): Promise<void> {
    if (!indexes.length) return;
    const collection = db.collection(collectionName);
    const exists = await db.listCollections({ name: collectionName }, { nameOnly: true }).hasNext();
    const existing = exists ? await collection.indexes() : [];

    for (const { properties, unique, name } of indexes) {
        const sameKeys = existing.filter(candidate => hasSameAscendingKeys(candidate, properties));
        const compatible = sameKeys.some(candidate =>
            isFullStandardIndex(candidate) && (!unique || candidate.unique === true),
        );
        if (compatible) continue;
        if (sameKeys.length > 0) {
            throw new Error(
                unique
                    ? `Missing unique index on ${collectionName} (${properties.join(', ')})`
                    : `Incompatible index on ${collectionName} (${properties.join(', ')})`,
            );
        }
        const keys = Object.fromEntries(properties.map(field => [field, 1 as const]));
        const options: { unique?: boolean; name?: string } = {};
        if (unique) options.unique = true;
        if (name) options.name = name;
        await collection.createIndex(keys, options);
        existing.push({ key: keys, unique, name });
    }
}

export type MongoFilterCastConfig = {
    objectIdFields?: readonly string[];
    dateFields?: readonly string[];
};

function castScalarValue(field: string, value: unknown, config: MongoFilterCastConfig): unknown {
    if (value == null || value instanceof ObjectId || value instanceof Date || value instanceof RegExp || value instanceof BSONRegExp) {
        return value;
    }
    if (config.objectIdFields?.includes(field) && typeof value === 'string') {
        if (!ObjectId.isValid(value)) {
            const error = new Error(`Cast to ObjectId failed for value "${value}" at path "${field}"`);
            error.name = 'CastError';
            throw error;
        }
        return new ObjectId(value);
    }
    if (config.dateFields?.includes(field) && (typeof value === 'string' || typeof value === 'number')) {
        const parsed = new Date(typeof value === 'string' && /^-?\d{11,}$/.test(value) ? Number(value) : value);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return value;
}

function castFieldCondition(field: string, condition: unknown, config: MongoFilterCastConfig): unknown {
    if (Array.isArray(condition)) {
        return condition.map(item => castScalarValue(field, item, config));
    }
    if (
        condition &&
        typeof condition === 'object' &&
        !(condition instanceof ObjectId) &&
        !(condition instanceof Date) &&
        !(condition instanceof RegExp) &&
        !(condition instanceof BSONRegExp)
    ) {
        const record = condition as Record<string, unknown>;
        const keys = Object.keys(record);
        if (keys.some(key => key.startsWith('$'))) {
            const out: Record<string, unknown> = {};
            for (const [op, operand] of Object.entries(record)) {
                if ((op === '$in' || op === '$nin') && Array.isArray(operand)) {
                    out[op] = operand.map(item => castScalarValue(field, item, config));
                } else if (op === '$lt' || op === '$lte' || op === '$gt' || op === '$gte' || op === '$ne' || op === '$eq') {
                    out[op] = castScalarValue(field, operand, config);
                } else {
                    out[op] = operand;
                }
            }
            return out;
        }
    }
    return castScalarValue(field, condition, config);
}

export function castMongoFilter(
    filter: Record<string, unknown> | undefined | null,
    config: MongoFilterCastConfig = {},
): Record<string, unknown> {
    if (!filter || typeof filter !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(filter)) {
        if ((key === '$or' || key === '$and' || key === '$nor') && Array.isArray(value)) {
            out[key] = value.map(clause =>
                clause && typeof clause === 'object'
                    ? castMongoFilter(clause as Record<string, unknown>, config)
                    : clause,
            );
        } else {
            out[key] = castFieldCondition(key, value, config);
        }
    }
    return out;
}
