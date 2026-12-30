import { ensureMongoIndexes } from '../lib/mongoStorage';
import type { Migration } from '../lib/migrations/types';

/**
 * Indexes required for old-baselines / old-checks retention cleanup.
 * Without these, per-snapshot reference checks degrade to full collection scans.
 */
export const ensureRetentionSnapshotIndexes: Migration = {
    name: '2026-07-ensure-retention-snapshot-indexes',
    up: async ({ db }) => {
        await ensureMongoIndexes(db, 'vrsbaselines', [
            { properties: ['snapshootId'], name: 'baseline_snapshootId_idx' },
        ]);
        await ensureMongoIndexes(db, 'vrschecks', [
            { properties: ['baselineId'], name: 'check_baselineId_idx' },
            { properties: ['actualSnapshotId'], name: 'check_actualSnapshotId_idx' },
            { properties: ['diffId'], name: 'check_diffId_idx' },
        ]);
        await ensureMongoIndexes(db, 'vrssnapshots', [
            { properties: ['filename'], name: 'snapshot_filename_idx' },
        ]);
    },
};
