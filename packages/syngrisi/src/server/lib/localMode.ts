import type { RequestHandler } from 'express';
import { resolve } from 'node:path';
import { env } from '../envConfig';

export const localDir = env.SYNGRISI_LOCAL_DIR ? resolve(env.SYNGRISI_LOCAL_DIR) : '';

if (localDir) {
    for (const key of ['SYNGRISI_DB_URI', 'SYNGRISI_SETTINGS_DRIVER', 'SYNGRISI_VISUAL_DRIVER',
        'SYNGRISI_VISUAL_SQLITE_FILE', 'SYNGRISI_SETTINGS_SQLITE_FILE', 'SYNGRISI_IMAGES_PATH']) {
        if (process.env[key]) throw Error('SYNGRISI_LOCAL_DIR cannot be combined with ' + key);
    }
    if (process.env.SYNGRISI_AUTH === 'true' || process.env.SYNGRISI_AUTH_OVERRIDE === 'true') {
        throw Error('Local SQLite mode only supports single-user guest access');
    }
}

// Only expose operations implemented by the local store. Reject other routes
// before they can start an operation against an unconnected Mongoose model.
const read = /^\/v1\/(?:app(?:\/info|\/system-info)?|settings(?:\/public)?|users\/current|checks|baselines|baselines\/history|(?:checks|baselines)\/[a-f\d]{24}\/dom|checks\/[a-f\d]{24}\/similar|snapshots|suites|runs|tests(?:\/distinct\/\w+)?|test-distinct\/\w+|client\/(?:getIdent|baselines|snapshots)|auth\/sso\/status|cors-embed)\/?$/;
const writes = {
    POST: /^\/v1\/(?:baselines\/promote|client\/(?:startSession|createCheck|stopSession\/[a-f\d]{24})|checks\/[a-f\d]{24}\/recompare)\/?$/i,
    PUT: /^\/v1\/(?:tests\/accept\/[a-f\d]{24}|checks\/[a-f\d]{24}(?:\/accept)?|baselines\/[a-f\d]{24})\/?$/i,
    DELETE: /^\/v1\/(?:checks|baselines|tests|runs|suites)\/[a-f\d]{24}\/?$/i,
};

export const localRoutes: RequestHandler = (req, res, next) => {
    const host = req.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host) ||
        req.headers['sec-fetch-site'] === 'cross-site') {
        res.status(403).json({ message: 'Local requests only' });
        return;
    }
    const allowed = req.method === 'GET' || req.method === 'HEAD'
        ? read.test(req.path) || /^\/(?:review-queue|baselines|checks-list|(?:assets|static|snapshoots)\/.*)?$/.test(req.path)
        : writes[req.method as keyof typeof writes]?.test(req.path);
    if (!allowed || req.query.share || req.headers['x-share-token']) {
        res.status(501).json({ message: 'Unavailable in local SQLite mode' });
        return;
    }
    next();
};
