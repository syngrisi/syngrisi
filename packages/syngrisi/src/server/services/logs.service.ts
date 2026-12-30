import { ObjectId } from '@mikro-orm/mongodb';
import { type FilterQuery, Log, type LogDocument } from '@models';
import log from '@lib/logger';
import { LogOpts } from '@root/src/types';
import { paginationOptions, toMongoSort } from '@models/plugins/paginate.plugin';
import { PaginateOptions } from '@models/plugins/utils';
import { env } from '@env';
import { castMongoFilter, requireMongoDb } from '../lib/mongoStorage';

interface LogRow {
    _id: ObjectId;
    timestamp?: Date;
    level?: string;
    message?: string;
    meta?: Record<string, unknown>;
    hostname?: string;
}

const queryLogs = async (filter: FilterQuery<LogDocument>, options: PaginateOptions) => {
    const db = requireMongoDb();
    const collection = db.collection<LogRow>(Log.collection.name);
    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
    const where = castMongoFilter(filter as Record<string, unknown>, {
        objectIdFields: ['_id'],
        dateFields: ['createdDate', 'updatedDate', 'expiration', 'timestamp'],
    });
    const [totalResults, rows] = await Promise.all([
        countStrategy === 'estimated'
            ? collection.estimatedDocumentCount()
            : collection.countDocuments(where),
        collection.find(where, {
            sort: toMongoSort(sort),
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
    return requireMongoDb().collection<LogRow>(Log.collection.name).distinct(field);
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
        const db = requireMongoDb();
        await db.collection<LogRow>(Log.collection.name).insertOne({
            _id: new ObjectId(),
            ...doc,
        });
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
        const db = requireMongoDb();
        if (docs.length > 0) {
            await db.collection<LogRow>(Log.collection.name).insertMany(
                docs.map(doc => ({ _id: new ObjectId(), ...doc })),
            );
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
