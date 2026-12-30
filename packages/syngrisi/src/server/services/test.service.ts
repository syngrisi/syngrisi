import { Types } from 'mongoose';
import { checkService } from './index';
import { Test, Check, TestDocument } from '@models';
import log from "../lib/logger";
import { RequestUser } from '@types';
import type { QueryFilter as FilterQuery } from 'mongoose';
import { PaginateOptions, QueryResult } from '../models/plugins/utils';
import { visual, visualWrite } from '../lib/visual';

const toObjectId = (id: string) => {
    try {
        return new Types.ObjectId(id);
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

export const resolveTestIdsByBaselineSnapshot = async (
    baselineSnapshotId?: string,
    deps: { CheckModel?: typeof Check } = {},
): Promise<Types.ObjectId[]> => {
    const CheckModel = deps.CheckModel || Check;
    if (!baselineSnapshotId) return [];
    const objectId = toObjectId(baselineSnapshotId);
    if (!objectId) return [];
    const filter = { baselineId: objectId };
    if (visual && !deps.CheckModel) {
        const checks = await visual.many(Check, filter, {}, ['test']);
        const testIds = new Set(checks.filter((check) => check.test != null).map((check) => String(check.test)));
        return Array.from(testIds, (id) => new Types.ObjectId(id));
    }
    const testIds = await CheckModel.find(filter).distinct('test');
    return testIds.map((id) => new Types.ObjectId(id));
};

type QueryTestsDeps = {
    CheckModel?: typeof Check
    TestModel?: typeof Test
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
    if (visual && !deps.TestModel) return visual.page(Test, filter, options);
    return (deps.TestModel || Test).paginate(filter, options);
};

const queryTestsDistinct = async (filter: FilterQuery<TestDocument>, options: PaginateOptions) => {
    if (visual) {
        const field = options.field || '';
        const hasField = Boolean(Test.schema.path(field));
        const rows = await visual.many(Test, filter || {}, {}, [hasField ? field : '_id']);
        const values = new Map<string, unknown>();
        for (const row of rows) {
            const value = hasField ? row.get(field) : null;
            values.set(JSON.stringify(value ?? null), value ?? null);
        }

        const direction = (options.sortBy || '_id:desc').split(',')
            .find((sort) => sort.startsWith('_id:')) === '_id:asc' ? 1 : -1;
        const sortKey = (value: unknown) => {
            if (!Array.isArray(value)) return JSON.stringify(value);
            // MongoDB sorts arrays by the smallest or largest member.
            const keys = value.map((member) => JSON.stringify(member)).sort();
            return (direction === 1 ? keys[0] : keys.at(-1)) ?? '';
        };
        const groups = [...values.values()].sort((left, right) => {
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
    }
    const tests = await Test.paginateDistinct({filter: filter ? JSON.stringify(filter) : null}, options);
    return tests;
};

const remove = (id: string, user: RequestUser) => visualWrite(async () => {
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
        const checks = visual
            ? await visual.many(Check, { test: id }, {}, ['_id'])
            : await Check.find({ test: id });
        for (const check of checks) {
            await checkService.remove(String(check._id), user);
        }
        return visual ? visual.remove(Test, id) : Test.findByIdAndDelete(id);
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
    const CheckModel = deps.CheckModel || Check;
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
    const checks = visual && !deps.CheckModel
        ? await visual.many(Check, filter, {}, ['_id', 'actualSnapshotId'])
        : await CheckModel.find(filter).exec();

    for (const check of checks) {
        await acceptCheck(check._id, String(check.actualSnapshotId), user);
    }
    return { message: 'success' };
});

const getById = async (id: string) => visual ? visual.one(Test, { _id: id }) : Test.findById(id).exec();
const findByRun = async (runId: string, projection = '') => Test.find({ run: runId }).select(projection).lean().exec();

export {
    getById,
    findByRun,
    queryTests,
    queryTestsDistinct,
    remove,
    accept,
    buildEmptyResult,
};
