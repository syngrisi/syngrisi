import { Snapshot, Check, App, Baseline, Run } from '@models';
import { buildIdentObject, prettyCheckParams, ApiError } from '@utils';
import log from "@logger";
import { LogOpts } from '@types';
import { RequiredIdentOptionsType } from '@schemas';
import { SnapshotDocument } from '@models/Snapshot.model';
import { PaginateOptions } from '@models/plugins/utils';
import { HttpStatus } from '@utils';
import { IdentType } from '@utils/buildIdentObject';
import { BaselineDocument } from '../models/Baseline.model';
import { CreateCheckParamsExtended } from '../../types/Check';
import { ObjectId } from 'bson';
import type { QueryFilter } from 'mongoose';
import type { CheckDocument } from '@models';
import { domSnapshotService } from './dom-snapshot.service';
import * as snapshotService from './snapshot.service';
import { visual, visualWrite } from '../lib/visual';

async function findAcceptedBaselineByIdent(ident: IdentType) {
    const identFieldsAccepted: QueryFilter<BaselineDocument> = { ...buildIdentObject(ident), markedAs: 'accepted' };
    if (visual) return visual.one(Baseline, { ...identFieldsAccepted }, { createdDate: -1 });
    return Baseline.findOne(identFieldsAccepted, {}, { sort: { createdDate: -1 } });
}

export async function getAcceptedBaseline(params: IdentType) {
    const acceptedBaseline = await findAcceptedBaselineByIdent(params);
    log.debug(`acceptedBaseline: '${acceptedBaseline ? JSON.stringify(acceptedBaseline) : 'not found'}'`, { itemType: 'baseline' });
    if (acceptedBaseline) return acceptedBaseline;

    // Read-time fallback: no accepted baseline for this check's own branch. If the project has a
    // configured main branch (and it differs from this check's branch), fall back to the main
    // branch's accepted baseline instead of treating the check as new/not_accepted. Accepting a
    // check still creates a baseline scoped to the check's own branch (see check.service.ts accept).
    // This fallback is opt-in via `branchFallbackEnabled` (default false).
    const app = visual
        ? await visual.one(App, { _id: params.app })
        : await App.findById(params.app).select('mainBranch branchFallbackEnabled').lean();
    if (app?.branchFallbackEnabled && app?.mainBranch && app.mainBranch !== params.branch) {
        const fallbackBaseline = await findAcceptedBaselineByIdent({ ...params, branch: app.mainBranch });
        if (fallbackBaseline) {
            log.debug(`no accepted baseline for branch '${params.branch}', using main-branch ('${app.mainBranch}') fallback baseline: '${JSON.stringify(fallbackBaseline)}'`, { itemType: 'baseline' });
            return fallbackBaseline;
        }
    }

    return null;
}

export async function getLastSuccessCheck(identifier: RequiredIdentOptionsType) {
    if (visual) {
        const checks = await visual.many(Check, identifier, { updatedDate: -1 });
        return checks.find((check) => check.status.includes('new') || check.status.includes('passed'));
    }
    const condition: QueryFilter<CheckDocument> = {
        $or: [
            { ...identifier, status: 'new' },
            { ...identifier, status: 'passed' },
        ],
    };
    return (await Check.find(condition).sort({ updatedDate: -1 }).limit(1))[0];
}

export async function getNotPendingChecksByIdent(identifier: RequiredIdentOptionsType) {
    if (visual) {
        const checks = await visual.many(Check, identifier, { updatedDate: -1 });
        return checks.filter((check) => !check.status.includes('pending'));
    }
    return Check.find({
        ...identifier,
        status: { $ne: 'pending' },
    }).sort({ updatedDate: -1 }).exec();
}

export const isBaselineValid = (baseline: BaselineDocument) => {
    const keys = [
        'name', 'app', 'branch', 'browserName', 'viewport', 'os',
        'createdDate', 'lastMarkedDate', 'markedAs', 'markedById', 'markedByUsername', 'snapshootId',
    ];
    for (const key of keys) {
        if (!baseline[key as keyof BaselineDocument]) {
            log.error(`invalid baseline, the '${key}' property is empty`);
            return false;
        }
    }
    return true;
};

export const updateCheckParamsFromBaseline = (params: CreateCheckParamsExtended, baseline: BaselineDocument): CreateCheckParamsExtended => {
    const updatedParams = { ...params };
    updatedParams.baselineId = baseline.snapshootId.toString();
    updatedParams.markedAs = baseline.markedAs;
    updatedParams.markedDate = baseline.lastMarkedDate?.toString();
    updatedParams.markedByUsername = baseline.markedByUsername;
    return updatedParams;
};

export async function inspectBaseline(
    newCheckParams: CreateCheckParamsExtended,
    storedBaseline: BaselineDocument | null,
    checkIdent: IdentType,
    currentSnapshot: SnapshotDocument,
    logOpts: LogOpts
): Promise<{ inspectBaselineParams: CreateCheckParamsExtended, currentBaselineSnapshot: SnapshotDocument }> {

    let currentBaselineSnapshot: SnapshotDocument | null = null;
    const params: Partial<(CreateCheckParamsExtended)> = {};
    params.failReasons = [];
    if (storedBaseline !== null) {
        log.debug(`a baseline for check name: '${newCheckParams.name}', id: '${storedBaseline.snapshootId}' is already exists`, logOpts);
        if (!isBaselineValid(storedBaseline)) {
            newCheckParams.failReasons.push('invalid_baseline');
        }
        Object.assign(params, updateCheckParamsFromBaseline(newCheckParams, storedBaseline));
        currentBaselineSnapshot = visual
            ? await visual.one(Snapshot, { _id: storedBaseline.snapshootId })
            : await Snapshot.findById(storedBaseline.snapshootId);
        if (!currentBaselineSnapshot) {
            log.warn(`Baseline check name: '${newCheckParams.name}', id: '${storedBaseline.snapshootId}' exists, but snapshot is missing (Zombie Baseline). Treating as no baseline.`, logOpts);
            // Fallback logic as if baseline didn't exist or wasn't valid
            const checksWithSameIdent = await getNotPendingChecksByIdent(checkIdent);
            if (checksWithSameIdent.length > 0) {
                params.failReasons.push('not_accepted');
                // If we have history but no valid baseline snapshot, rely on current
                params.baselineId = currentSnapshot.id.toString();
                currentBaselineSnapshot = currentSnapshot;
            } else {
                params.baselineId = currentSnapshot.id;
                params.status = 'new';
                currentBaselineSnapshot = currentSnapshot;
            }
            // Don't throw, just recover
        }
    } else {
        const checksWithSameIdent = await getNotPendingChecksByIdent(checkIdent);
        if (checksWithSameIdent.length > 0) {
            log.error(`checks with ident'${JSON.stringify(checkIdent)}' exist, but baseline is absent`, logOpts);
            params.failReasons.push('not_accepted');
            params.baselineId = currentSnapshot.id.toString();
            currentBaselineSnapshot = currentSnapshot;
        } else {
            params.baselineId = currentSnapshot.id;
            params.status = 'new';
            currentBaselineSnapshot = currentSnapshot;
            log.debug(`create the new check with params: '${prettyCheckParams(params)}'`, logOpts);
        }
    }

    return { inspectBaselineParams: params as CreateCheckParamsExtended, currentBaselineSnapshot };
}

export const getBaselines = async (filter: RequiredIdentOptionsType, options: PaginateOptions) => {
    const logOpts: LogOpts = {
        scope: 'getBaselines',
        itemType: 'baseline',
        msgType: 'GET',
    };
    const app = visual ? await visual.one(App, { name: filter.app }) : await App.findOne({ name: filter.app });
    if (!app) {
        log.error(`Cannot find the app: '${filter.app}'`, logOpts);
        return {};
    }
    filter.app = app.id;
    log.debug(`Get baselines with filter: '${JSON.stringify(filter)}', options: '${JSON.stringify(options)}'`, logOpts);
    if (visual) return visual.page(Baseline, filter, options);
    return Baseline.paginate(filter, options);
};

export type BaselineUsageRow = { _id: Pick<ObjectId, 'toHexString'> | string, count: number };
export type BaselineUsageMap = Record<string, number>;

/**
 * Build a fast lookup map for baseline usage counts.
 */
export const buildUsageCountMap = (usageRows: BaselineUsageRow[]): BaselineUsageMap => {
    return usageRows.reduce((acc, row) => {
        if (!row?._id) return acc;
        const key = row._id.toString();
        acc[key] = row.count || 0;
        return acc;
    }, {} as BaselineUsageMap);
};

export const remove = (id: string, user: { username: string }) => visualWrite(async () => {
    const logOpts: LogOpts = {
        scope: 'removeBaseline',
        itemType: 'baseline',
        ref: id,
        user: user?.username,
        msgType: 'REMOVE',
    };
    log.info(`remove baseline with, id: '${id}', user: '${user.username}'`, logOpts);

    const baseline = visual
        ? await visual.remove(Baseline, id)
        : await Baseline.findByIdAndDelete(id).exec();
    if (!baseline) {
        throw new ApiError(HttpStatus.NOT_FOUND, `cannot remove baseline with id: '${id}', not found`);
    }
    if (visual) await domSnapshotService.removeDomSnapshotsByBaselineId(id);
    if (visual && baseline.snapshootId) await snapshotService.remove(String(baseline.snapshootId));
    return baseline;
});

export const getUsageCountsBySnapshotIds = async (snapshootIds: Array<ObjectId | string | undefined | null>): Promise<BaselineUsageMap> => {
    const normalizedIds = snapshootIds
        .map((id) => {
            if (!id) return null;
            try {
                return typeof id === 'string'
                    ? new ObjectId(id)
                    : (id as ObjectId);
            } catch {
                return null;
            }
        })
        .filter((id): id is ObjectId => Boolean(id));

    if (!normalizedIds.length) return {};

    if (visual) {
        const rows = await visual.many(Check, { baselineId: { $in: normalizedIds } }, {}, ['baselineId']);
        const counts: BaselineUsageMap = {};
        for (const check of rows) {
            const id = String(check.baselineId);
            counts[id] = (counts[id] ?? 0) + 1;
        }
        return counts;
    }

    const usageRows = await Check.aggregate(
        [
            { $match: { baselineId: { $in: normalizedIds } } },
            { $group: { _id: '$baselineId', count: { $sum: 1 } } },
        ],
    );

    return buildUsageCountMap(usageRows);
};

export type PromoteBaselinesParams = {
    appId: string;
    fromBranch: string;
    toBranch: string;
    user: { _id: unknown; username: string };
};

export type PromoteBaselinesResult = { promoted: number, fromBranch: string, toBranch: string };

/**
 * Promote all ACCEPTED baselines of an app on `fromBranch` to `toBranch` (typically the
 * project's mainBranch), so a feature branch's approved baselines become the main-branch
 * baselines. Mirrors the upsert shape of createNewBaseline (check.service.ts), but clones
 * the source baseline's snapshootId onto a different branch instead of creating a fresh
 * snapshot. Since getAcceptedBaseline resolves the accepted baseline by sorting
 * createdDate desc, the newly-created (or refreshed) baseline naturally becomes the active
 * one for toBranch without needing to explicitly demote any prior accepted baseline there.
 */
export async function promoteBaselines(params: PromoteBaselinesParams): Promise<PromoteBaselinesResult> {
    const { appId, fromBranch, toBranch, user } = params;
    const logOpts: LogOpts = {
        scope: 'promoteBaselines',
        itemType: 'baseline',
        user: user?.username,
        msgType: 'PROMOTE',
    };

    const criteria = { app: appId, branch: fromBranch, markedAs: 'accepted' } satisfies QueryFilter<BaselineDocument>;
    const sourceBaselines = visual
        ? await visual.many(Baseline, criteria, { createdDate: 1, _id: 1 })
        : await Baseline.find(criteria).exec();
    log.info(`promoting ${sourceBaselines.length} accepted baseline(s) for app: '${appId}' from branch: '${fromBranch}' to branch: '${toBranch}'`, logOpts);

    let promoted = 0;
    for (const source of sourceBaselines) {
        const identFields = buildIdentObject({
            name: source.name,
            viewport: source.viewport,
            browserName: source.browserName,
            os: source.os,
            app: source.app.toString(),
            branch: toBranch,
        });

        const filter = { ...identFields, snapshootId: source.snapshootId };

        const baselineParams: Record<string, unknown> = { ...identFields };
        // Record the capture version without changing the baseline identity.
        if (source.browserVersion) baselineParams.browserVersion = source.browserVersion;
        if (source.browserFullVersion) baselineParams.browserFullVersion = source.browserFullVersion;
        if (source.ignoreRegions) baselineParams.ignoreRegions = source.ignoreRegions;
        if (source.boundRegions) baselineParams.boundRegions = source.boundRegions;
        if (source.matchType) baselineParams.matchType = source.matchType;
        if (typeof source.toleranceThreshold === 'number') baselineParams.toleranceThreshold = source.toleranceThreshold;

        const update = {
            $setOnInsert: {
                ...baselineParams,
                snapshootId: source.snapshootId,
                createdDate: new Date(),
            },
            $set: {
                markedAs: 'accepted',
                markedById: user._id,
                markedByUsername: user.username,
                lastMarkedDate: new Date(),
            },
        };

        if (visual) {
            const target = await visual.ensure(Baseline, filter, { ...update.$setOnInsert, ...update.$set });
            target.set(update.$set);
            await visual.save(target);
            const dom = await domSnapshotService.getDomSnapshotByBaselineId(String(source._id));
            if (dom) await domSnapshotService.referenceDom(dom, String(target._id));
        } else {
            await Baseline.findOneAndUpdate(filter, update, { new: true, upsert: true }).exec();
        }
        promoted += 1;
    }

    return { promoted, fromBranch, toBranch };
}

export type PromoteRunParams = { runId: string, user: { _id: unknown; username: string } };

/**
 * Promote the baselines of a run's app/branch(es) to the app's configured mainBranch.
 * Resolves the run's app and the distinct branch(es) used by the run's checks, then
 * promotes each distinct branch (skipping the mainBranch itself) to the mainBranch.
 */
export async function promoteRun(params: PromoteRunParams): Promise<PromoteBaselinesResult> {
    const { runId, user } = params;

    const run = visual ? await visual.one(Run, { _id: runId }) : await Run.findById(runId).exec();
    if (!run) {
        throw new ApiError(HttpStatus.NOT_FOUND, `cannot promote baselines, run not found, id: '${runId}'`);
    }

    const app = visual ? await visual.one(App, { _id: run.app }) : await App.findById(run.app).exec();
    if (!app) {
        throw new ApiError(HttpStatus.NOT_FOUND, `cannot promote baselines, app not found for run: '${runId}'`);
    }
    if (!app.mainBranch) {
        throw new ApiError(HttpStatus.BAD_REQUEST, "project has no main branch configured");
    }
    const toBranch = app.mainBranch;

    const branches: string[] = visual
        ? [...new Set((await visual.many(Check, { run: runId }, {}, ['branch'])).flatMap(c => c.branch ? [c.branch] : []))]
        : await Check.distinct('branch', { run: runId });

    let promoted = 0;
    for (const fromBranch of branches) {
        if (!fromBranch || fromBranch === toBranch) continue;
        // eslint-disable-next-line no-await-in-loop
        const result = await promoteBaselines({ appId: app.id, fromBranch, toBranch, user });
        promoted += result.promoted;
    }

    return { promoted, fromBranch: branches.join(','), toBranch };
}
