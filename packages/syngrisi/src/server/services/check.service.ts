import {
    Check,
    Test,
    Suite,
    Baseline,
    CheckDocument,
    Snapshot,
    App,
} from '@models';

import { ObjectId } from 'bson';
import { Types, type ClientSession } from 'mongoose';
import { PaginateOptions } from '@models/plugins/utils';
import { calculateAcceptedStatus, buildIdentObject } from '@utils';
import * as snapshotService from './snapshot.service';
import { domSnapshotService } from './dom-snapshot.service';
import * as orm from '@lib/dbItems';
import log from '@lib/logger';
import { BaselineDocument } from '@models/Baseline.model';
import { LogOpts, RequestUser } from '@root/src/types';
import { webhookService } from './webhook.service';
import { compareCheck } from './comparison.service';
import { CreateCheckParamsExtended } from '../../types/Check';
import { localDir } from '../lib/localMode';
import { visual, visualWrite } from '../lib/visual';

async function calculateTestStatus(testId: string): Promise<string> {
    const checksInTest = visual
        ? await visual.many(Check, { test: testId }, {}, ['status'])
        : await Check.find({ test: testId });
    const statuses = checksInTest.map((x: CheckDocument) => x.status[0]);
    let testCalculatedStatus = 'Failed';
    if (statuses.every((x: string) => (x === 'new') || (x === 'passed'))) {
        testCalculatedStatus = 'Passed';
    }
    if (statuses.every((x: string) => (x === 'new'))) {
        testCalculatedStatus = 'New';
    }
    return testCalculatedStatus;
}


type BaselineParams = Pick<CheckDocument,
    'name' | 'app' | 'branch' | 'browserName' | 'browserVersion' | 'browserFullVersion' | 'viewport' | 'os'
    | 'markedAs' | 'markedById' | 'markedByUsername' | 'markedDate' | 'actualSnapshotId'
>;

const validateBaselineParam = (params: BaselineParams): void => {
    const mandatoryParams: (keyof BaselineParams)[] = ['markedAs', 'markedById', 'markedByUsername', 'markedDate'];
    for (const param of mandatoryParams) {
        if (!params[param]) {
            const errMsg = `invalid baseline parameters, '${param}' is empty, params: ${JSON.stringify(params)}`;
            log.error(errMsg);
            throw new Error(errMsg);
        }
    }
};

async function createNewBaseline(params: BaselineParams): Promise<BaselineDocument> {
    const logOpts = {
        scope: 'createNewBaseline',
        msgType: 'CREATE',
    };


    validateBaselineParam(params);
    const snapshotId = params.actualSnapshotId;
    if (!snapshotId) throw new Error('Cannot create a baseline without a snapshot');

    const { name, viewport, browserName, os, app, branch } = params;
    const identFields = buildIdentObject({ name, viewport, browserName, os, app: app?.toString(), branch });

    const lastBaseline = visual
        ? await visual.one(Baseline, { ...identFields }, { createdDate: -1 })
        : await Baseline.findOne(identFields).sort({ createdDate: -1 }).exec();
    const filter = { ...identFields, snapshootId: snapshotId };

    const baselineParams: Record<string, unknown> = { ...identFields };
    // Record the capture version without changing the baseline identity.
    if (params.browserVersion) baselineParams.browserVersion = params.browserVersion;
    if (params.browserFullVersion) baselineParams.browserFullVersion = params.browserFullVersion;
    if (lastBaseline?.ignoreRegions) {
        baselineParams.ignoreRegions = lastBaseline.ignoreRegions;
    }
    if (typeof lastBaseline?.toleranceThreshold === 'number') {
        baselineParams.toleranceThreshold = lastBaseline.toleranceThreshold;
    }

    const update = {
        $setOnInsert: {
            ...baselineParams,
            snapshootId: snapshotId,
            createdDate: new Date(),
        },
        $set: {
            markedAs: params.markedAs,
            markedById: params.markedById,
            markedByUsername: params.markedByUsername,
            lastMarkedDate: params.markedDate,
        },
    };

    try {
        let baseline: BaselineDocument;
        if (visual) {
            baseline = await visual.ensure(Baseline, filter, { ...update.$setOnInsert, ...update.$set });
            const saved = await visual.patch(Baseline, baseline._id, update.$set);
            if (!saved) throw new Error('Baseline disappeared during update');
            baseline = saved;
        } else {
            const persisted = await Baseline.findOneAndUpdate(filter, update, { new: true, upsert: true }).exec();
            if (!persisted) throw new Error('Baseline upsert did not return a document');
            baseline = persisted;
        }

        log.debug(`baseline upserted for snapshot id: ${params.actualSnapshotId}`, logOpts);
        log.silly({ baseline });
        return baseline;
    } catch (err) {
        if (!visual && typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
            log.warn(`baseline duplicate key detected for filter ${JSON.stringify(filter)}, retrying fetch`, logOpts);
            const existing = await Baseline.findOne(filter).exec();
            if (existing) {
                existing.markedAs = params.markedAs;
                existing.markedById = params.markedById;
                existing.markedByUsername = params.markedByUsername;
                existing.lastMarkedDate = params.markedDate;
                existing.createdDate = new Date();
                existing.snapshootId = snapshotId;
                return existing.save();
            }
        }

        log.error(`cannot upsert baseline: ${err instanceof Error ? err.message : String(err)}`, logOpts);
        throw err;
    }
}

const extractSnapshotId = (snapshot: unknown): string | undefined => {
    if (!snapshot) return undefined;
    if (typeof snapshot === 'string') return snapshot;
    if (typeof snapshot === 'object') {
        if (isBsonId(snapshot)) return String(snapshot);
        const snapshotObj = snapshot as { _id?: unknown, id?: unknown, toString?: () => string };
        if (snapshotObj._id) return String(snapshotObj._id);
        if (snapshotObj.id) return String(snapshotObj.id);
        if (typeof snapshotObj.toString === 'function') return snapshotObj.toString();
    }
    return undefined;
};

// The MongoDB and Mongoose drivers may use separate BSON constructors.
// ObjectId.id is a binary buffer and must not be treated as a populated ref.
const isBsonId = (value: unknown): boolean => {
    const type = (value as { _bsontype?: string } | null)?._bsontype;
    return value instanceof ObjectId || type === 'ObjectId' || type === 'ObjectID';
};

const unwrapIdentValue = (
    value: unknown,
    visited: WeakSet<object> = new WeakSet(),
): unknown => {
    if (!value) return undefined;
    if (typeof value !== 'object') return value;
    if (isBsonId(value)) {
        return value;
    }
    const obj = value as { _id?: unknown, id?: unknown };
    if (visited.has(obj)) return undefined;
    visited.add(obj);

    if (obj._id && obj._id !== value) {
        return unwrapIdentValue(obj._id, visited);
    }
    if (obj.id && obj.id !== value) {
        return unwrapIdentValue(obj.id, visited);
    }
    return value;
};

const extractIdentValueAsString = (value: unknown): string => {
    const unwrapped = unwrapIdentValue(value);
    if (!unwrapped) return '';
    if (typeof unwrapped === 'string') return unwrapped;
    if (isBsonId(unwrapped)) {
        return unwrapped.toString();
    }
    return String(unwrapped);
};

const normalizeIdentValueForQuery = (field: string, value: unknown): unknown => {
    if (value === undefined || value === null) return undefined;
    const unwrapped = unwrapIdentValue(value);
    if (field === 'app') {
        if (isBsonId(unwrapped)) {
            return unwrapped;
        }
        const strValue = extractIdentValueAsString(unwrapped);
        if (!strValue) return undefined;
        return ObjectId.isValid(strValue) ? new ObjectId(strValue) : strValue;
    }
    return extractIdentValueAsString(unwrapped);
};

const enrichChecksWithCurrentAcceptance = async (
    checks: Array<CheckDocument | Record<string, unknown>>,
): Promise<Record<string, unknown>[]> => {
    if (!checks || checks.length === 0) return [];

    const plainChecks = checks.map((check) => (
        (check && typeof (check as CheckDocument).toJSON === 'function')
            ? (check as CheckDocument).toJSON()
            : { ...(check as Record<string, unknown>) }
    ));

    // Get unique combinations of ident fields to query baselines
    const identFields = ['name', 'viewport', 'browserName', 'os', 'app', 'branch'];
    const baselineQueries: Record<string, unknown>[] = [];
    const checksByIdentKey = new Map<string, Record<string, unknown>[]>();

    plainChecks.forEach((check) => {
        const identKey = identFields.map((field) => extractIdentValueAsString(check?.[field])).join('|');

        if (!checksByIdentKey.has(identKey)) {
            checksByIdentKey.set(identKey, []);

            // Build query for this ident combination
            const query: Record<string, unknown> = {};
            identFields.forEach((field) => {
                const normalized = normalizeIdentValueForQuery(field, check?.[field]);
                if (normalized !== undefined) query[field] = normalized;
            });

            // Only add query if we have all required fields
            const hasAllFields = identFields.every((field) => query[field] !== undefined);
            if (hasAllFields) {
                baselineQueries.push(query);
            } else {
                log.warn(`Check ${check._id} missing required ident fields. Has: ${Object.keys(query).join(', ')}`, {
                    scope: 'enrichChecksWithCurrentAcceptance',
                });
            }
        }

        checksByIdentKey.get(identKey)?.push(check);
    });

    // Fetch the latest baseline for each unique ident combination
    const baselinesMap = new Map<string, Record<string, unknown>>();

    if (baselineQueries.length > 0) {
        try {
            let baselines: Record<string, unknown>[];
            if (visual) {
                baselines = [];
                for (const query of baselineQueries) {
                    const baseline = await visual.one(Baseline, query, { createdDate: -1 });
                    if (baseline) baselines.push(baseline.toObject() as unknown as Record<string, unknown>);
                }
            } else {
                baselines = await Baseline.aggregate([
                    {
                        $match: { $or: baselineQueries },
                    },
                    {
                        $sort: { createdDate: -1 },
                    },
                    {
                        $group: {
                            _id: {
                                name: '$name',
                                viewport: '$viewport',
                                browserName: '$browserName',
                                os: '$os',
                                app: '$app',
                                branch: '$branch',
                            },
                            doc: { $first: '$$ROOT' },
                        },
                    },
                    {
                        $replaceRoot: { newRoot: '$doc' },
                    },
                ]).exec();
            }

            baselines.forEach((baselineObj) => {
                const identKey = identFields.map((field) => extractIdentValueAsString(baselineObj?.[field])).join('|');
                baselinesMap.set(identKey, baselineObj);
                log.debug(`[enrichChecks] Found baseline for identKey=${identKey}, snapshootId=${baselineObj.snapshootId}`, {
                    scope: 'enrichChecksWithCurrentAcceptance',
                });
            });
        } catch (err) {
            log.error(`[enrichChecks] Error fetching baselines: ${err}`, { scope: 'enrichChecksWithCurrentAcceptance' });
            throw err;
        }
    }

    // Enrich checks with acceptance flags
    return plainChecks.map((check) => {
        const identKey = identFields.map((field) => extractIdentValueAsString(check?.[field])).join('|');
        const baseline = baselinesMap.get(identKey);
        const actualSnapshotId = extractSnapshotId(check?.actualSnapshotId);
        const baselineSnapshotId = baseline ? extractSnapshotId(baseline.snapshootId) : undefined;
        const checkBaselineSnapshotId = extractSnapshotId(check?.baselineId);

        const matchesOwnBaseline = Boolean(
            actualSnapshotId
            && checkBaselineSnapshotId
            && actualSnapshotId === checkBaselineSnapshotId,
        );
        const matchesLatestBaseline = Boolean(
            actualSnapshotId
            && baselineSnapshotId
            && actualSnapshotId === baselineSnapshotId,
        );

        const isCurrentlyAccepted = Boolean(
            check?.markedAs === 'accepted'
            && (matchesOwnBaseline || matchesLatestBaseline),
        );

        const hasKnownBaseline = Boolean(checkBaselineSnapshotId || baselineSnapshotId);

        const wasAcceptedEarlier = Boolean(
            check?.markedAs === 'accepted'
            && hasKnownBaseline
            && !isCurrentlyAccepted,
        );

        // Debug logging
        if (check?.markedAs === 'accepted') {
            log.debug(`[enrichChecks] Check ${check._id}: actualSnapshot=${actualSnapshotId}, baselineSnapshot=${baselineSnapshotId}, checkBaselineSnapshot=${checkBaselineSnapshotId}, isCurrentlyAccepted=${isCurrentlyAccepted}, wasAcceptedEarlier=${wasAcceptedEarlier}, hasBaseline=${Boolean(baseline)}`, {
                scope: 'enrichChecksWithCurrentAcceptance',
            });
        }

        return {
            ...check,
            isCurrentlyAccepted,
            wasAcceptedEarlier,
        };
    });
};

const accept = async (
    id: string,
    baselineId: string,
    user: RequestUser,
): Promise<Record<string, unknown>> => {
    const logOpts = {
        msgType: 'ACCEPT',
        itemType: 'check',
        ref: id,
        user: user?.username,
        scope: 'accept',
    };
    log.debug(`accept check: ${id}`, logOpts);
    const check = await getById(id);
    if (!check) throw new Error(`cannot find check with id: ${id}`);
    const test = visual
        ? await visual.one(Test, { _id: check.test })
        : await Test.findById(check.test).exec();
    if (!test) throw new Error(`cannot find test with id: ${check.test}`);
    check.markedById = user._id;
    check.markedByUsername = user.username;
    check.markedDate = new Date();
    check.markedAs = 'accepted';
    check.status = (check.status[0] === 'new') ? ['new'] : ['passed'];
    // check.status = ['passed'];
    check.updatedDate = new Date();

    if (baselineId) {
        check.baselineId = new Types.ObjectId(baselineId);
    }

    log.debug(`update check with options: '${JSON.stringify(check.toObject())}'`, logOpts);
    const baseline = await createNewBaseline(check);

    const linkDomSnapshot = async () => {
        try {
            await domSnapshotService.linkDomSnapshotToBaseline(id, baseline._id.toString());
            log.debug(`DOM snapshot linked to baseline: '${baseline._id}'`, logOpts);
        } catch (domErr) {
            if (visual) throw domErr;
            log.warn(`Failed to link DOM snapshot to baseline: ${domErr}`, logOpts);
        }
    };

    await linkDomSnapshot();
    if (visual) {
        await visual.patch(Check, check._id, {
            markedById: check.markedById, markedByUsername: check.markedByUsername,
            markedDate: check.markedDate, markedAs: check.markedAs, status: check.status,
            updatedDate: check.updatedDate, ...(baselineId && { baselineId: check.baselineId }),
        });
    } else {
        await check.save();
    }

    const testCalculatedStatus = await calculateTestStatus(String(check.test));
    const testCalculatedAcceptedStatus = await calculateAcceptedStatus(check.test);

    test.status = testCalculatedStatus;
    test.markedAs = testCalculatedAcceptedStatus;
    test.updatedDate = new Date();

    if (visual) await visual.patch(Suite, check.suite, { updatedDate: new Date() });
    else await Suite.findByIdAndUpdate(check.suite, { updatedDate: Date.now() });
    log.debug(`update test with status: '${testCalculatedStatus}', marked: '${testCalculatedAcceptedStatus}'`, logOpts, {
        msgType: 'UPDATE',
        itemType: 'test',
        ref: String(test._id),
    });
    if (visual) {
        await visual.patch(Test, test._id, { status: test.status, markedAs: test.markedAs, updatedDate: test.updatedDate });
    } else {
        await test.save();
        await check.save();
    }
    log.debug(`check with id: '${id}' was updated`, logOpts);
    const [enrichedCheck] = await enrichChecksWithCurrentAcceptance([check]);
    const notify = () => {
        webhookService.triggerWebhooks('check.updated', enrichedCheck).catch((e) => log.error(`Webhook error: ${e}`));
    };
    if (visual) visual.afterCommit(notify);
    else notify();
    return enrichedCheck;
};

// Returns the snapshot ids a check owns, each gated on its OWN field.
// Order preserved: baseline, actual, diff (matches prior removal order).
export const collectCheckSnapshotIds = (
    check: Pick<CheckDocument, 'baselineId' | 'actualSnapshotId' | 'diffId'>,
): string[] => {
    const ids: string[] = [];
    if (check.baselineId) ids.push(check.baselineId.toString());
    if (check.actualSnapshotId) ids.push(check.actualSnapshotId.toString());
    if (check.diffId) ids.push(check.diffId.toString());
    return ids;
};

async function removeCheck(id: string, user: RequestUser): Promise<CheckDocument> {
    const logMeta = {
        scope: 'removeCheck',
        itemType: 'check',
        ref: id,
        msgType: 'REMOVE',
        user: user?.username,
    };

    try {
        const check = visual
            ? await visual.remove(Check, id)
            : await Check.findByIdAndDelete(id).exec();
        if (!check) throw new Error(`cannot find check with id: ${id}`);

        log.debug(`check with id: '${id}' was removed, update test: ${check.test}`, logMeta);

        const test = visual
            ? await visual.one(Test, { _id: check.test })
            : await Test.findById(check.test).exec();
        if (!test) throw new Error(`cannot find test with id: ${check.test}`);

        const testCalculatedStatus = await calculateTestStatus(String(check.test));
        const testCalculatedAcceptedStatus = await calculateAcceptedStatus(check.test);
        test.status = testCalculatedStatus;
        test.markedAs = testCalculatedAcceptedStatus;
        test.updatedDate = new Date();
        if (visual) {
            await visual.pull(Test, test._id, 'checks', check._id);
            await visual.patch(Suite, check.suite, { updatedDate: new Date() });
            await visual.patch(Test, test._id, { status: test.status, markedAs: test.markedAs, updatedDate: test.updatedDate });
        } else {
            await orm.updateItemDate('VRSSuite', check.suite);
            await test.save();
        }

        for (const snapshotId of collectCheckSnapshotIds(check)) {
            log.debug(`try to remove the snapshot: ${snapshotId}`, logMeta);
            await snapshotService.remove(snapshotId);
        }

        const removeDomSnapshots = async () => {
            try {
                await domSnapshotService.removeDomSnapshotsByCheckId(id);
                log.debug(`DOM snapshots removed for check: ${id}`, logMeta);
            } catch (domErr) {
                if (visual) throw domErr;
                log.warn(`Failed to remove DOM snapshots for check ${id}: ${domErr}`, logMeta);
            }
        };
        await removeDomSnapshots();

        return check;
    } catch (e: unknown) {
        const errMsg = `cannot remove a check with id: '${id}', error: '${e instanceof Error ? e.stack : String(e)}'`;
        log.error(errMsg, logMeta);
        throw new Error(errMsg);
    }
}

const remove = async (id: string, user: RequestUser): Promise<CheckDocument> => {
    const logOpts = {
        scope: 'removeCheck',
        itemType: 'check',
        ref: id,
        user: user?.username,
        msgType: 'REMOVE',
    };
    log.info(`remove check with, id: '${id}', user: '${user.username}'`, logOpts);
    return visualWrite(() => removeCheck(id, user));
};

const update = (id: string, opts: Partial<CheckDocument>, user: string): Promise<CheckDocument> => visualWrite(async () => {
    const logMeta: LogOpts = {
        msgType: 'UPDATE',
        itemType: 'check',
        ref: id,
        user,
        scope: 'updateCheck',
    };
    log.debug(`update check with id '${id}' with params '${JSON.stringify(opts, null, 2)}'`, logMeta);

    const check = visual
        ? await visual.patch(Check, id, { ...opts, updatedDate: new Date() })
        : await Check.findOneAndUpdate({ _id: id }, opts, { new: true }).exec();
    if (!check) throw new Error(`cannot find check with id: ${id}`);

    const test = visual
        ? await visual.one(Test, { _id: check.test })
        : await Test.findById(check.test).exec();
    if (!test) throw new Error(`cannot find test with id: ${check.test}`);

    test.status = await calculateTestStatus(String(check.test));

    if (visual) {
        await visual.patch(Test, test._id, { status: test.status, updatedDate: new Date() });
    } else {
        await orm.updateItemDate('VRSCheck', check);
        await orm.updateItemDate('VRSTest', test);
        await test.save();
        await check.save();
    }
    const notify = () => {
        webhookService.triggerWebhooks('check.updated', check).catch((e) => log.error(`Webhook error: ${e}`));
    };
    if (visual) visual.afterCommit(notify);
    else notify();
    return check;
});

const recompare = (id: string, user: RequestUser): Promise<Record<string, unknown>> => visualWrite(async () => {
    const logOpts: LogOpts = {
        scope: 'recompareCheck',
        itemType: 'check',
        ref: id,
        user: user?.username,
        msgType: 'COMPARE',
    };

    const check = await getById(id);
    if (!check) throw new Error(`cannot find check with id: ${id}`);

    if (!check.baselineId) {
        throw new Error(`cannot recompare check '${id}': baselineId is empty`);
    }
    if (!check.actualSnapshotId) {
        throw new Error(`cannot recompare check '${id}': actualSnapshotId is empty`);
    }

    const baselineSnapshot = visual
        ? await visual.one(Snapshot, { _id: check.baselineId })
        : await Snapshot.findById(check.baselineId).exec();
    if (!baselineSnapshot) {
        throw new Error(`cannot recompare check '${id}': baseline snapshot '${check.baselineId}' not found`);
    }

    const actualSnapshot = visual
        ? await visual.one(Snapshot, { _id: check.actualSnapshotId })
        : await Snapshot.findById(check.actualSnapshotId).exec();
    if (!actualSnapshot) {
        throw new Error(`cannot recompare check '${id}': actual snapshot '${check.actualSnapshotId}' not found`);
    }

    const oldDiffId = check.diffId ? check.diffId.toString() : null;

    const checkParamsForCompare: CreateCheckParamsExtended = {
        test: check.test.toString(),
        name: check.name,
        status: 'pending',
        viewport: check.viewport || '',
        browserName: check.browserName || '',
        browserVersion: check.browserVersion || '',
        browserFullVersion: check.browserFullVersion || '',
        os: check.os || '',
        updatedDate: Date.now(),
        suite: check.suite.toString(),
        app: check.app.toString(),
        branch: check.branch || '',
        run: check.run ? check.run.toString() : '',
        creatorId: check.creatorId ? check.creatorId.toString() : user._id.toString(),
        creatorUsername: check.creatorUsername || user.username,
        failReasons: [],
        actualSnapshotId: check.actualSnapshotId.toString(),
        hashCode: '',
        toleranceThreshold: check.toleranceThreshold,
    };

    const compareResult = await compareCheck(
        baselineSnapshot,
        actualSnapshot,
        checkParamsForCompare,
        false,
        user,
    );

    check.status = [compareResult.status as ('new' | 'pending' | 'approved' | 'running' | 'passed' | 'failed' | 'aborted' | 'blinking')];
    check.result = compareResult.result;
    check.failReasons = compareResult.failReasons;
    check.updatedDate = new Date();

    if (compareResult.diffId) {
        check.diffId = new Types.ObjectId(compareResult.diffId);
    } else {
        check.diffId = undefined;
    }

    if (visual) await visual.patch(Check, check._id, {
        status: check.status, result: check.result, failReasons: check.failReasons,
        updatedDate: check.updatedDate, diffId: check.diffId,
    });
    else await check.save();

    const test = visual
        ? await visual.one(Test, { _id: check.test })
        : await Test.findById(check.test).exec();
    if (test) {
        const testCalculatedStatus = await calculateTestStatus(String(check.test));
        const testCalculatedAcceptedStatus = await calculateAcceptedStatus(check.test);
        test.status = testCalculatedStatus;
        test.markedAs = testCalculatedAcceptedStatus;
        test.updatedDate = new Date();
        if (visual) {
            await visual.patch(Test, test._id, { status: test.status, markedAs: test.markedAs, updatedDate: test.updatedDate });
            await visual.patch(Suite, check.suite, { updatedDate: new Date() });
        } else {
            await test.save();
            await Suite.findByIdAndUpdate(check.suite, { updatedDate: Date.now() });
        }
    }

    const newDiffId = check.diffId ? check.diffId.toString() : null;
    if (oldDiffId && oldDiffId !== newDiffId) {
        if (visual) await snapshotService.remove(oldDiffId);
        else snapshotService.remove(oldDiffId).catch((e) => {
            log.warn(`failed to remove old diff snapshot '${oldDiffId}': ${String(e)}`, logOpts);
        });
    }

    const [enrichedCheck] = await enrichChecksWithCurrentAcceptance([check]);
    const notify = () => {
        webhookService.triggerWebhooks('check.updated', enrichedCheck).catch((e) => log.error(`Webhook error: ${e}`));
    };
    if (visual) visual.afterCommit(notify);
    else notify();
    return enrichedCheck;
});

const createCheckDocument = async (checkParams: CreateCheckParamsExtended, session?: ClientSession): Promise<CheckDocument> => {
    const check = visual
        ? await visual.insert(Check, { ...checkParams })
        : await new Check(checkParams).save({ session });
    const notify = () => {
        webhookService.triggerWebhooks('check.created', check).catch((e) => log.error(`Webhook error: ${e}`));
    };
    if (visual) visual.afterCommit(notify);
    else notify();
    // Mark failed-with-diff checks in triage-enabled projects as awaiting analysis, so the UI can
    // show an "in progress" indicator until the scheduler/manual run classifies them.
    try {
        if (!localDir && check.status.includes('failed') && check.diffId) {
            const app = visual
                ? await visual.one(App, { _id: check.app })
                : await App.findById(check.app).select('triageEnabled').exec();
            if (app?.triageEnabled) {
                if (visual) {
                    const triage = { pending: true };
                    await visual.patch(Check, check._id, { triage });
                    Object.assign(check, { triage });
                } else {
                    await Check.updateOne({ _id: check._id }, { $set: { 'triage.pending': true } }).exec();
                    check.set('triage', { pending: true });
                }
                // Kick the scheduler so analysis starts right away instead of waiting for the poll.
                // Lazy import avoids a module-load cycle (scheduler → triage → check.service).
                const kickScheduler = () => {
                    import('@lib/schedulers/triageScheduler')
                        .then((m) => m.triageScheduler.kick())
                        .catch((e) => log.warn(`triage kick failed for check ${check._id}: ${e}`, { scope: 'triage.pending' }));
                };
                if (visual) visual.afterCommit(kickScheduler);
                else kickScheduler();
            }
        }
    } catch (e) {
        log.warn(`failed to mark triage pending for check ${check._id}: ${e}`, { scope: 'triage.pending' });
    }
    return check;
};

const getById = async (id: string, populate?: string): Promise<CheckDocument | null> => {
    if (visual) {
        if (!populate) return visual.one(Check, { _id: id });
        const { results } = await visual.page(Check, { _id: id }, { populate, limit: 1 });
        return results[0] ?? null;
    }
    const query = Check.findById(id);
    if (populate) query.populate(populate);
    return query.exec();
};

const paginate = async (filter: Record<string, unknown>, options: PaginateOptions) => (
    visual ? visual.page(Check, filter, options) : Check.paginate(filter, options)
);
const findByRun = async (runId: string, projection = '') => Check.find({ run: runId }).select(projection).lean().exec();
// Failed checks for the triage-queue view (with their run populated).
const findForTriageQueue = async (filter: Record<string, unknown>) => Check.find(filter)
    .select('name run test status triage createdDate')
    .populate('run', 'name createdDate')
    .sort({ createdDate: -1 })
    .limit(1000)
    .exec();

export {
    getById,
    paginate,
    findByRun,
    findForTriageQueue,
    accept,
    remove,
    update,
    recompare,
    enrichChecksWithCurrentAcceptance,
    createCheckDocument,
};
