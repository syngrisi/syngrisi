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
