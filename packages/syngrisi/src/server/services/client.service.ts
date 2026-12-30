import { ObjectId } from '@mikro-orm/mongodb';
import { requireVisual, visualWrite } from '../lib/visual';
import { CheckDocument, Test } from '@models';
import { buildIdentObject, ident, errMsg, ApiError, prettyCheckParams } from '@utils';
import log from '@logger';
import { LogOpts, RequestUser } from '@types';
import { domSnapshotService } from './dom-snapshot.service';

import { TestDocument } from '@models/Test.model';
import { AppDocument } from '@models/App.model';
import { SuiteDocument } from '@models/Suite.model';
import { SnapshotDocument } from '@models/Snapshot.model';
import { HttpStatus } from '@utils';
import { prepareActualSnapshot, isNeedFiles } from './snapshot-file.service';
import { startSession, endSession, updateTestAfterCheck } from './test-run.service';
import * as BaselineService from './baseline.service';
import * as CheckService from './check.service';
import { compareCheck } from './comparison.service';
import { CreateCheckParams, CreateCheckParamsExtended } from '../../types/Check';

const createCheckParams = (checkParam: CreateCheckParams, suite: SuiteDocument, app: AppDocument, test: TestDocument, currentUser: RequestUser): CreateCheckParamsExtended => ({
    test: test.id,
    name: checkParam.name,
    status: 'pending',
    viewport: checkParam.viewport,
    browserName: checkParam.browserName,
    browserVersion: checkParam.browserVersion,
    browserFullVersion: checkParam.browserFullVersion,
    os: checkParam.os,
    updatedDate: Date.now(),
    suite: suite.id,
    app: app.id,
    branch: checkParam.branch,
    domDump: checkParam.domDump,
    run: test.run.toString(),
    creatorId: currentUser._id.toString(),
    creatorUsername: currentUser.username,
    hashCode: checkParam.hashCode,
    failReasons: [],
    toleranceThreshold: checkParam.toleranceThreshold,
});

const createCheck = async (checkParam: CreateCheckParams, test: TestDocument, suite: SuiteDocument, app: AppDocument, currentUser: RequestUser, skipSaveOnCompareError = false) => {
    const logOpts: LogOpts = {
        scope: 'createCheck',
        user: currentUser.username,
        itemType: 'check',
    };

    const { needFilesStatus, snapshotFoundedByHashcode } = await isNeedFiles(checkParam, logOpts);
    if (needFilesStatus) {
        return { status: 'needFiles' };
    }

    return visualWrite(async () => {
        const store = requireVisual();
        const newCheckParams = createCheckParams(checkParam, suite, app, test, currentUser);
        const checkIdent = buildIdentObject(newCheckParams);
        const totalCheckHandleTime = 0;

        try {
            // Update test with suite and creator as part of the write transaction.
            test.suite = suite._id;
            test.creatorId = typeof currentUser._id === 'string' && ObjectId.isValid(currentUser._id)
                ? new ObjectId(currentUser._id)
                : (currentUser._id as ObjectId);
            test.creatorUsername = currentUser.username;
            await store.patch(Test, test._id, {
                suite: test.suite, creatorId: test.creatorId, creatorUsername: test.creatorUsername,
            });

            const actualSnapshot = await prepareActualSnapshot(checkParam, snapshotFoundedByHashcode, logOpts);
            newCheckParams.actualSnapshotId = actualSnapshot.id;

            log.info(`find a baseline for the check with identifier: '${JSON.stringify(checkIdent)}'`, logOpts);
            const storedBaseline = await BaselineService.getAcceptedBaseline(checkIdent);

            const inspectBaselineResult = await BaselineService.inspectBaseline(newCheckParams, storedBaseline, checkIdent, actualSnapshot, logOpts);
            Object.assign(newCheckParams, inspectBaselineResult.inspectBaselineParams);
            const currentBaselineSnapshot = inspectBaselineResult.currentBaselineSnapshot;

            const compareResult = await compareCheck(currentBaselineSnapshot, actualSnapshot, newCheckParams, skipSaveOnCompareError, currentUser);

            Object.assign(newCheckParams, compareResult);

            log.debug(`create the new check document with params: '${prettyCheckParams(newCheckParams)}'`, logOpts);
            const savedCheck = await CheckService.createCheckDocument(newCheckParams);

            log.debug(`the check with id: '${savedCheck.id}', was created, will updated with data during creating process`, logOpts);
            logOpts.ref = String(savedCheck.id);

            await updateTestAfterCheck(test, savedCheck, logOpts);

            // Save DOM snapshot if provided (for RCA feature)
            const domDump = checkParam.domDump;
            if (domDump) {
                await domSnapshotService.createDomSnapshot({
                    checkId: savedCheck.id, type: 'actual', content: domDump,
                });
                log.debug(`DOM snapshot created for check: '${savedCheck.id}'`, logOpts);
            }

            const lastSuccessCheck = await BaselineService.getLastSuccessCheck(checkIdent);

            const checkObject = savedCheck.toObject();

            // Convert status from array to string for SDK compatibility
            const status = Array.isArray(checkObject.status) ? checkObject.status[0] : checkObject.status;

            type CheckResult = Omit<typeof checkObject, 'status'> & {
                status: typeof status,
                currentSnapshot: SnapshotDocument,
                expectedSnapshot: SnapshotDocument,
                diffSnapshot: SnapshotDocument,
                executeTime: number,
                lastSuccess: string | null,
            };

            const result: CheckResult = {
                ...checkObject,
                status,
                currentSnapshot: actualSnapshot,
                expectedSnapshot: currentBaselineSnapshot,
                diffSnapshot: compareResult.diffSnapshot,
                executeTime: totalCheckHandleTime,
                lastSuccess: lastSuccessCheck ? lastSuccessCheck.id : null,
            };

            return result;
        } catch (e: unknown) {
            log.error(`operation failed, rolling back... error: ${errMsg(e)}`, logOpts);
            throw new ApiError(
                HttpStatus.INTERNAL_SERVER_ERROR,
                `Failed to create check: ${errMsg(e)}`
            );
        }
    });
};

const getIdent = () => ident;

const getBaselines = BaselineService.getBaselines;

export {
    startSession,
    endSession,
    createCheck,
    getIdent,
    getBaselines,
};
