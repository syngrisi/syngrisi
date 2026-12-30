import { AsyncLocalStorage } from 'node:async_hooks';
import { BSONRegExp } from 'bson';
import { localDir } from './localMode';
import { isAbsolute, join } from 'node:path';
import mongoose, { type Model } from 'mongoose';
import type { EntityManager, MikroORM } from '@mikro-orm/core';
import type { MongoEntityManager } from '@mikro-orm/mongodb';
import type { SqlEntityManager } from '@mikro-orm/sql';
import type { PaginateOptions } from '../models/plugins/utils';
import { hasVisualRecord, visualRecord } from './visualRecords';
import { visualProperties, visualSchemas } from './visualSchemas';
import { env } from '../envConfig';

// Read queries and public documents retain the Mongoose compatibility surface.
// Snapshot, DOM snapshot and suite writes use independent persistence contracts.
const names = visualSchemas.map(schema => schema.name);
type Fields = Record<string, unknown>;
type Sort = Record<string, 1 | -1>;
type Effect = () => unknown;
type Scope = { em: EntityManager; effects: Effect[]; rollback: Effect[] };
export let visual: VisualStore | null = null;

export async function openVisual(uri: string) {
    if (!localDir && env.SYNGRISI_VISUAL_DRIVER === 'mongoose') return;
    if (!localDir && !env.SYNGRISI_TEST_MODE) throw Error('Visual ORM drivers require test mode');
    const mongo = env.SYNGRISI_VISUAL_DRIVER === 'mikro-mongo';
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
            dbName: mongoose.connection.name, ensureIndexes: false });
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
                await mongoose.model(schema.name).init();
                for (const { properties, unique, name } of schema.indexes) {
                    if (!unique && !name) continue;
                    const keys = Object.fromEntries(properties.map(field => [field, 1 as const]));
                    await db.collection(schema.collection).createIndex(keys, { unique: Boolean(unique), name });
                }
            }
        } else {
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
        }
        visual = new VisualStore(orm, mongo, transactions);
    } catch (error) {
        await orm.close(true);
        throw error;
    }
}

export function visualWrite<T>(fn: () => Promise<T>): Promise<T> {
    return visual ? visual.write(fn) : fn();
}

class VisualStore {
    private readonly scope = new AsyncLocalStorage<Scope>();
    constructor(private orm: MikroORM, private mongo: boolean, private transactions: boolean) {}
    close() { return this.orm.close(true); }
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
        const effects: Effect[] = [];
        const rollback: Effect[] = [];
        const run = (em: EntityManager) => this.scope.run({ em, effects, rollback }, fn);
        const em = this.orm.em.fork();
        let result: T;
        try {
            result = this.transactions ? await em.transactional(run) : await run(em);
        } catch (error) {
            if (this.transactions) await Promise.allSettled(rollback.map(async cleanup => cleanup()));
            throw error;
        }
        for (const effect of effects) await effect();
        return result;
    }

    afterRollback(fn: Effect) {
        this.scope.getStore()?.rollback.push(fn);
    }

    afterCommit(fn: Effect) {
        const scope = this.scope.getStore();
        if (scope) scope.effects.push(fn);
        else return fn();
    }

    // Mongo scalar matches an array element and negative selectors include
    // absent fields. SQLite needs explicit membership and NULL handling.
    private async sqliteFilter<T>(model: Model<T>, where: Fields) {
        const { raw } = await import('@mikro-orm/sql');
        const convert = (filter: Fields): Fields => {
            const result: Fields = {};
            const extra: Fields[] = [];
            for (const [key, value] of Object.entries(filter)) {
                if ((key === '$or' || key === '$and') && Array.isArray(value)) {
                    result[key] = value.map(convert);
                    continue;
                }
                const op = (value && typeof value === 'object' ? value : {}) as Fields;
                if (typeof op.$regex === 'string') {
                    // Quick filters send plain search strings with optional anchors.
                    // Keep the pattern bound as data, including literal SQL wildcards.
                    const pattern = op.$regex;
                    // Decode only the literal forms emitted by generateItemFilter and escapeRegExp.
                    const negative = pattern.startsWith('^((?!') && pattern.endsWith(').)*$');
                    const start = !negative && pattern.startsWith('^');
                    const end = !negative && pattern.endsWith('$') && !pattern.endsWith('\\$');
                    const body = negative ? pattern.slice(5, -5) : pattern.slice(start ? 1 : 0, end ? -1 : undefined);
                    const literal = /\\([-[\]{}()*+?.,\\^$|#\s])/g;
                    if (model.schema.path(key)?.instance !== 'String' || !/^\w+$/.test(key) ||
                        /[.*+?(){}[\]\\|^$]/.test(body.replace(literal, '')) ||
                        (op.$options && !['i', 'im', 'mi', 'm'].includes(String(op.$options)))) {
                        throw Error('Unsupported local search pattern');
                    }
                    const text = body.replace(literal, '$1');
                    const insensitive = String(op.$options).includes('i');
                    const column = insensitive ? 'lower("' + key + '")' : '"' + key + '"';
                    const needle = insensitive ? text.toLowerCase() : text;
                    const expression = start && end ? column + ' = ?'
                        : end ? 'substr(' + column + ', -length(?)) = ?'
                            : 'instr(' + column + ', ?) ' + (negative ? '= 0' : start ? '= 1' : '> 0');
                    extra.push({ [raw('(' + expression + ')', end && !start ? [needle, needle] : [needle])]: 1 });
                } else if (key === 'status' && model.modelName === 'VRSCheck') {
                    const values = op.$in ?? op.$nin ?? [op.$ne ?? op.$eq ?? value];
                    if (!Array.isArray(values) || !values.every(v => typeof v === 'string')) {
                        throw Error('Unsupported check status filter');
                    }
                    const exists = raw('exists (select 1 from json_each(status) where value in (' +
                        values.map(() => '?').join(',') + '))', values);
                    extra.push({ [exists]: ('$ne' in op || '$nin' in op) ? 0 : 1 });
                } else if (('$ne' in op && op.$ne !== null) || ('$nin' in op && Array.isArray(op.$nin) && !op.$nin.includes(null))) {
                    extra.push({ $or: [{ [key]: value }, { [key]: null }] });
                } else {
                    result[key] = value;
                }
            }
            return extra.length ? { $and: [...(Object.keys(result).length ? [result] : []), ...extra] } : result;
        };
        // A project selector adds $oid, so EJSON also materializes sibling regex filters.
        // Preserve their operators when converting BSON values to SQLite primitives.
        return convert(JSON.parse(JSON.stringify(where, (_, value) => value instanceof BSONRegExp
            ? { $regex: value.pattern, $options: value.options }
            : value)));
    }

    private async readRows<T>(model: Model<T>, filter: Fields, sort: Sort, limit?: number, offset = 0, fields?: string[]) {
        const em = this.manager();
        const query = model.find();
        const where = query.cast(model, { ...filter });
        if (this.mongo) {
            const collection = (em as MongoEntityManager).getCollection(model.modelName);
            const cursor = collection.find(where, { session: em.getTransactionContext(), sort, skip: offset, limit });
            if (fields) cursor.project(Object.fromEntries(fields.map(field => [field, 1])));
            return cursor.toArray();
        }
        const rows = await em.find(em.getMetadata().getByClassName(model.modelName).class, await this.sqliteFilter(model, where), {
            orderBy: sort, fields, limit: limit || undefined, offset, disableIdentityMap: true,
        });
        // SQL columns for missing optional fields are NULL. Legacy JSON omits them.
        return rows.map(row => Object.fromEntries(
            Object.entries(row).filter(([, value]) => value != null),
        ));
    }

    private async read<T>(model: Model<T>, filter: Fields, sort: Sort, limit?: number, offset?: number, fields?: string[]) {
        const rows = await this.readRows(model, filter, sort, limit, offset, fields);
        return rows.map(row => model.hydrate(row));
    }

    async one<T>(model: Model<T>, filter: Fields, sort: Sort = {}) {
        return (await this.read(model, filter, sort, 1))[0] ?? null;
    }

    many<T>(model: Model<T>, filter: Fields, sort: Sort = {}, fields?: string[]) {
        return this.read(model, filter, sort, undefined, 0, fields);
    }

    private async insertRow<T>(model: Model<T>, row: Fields) {
        const em = this.manager();
        if (this.mongo) {
            await (em as MongoEntityManager).getCollection(model.modelName)
                .insertOne(row, { session: em.getTransactionContext() });
        } else {
            await em.insert(em.getMetadata().getByClassName(model.modelName).class, JSON.parse(JSON.stringify(row)));
        }
    }

    async insert<T>(model: Model<T>, input: Fields) {
        const row = visualRecord(model.modelName, input);
        await this.insertRow(model, row);
        return model.hydrate(row);
    }

    // The remaining visual models still validate and encode through their legacy documents.
    async save<T extends mongoose.Document<unknown>>(doc: T): Promise<T> {
        const model = doc.$model();
        if (hasVisualRecord(model.modelName)) throw Error('Use insert or patch for ' + model.modelName);
        await doc.validate();
        const row = doc.toObject({ depopulate: true, transform: false });
        if (doc.isNew) {
            row.__v ??= 0;
            await this.insertRow(model, row);
        } else {
            const patch = Object.fromEntries(doc.directModifiedPaths().map(key => [key, row[key]]));
            if (Object.keys(patch).length) await this.update(model, doc._id, patch);
        }
        return model.hydrate(row) as T;
    }

    private async update<T>(model: Model<T>, id: unknown, fields: Fields) {
        const em = this.manager();
        if (this.mongo) {
            const _id = hasVisualRecord(model.modelName) ? id : model.schema.path('_id').cast(id);
            const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
            const unset = Object.fromEntries(Object.entries(fields).filter(([, value]) => value === undefined).map(([key]) => [key, '']));
            await (em as MongoEntityManager).getCollection(model.modelName)
                .updateOne({ _id }, { $set: set, $unset: unset }, { session: em.getTransactionContext() });
        } else {
            await em.nativeUpdate(em.getMetadata().getByClassName(model.modelName).class, { _id: String(id) }, JSON.parse(JSON.stringify(fields, (_, value) => value === undefined ? null : value)));
        }
    }

    async patch<T>(model: Model<T>, id: unknown, fields: Fields) {
        if (hasVisualRecord(model.modelName)) {
            const [row] = await this.readRows(model, { _id: id }, {}, 1);
            if (!row) return null;
            const patch = visualRecord(model.modelName, fields, row);
            if (Object.keys(patch).length) await this.update(model, row._id, patch);
            return model.hydrate({ ...row, ...patch });
        }
        const doc = await this.one(model, { _id: id });
        if (!doc) return null;
        doc.set(fields);
        return this.save(doc);
    }

    async append<T>(model: Model<T>, id: unknown, field: 'checks', value: unknown) {
        const em = this.manager();
        if (this.mongo) {
            const _id = model.schema.path('_id').cast(id);
            await (em as MongoEntityManager).getCollection<{ checks: unknown[] }>(model.modelName)
                .updateOne({ _id }, { $push: { checks: value } }, { session: em.getTransactionContext() });
        } else {
            if (model.modelName !== 'VRSTest' || field !== 'checks') throw Error('Unsupported list field');
            await (em as SqlEntityManager).execute(
                "UPDATE vrstests SET checks=json_insert(COALESCE(checks,'[]'),'$[#]',?) WHERE _id=?",
                [String(value), String(id)]);
        }
    }

    async remove<T>(model: Model<T>, id: unknown) {
        const em = this.manager();
        if (this.mongo) {
            const _id = model.schema.path('_id').cast(id);
            const row = await (em as MongoEntityManager).getCollection(model.modelName)
                .findOneAndDelete({ _id }, { session: em.getTransactionContext() });
            return row ? model.hydrate(row) : null;
        }
        const doc = await this.one(model, { _id: id });
        if (doc) await em.nativeDelete(em.getMetadata().getByClassName(model.modelName).class, { _id: String(id) });
        return doc;
    }

    async pull<T>(model: Model<T>, id: unknown, field: 'checks', value: unknown) {
        if (model.modelName !== 'VRSTest' || field !== 'checks') throw Error('Unsupported list field');
        const em = this.manager();
        if (this.mongo) {
            const _id = model.schema.path('_id').cast(id);
            await (em as MongoEntityManager).getCollection<{ checks: mongoose.Types.ObjectId[] }>(model.modelName)
                .updateOne({ _id }, { $pull: { checks: new mongoose.Types.ObjectId(String(value)) } }, { session: em.getTransactionContext() });
        } else {
            await (em as SqlEntityManager).execute(
                'UPDATE vrstests SET checks=(SELECT json_group_array(value) FROM json_each(checks) WHERE value<>?) WHERE _id=?',
                [String(value), String(id)]);
        }
    }

    async ensure<T>(model: Model<T>, filter: Fields, defaults: Fields) {
        const existing = await this.one(model, filter);
        if (existing) return existing;
        const input = { ...defaults, ...filter };
        let row: Fields;
        if (hasVisualRecord(model.modelName)) {
            row = visualRecord(model.modelName, input);
        } else {
            const doc = new model(input);
            await doc.validate();
            row = doc.toObject({ transform: false }) as unknown as Fields;
            row.__v ??= 0;
        }
        const em = this.manager();
        if (this.mongo) {
            const where = model.find().cast(model, filter);
            await (em as MongoEntityManager).getCollection(model.modelName)
                .updateOne(where, { $setOnInsert: row }, { upsert: true, session: em.getTransactionContext() });
        } else {
            await em.upsert(em.getMetadata().getByClassName(model.modelName).class, JSON.parse(JSON.stringify(row)),
                { onConflictFields: Object.keys(filter), onConflictAction: 'ignore' });
        }
        const saved = await this.one(model, filter);
        if (!saved) throw Error('Failed to create ' + model.modelName);
        return saved;
    }

    // Keep missing fields as a null group, matching the legacy pagination totals.
    async distinctValues<T>(model: Model<T>, filter: Fields, field: string): Promise<unknown[]> {
        const path = Object.hasOwn(model.schema.paths, field) && model.schema.path(field);
        if (path && path.instance === 'String' && path.options.default === undefined) {
            const where = model.find().cast(model, { ...filter });
            const em = this.manager();
            if (this.mongo) {
                const rows = await (em as MongoEntityManager).getCollection(model.modelName)
                    .aggregate([{ $match: where }, { $group: { _id: '$' + field } }],
                        { session: em.getTransactionContext() }).toArray();
                return rows.map(row => row._id);
            }
            const rows = await (em as SqlEntityManager).createQueryBuilder<Fields>(em.getMetadata().getByClassName(model.modelName).class)
                .select(field).distinct().where(await this.sqliteFilter(model, where)).execute();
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

    async page<T>(model: Model<T>, filter: Fields, options: PaginateOptions) {
        const size = parseInt(String(options.limit), 10);
        const limit = size >= 0 ? size : 10;
        const page = Math.max(1, parseInt(String(options.page), 10) || 1);
        const sort: Sort = {};
        for (const key of (options.sortBy || '_id:desc').split(',')) {
            const [field, order] = key.split(':');
            if (model.schema.path(field)) sort[field] = order === 'desc' ? -1 : 1;
        }
        sort._id ??= Object.values(sort)[0] ?? -1;
        const results = await this.read(model, filter, sort, limit, (page - 1) * limit);
        const em = this.manager();
        const where = model.find().cast(model, filter);
        const totalResults = this.mongo
            ? await (em as MongoEntityManager).getCollection(model.modelName).countDocuments(where, { session: em.getTransactionContext() })
            : await em.count(em.getMetadata().getByClassName(model.modelName).class, await this.sqliteFilter(model, where));
        for (const key of options.populate?.split(',') ?? []) {
            const path = model.schema.path(key);
            const ref = path?.options.ref ?? path?.getEmbeddedSchemaType()?.options.ref;
            if (!this.supports(ref)) continue;
            const ids = [...new Set(results.flatMap(doc => [doc.get(key)].flat()).filter(Boolean).map(String))];
            if (!ids.length) continue;
            const linked = await this.many(mongoose.model<mongoose.Document>(ref), { _id: { $in: ids } });
            const byId = new Map(linked.map(item => [String(item._id), item]));
            for (const doc of results) {
                const id = doc.get(key);
                if (Array.isArray(id)) doc.set(key, id.map(value => byId.get(String(value))).filter(Boolean));
                else if (id) doc.set(key, byId.get(String(id)) ?? null);
            }
        }
        return { results, page, limit, totalPages: Math.ceil(totalResults / limit), totalResults, timestamp: Date.now() };
    }
}
