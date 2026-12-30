import { ObjectId } from 'bson';
import { localDir } from '../lib/localMode';
import { Webhook } from '@models';
import { paginationOptions } from '@models/plugins/paginate.plugin';
import { PaginateOptions } from '@models/plugins/utils';
import log from '@logger';
import { validateWebhookUrl } from '@utils';
import { visual } from '../lib/visual';

interface WebhookRow {
    _id: ObjectId;
    url: string;
    events: string[];
    secret?: string;
    enabled: boolean;
    createdDate?: Date;
    meta?: Record<string, unknown>;
}

export interface WebhookPlain {
    _id: ObjectId;
    id: string;
    url: string;
    events: string[];
    secret?: string;
    enabled: boolean;
    createdDate?: Date;
    meta?: Record<string, unknown>;
}

export interface WebhookRecord extends WebhookPlain {
    toJSON(): WebhookPlain;
    toObject(): WebhookPlain;
}

const serializeWebhook = (row: WebhookRow): WebhookRecord => {
    const plain: WebhookPlain = {
        _id: row._id,
        id: row._id.toHexString(),
        url: row.url,
        events: row.events ?? ['check.updated', 'check.created'],
        ...(row.secret !== undefined ? { secret: row.secret } : {}),
        enabled: row.enabled ?? true,
        ...(row.createdDate !== undefined ? { createdDate: row.createdDate } : {}),
        ...(row.meta !== undefined ? { meta: row.meta } : {}),
    };
    const record = { ...plain } as WebhookRecord;
    Object.defineProperty(record, 'toJSON', {
        value: (): WebhookPlain => ({ ...plain }),
        enumerable: false,
    });
    Object.defineProperty(record, 'toObject', {
        value: (): WebhookPlain => ({ ...plain }),
        enumerable: false,
    });
    return record;
};

const toMongoSort = (sort: string | { _id: -1 }): Record<string, 1 | -1> => {
    if (typeof sort !== 'string') return sort;
    const entries = sort
        .split(/\s+/)
        .filter(Boolean)
        .map((part): [string, 1 | -1] => (
            part.startsWith('-') ? [part.slice(1), -1] : [part, 1]
        ));
    return Object.fromEntries(entries);
};

const normalizeWebhookFilter = (filter: Record<string, unknown>): Record<string, unknown> => {
    if (typeof filter._id === 'string' && ObjectId.isValid(filter._id)) {
        return { ...filter, _id: new ObjectId(filter._id) };
    }
    return filter;
};

const triggerWebhooks = async (event: string, payload: unknown) => {
    if (localDir) return;
    const db = visual?.mongoDatabase();
    const webhooks = db
        ? await db.collection<WebhookRow>(Webhook.collection.name)
            .find({ events: event, enabled: { $ne: false } })
            .toArray()
        : await Webhook.find({ events: event, enabled: { $ne: false } });

    for (const webhook of webhooks) {
        try {
            await validateWebhookUrl(webhook.url);
        } catch {
            log.error(`Skipping webhook ${webhook.url}: failed URL validation`);
            continue;
        }

        try {
            log.info(`Triggering webhook ${webhook.url} for event ${event}`);
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);

            const response = await fetch(webhook.url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Syngrisi-Event': event,
                    'X-Syngrisi-Secret': webhook.secret || ''
                },
                body: JSON.stringify({
                    event,
                    payload,
                    timestamp: new Date().toISOString()
                }),
                signal: controller.signal,
                redirect: 'error'
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
        } catch (error) {
            log.error(`Failed to trigger webhook ${webhook.url}: ${error}`);
        }
    }
};

const getWebhooks = async (filter: Record<string, unknown>, options: PaginateOptions) => {
    const db = visual?.mongoDatabase();
    if (!db) return Webhook.paginate(filter, options);

    const collection = db.collection<WebhookRow>(Webhook.collection.name);
    const { sort, limit, page, skip, countStrategy } = paginationOptions(filter, options);
    const where = normalizeWebhookFilter(filter);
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
        results: rows.map(serializeWebhook),
        page,
        limit,
        totalPages: Math.ceil(totalResults / limit),
        totalResults,
        timestamp: Number(Date.now() + String(process.hrtime()[1]).slice(3, 6)),
    };
};

const createWebhook = async (data: { url: string; events?: string[]; secret?: string; enabled?: boolean }) => {
    await validateWebhookUrl(data.url);
    const db = visual?.mongoDatabase();
    if (!db) return Webhook.create(data);

    const doc: WebhookRow = {
        _id: new ObjectId(),
        url: data.url,
        events: data.events ?? ['check.updated', 'check.created'],
        ...(data.secret !== undefined ? { secret: data.secret } : {}),
        enabled: data.enabled ?? true,
        createdDate: new Date(),
    };
    await db.collection<WebhookRow>(Webhook.collection.name).insertOne(doc);
    return serializeWebhook(doc);
};

const updateWebhook = async (id: string, data: Partial<{ url: string; events: string[]; secret: string; enabled: boolean }>) => {
    if (data.url) await validateWebhookUrl(data.url);
    const db = visual?.mongoDatabase();
    if (!db) {
        const webhook = await Webhook.findByIdAndUpdate(id, data, { new: true }).exec();
        if (!webhook) throw new Error(`cannot find webhook with id: ${id}`);
        return webhook;
    }

    if (!ObjectId.isValid(id)) {
        throw new Error(`cannot find webhook with id: ${id}`);
    }
    const definedFields = Object.fromEntries(
        Object.entries(data).filter(([, value]) => value !== undefined),
    );
    const collection = db.collection<WebhookRow>(Webhook.collection.name);
    const row = Object.keys(definedFields).length > 0
        ? await collection.findOneAndUpdate(
            { _id: new ObjectId(id) },
            { $set: definedFields },
            { returnDocument: 'after' },
        )
        : await collection.findOne({ _id: new ObjectId(id) });

    if (!row) throw new Error(`cannot find webhook with id: ${id}`);
    return serializeWebhook(row);
};

const removeWebhook = async (id: string) => {
    const db = visual?.mongoDatabase();
    if (!db) {
        const webhook = await Webhook.findByIdAndDelete(id).exec();
        if (!webhook) throw new Error(`cannot find webhook with id: ${id}`);
        return webhook;
    }

    if (!ObjectId.isValid(id)) {
        throw new Error(`cannot find webhook with id: ${id}`);
    }
    const row = await db.collection<WebhookRow>(Webhook.collection.name).findOneAndDelete({
        _id: new ObjectId(id),
    });
    if (!row) throw new Error(`cannot find webhook with id: ${id}`);
    return serializeWebhook(row);
};

export const webhookService = {
    triggerWebhooks,
    getWebhooks,
    createWebhook,
    updateWebhook,
    removeWebhook,
};
