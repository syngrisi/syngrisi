import { ObjectId } from 'bson';
import { Log, LogDocument } from '@models';
import log from '@lib/logger';
import { LogOpts } from '@root/src/types';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { paginationOptions } from '@models/plugins/paginate.plugin';
import { PaginateOptions } from '@models/plugins/utils';
import { env } from '@env';
import { visual } from '../lib/visual';

interface LogRow {
    _id: ObjectId;
    timestamp?: Date;
    level?: string;
    message?: string;
    meta?: Record<string, unknown>;
    hostname?: string;
}

const queryLogs = async (filter: FilterQuery<LogDocument>, options: PaginateOptions) => {
    const db = visual?.mongoDatabase();
    if (!db) return Log.paginate(filter, options);

    const collection = db.collection<LogRow>(Log.collection.name);
    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
    const query = Log.find(filter).sort(sort);
    const where = query.cast(Log);
    const [totalResults, rows] = await Promise.all([
        countStrategy === 'estimated'
            ? collection.estimatedDocumentCount()
            : collection.countDocuments(where),
        collection.find(where, {
            sort: query.getOptions().sort,
            skip,
            limit,
        }).toArray(),
    ]);

    return {
        results: rows.map(row => ({
            ...row,
            id: String(row._id),
        })),
        page,
        limit,
        totalPages: Math.ceil(totalResults / limit),
        totalResults,
        timestamp: Number(Date.now() + String(process.hrtime()[1]).slice(3, 6)),
    };
};

const distinct = async (field: string) => {
    const db = visual?.mongoDatabase();
    if (!db) return Log.distinct(field);
    return db.collection<LogRow>(Log.collection.name).distinct(field);
};

type LogBody = LogOpts & { message: string; level?: string };

const createLogs = async (body: LogBody) => {
    const payload = {
        message: body.message,
        level: body.level || 'debug',
        user: body.user,
        scope: body.scope || 'test_scope',
        msgType: body.msgType || 'TEST_MSG_TYPE',
    };

    // In test mode we write directly to Mongo to keep assertions deterministic
    if (env.SYNGRISI_TEST_MODE) {
        const doc = {
            message: payload.message,
            level: payload.level,
            meta: { user: payload.user, scope: payload.scope, msgType: payload.msgType },
            timestamp: new Date(),
        };
        const db = visual?.mongoDatabase();
        if (db) {
            await db.collection<LogRow>(Log.collection.name).insertOne({
                _id: new ObjectId(),
                ...doc,
            });
        } else {
            await Log.create(doc);
        }
    } else {
        log[payload.level as keyof typeof log](payload.message, {
            user: payload.user,
            scope: payload.scope,
            msgType: payload.msgType,
        });
    }
    return { message: 'success' };
};

const createManyLogs = async (bodies: LogBody[]) => {
    const payloads = bodies.map(body => ({
        message: body.message,
        level: body.level || 'debug',
        user: body.user,
        scope: body.scope || 'test_scope',
        msgType: body.msgType || 'TEST_MSG_TYPE',
    }));

    if (env.SYNGRISI_TEST_MODE) {
        const docs = payloads.map(p => ({
            message: p.message,
            level: p.level,
            meta: { user: p.user, scope: p.scope, msgType: p.msgType },
            timestamp: new Date(),
        }));
        const db = visual?.mongoDatabase();
        if (db) {
            if (docs.length > 0) {
                await db.collection<LogRow>(Log.collection.name).insertMany(
                    docs.map(doc => ({ _id: new ObjectId(), ...doc })),
                );
            }
        } else {
            await Log.insertMany(docs);
        }
    } else {
        payloads.forEach(payload => {
            log[payload.level as keyof typeof log](payload.message, {
                user: payload.user,
                scope: payload.scope,
                msgType: payload.msgType,
            });
        });
    }
    return { message: 'success', count: bodies.length };
};

export {
    queryLogs,
    distinct,
    createLogs,
    createManyLogs,
};
