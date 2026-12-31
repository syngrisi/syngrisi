import { ObjectId } from '@mikro-orm/mongodb';
import log from '../lib/logger';
import { ensureMongoIndexes, type ActiveMongoDb } from '../lib/mongoStorage';
import type { Migration } from '../lib/migrations/types';

const identFields = ['name', 'app', 'branch', 'browserName', 'viewport', 'os', 'snapshootId'] as const;

const pickIdent = (doc: Record<string, unknown>) => {
    const picked: Record<string, unknown> = {};
    identFields.forEach((field) => { picked[field] = doc[field]; });
    return picked;
};

async function deduplicateBaselines(db: ActiveMongoDb): Promise<void> {
    const collection = db.collection('vrsbaselines');
    const duplicates = await collection.aggregate<{
        _id: Record<string, unknown>;
        ids: unknown[];
        count: number;
    }>([
        {
            $group: {
                _id: pickIdent({
                    name: '$name',
                    app: '$app',
                    branch: '$branch',
                    browserName: '$browserName',
                    viewport: '$viewport',
                    os: '$os',
                    snapshootId: '$snapshootId',
                }),
                ids: { $push: '$_id' },
                lastMarkedDates: { $push: '$lastMarkedDate' },
                createdDates: { $push: '$createdDate' },
                count: { $sum: 1 },
            },
        },
        { $match: { count: { $gt: 1 } } },
    ]).toArray();

    for (const group of duplicates) {
        const objectIds = group.ids.map((id) =>
            id instanceof ObjectId ? id : new ObjectId(String(id)),
        );
        const keep = await collection
            .find({ _id: { $in: objectIds } }, { projection: { _id: 1 } })
            .sort({ lastMarkedDate: -1, createdDate: -1, _id: -1 })
            .limit(1)
            .next();

        if (!keep) continue;
        const keepId = keep._id.toString();
        const removeObjectIds = objectIds.filter((id) => id.toString() !== keepId);
        if (removeObjectIds.length > 0) {
            log.warn(`deduplicating baselines ${JSON.stringify(group._id)}, removing ${removeObjectIds.length} duplicates`, { scope: 'migration' });
            await collection.deleteMany({ _id: { $in: removeObjectIds } });
        }
    }
}

export const ensureBaselineUniqueness: Migration = {
    name: '2025-11-ensure-baseline-uniqueness',
    up: async ({ db }) => {
        await deduplicateBaselines(db);
        await ensureMongoIndexes(db, 'vrsbaselines', [
            {
                properties: [...identFields],
                unique: true,
                name: 'baseline_ident_snapshot_idx',
            },
        ]);
    },
};
