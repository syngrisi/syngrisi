import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { localDir } from './localMode';
import { isAbsolute, join } from 'node:path';
import type { EntityManager, MikroORM } from '@mikro-orm/core';
import { type MongoEntityManager } from '@mikro-orm/mongodb';
import type { SqlEntityManager } from '@mikro-orm/sql';
import type { ModelDescriptor, StoredDocument } from '../models/modelDescriptor';
import type { PaginateOptions } from '../models/plugins/utils';
import { ensureMongoIndexes, mongoDatabaseName, registerVisualMongoDb } from './mongoStorage';
import { visualRecord } from './visualRecords';
import { visualReadDocument } from './visualReadDocument';
import { sqliteReadFilter, visualReadFilter } from './visualReadFilter';
import { visualField, visualReference } from './visualReadSchema';
import { visualProperties, visualSchemas } from './visualSchemas';
import { env } from '../envConfig';

// Schema metadata and persistence contracts are shared by the visual drivers.
const names = visualSchemas.map(schema => schema.name);
type Fields = Record<string, unknown>;
type Sort = Record<string, 1 | -1>;
type Effect = () => unknown;
type Scope = { em: EntityManager; effects: Effect[]; rollback: Effect[] };
export let visual: VisualStore | null = null;

export function requireVisual(): VisualStore {
    if (!visual) throw new Error('Visual storage is not initialized');
    return visual;
}

export async function openVisual(uri: string) {
    if (visual) await visual.close();
    const mongo = !localDir && env.SYNGRISI_VISUAL_DRIVER === 'mikro-mongo';
    const file = localDir ? join(localDir, 'visual.sqlite') : env.SYNGRISI_VISUAL_SQLITE_FILE;
    if (!mongo && !isAbsolute(file)) throw Error('Expected an absolute SYNGRISI_VISUAL_SQLITE_FILE');
    const { EntitySchema, MikroORM } = await import('@mikro-orm/core');
    const entities = visualSchemas.map(schema => new EntitySchema({
        name: schema.name,
        collection: schema.collection,
        properties: visualProperties(schema, mongo),
        uniques: schema.indexes.filter(index => index.unique).map(({ properties }) => ({ properties })),
        indexes: schema.indexes.filter(index => !index.unique),
    }));
    let orm: MikroORM;
    if (mongo) {
        const { MongoDriver } = await import('@mikro-orm/mongodb');
        orm = await MikroORM.init({ entities, driver: MongoDriver, clientUrl: uri,
            dbName: mongoDatabaseName(uri), ensureIndexes: false });
    } else {
        const { SqliteDriver, NodeSqliteDialect } = await import('@mikro-orm/sql');
        orm = await MikroORM.init({ entities, driver: SqliteDriver, dbName: file, driverOptions: new NodeSqliteDialect(file) });
    }
    try {
        let transactions = true;
        if (mongo) {
            const db = (orm.em as MongoEntityManager).getConnection().getDb();
            const hello = await db.command({ hello: 1 });
            transactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
            for (const schema of visualSchemas) {
                await ensureMongoIndexes(db, schema.collection, [
                    ...(schema.mongoIndexes ?? []),
                    ...schema.indexes,
                ]);
            }
            registerVisualMongoDb(db);
        } else {
            registerVisualMongoDb(null);
            const sql = (orm.em as SqlEntityManager).getConnection();
            await sql.execute('PRAGMA busy_timeout = 3000');
            const tables = await sql.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
            if (!tables.length) await orm.schema.create();
            else {
                const existing = new Set(tables.map(table => table.name));
                const required = visualSchemas.filter(s => s.name !== 'VRSDomSnapshot').map(s => s.collection);
                if (required.some(table => !existing.has(table)) ||
                    existing.size !== required.length + Number(existing.has('vrsdomsnapshots'))) {
                    throw Error('Expected a dedicated visual SQLite file');
                }
                // Additive migration for the initial seven-table local database.
                if (!existing.has('vrsdomsnapshots')) {
                    await sql.execute(`CREATE TABLE vrsdomsnapshots (
                        _id TEXT PRIMARY KEY, checkId TEXT NOT NULL, baselineId TEXT, type TEXT NOT NULL,
                        filename TEXT NOT NULL, hash TEXT NOT NULL, compressed INTEGER NOT NULL,
                        originalSize REAL NOT NULL, compressedSize REAL, createdDate DATETIME, __v REAL
                    )`);
                }
            }
            await sql.execute(`CREATE INDEX IF NOT EXISTS review_queue ON vrschecks
                (run, app, branch, _id DESC, creatorUsername, status, markedAs)`);
            for (const key of ['checkId', 'baselineId', 'hash', 'filename']) {
                await sql.execute(`CREATE INDEX IF NOT EXISTS dom_${key}_idx ON vrsdomsnapshots (${key})`);
            }
            for (const schema of visualSchemas) {
                for (const index of schema.indexes) {
                    if (index.unique) continue;
                    const indexName = index.name ?? `${schema.collection}_${index.properties.join('_')}_idx`;
                    const cols = index.properties.map(col => `"${col}"`).join(', ');
                    await sql.execute(`CREATE INDEX IF NOT EXISTS "${indexName}" ON "${schema.collection}" (${cols})`);
                }
            }
        }
        visual = new VisualStore(orm, mongo, transactions);
    } catch (error) {
        registerVisualMongoDb(null);
        await orm.close(true);
        throw error;
    }
}

export function visualWrite<T>(fn: () => Promise<T>): Promise<T> {
    return visual ? visual.write(fn) : fn();
}

export function isRetryableTransactionError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const err = error as {
        hasErrorLabel?: (label: string) => boolean;
        code?: unknown;
        retryableEnsure?: boolean;
    };
    if (
        typeof err.hasErrorLabel === 'function'
        && (err.hasErrorLabel('TransientTransactionError') || err.hasErrorLabel('UnknownTransactionCommitResult'))
    ) {
        return true;
    }
    if (err.code === 112) return true;
    if (err.code === 11000 && err.retryableEnsure === true) return true;
    return false;
}

export class VisualStore {
    private readonly scope = new AsyncLocalStorage<Scope>();
    constructor(private orm: MikroORM, private mongo: boolean, private transactions: boolean) {}
    async close() {
        if (visual === this) {
            visual = null;
            registerVisualMongoDb(null);
        }
        await this.orm.close(true);
    }
    supports(name: string) { return names.includes(name); }
    private manager() { return this.scope.getStore()?.em ?? this.orm.em.fork(); }

    // Team records stay in MongoDB even when the visual data lives in SQLite.
    mongoDatabase() {
        return this.mongo ? (this.manager() as MongoEntityManager).getConnection().getDb() : null;
    }

    // One SQLite statement leases only the requested rows, without loading descriptor vectors.
    async claimSqliteSignatures(limit: number, version: string, staleBefore: Date): Promise<string[]> {
        if (this.mongo) throw new Error('Expected SQLite visual storage');
        const rows = await (this.manager() as SqlEntityManager).execute<{ _id: string }[]>(`
            UPDATE vrschecks
            SET changeSig = json_set(coalesce(changeSig, '{}'), '$.claimedAt', ?)
            WHERE _id IN (
                SELECT _id FROM vrschecks
                WHERE diffId IS NOT NULL
                  AND json_extract(changeSig, '$.version') IS NOT ?
                  AND coalesce(json_extract(changeSig, '$.claimedAt'), '') < ?
                  AND EXISTS (SELECT 1 FROM json_each(status) WHERE value = 'failed')
                LIMIT ?
            ) RETURNING _id`, [new Date().toISOString(), version, staleBefore.toISOString(), limit]);
        return rows.map(row => row._id);
    }

    async write<T>(fn: () => Promise<T>): Promise<T> {
        if (this.scope.getStore()) return fn();
        if (!this.transactions) {
            const effects: Effect[] = [];
            const rollback: Effect[] = [];
            const em = this.orm.em.fork();
            const run = (txEm: EntityManager) => this.scope.run({ em: txEm, effects, rollback }, fn);
            const result = await run(em);
            for (const effect of effects) await effect();
            return result;
        }
        const maxAttempts = Math.max(1, Number(process.env.SYNGRISI_TX_MAX_RETRIES) || 20);
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
            const effects: Effect[] = [];
            const rollback: Effect[] = [];
            const em = this.orm.em.fork();
            const run = (txEm: EntityManager) => this.scope.run({ em: txEm, effects, rollback }, fn);
            try {
                const result = await em.transactional(run);
                for (const effect of effects) await effect();
                return result;
            } catch (error) {
                await Promise.allSettled(rollback.map(async cleanup => cleanup()));
                if (attempt + 1 < maxAttempts && this.mongo && isRetryableTransactionError(error)) {
                    const backoffMs = Math.min(120, Math.round(4 * Math.pow(1.5, attempt) + Math.random() * 12));
                    await delay(backoffMs);
                    continue;
                }
                throw error;
            }
        }
        throw new Error('Transaction retry loop exited unexpectedly');
    }

    afterRollback(fn: Effect) {
        this.scope.getStore()?.rollback.push(fn);
    }

    afterCommit(fn: Effect) {
        const scope = this.scope.getStore();
        if (scope) scope.effects.push(fn);
        else return fn();
    }

    private async readRows(model: { modelName: string }, filter: Fields, sort: Sort, limit?: number, offset = 0, fields?: string[]) {
        const em = this.manager();
        const where = visualReadFilter(model.modelName, filter);
        if (this.mongo) {
            const collection = (em as MongoEntityManager).getCollection(model.modelName);
            const cursor = collection.find(where, { session: em.getTransactionContext(), sort, skip: offset, limit });
            if (fields) cursor.project(Object.fromEntries(fields.map(field => [field, 1])));
            return cursor.toArray();
        }
        const rows = await em.find(em.getMetadata().getByClassName(model.modelName).class, await sqliteReadFilter(model.modelName, where), {
            orderBy: sort, fields, limit: limit || undefined, offset, disableIdentityMap: true,
        });
        // SQL columns for missing optional fields are NULL. Legacy JSON omits them.
        return rows.map(row => Object.fromEntries(
            Object.entries(row).filter(([, value]) => value != null),
        ));
    }

    private async read<T extends StoredDocument>(
        model: ModelDescriptor<T>,
        filter: Fields,
        sort: Sort,
        limit?: number,
        offset?: number,
        fields?: string[],
    ): Promise<T[]> {
        const rows = await this.readRows(model, filter, sort, limit, offset, fields);
        return rows.map(row => visualReadDocument<T>(model.modelName, row));
    }

    async one<T extends StoredDocument>(
        model: ModelDescriptor<T>,
        filter: Fields,
        sort: Sort = {},
        fields?: string[],
    ): Promise<T | null> {
        return (await this.read(model, filter, sort, 1, 0, fields))[0] ?? null;
    }

    many<T extends StoredDocument>(model: ModelDescriptor<T>, filter: Fields, sort: Sort = {}, fields?: string[]): Promise<T[]> {
        return this.read(model, filter, sort, undefined, 0, fields);
    }

    private async insertRow<T extends StoredDocument>(model: ModelDescriptor<T>, row: Fields) {
        const em = this.manager();
        if (this.mongo) {
            await (em as MongoEntityManager).getCollection(model.modelName)
                .insertOne(row, { session: em.getTransactionContext() });
        } else {
            await em.insert(em.getMetadata().getByClassName(model.modelName).class, JSON.parse(JSON.stringify(row)));
        }
    }

    async insert<T extends StoredDocument>(model: ModelDescriptor<T>, input: Fields): Promise<T> {
        const row = visualRecord(model.modelName, input);
        await this.insertRow(model, row);
        return visualReadDocument<T>(model.modelName, row);
    }

    private async update<T extends StoredDocument>(model: ModelDescriptor<T>, id: unknown, fields: Fields) {
        const em = this.manager();
        if (this.mongo) {
            const { ObjectId } = await import('@mikro-orm/mongodb');
            const _id = new ObjectId(String(id));
            const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
            const unset = Object.fromEntries(Object.entries(fields).filter(([, value]) => value === undefined).map(([key]) => [key, '']));
            await (em as MongoEntityManager).getCollection(model.modelName)
                .updateOne({ _id }, { $set: set, $unset: unset }, { session: em.getTransactionContext() });
        } else {
            await em.nativeUpdate(em.getMetadata().getByClassName(model.modelName).class, { _id: String(id) }, JSON.parse(JSON.stringify(fields, (_, value) => value === undefined ? null : value)));
        }
    }

    async patch<T extends StoredDocument>(model: ModelDescriptor<T>, id: unknown, fields: Fields): Promise<T | null> {
        const [row] = await this.readRows(model, { _id: id }, {}, 1);
        if (!row) return null;
        const patch = visualRecord(model.modelName, fields, row);
        delete patch._id;
        if (Object.keys(patch).length) await this.update(model, row._id, patch);
        return visualReadDocument<T>(model.modelName, { ...row, ...patch });
    }

    async append<T extends StoredDocument>(model: ModelDescriptor<T>, id: unknown, field: 'checks', value: unknown) {
        const em = this.manager();
        if (this.mongo) {
            const { ObjectId } = await import('@mikro-orm/mongodb');
            const _id = new ObjectId(String(id));
            await (em as MongoEntityManager).getCollection<{ checks: unknown[] }>(model.modelName)
                .updateOne({ _id }, { $push: { checks: value } }, { session: em.getTransactionContext() });
        } else {
            if (model.modelName !== 'VRSTest' || field !== 'checks') throw Error('Unsupported list field');
            await (em as SqlEntityManager).execute(
                "UPDATE vrstests SET checks=json_insert(COALESCE(checks,'[]'),'$[#]',?) WHERE _id=?",
                [String(value), String(id)]);
        }
    }

    async remove<T extends StoredDocument>(model: ModelDescriptor<T>, id: unknown): Promise<T | null> {
        const em = this.manager();
        if (this.mongo) {
            const { ObjectId } = await import('@mikro-orm/mongodb');
            const _id = new ObjectId(String(id));
            const row = await (em as MongoEntityManager).getCollection(model.modelName)
                .findOneAndDelete({ _id }, { session: em.getTransactionContext() });
            return row ? visualReadDocument<T>(model.modelName, row) : null;
        }
        const doc = await this.one(model, { _id: id });
        if (doc) await em.nativeDelete(em.getMetadata().getByClassName(model.modelName).class, { _id: String(id) });
        return doc;
    }

    async pull<T extends StoredDocument>(model: ModelDescriptor<T>, id: unknown, field: 'checks', value: unknown) {
        if (model.modelName !== 'VRSTest' || field !== 'checks') throw Error('Unsupported list field');
        const em = this.manager();
        if (this.mongo) {
            const { ObjectId } = await import('@mikro-orm/mongodb');
            const _id = new ObjectId(String(id));
            await (em as MongoEntityManager).getCollection<{ checks: InstanceType<typeof ObjectId>[] }>(model.modelName)
                .updateOne({ _id }, { $pull: { checks: new ObjectId(String(value)) } }, { session: em.getTransactionContext() });
        } else {
            await (em as SqlEntityManager).execute(
                'UPDATE vrstests SET checks=(SELECT json_group_array(value) FROM json_each(checks) WHERE value<>?) WHERE _id=?',
                [String(value), String(id)]);
        }
    }

    async ensure<T extends StoredDocument>(model: ModelDescriptor<T>, filter: Fields, defaults: Fields): Promise<T> {
        const existing = await this.one(model, filter);
        if (existing) return existing;
        const input = { ...defaults, ...filter };
        const row = visualRecord(model.modelName, input);
        const em = this.manager();
        if (this.mongo) {
            const where = visualReadFilter(model.modelName, filter);
            try {
                await (em as MongoEntityManager).getCollection(model.modelName)
                    .updateOne(where, { $setOnInsert: row }, { upsert: true, session: em.getTransactionContext() });
            } catch (error) {
                if (error && typeof error === 'object' && (error as { code?: unknown }).code === 11000) {
                    (error as { retryableEnsure?: boolean }).retryableEnsure = true;
                }
                throw error;
            }
        } else {
            await em.upsert(em.getMetadata().getByClassName(model.modelName).class, JSON.parse(JSON.stringify(row)),
                { onConflictFields: Object.keys(filter), onConflictAction: 'ignore' });
        }
        const saved = await this.one(model, filter);
        if (!saved) throw Error('Failed to create ' + model.modelName);
        return saved;
    }

    // Keep missing fields as a null group, matching the legacy pagination totals.
    async distinctValues<T extends StoredDocument>(model: ModelDescriptor<T>, filter: Fields, field: string): Promise<unknown[]> {
        const path = !field.includes('.') && visualField(model.modelName, field);
        if (path && path.kind === 'String' && !path.default) {
            const where = visualReadFilter(model.modelName, filter);
            const em = this.manager();
            if (this.mongo) {
                const rows = await (em as MongoEntityManager).getCollection(model.modelName)
                    .aggregate([{ $match: where }, { $group: { _id: '$' + field } }],
                        { session: em.getTransactionContext() }).toArray();
                return rows.map(row => row._id);
            }
            const rows = await (em as SqlEntityManager).createQueryBuilder<Fields>(em.getMetadata().getByClassName(model.modelName).class)
                .select(field).distinct().where(await sqliteReadFilter(model.modelName, where)).execute();
            return rows.map(row => row[field] ?? null);
        }
        // Arrays are whole groups. Mongo distinct() would flatten their elements.
        const rows = await this.many(model, filter, {}, [path ? field : '_id']);
        const values = new Map<string, unknown>();
        for (const row of rows) {
            const value = path ? row.get(field) ?? null : null;
            values.set(JSON.stringify(value), value);
        }
        return [...values.values()];
    }

    async page<T extends StoredDocument>(model: ModelDescriptor<T>, filter: Fields, options: PaginateOptions) {
        const size = parseInt(String(options.limit), 10);
        const limit = size >= 0 ? size : 10;
        const page = Math.max(1, parseInt(String(options.page), 10) || 1);
        const sort: Sort = {};
        for (const key of (options.sortBy || '_id:desc').split(',')) {
            const [field, order] = key.split(':');
            if (visualField(model.modelName, field)) sort[field] = order === 'desc' ? -1 : 1;
        }
        sort._id ??= Object.values(sort)[0] ?? -1;
        const results = await this.read(model, filter, sort, limit, (page - 1) * limit);
        const em = this.manager();
        const where = visualReadFilter(model.modelName, filter);
        const totalResults = this.mongo
            ? await (em as MongoEntityManager).getCollection(model.modelName).countDocuments(where, { session: em.getTransactionContext() })
            : await em.count(em.getMetadata().getByClassName(model.modelName).class, await sqliteReadFilter(model.modelName, where));
        for (const key of options.populate?.split(',') ?? []) {
            const ref = visualReference(model.modelName, key);
            if (!ref) continue;
            const ids = [...new Set(results.flatMap(doc => [doc.get(key)].flat()).filter(Boolean).map(String))];
            if (!ids.length) continue;
            const linked = await this.readRows({ modelName: ref }, { _id: { $in: ids } }, {});
            const byId = new Map(linked.map(item => [String(item._id), visualReadDocument<Fields>(ref, item)]));
            for (const doc of results) {
                const id = doc.get(key);
                const row = doc as unknown as Fields;
                if (Array.isArray(id)) row[key] = id.map(value => byId.get(String(value))).filter(Boolean);
                else if (id) row[key] = byId.get(String(id)) ?? null;
            }
        }
        return { results, page, limit, totalPages: Math.ceil(totalResults / limit), totalResults, timestamp: Date.now() };
    }
}
