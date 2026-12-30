import { ObjectId } from 'bson';
import { hashSync, generateApiKey } from '@utils/hash';
import { ShareToken, Check } from '@models';
import type { ShareTokenDocument } from '@models/ShareToken.model';
import log from '@lib/logger';
import { RequestUser } from '@types';
import { ApiError, HttpStatus } from '@utils';
import { ensureMongoIndexes } from '../lib/mongoStorage';
import { visual } from '../lib/visual';

const logOpts = { scope: 'shareService', msgType: 'SHARE', itemType: 'shareToken' };

type MongoDb = NonNullable<ReturnType<NonNullable<typeof visual>['mongoDatabase']>>;
type ShareActor = RequestUser | { _id: string | ObjectId; username: string };

interface ShareTokenRow {
    _id: ObjectId;
    checkId: ObjectId;
    token: string;
    createdById: ObjectId;
    createdByUsername: string;
    createdDate: Date;
    isRevoked: boolean;
    revokedDate?: Date;
    revokedById?: ObjectId;
    revokedByUsername?: string;
}

export interface ShareTokenResult extends ShareTokenRow {
    id: string;
}

export type ShareTokenRecord = ShareTokenDocument | ShareTokenResult;

interface CreateShareTokenResult {
    token: string;
    shareUrl: string;
    shareTokenId: string;
}

const indexedShareTokenDbs = new WeakSet<object>();

const ensureShareTokenIndexes = async (db: MongoDb): Promise<void> => {
    if (indexedShareTokenDbs.has(db)) return;
    await ensureMongoIndexes(db, ShareToken.collection.name, [
        { properties: ['checkId'] },
        { properties: ['token'], unique: true },
    ]);
    indexedShareTokenDbs.add(db);
};

const formatShareToken = (row: ShareTokenRow): ShareTokenResult => ({
    ...row,
    id: row._id.toHexString(),
});

const createShareToken = async (
    checkId: string,
    user: ShareActor
): Promise<CreateShareTokenResult> => {
    const opts = { ...logOpts, user: user.username, ref: checkId };

    log.info(`Creating share token for check: '${checkId}'`, opts);

    const db = visual?.mongoDatabase();
    if (db && !ObjectId.isValid(checkId)) {
        log.error(`Check not found: '${checkId}'`, opts);
        throw new ApiError(HttpStatus.NOT_FOUND, `Check not found: ${checkId}`);
    }

    // Verify check exists
    const check = visual
        ? await visual.one(Check, { _id: checkId })
        : await Check.findById(checkId).exec();
    if (!check) {
        log.error(`Check not found: '${checkId}'`, opts);
        throw new ApiError(HttpStatus.NOT_FOUND, `Check not found: ${checkId}`);
    }

    // Generate token
    const rawToken = generateApiKey();
    const hashedToken = hashSync(rawToken);

    if (db) {
        await ensureShareTokenIndexes(db);
        const _id = new ObjectId();
        await db.collection<ShareTokenRow>(ShareToken.collection.name).insertOne({
            _id,
            checkId: new ObjectId(checkId),
            token: hashedToken,
            createdById: new ObjectId(String(user._id)),
            createdByUsername: user.username,
            createdDate: new Date(),
            isRevoked: false,
        });

        log.info(`Share token created: '${_id}' for check: '${checkId}'`, opts);

        return {
            token: rawToken,
            shareUrl: `/?checkId=${checkId}&modalIsOpen=true&share=${rawToken}`,
            shareTokenId: _id.toHexString(),
        };
    }

    // Create share token record
    const shareToken = await ShareToken.create({
        checkId: new ShareToken.base.Types.ObjectId(checkId),
        token: hashedToken,
        createdById: new ShareToken.base.Types.ObjectId(String(user._id)),
        createdByUsername: user.username,
        createdDate: new Date(),
        isRevoked: false,
    });

    log.info(`Share token created: '${shareToken._id}' for check: '${checkId}'`, opts);

    return {
        token: rawToken,
        shareUrl: `/?checkId=${checkId}&modalIsOpen=true&share=${rawToken}`,
        shareTokenId: String(shareToken._id),
    };
};

const validateShareToken = async (
    checkId: string,
    rawToken: string
): Promise<ShareTokenRecord | null> => {
    const hashedToken = hashSync(rawToken);

    const db = visual?.mongoDatabase();
    if (db) {
        if (!ObjectId.isValid(checkId)) {
            log.debug(`Invalid or revoked share token for check: '${checkId}'`, logOpts);
            return null;
        }
        await ensureShareTokenIndexes(db);
        const row = await db.collection<ShareTokenRow>(ShareToken.collection.name).findOne({
            checkId: new ObjectId(checkId),
            token: hashedToken,
            isRevoked: false,
        });
        if (row) {
            log.debug(`Valid share token used for check: '${checkId}'`, logOpts);
            return formatShareToken(row);
        }
        log.debug(`Invalid or revoked share token for check: '${checkId}'`, logOpts);
        return null;
    }

    const shareToken = await ShareToken.findOne({
        checkId,
        token: hashedToken,
        isRevoked: false,
    }).exec();

    if (shareToken) {
        log.debug(`Valid share token used for check: '${checkId}'`, logOpts);
        return shareToken;
    }

    log.debug(`Invalid or revoked share token for check: '${checkId}'`, logOpts);
    return null;
};

const revokeShareToken = async (
    shareTokenId: string,
    user: ShareActor
): Promise<void> => {
    const opts = { ...logOpts, user: user.username, ref: shareTokenId };

    log.info(`Revoking share token: '${shareTokenId}'`, opts);

    const db = visual?.mongoDatabase();
    if (db) {
        if (!ObjectId.isValid(shareTokenId)) {
            log.error(`Share token not found: '${shareTokenId}'`, opts);
            throw new ApiError(HttpStatus.NOT_FOUND, `Share token not found: ${shareTokenId}`);
        }
        await ensureShareTokenIndexes(db);
        const shareToken = await db.collection<ShareTokenRow>(ShareToken.collection.name).findOneAndUpdate(
            { _id: new ObjectId(shareTokenId) },
            {
                $set: {
                    isRevoked: true,
                    revokedDate: new Date(),
                    revokedById: new ObjectId(String(user._id)),
                    revokedByUsername: user.username,
                },
            },
            { returnDocument: 'after' },
        );

        if (!shareToken) {
            log.error(`Share token not found: '${shareTokenId}'`, opts);
            throw new ApiError(HttpStatus.NOT_FOUND, `Share token not found: ${shareTokenId}`);
        }

        log.info(`Share token revoked: '${shareTokenId}'`, opts);
        return;
    }

    const shareToken = await ShareToken.findByIdAndUpdate(
        shareTokenId,
        {
            isRevoked: true,
            revokedDate: new Date(),
            revokedById: user._id,
            revokedByUsername: user.username,
        },
        { new: true }
    ).exec();

    if (!shareToken) {
        log.error(`Share token not found: '${shareTokenId}'`, opts);
        throw new ApiError(HttpStatus.NOT_FOUND, `Share token not found: ${shareTokenId}`);
    }

    log.info(`Share token revoked: '${shareTokenId}'`, opts);
};

const getShareTokensForCheck = async (checkId: string): Promise<ShareTokenRecord[]> => {
    const db = visual?.mongoDatabase();
    if (db) {
        if (!ObjectId.isValid(checkId)) {
            return [];
        }
        await ensureShareTokenIndexes(db);
        const rows = await db.collection<ShareTokenRow>(ShareToken.collection.name)
            .find({ checkId: new ObjectId(checkId), isRevoked: false })
            .sort({ createdDate: -1 })
            .toArray();
        return rows.map(formatShareToken);
    }

    return ShareToken.find({ checkId, isRevoked: false })
        .sort({ createdDate: -1 })
        .exec();
};

const revokeAllTokensForCheck = async (
    checkId: string,
    user: ShareActor
): Promise<number> => {
    const opts = { ...logOpts, user: user.username, ref: checkId };

    log.info(`Revoking all share tokens for check: '${checkId}'`, opts);

    const db = visual?.mongoDatabase();
    if (db) {
        if (!ObjectId.isValid(checkId)) {
            return 0;
        }
        await ensureShareTokenIndexes(db);
        const result = await db.collection<ShareTokenRow>(ShareToken.collection.name).updateMany(
            { checkId: new ObjectId(checkId), isRevoked: false },
            {
                $set: {
                    isRevoked: true,
                    revokedDate: new Date(),
                    revokedById: new ObjectId(String(user._id)),
                    revokedByUsername: user.username,
                },
            },
        );
        log.info(`Revoked ${result.modifiedCount} tokens for check: '${checkId}'`, opts);
        return result.modifiedCount;
    }

    const result = await ShareToken.updateMany(
        { checkId, isRevoked: false },
        {
            isRevoked: true,
            revokedDate: new Date(),
            revokedById: user._id,
            revokedByUsername: user.username,
        }
    ).exec();

    log.info(`Revoked ${result.modifiedCount} tokens for check: '${checkId}'`, opts);

    return result.modifiedCount;
};

const findShareToken = async (
    rawToken: string
): Promise<ShareTokenRecord | null> => {
    const hashedToken = hashSync(rawToken);

    const db = visual?.mongoDatabase();
    if (db) {
        await ensureShareTokenIndexes(db);
        const row = await db.collection<ShareTokenRow>(ShareToken.collection.name).findOne({
            token: hashedToken,
            isRevoked: false,
        });
        if (row) {
            log.debug(`Found share token: '${row._id}'`, logOpts);
            return formatShareToken(row);
        }
        log.debug('Share token not found or revoked', logOpts);
        return null;
    }

    const shareToken = await ShareToken.findOne({
        token: hashedToken,
        isRevoked: false,
    }).exec();

    if (shareToken) {
        log.debug(`Found share token: '${shareToken._id}'`, logOpts);
        return shareToken;
    }

    log.debug('Share token not found or revoked', logOpts);
    return null;
};

interface ShareTokenCarrier {
    isShareMode?: boolean;
    shareToken?: { checkId?: unknown };
}

// Returns the shared check id for a share-mode request, or null if the request
// is not in share mode. Handlers use it to reject cross-check access.
const sharedCheckId = (req: unknown): string | null => {
    if (!req || typeof req !== 'object') return null;
    const candidate = req as ShareTokenCarrier;
    return candidate.isShareMode && candidate.shareToken
        ? String(candidate.shareToken.checkId)
        : null;
};

export {
    createShareToken,
    validateShareToken,
    revokeShareToken,
    getShareTokensForCheck,
    revokeAllTokensForCheck,
    findShareToken,
    sharedCheckId,
};
