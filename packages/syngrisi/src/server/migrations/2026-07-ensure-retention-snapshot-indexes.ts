import Baseline from '../models/Baseline.model';
import { ensureMongoIndexes } from '../lib/mongoStorage';
import type { Migration } from '../lib/migrations/types';

/**
 * Indexes required for old-baselines / old-checks retention cleanup.
 * Without these, per-snapshot reference checks degrade to full collection scans.
 */
export const ensureRetentionSnapshotIndexes: Migration = {
    name: '2026-07-ensure-retention-snapshot-indexes',
    up: async ({ connection }) => {
        const db = connection?.db ?? Baseline.db.db;
        if (!db) throw new Error('Expected an active MongoDB database for retention index migration');

        // Baseline has autoIndex:false — must create explicitly while accepting compatible legacy indexes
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
