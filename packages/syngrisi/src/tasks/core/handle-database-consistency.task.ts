import { promises as fsp } from 'fs';
import path from 'path';
import { ObjectId } from '@mikro-orm/mongodb';
import { config } from '@config';
import { createTable } from '@utils/stringTable';
import { type ActiveMongoDb, requireMongoDb } from '../../server/lib/mongoStorage';
import { IOutputWriter } from '../lib/output-writer';

// Supported image formats
const SUPPORTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];

function parseHrtimeToSeconds(hrtime: [number, number]): string {
    return (hrtime[0] + (hrtime[1] / 1e9)).toFixed(3);
}

function isImageFile(filename: string): boolean {
    const ext = path.extname(filename).toLowerCase();
    return SUPPORTED_IMAGE_EXTENSIONS.includes(ext);
}

interface FileEntry {
    name: string;
    isDirectory(): boolean;
}

function toObjectIds(ids: string[]): ObjectId[] {
    return ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
}

export interface HandleDatabaseConsistencyOptions {
    clean: boolean;
}

/**
 * Handle database consistency task
 * Checks and optionally removes inconsistent elements from the database
 *
 * @param options - Task options
 * @param output - Output writer for streaming results
 */
export async function handleDatabaseConsistencyTask(
    options: HandleDatabaseConsistencyOptions,
    output: IOutputWriter
): Promise<void> {
    try {
        const startTime = process.hrtime();
        output.write('- starting...\n');

        // Validate config before starting
        output.write('> validating configuration');
        try {
            await fsp.access(config.defaultImagesPath);
        } catch {
            throw new Error(`Images directory not found or not accessible: ${config.defaultImagesPath}`);
        }

        output.write('---------------------------------');
        output.write('STAGE #1: Calculate Common stats');

        const db = requireMongoDb();
        const baselinesCol = db.collection('vrsbaselines');
        const runsCol = db.collection('vrsruns');
        const suitesCol = db.collection('vrssuites');
        const testsCol = db.collection('vrstests');
        const checksCol = db.collection('vrschecks');
        const snapshotsCol = db.collection('vrssnapshots');

        output.write('get baselines count');
        const baselinesCount = await baselinesCol.countDocuments();
        output.write('get runs count');
        const runsCount = await runsCol.countDocuments();
        output.write('get suites count');
        const suitesCount = await suitesCol.countDocuments();
        output.write('get tests count');
        const testsCount = await testsCol.countDocuments();
        output.write('get checks count');
        const checksCount = await checksCol.countDocuments();
        output.write('get snapshots count');
        const snapshotsCount = await snapshotsCol.countDocuments();

        output.write('get files data');
        const allFilesBefore = (await fsp.readdir(config.defaultImagesPath, { withFileTypes: true }))
            .filter((item: FileEntry) => !item.isDirectory())
            .map((x: FileEntry) => x.name)
            .filter((filename: string) => isImageFile(filename));

        output.write('-----------------------------');
        const beforeStatTable = createTable([
            { item: 'baselines', count: baselinesCount },
            { item: 'suites', count: suitesCount },
            { item: 'runs', count: runsCount },
            { item: 'tests', count: testsCount },
            { item: 'checks', count: checksCount },
            { item: 'snapshots', count: snapshotsCount },
            { item: 'files', count: allFilesBefore.length },
        ]);
        output.flush?.();
        output.write(beforeStatTable);

        output.write('---------------------------------');
        output.write('STAGE #2: Calculate Inconsistent Items');

        // Build baseline snapshot references - CRITICAL: these snapshots must NEVER be deleted
        output.write('> building baseline snapshot references (protected from deletion)');
        const baselineSnapshotIds = new Set<string>();
        const baselineSnapshotFilenames = new Set<string>();
        const baselineCursor = baselinesCol.find({}, { projection: { snapshootId: 1 } });
        let baselinesProcessed = 0;

        for await (const baseline of baselineCursor) {
            if (baseline.snapshootId) {
                baselineSnapshotIds.add(String(baseline.snapshootId));
            }
            baselinesProcessed++;
            if (baselinesProcessed % 10000 === 0) {
                output.write(`>> processed ${baselinesProcessed} baselines...`);
            }
        }
        output.write(`>> found ${baselineSnapshotIds.size} snapshots referenced by ${baselinesProcessed} baselines (PROTECTED)`);

        // Build snapshot filenames set using cursor
        output.write('> building snapshot filenames index');
        const snapshotFilenamesSet = new Set<string>();
        const snapshotsByFilename = new Map<string, string>();

        let snapshotsProcessed = 0;
        const snapshotCursor = snapshotsCol.find({}, { projection: { filename: 1, _id: 1 } });
        for await (const snapshot of snapshotCursor) {
            const snapshotId = String(snapshot._id);
            if (typeof snapshot.filename === 'string' && snapshot.filename) {
                snapshotFilenamesSet.add(snapshot.filename);
                snapshotsByFilename.set(snapshot.filename, snapshotId);

                // Track filenames of baseline-protected snapshots
                if (baselineSnapshotIds.has(snapshotId)) {
                    baselineSnapshotFilenames.add(snapshot.filename);
                }
            }
            snapshotsProcessed++;
            if (snapshotsProcessed % 10000 === 0) {
                output.write(`>> processed ${snapshotsProcessed} snapshots...`);
            }
        }
        output.write(`>> indexed ${snapshotsProcessed} snapshots with ${snapshotFilenamesSet.size} unique filenames`);
        output.write(`>> ${baselineSnapshotFilenames.size} snapshot files are protected by baseline references`);

        // Calculate abandoned snapshots (snapshots without files)
        // IMPORTANT: Exclude snapshots referenced by baselines
        output.write('> calculate abandoned snapshots (checking file existence)');
        const abandonedSnapshotIds: string[] = [];
        const protectedSnapshotsSkipped: string[] = [];
        let filesChecked = 0;

        for (const [filename, snapshotId] of snapshotsByFilename.entries()) {
            // CRITICAL: Skip snapshots that are referenced by baselines
            if (baselineSnapshotIds.has(snapshotId)) {
                protectedSnapshotsSkipped.push(snapshotId);
                filesChecked++;
                continue;
            }

            try {
                await fsp.access(path.join(config.defaultImagesPath, filename));
            } catch {
                // File doesn't exist and snapshot is not protected by baseline
                abandonedSnapshotIds.push(snapshotId);
            }
            filesChecked++;
            if (filesChecked % 1000 === 0) {
                output.write(`>> checked ${filesChecked}/${snapshotsByFilename.size} files (${(filesChecked / snapshotsByFilename.size * 100).toFixed(1)}%)`);
            }
        }
        output.write(`>> found ${abandonedSnapshotIds.length} abandoned snapshots`);
        output.write(`>> skipped ${protectedSnapshotsSkipped.length} snapshots (protected by baselines)`);

        // Calculate abandoned files (files without snapshots)
        // IMPORTANT: Exclude files that belong to baseline-referenced snapshots
        output.write('> calculate abandoned files');
        const abandonedFiles: string[] = [];
        const protectedFilesSkipped: string[] = [];

        for (const file of allFilesBefore) {
            // CRITICAL: Skip files that are protected by baseline references
            if (baselineSnapshotFilenames.has(file)) {
                protectedFilesSkipped.push(file);
                continue;
            }

            // File is abandoned if no snapshot references it
            if (!snapshotFilenamesSet.has(file)) {
                abandonedFiles.push(file);
            }
        }
        output.write(`>> found ${abandonedFiles.length} abandoned files`);
        output.write(`>> skipped ${protectedFilesSkipped.length} files (protected by baseline snapshots)`);

        // Build checks index using cursor
        output.write('> calculate abandoned checks (checks with missing snapshots)');
        const abandonedChecks = await checksCol.aggregate([
            {
                $lookup: {
                    from: 'vrssnapshots',
                    localField: 'baselineId',
                    foreignField: '_id',
                    as: 'baseline'
                }
            },
            {
                $lookup: {
                    from: 'vrssnapshots',
                    localField: 'actualSnapshotId',
                    foreignField: '_id',
                    as: 'actual'
                }
            },
            {
                $match: {
                    $or: [
                        { baseline: { $size: 0 } },
                        { actual: { $size: 0 } }
                    ]
                }
            },
            {
                $project: {
                    _id: 1
                }
            }
        ]).toArray();
        const abandonedCheckIds = abandonedChecks.map(c => String(c._id));
        output.write(`>> found ${abandonedCheckIds.length} abandoned checks`);

        // Calculate empty tests (tests without checks)
        output.write('> calculate empty tests');
        const emptyTests = await testsCol.aggregate([
            {
                $lookup: {
                    from: 'vrschecks',
                    localField: '_id',
                    foreignField: 'test',
                    as: 'checks'
                }
            },
            {
                $match: {
                    checks: { $size: 0 }
                }
            },
            {
                $project: {
                    _id: 1
                }
            }
        ]).toArray();
        const emptyTestIds = emptyTests.map(t => String(t._id));
        output.write(`>> found ${emptyTestIds.length} empty tests`);

        // Calculate empty runs (runs without checks)
        output.write('> calculate empty runs');
        const emptyRuns = await runsCol.aggregate([
            {
                $lookup: {
                    from: 'vrschecks',
                    localField: '_id',
                    foreignField: 'run',
                    as: 'checks'
                }
            },
            {
                $match: {
                    checks: { $size: 0 }
                }
            },
            {
                $project: {
                    _id: 1
                }
            }
        ]).toArray();
        const emptyRunIds = emptyRuns.map(r => String(r._id));
        output.write(`>> found ${emptyRunIds.length} empty runs`);

        // Calculate empty suites (suites without checks)
        output.write('> calculate empty suites');
        const emptySuites = await suitesCol.aggregate([
            {
                $lookup: {
                    from: 'vrschecks',
                    localField: '_id',
                    foreignField: 'suite',
                    as: 'checks'
                }
            },
            {
                $match: {
                    checks: { $size: 0 }
                }
            },
            {
                $project: {
                    _id: 1
                }
            }
        ]).toArray();
        const emptySuiteIds = emptySuites.map(s => String(s._id));
        output.write(`>> found ${emptySuiteIds.length} empty suites`);
        output.write('~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~');
        output.write('Current inconsistent items:');
        const inconsistentStatTable = createTable([
            { item: 'empty suites', count: emptySuiteIds.length },
            { item: 'empty runs', count: emptyRunIds.length },
            { item: 'empty tests', count: emptyTestIds.length },
            { item: 'abandoned checks', count: abandonedCheckIds.length },
            { item: 'abandoned snapshots', count: abandonedSnapshotIds.length },
            { item: 'abandoned files', count: abandonedFiles.length },
        ]);
        output.write(inconsistentStatTable);

        // Show samples of items to be removed
        const showSample = (items: string[], label: string) => {
            if (items.length > 0) {
                output.write(`\n> Sample ${label} (first 5):`);
                items.slice(0, 5).forEach((id) => {
                    output.write(`  - ${id}`);
                });
                if (items.length > 5) {
                    output.write(`  ... and ${items.length - 5} more`);
                }
            }
        };

        showSample(emptySuiteIds, 'empty suite IDs');
        showSample(emptyRunIds, 'empty run IDs');
        showSample(emptyTestIds, 'empty test IDs');
        showSample(abandonedCheckIds, 'abandoned check IDs');
        showSample(abandonedSnapshotIds, 'abandoned snapshot IDs');
        showSample(abandonedFiles, 'abandoned files');

        if (options.clean) {
            output.write('---------------------------------');
            output.write('STAGE #3: Remove non consistent items');

            let dbOperationSuccess = false;
            let useTransaction = true;

            // Check if MongoDB supports transactions (requires replica set or sharded cluster)
            const isReplicaSet = await db.command({ hello: 1 })
                .then((result) => Boolean(result.setName || result.msg === 'isdbgrid'))
                .catch(() => false);

            // Try to use transaction if supported (requires replica set)
            let session: ReturnType<ActiveMongoDb['client']['startSession']> | undefined;
            if (isReplicaSet) {
                try {
                    session = db.client.startSession();
                    session.startTransaction();
                    output.write('> using MongoDB transaction for data consistency');
                } catch {
                    if (session) {
                        await session.endSession();
                        session = undefined;
                    }
                    useTransaction = false;
                    output.write('> MongoDB transactions failed to start, proceeding without transaction');
                }
            } else {
                useTransaction = false;
                output.write('> standalone MongoDB detected, proceeding without transactions');
            }

            try {
                const deleteOptions = (session && useTransaction) ? { session } : {};

                // Delete in correct order: from bottom to top of the hierarchy
                // This ensures that each run only deletes one "layer" of dependencies

                output.write('> remove abandoned snapshots');
                const snapshotsResult = await snapshotsCol.deleteMany(
                    { _id: { $in: toObjectIds(abandonedSnapshotIds) } },
                    deleteOptions
                );
                output.write(`>> deleted ${snapshotsResult.deletedCount} snapshots`);

                output.write('> remove abandoned checks');
                const checksResult = await checksCol.deleteMany(
                    { _id: { $in: toObjectIds(abandonedCheckIds) } },
                    deleteOptions
                );
                output.write(`>> deleted ${checksResult.deletedCount} checks`);

                output.write('> remove empty tests');
                const testsResult = await testsCol.deleteMany(
                    { _id: { $in: toObjectIds(emptyTestIds) } },
                    deleteOptions
                );
                output.write(`>> deleted ${testsResult.deletedCount} tests`);

                output.write('> remove empty runs');
                const runsResult = await runsCol.deleteMany(
                    { _id: { $in: toObjectIds(emptyRunIds) } },
                    deleteOptions
                );
                output.write(`>> deleted ${runsResult.deletedCount} runs`);

                output.write('> remove empty suites');
                const suitesResult = await suitesCol.deleteMany(
                    { _id: { $in: toObjectIds(emptySuiteIds) } },
                    deleteOptions
                );
                output.write(`>> deleted ${suitesResult.deletedCount} suites`);

                if (session && useTransaction) {
                    await session.commitTransaction();
                    output.write('>> database transaction committed successfully');
                }
                dbOperationSuccess = true;
            } catch (error) {
                if (session && useTransaction) {
                    await session.abortTransaction();
                    output.write('>> database transaction aborted due to error');
                }
                throw error;
            } finally {
                if (session) {
                    await session.endSession();
                }
            }

            // Only remove files if database operations succeeded
            if (dbOperationSuccess) {
                output.write('> remove abandoned files');
                const batchSize = 100;
                let removedCount = 0;
                const failedFiles: Array<{ filename: string; error: string }> = [];

                for (let i = 0; i < abandonedFiles.length; i += batchSize) {
                    const batch = abandonedFiles.slice(i, i + batchSize);
                    output.write(`>> processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(abandonedFiles.length / batchSize)}`);

                    const results = await Promise.allSettled(
                        batch.map((filename) =>
                            fsp.unlink(path.join(config.defaultImagesPath, filename))
                        )
                    );

                    results.forEach((result, index) => {
                        if (result.status === 'fulfilled') {
                            removedCount++;
                        } else {
                            failedFiles.push({
                                filename: batch[index],
                                error: result.reason?.message || 'Unknown error'
                            });
                        }
                    });
                }

                output.write(`>> successfully removed: ${removedCount} files`);
                if (failedFiles.length > 0) {
                    output.write(`>> failed to remove: ${failedFiles.length} files`);
                    failedFiles.slice(0, 10).forEach(({ filename, error }) => {
                        output.write(`   - ${filename}: ${error}`);
                    });
                    if (failedFiles.length > 10) {
                        output.write(`   ... and ${failedFiles.length - 10} more failures`);
                    }
                }
            }

            const allFilesAfter = (await fsp.readdir(config.defaultImagesPath, { withFileTypes: true }))
                .filter((item: FileEntry) => !item.isDirectory())
                .map((x: FileEntry) => x.name)
                .filter((filename: string) => isImageFile(filename));

            output.write('STAGE #4: Calculate Common stats after cleaning');
            output.write('~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~');
            output.write('Current items:');
            const afterStatTable = createTable([
                { item: 'baselines', count: await baselinesCol.countDocuments() },
                { item: 'suites', count: await suitesCol.countDocuments() },
                { item: 'runs', count: await runsCol.countDocuments() },
                { item: 'tests', count: await testsCol.countDocuments() },
                { item: 'checks', count: await checksCol.countDocuments() },
                { item: 'snapshots', count: await snapshotsCol.countDocuments() },
                { item: 'files', count: allFilesAfter.length },
            ]);
            output.write(afterStatTable);
        } else {
            output.write('\n⚠️  DRY RUN MODE - No items were actually removed');
            output.write('   Run with --clean flag to perform actual cleanup\n');
        }

        const elapsedSeconds = parseHrtimeToSeconds(process.hrtime(startTime));
        const elapsedMinutes = (Number(elapsedSeconds) / 60).toFixed(2);
        output.write(`> Done in ${elapsedSeconds} seconds (${elapsedMinutes} min)`);
        output.write('- end...\n');
    } catch (e: unknown) {
        const errMsg = e instanceof Error ? `${e.message}\n${e.stack}` : String(e);
        output.write(`Error: ${errMsg}`);
        throw e;
    } finally {
        output.end();
    }
}
