import fs from 'node:fs';
import { visualWrite } from '../lib/visual';
import { HttpStatus } from '@utils';
import { ApiError, catchAsync, pick, deserializeIfJSON, paramsGuard } from '@utils';
import { clientService, genericService } from '@services';
import { RequiredIdentOptionsSchema, RequiredIdentOptionsType, createCheckParamsSchema } from '@schemas';
import { getById as getTestById } from '@services/test.service';
import { getByName as getAppByName } from '@services/app.service';
import { getByName as getSuiteByName } from '@services/suite.service';
import { Response } from "express";
import log from "../lib/logger";
import { ExtRequest } from '@types';
import { ClientStartSessionType } from '../schemas/Client.schema';
import { CreateCheckParams } from '../../types/Check';

const startSession = catchAsync(async (req: ExtRequest, res: Response) => {
    const params = pick(
        req.body,
        ['name', 'status', 'app', 'tags', 'branch', 'viewport', 'browser', 'browserVersion', 'browserFullVersion',
            'os', 'run', 'runident', 'suite', 'commit']
    ) as ClientStartSessionType;
    const result = await visualWrite(() => clientService.startSession(params, String(req?.user?.username)));
    res.send(result);
});

const endSession = catchAsync(async (req: ExtRequest, res: Response) => {
    const testId = req.params.testid;
    if (!testId || testId === 'undefined') {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'Cannot stop test Session testId is empty');
    }

    const result = await clientService.endSession(testId, String(req?.user?.username));
    res.send(result);
});

function collectTempFilePaths(files: unknown): string[] {
    if (!files || typeof files !== 'object') return [];
    const paths = new Set<string>();
    const entries = Array.isArray(files) ? files : Object.values(files as Record<string, unknown>);
    for (const entry of entries) {
        const items = Array.isArray(entry) ? entry : [entry];
        for (const item of items) {
            if (!item || typeof item !== 'object') continue;
            const tempFilePath = (item as { tempFilePath?: unknown }).tempFilePath;
            if (typeof tempFilePath === 'string' && tempFilePath.trim().length > 0) {
                paths.add(tempFilePath);
            }
        }
    }
    return [...paths];
}

export async function cleanupUploadedTempFiles(files: unknown): Promise<void> {
    const paths = collectTempFilePaths(files);
    await Promise.all(paths.map(async (filePath) => {
        try {
            await fs.promises.unlink(filePath);
        } catch (err) {
            const code = (err as NodeJS.ErrnoException)?.code;
            if (code !== 'ENOENT') {
                log.warn(`failed to remove uploaded temp file '${filePath}': ${err instanceof Error ? err.message : String(err)}`, {
                    scope: 'createCheck',
                    itemType: 'file',
                    msgType: 'CLEANUP',
                });
            }
        }
    }));
}

const createCheck = catchAsync(async (req: ExtRequest, res: Response) => {
    const uploadedFiles = req.files;
    try {
        const params = req.body;
        paramsGuard(params, 'createCheck, params', createCheckParamsSchema);

        const currentUser = req.user;
        if (!currentUser) throw new ApiError(HttpStatus.UNAUTHORIZED, 'cannot get current user by API');


        const logOpts = {
            scope: 'createCheck',
            user: currentUser.username,
            itemType: 'check',
            msgType: 'CREATE',
        };

        log.info(`start to create check: '${params.name}'`, logOpts);

        log.debug(`try to find test with id: '${params.testid}'`, logOpts);
        const test = await getTestById(params.testid);
        if (!test) {
            const errMsg = `can't find test with id: '${params.testid}', `
                + `parameters: '${JSON.stringify(req.body)}', username: '${currentUser.username}'`;
            // res.status(400).send({ status: 'testNotFound', message: errMsg });
            throw new ApiError(HttpStatus.NOT_FOUND, errMsg);
        }
        const app = await getAppByName(params.appName);
        if (!app) throw new ApiError(HttpStatus.NOT_FOUND, `cannot get the app: ${params.appName}`);
        const suite = await getSuiteByName(params.suitename);
        if (!suite) throw new ApiError(HttpStatus.NOT_FOUND, `cannot get the suite: ${params.suitename}`);

        const result = await visualWrite(() => clientService.createCheck(
            {
                branch: params.branch,
                hashCode: params.hashcode,
                // testId: params.testid,
                name: params.name,
                viewport: params.viewport,
                browserName: params.browserName,
                browserVersion: params.browserVersion,
                browserFullVersion: params.browserFullVersion,
                os: params.os,
                files: uploadedFiles,
                domDump: params.domdump,
                vShifting: params.vShifting,
                toleranceThreshold: params.toleranceThreshold,
            } as CreateCheckParams,
            test,
            suite,
            app,
            currentUser
        ));
        if (result.status === 'needFiles') {
            res.status(206).json({
                status: 'requiredFileData',
                message: 'could not find a snapshot with such a hash code, please add image file data and resend request',
                hashCode: params.hashcode,
            });
            return;
        }
        res.json(result);
    } finally {
        await cleanupUploadedTempFiles(uploadedFiles);
    }
});

const getIdent = catchAsync(async (req: ExtRequest, res: Response) => {
    const result = clientService.getIdent();
    res.send(result);
});

const getBaselines = catchAsync(async (req: ExtRequest, res: Response) => {
    const filter = pick(
        (req.query.filter ? deserializeIfJSON(String(req.query.filter)) : {}),
        ['name', 'viewport', 'browserName', 'os', 'app', 'branch']
    ) as RequiredIdentOptionsType;
    paramsGuard(filter, 'getBaseline, filter', RequiredIdentOptionsSchema);
    const options = pick(req.query, ['sortBy', 'limit', 'page', 'populate']);
    const result = await clientService.getBaselines(filter, options);
    res.send(result);
});

const getSnapshots = catchAsync(async (req: ExtRequest, res: Response) => {
    const filter = pick(
        (req.query.filter ? deserializeIfJSON(String(req.query.filter)) : {}),
        ['_id', 'name', 'imghash', 'createdDate', 'filename', 'id']
    );
    const options = pick(req.query, ['sortBy', 'limit', 'page', 'populate']);
    const result = await genericService.get('VRSSnapshot', filter, options);
    res.send(result);
});

export {
    startSession,
    endSession,
    createCheck,
    getIdent,
    getBaselines,
    getSnapshots,
};
