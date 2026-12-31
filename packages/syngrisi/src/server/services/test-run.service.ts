import { removeEmptyProperties, waitUntil, errMsg, calculateAcceptedStatus } from '@utils';
import { App, Check, Run, Suite, Test } from '@models';
import log from '@logger';
import { LogOpts } from '@types';
import { ClientStartSessionType } from '@schemas/Client.schema';
import { UpdateTestType } from '@schemas/Test.schema';
import { TestDocument } from '@models/Test.model';
import { CheckDocument } from '@models/Check.model';
import { webhookService } from './webhook.service';
import { githubStatusService } from './github-status.service';
import { requireVisual, visualWrite } from '../lib/visual';

const updateTest = async (id: string, update: UpdateTestType) => {
    const logOpts: LogOpts = {
        scope: 'updateTest',
        itemType: 'test',
        msgType: 'UPDATE',
        ref: id,
    };
    log.debug(`update test id '${id}' with params '${JSON.stringify(update)}'`, logOpts);
    const updatedDate = update.updatedDate || Date.now();
    const store = requireVisual();
    return visualWrite(async () => {
        const test = await store.one(Test, { _id: id });
        if (test) await store.patch(Test, id, { ...update, updatedDate });
        return test;
    });
};

export const startSession = async (params: ClientStartSessionType, username: string) => {
    const logOpts = {
        scope: 'createTest',
        user: username,
        itemType: 'test',
        msgType: 'CREATE',
    };
    log.info(`create test with name '${params.name}', params: '${JSON.stringify(params)}'`, logOpts);
    const store = requireVisual();
    const opts = removeEmptyProperties({
        name: params.name,
        status: 'Running',
        app: params.app,
        tags: params.tags && JSON.parse(params.tags),
        branch: params.branch,
        viewport: params.viewport,
        browserName: params.browser,
        browserVersion: params.browserVersion,
        browserFullVersion: params.browserFullVersion,
        os: params.os,
        startDate: new Date(),
        updatedDate: new Date(),
    });
    try {
        const appFilter = { name: params.app };
        const app = await store.ensure(App, appFilter, {});
        opts.app = app._id;

        const runParams = { name: params.run, app: app._id, commit: params.commit };
        const run = await store.ensure(Run, { ident: params.runident }, { ...runParams, createdDate: new Date() });
        opts.run = run._id;

        // Backfill the commit on a pre-existing run (ensure only sets it on insert)
        if (params.commit && !run.commit) {
            await store.patch(Run, run._id, { commit: params.commit });
        }

        const suiteName = params.suite || 'Others';
        const suiteParams = { app: app._id, createdDate: new Date() };
        const suite = await store.ensure(Suite, { name: suiteName }, suiteParams);

        opts.suite = suite._id;

        return await store.insert(Test, opts);
    } catch (e: unknown) {
        log.error(`cannot start session '${params.name}', params: '${JSON.stringify(params)}', error: ${errMsg(e)}`, logOpts);
        throw e;
    }
};

const calculateTestStatus = (checksStatuses: string[]) => {
    let status = 'not set';
    if (checksStatuses.some((st) => st === 'failed')) {
        status = 'Failed';
    }
    if (checksStatuses.some((st) => st === 'passed') && !checksStatuses.some((st) => st === 'failed')) {
        status = 'Passed';
    }
    if (checksStatuses.some((st) => st === 'new') && !checksStatuses.some((st) => st === 'failed')) {
        status = 'Passed';
    }
    if (checksStatuses.some((st) => st === 'blinking') && !checksStatuses.some((st) => st === 'failed')) {
        status = 'Passed';
    }
    if (checksStatuses.every((st) => st === 'new')) {
        status = 'New';
    }
    return status;
};

export const endSession = async (testId: string, username: string) => {
    const store = requireVisual();
    const logOpts = {
        scope: 'stopSession',
        msgType: 'END_SESSION',
        user: username,
        itemType: 'test',
        ref: testId,
    };
    let checksStatuses: string[] = [];
    await waitUntil(async () => {
        const filter = { test: testId };
        const sessionChecks = await store.many(Check, filter, {}, ['status']);
        checksStatuses = sessionChecks.map((check) => check.status[0]);
        return checksStatuses.length > 0 && checksStatuses.every((status) => status !== 'pending');
    });
    const status = calculateTestStatus(checksStatuses);
    const blinking = checksStatuses.filter((g) => g === 'blinking').length;
    const testParams = {
        status,
        blinking,
    };
    log.info(`the session is over, the test will be updated with parameters: '${JSON.stringify(testParams)}'`, logOpts);
    const updatedTest = await updateTest(testId, testParams);
    const result = updatedTest?.toObject() as unknown as TestDocument;
    const notifyFinished = () => {
        webhookService.triggerWebhooks('test.finished', result).catch((e) => log.error(`Webhook error: ${errMsg(e)}`));
        if (!result?.run) return;

        const findRun = store.one(Run, { _id: result.run });
        findRun
            .then((run) => run && githubStatusService.notifyRunStatus(run))
            .catch((e) => log.error(`GitHub status error: ${errMsg(e)}`));

        // Fire run.finished once the run's last test is no longer 'Running'. If multiple tests in a
        // run end concurrently this gate could theoretically fire more than once - acceptable,
        // webhook consumers should be idempotent (mirrors the fire-and-forget posture above).
        const runningFilter = { run: result.run, status: 'Running' };
        store.one(Test, runningFilter).then(Boolean)
            .then(async (stillRunning) => {
                if (stillRunning) return;
                const run = (await findRun)?.toObject();
                if (!run) return;
                const filter = { run: result.run };
                const tests = await store.many(Test, filter);
                const payload = {
                    run,
                    total: tests.length,
                    passed: tests.filter((t) => t.status === 'Passed').length,
                    failed: tests.filter((t) => t.status === 'Failed').length,
                    new: tests.filter((t) => t.status === 'New').length,
                };
                await webhookService.triggerWebhooks('run.finished', payload);
            })
            .catch((e) => log.error(`Webhook error: ${errMsg(e)}`));
    };
    store.afterCommit(notifyFinished);
    return result;
};

export const updateTestAfterCheck = async (
    test: TestDocument,
    check: CheckDocument,
    logOpts: LogOpts,
    extraTestFields: Record<string, unknown> = {},
) => {
    const store = requireVisual();
    log.debug(`update test with check id: '${check.id}'`, logOpts);
    const markedAs = await calculateAcceptedStatus(check.test);
    const updatedDate = new Date();
    await store.append(Test, test._id, 'checks', check._id);
    await store.patch(Test, test._id, { ...extraTestFields, markedAs, updatedDate });

    // Refresh shared Suite/Run activity timestamps right after the Check/Test transaction commits
    // (still awaited before visualWrite returns) so parallel sessions in one Run do not contend.
    log.debug('update suite and run', logOpts);
    await store.afterCommit(async () => {
        if (check.suite != null) await store.patch(Suite, check.suite, { updatedDate });
        if (check.run != null) await store.patch(Run, check.run, { updatedDate });
    });
};
