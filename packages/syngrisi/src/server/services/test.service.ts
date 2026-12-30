import { ObjectId } from '@mikro-orm/mongodb';
import { checkService } from './index';
import { Test, Check, TestDocument, type FilterQuery } from '@models';
import log from '../lib/logger';
import { RequestUser } from '@types';
import { PaginateOptions, QueryResult } from '../models/plugins/utils';
import { requireVisual, visualWrite } from '../lib/visual';

const toObjectId = (id: string) => {
    try {
        return new ObjectId(id);
    } catch {
        return null;
    }
};

const buildEmptyResult = (options: PaginateOptions): QueryResult => {
    const limit = options.limit ? Number(options.limit) : 10;
    const page = options.page ? Number(options.page) : 1;
    return {
        results: [],
        page,
        limit,
        totalPages: 0,
        totalResults: 0,
        timestamp: Date.now(),
    };
};

type LegacyCheckModel = {
    find(filter: Record<string, unknown>): {
        distinct(field: string): Promise<Array<ObjectId | string>>;
        exec(): Promise<Array<{ _id: unknown; actualSnapshotId: unknown }>>;
    };
};

type LegacyTestModel = {
    paginate(filter: FilterQuery<TestDocument>, options: PaginateOptions): Promise<QueryResult>;
};

export const resolveTestIdsByBaselineSnapshot = async (
    baselineSnapshotId?: string,
    deps: { CheckModel?: typeof Check } = {},
): Promise<ObjectId[]> => {
    if (!baselineSnapshotId) return [];
    const objectId = toObjectId(baselineSnapshotId);
    if (!objectId) return [];
    const filter = { baselineId: objectId };
    if (deps.CheckModel) {
        const testIds = await (deps.CheckModel as unknown as LegacyCheckModel).find(filter).distinct('test');
        return testIds.map((id) => new ObjectId(String(id)));
    }
    const checks = await requireVisual().many(Check, filter, {}, ['test']);
    const testIds = new Set(checks.filter((check) => check.test != null).map((check) => String(check.test)));
    return Array.from(testIds, (id) => new ObjectId(id));
};

type QueryTestsDeps = {
    CheckModel?: typeof Check;
    TestModel?: typeof Test;
};

const queryTests = async (
    filter: FilterQuery<TestDocument>,
    options: PaginateOptions,
    baselineSnapshotId?: string,
    deps: QueryTestsDeps = {},
) => {
    if (baselineSnapshotId) {
        const testIds = await resolveTestIdsByBaselineSnapshot(baselineSnapshotId, deps);
        if (!testIds.length) {
            return buildEmptyResult(options);
        }
        filter._id = { $in: testIds };
    }
    if (deps.TestModel) {
        return (deps.TestModel as unknown as LegacyTestModel).paginate(filter, options);
    }
    return requireVisual().page(Test, filter, options);
};

const queryTestsDistinct = async (filter: FilterQuery<TestDocument>, options: PaginateOptions) => {
    const field = options.field || '';
    const values = await requireVisual().distinctValues(Test, filter || {}, field);
    const direction = (options.sortBy || '_id:desc').split(',')
        .find((sort) => sort.startsWith('_id:')) === '_id:asc' ? 1 : -1;
    const sortKey = (value: unknown) => {
        if (!Array.isArray(value)) return JSON.stringify(value);
        // MongoDB sorts arrays by the smallest or largest member.
        const keys = value.map((member) => JSON.stringify(member)).sort();
        return (direction === 1 ? keys[0] : keys.at(-1)) ?? '';
    };
    const groups = values.sort((left, right) => {
        if (left === null) return -direction;
        if (right === null) return direction;
        const a = sortKey(left);
        const b = sortKey(right);
        return direction * (a < b ? -1 : a > b ? 1 : 0);
    });
    const requestedLimit = parseInt(String(options.limit), 10);
    const limit = requestedLimit === 0 ? Number.MAX_SAFE_INTEGER : requestedLimit > 0 ? requestedLimit : 10;
    const page = Math.max(1, parseInt(String(options.page), 10) || 1);
    const skip = (page - 1) * limit;
    return {
        results: groups.slice(skip, skip + limit).filter(Boolean).map((name) => ({ name })),
        page,
        limit,
        totalPages: Math.ceil(groups.length / limit),
        totalResults: groups.length,
        timestamp: Date.now(),
    };
};

const remove = (id: string, user: RequestUser) => visualWrite(async () => {
    const store = requireVisual();
    const logOpts = {
        scope: 'removeTest',
        itemType: 'test',
        ref: id,
        user: user?.username,
        msgType: 'REMOVE',
    };
    log.info(`remove test with, id: '${id}', user: '${user.username}'`, logOpts);

    try {
        log.debug(`try to delete all checks associated to test with ID: '${id}'`, logOpts);
        const checks = await store.many(Check, { test: id }, {}, ['_id']);
        for (const check of checks) {
            await checkService.remove(String(check._id), user);
        }
        return store.remove(Test, id);
    } catch (e: unknown) {
        log.error(`cannot remove test with id: ${id} error: ${(e instanceof Error) ? e.stack : String(e)}`, logOpts);
        throw e;
    }
});

const accept = (
    id: string,
    user: RequestUser,
    // When provided, only these checks of the test are accepted (e.g. the "AI
    // match / similar" grid shows a filtered subset — accepting the test must
    // not silently accept the hidden, non-matching checks). Empty/undefined =
    // accept the whole test (unchanged behaviour).
    checkIds?: string[],
    deps: { CheckModel?: typeof Check; acceptCheck?: typeof checkService.accept } = {},
) => visualWrite(async () => {
    const acceptCheck = deps.acceptCheck || checkService.accept;
    const logOpts = {
        scope: 'acceptTest',
        itemType: 'test',
        ref: id,
        user: user?.username,
        msgType: 'ACCEPT',
    };
    const scoped = Array.isArray(checkIds) && checkIds.length > 0;
    log.info(`accept test with, id: '${id}', user: '${user.username}'${scoped ? `, scoped to ${checkIds!.length} check(s)` : ''}`, logOpts);

    const filter: FilterQuery<unknown> = scoped
        ? { test: id, _id: { $in: checkIds } }
        : { test: id };
    const checks = deps.CheckModel
        ? await (deps.CheckModel as unknown as LegacyCheckModel).find(filter).exec()
        : await requireVisual().many(Check, filter, {}, ['_id', 'actualSnapshotId']);

    for (const check of checks) {
        await acceptCheck(String(check._id), String(check.actualSnapshotId), user);
    }
    return { message: 'success' };
});

const getById = async (id: string) => requireVisual().one(Test, { _id: id });
const findByRun = async (runId: string, projection = '') => {
    const fields = projection.split(/\s+/).filter(Boolean);
    return requireVisual().many(Test, { run: runId }, {}, fields.length ? fields : undefined);
};

export {
    getById,
    findByRun,
    queryTests,
    queryTestsDistinct,
    remove,
    accept,
    buildEmptyResult,
};
