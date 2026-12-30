import { requireVisual } from '../lib/visual';
import fs from 'fs/promises';
import path from 'path';
import { ObjectId } from '@mikro-orm/mongodb';
import { DomSnapshot, DomSnapshotDocument } from '@models';
import { config } from '@config';
import {
    prepareDomDumpForStorage,
    serializeForStorage,
    deserializeFromStorage,
    calculateHash,
} from '@utils/domDumpUtils';
import log from '@logger';
import { errMsg } from '@utils/errMsg';

const insert = async (data: Partial<DomSnapshotDocument>): Promise<DomSnapshotDocument> =>
    requireVisual().insert(DomSnapshot, data);

/**
 * Parameters for creating a DOM snapshot
 */
interface CreateDomSnapshotParams {
    checkId: string;
    baselineId?: string;
    type: 'actual' | 'baseline';
    content: string | object;
    compressionHeader?: string;
}

/**
 * Creates a DOM snapshot record and saves content to file
 *
 * @param params - Snapshot creation parameters
 * @returns Created DomSnapshot document or null if no content
 */
export async function createDomSnapshot(params: CreateDomSnapshotParams): Promise<DomSnapshotDocument | null> {
    const store = requireVisual();
    const { checkId, baselineId, type, content, compressionHeader } = params;

    // Prepare content for storage
    const { content: parsedContent, originalSize } = prepareDomDumpForStorage(
        content,
        compressionHeader
    );

    if (!parsedContent) {
        log.debug('No DOM content to store');
        return null;
    }

    // Calculate hash for deduplication
    const contentString = JSON.stringify(parsedContent);
    const hash = calculateHash(contentString);

    // Check for existing snapshot with same hash (deduplication)
    const existingSnapshot = await store.one(DomSnapshot, { hash });
    if (existingSnapshot) {
        log.debug(`Found existing DOM snapshot with hash ${hash}, creating reference`);

        // Create new record pointing to existing file
        const snapshot = await insert({
            checkId: new ObjectId(checkId),
            baselineId: baselineId ? new ObjectId(baselineId) : undefined,
            type,
            filename: existingSnapshot.filename,
            hash,
            compressed: existingSnapshot.compressed,
            originalSize,
            compressedSize: existingSnapshot.compressedSize,
        });

        return snapshot;
    }

    // Serialize for storage (always compress)
    const { buffer, compressed, compressedSize } = serializeForStorage(parsedContent);

    // Generate unique filename
    const filename = `${checkId}_${type}_${Date.now()}.dom.gz`;
    const filePath = path.join(config.domSnapshotsPath, filename);

    // Write to file
    await fs.writeFile(filePath, buffer, { flag: 'wx' });
    store.afterRollback(() => fs.rm(filePath, { force: true }));
    log.debug(`Saved DOM snapshot to ${filePath} (${compressedSize} bytes compressed, ${originalSize} bytes original)`);

    // Create database record
    const snapshot = await insert({
        checkId: new ObjectId(checkId),
        baselineId: baselineId ? new ObjectId(baselineId) : undefined,
        type,
        filename,
        hash,
        compressed,
        originalSize,
        compressedSize,
    });

    return snapshot;
}

/**
 * Gets DOM content from a snapshot
 *
 * @param snapshotId - DomSnapshot document ID
 * @returns Parsed DOM content or null
 */
export async function getDomContent(snapshotId: string): Promise<object | null> {
    const snapshot = await requireVisual().one(DomSnapshot, { _id: snapshotId });
    if (!snapshot) {
        log.warn(`DOM snapshot not found: ${snapshotId}`);
        return null;
    }

    return getDomContentBySnapshot(snapshot);
}

/**
 * Gets DOM content from a snapshot document
 */
export async function getDomContentBySnapshot(snapshot: DomSnapshotDocument): Promise<object | null> {
    const filePath = path.join(config.domSnapshotsPath, snapshot.filename);

    try {
        const buffer = await fs.readFile(filePath);
        return deserializeFromStorage(buffer, snapshot.compressed);
    } catch (e) {
        log.error(`Failed to read DOM snapshot file: ${filePath}: ${errMsg(e)}`);
        return null;
    }
}

/**
 * Gets DOM snapshot for a check
 *
 * @param checkId - Check document ID
 * @param type - Type of snapshot ('actual' or 'baseline')
 * @returns DomSnapshot document or null
 */
export async function getDomSnapshotByCheckId(
    checkId: string,
    type: 'actual' | 'baseline' = 'actual'
): Promise<DomSnapshotDocument | null> {
    return requireVisual().one(DomSnapshot, { checkId, type });
}

/**
 * Gets DOM snapshot for a baseline
 *
 * @param baselineId - Baseline document ID
 * @returns DomSnapshot document or null
 */
export async function getDomSnapshotByBaselineId(baselineId: string): Promise<DomSnapshotDocument | null> {
    return requireVisual().one(DomSnapshot, { baselineId, type: 'baseline' });
}

/**
 * Copies DOM snapshot from check to baseline (for accept operation)
 *
 * @param checkId - Source check ID
 * @param baselineId - Target baseline ID
 * @returns Created baseline DomSnapshot or null
 */
export async function linkDomSnapshotToBaseline(
    checkId: string,
    baselineId: string
): Promise<DomSnapshotDocument | null> {
    // Find actual DOM snapshot for the check
    const actualSnapshot = await getDomSnapshotByCheckId(checkId, 'actual');
    if (!actualSnapshot) {
        log.debug(`No DOM snapshot found for check ${checkId}`);
        return null;
    }

    return referenceDom(actualSnapshot, baselineId);
}

export async function referenceDom(actualSnapshot: DomSnapshotDocument, baselineId: string) {
    const existing = await getDomSnapshotByBaselineId(baselineId);
    if (existing) return existing;

    // Create baseline snapshot record pointing to same file
    const baselineSnapshot = await insert({
        checkId: actualSnapshot.checkId,
        baselineId: new ObjectId(baselineId),
        type: 'baseline',
        filename: actualSnapshot.filename,
        hash: actualSnapshot.hash,
        compressed: actualSnapshot.compressed,
        originalSize: actualSnapshot.originalSize,
        compressedSize: actualSnapshot.compressedSize,
    });

    log.debug(`Linked DOM snapshot to baseline ${baselineId}`);
    return baselineSnapshot;
}

async function removeDomSnapshots(filter: { checkId: ObjectId } | { baselineId: ObjectId }) {
    const store = requireVisual();
    // A baseline can outlive its source check. Only remove the source's own DOM.
    const snapshots = await store.many(DomSnapshot, { ...filter, type: 'checkId' in filter ? 'actual' : 'baseline' });

    for (const snapshot of snapshots) {
        const filename = snapshot.filename;
        const cleanup = async () => {
            const others = { filename, _id: { $ne: snapshot._id } };
            if (await store.one(DomSnapshot, others)) return;
            await fs.rm(path.join(config.domSnapshotsPath, filename), { force: true })
                .catch(error => log.warn('Could not remove DOM snapshot: ' + String(error)));
        };
        await store.remove(DomSnapshot, snapshot._id);
        store.afterCommit(cleanup);
    }
}

export const removeDomSnapshotsByCheckId = (checkId: string) =>
    removeDomSnapshots({ checkId: new ObjectId(checkId) });

export const removeDomSnapshotsByBaselineId = (baselineId: string) =>
    removeDomSnapshots({ baselineId: new ObjectId(baselineId) });

export const domSnapshotService = {
    createDomSnapshot,
    getDomContent,
    getDomContentBySnapshot,
    getDomSnapshotByCheckId,
    getDomSnapshotByBaselineId,
    linkDomSnapshotToBaseline,
    referenceDom,
    removeDomSnapshotsByCheckId,
    removeDomSnapshotsByBaselineId,
};
