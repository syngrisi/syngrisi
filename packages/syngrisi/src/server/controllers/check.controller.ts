import { visual, visualWrite } from '../lib/visual';
import { HttpStatus } from '@utils';
import { ApiError, catchAsync, deserializeIfJSON, pick, removeEmptyProperties } from '@utils';
import { genericService, checkService } from '@services';
import { domSnapshotService } from '@services/dom-snapshot.service';
import { ExtRequest } from '@types';
import { Check, CheckDocument } from '@models';
import { Response } from "express";
import { appSettings } from '@settings';
import * as changeSigService from '@services/changeSig';
import { sharedCheckId } from '@services/share.service';
import {
    getCorsEmbedSettings,
    isAllowedCorsOrigin,
    isCheckAllowedForCorsEmbedAccept,
    isCrossOriginRequest,
} from '../lib/corsEmbed';
import type { CorsEmbedRole } from '../lib/corsEmbed';

const get = catchAsync(async (req: ExtRequest, res: Response) => {
    // const filter = req.query.filter ? deserializeIfJSON(pick(req.query, ['filter']).filter) : {};
    const filter = typeof req.query.filter === 'string'
        ? deserializeIfJSON(req.query.filter)
        : {};

    // Skip creator filtering for share mode (anonymous access via share link)
    if (req.user?.role === 'user' && !req.isShareMode) {
        filter.creatorUsername = req.user?.username;
    }

    if (req.isShareMode && (req as any).shareToken) {
        filter._id = (req as any).shareToken.checkId;
    }

    const options = pick(req.query, ['sortBy', 'limit', 'page', 'populate']);
    const result = await genericService.get('VRSCheck', filter, options);
    const resultsWithAcceptance = await checkService.enrichChecksWithCurrentAcceptance((result.results as unknown) as CheckDocument[]);
    res.send({
        ...result,
        results: resultsWithAcceptance,
    });
});

const update = catchAsync(async (req: ExtRequest, res: Response) => {
    const { id } = req.params;
    if (!id) throw new ApiError(HttpStatus.BAD_REQUEST, 'Cannot accept the check - Id not found');
    const opts = removeEmptyProperties(req.body);
    const user = req?.user?.username || 'unknown';
    const result = await checkService.update(id, opts, user);
    res.send(result);
});



const accept = catchAsync(async (req: ExtRequest, res: Response) => {
    const { id } = req.params;


    if (!id) throw new ApiError(HttpStatus.BAD_REQUEST, 'Cannot accept the check - Id not found');
    if (!req.body.baselineId) throw new ApiError(HttpStatus.BAD_REQUEST, `Cannot accept the check: ${id} - new Baseline Id not found`);
    if (!req.user) throw new ApiError(HttpStatus.UNAUTHORIZED, 'User not found');

    // Extra guards for credentialed cross-origin Accept (CORS & Embed).
    const corsSettings = await getCorsEmbedSettings();
    const origin = req.headers.origin as string | undefined;
    if (
        corsSettings.enabled
        && isCrossOriginRequest(req)
        && isAllowedCorsOrigin(origin, corsSettings)
    ) {
        const role = req.user.role as CorsEmbedRole | undefined;
        if (!role || !corsSettings.allowedAcceptRoles.includes(role)) {
            throw new ApiError(
                HttpStatus.FORBIDDEN,
                `Cross-origin Accept is not allowed for role "${req.user.role}"`,
            );
        }
        const check = visual ? await visual.one(Check, { _id: id }) : await Check.findById(id).select('status failReasons').lean().exec();
        if (!check) {
            throw new ApiError(HttpStatus.NOT_FOUND, `Cannot find check with id: ${id}`);
        }
        if (!isCheckAllowedForCorsEmbedAccept(check, corsSettings)) {
            throw new ApiError(
                HttpStatus.FORBIDDEN,
                'Cross-origin Accept is not allowed for this check status / fail reason',
            );
        }
    }

    const user = req.user;
    const result = await visualWrite(() => checkService.accept(id, req.body.baselineId, user));

    res.send(result);
});

const remove = catchAsync(async (req: ExtRequest, res: Response) => {
    const { id } = req.params;
    const isAuthEnabled = await appSettings.isAuthEnabled();
    if (req.user?.username === 'Guest' && isAuthEnabled) {
        throw new ApiError(HttpStatus.FORBIDDEN, 'Guest users cannot perform this action');
    }
    if (!id) throw new ApiError(HttpStatus.BAD_REQUEST, 'Cannot remove the check - Id not found');
    if (!req.user) throw new ApiError(HttpStatus.UNAUTHORIZED, 'User not found');
    const result = await checkService.remove(id, req.user);
    res.send(result);
});

const recompare = catchAsync(async (req: ExtRequest, res: Response) => {
    const { id } = req.params;
    if (!id) throw new ApiError(HttpStatus.BAD_REQUEST, 'Cannot recompare the check - Id not found');
    if (!req.user) throw new ApiError(HttpStatus.UNAUTHORIZED, 'User not found');
    const result = await checkService.recompare(id, req.user);
    res.send(result);
});

const getDomSnapshot = catchAsync(async (req: ExtRequest, res: Response) => {
    const { id } = req.params;
    if (!id) throw new ApiError(HttpStatus.BAD_REQUEST, 'Check ID is required');
    const scopedCheckId = sharedCheckId(req);
    if (scopedCheckId !== null && scopedCheckId !== String(id)) {
        throw new ApiError(HttpStatus.NOT_FOUND, `No DOM snapshot found for check: ${id}`);
    }

    const snapshot = await domSnapshotService.getDomSnapshotByCheckId(id, 'actual');
    if (!snapshot) {
        throw new ApiError(HttpStatus.NOT_FOUND, `No DOM snapshot found for check: ${id}`);
    }

    const content = await domSnapshotService.getDomContentBySnapshot(snapshot);
    if (!content) {
        throw new ApiError(HttpStatus.NOT_FOUND, `Failed to read DOM snapshot content for check: ${id}`);
    }

    res.json(content);
});

// "Find similar checks": rank all other failed checks in this check's run by the color_hist
// descriptor; returns the full ranked list with a 0..1 similarity score (gated by the project setting).
const getSimilar = catchAsync(async (req: ExtRequest, res: Response) => {
    const { id } = req.params;
    if (!id) throw new ApiError(HttpStatus.BAD_REQUEST, 'Check ID is required');
    const scopedCheckId = sharedCheckId(req);
    if (scopedCheckId !== null && scopedCheckId !== String(id)) {
        throw new ApiError(HttpStatus.NOT_FOUND, `Check not found: ${id}`);
    }
    const out = await changeSigService.findSimilar(id);
    res.json(out);
});

export {
    get,
    accept,
    remove,
    recompare,
    update,
    getDomSnapshot,
    getSimilar,
};
