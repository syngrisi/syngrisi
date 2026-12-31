/* eslint-disable @typescript-eslint/no-explicit-any */
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { errMsg } from "@utils";
import log from "@logger";

const DEFAULT_OPTIONS = {
    output: {
        largeImageThreshold: 0,
        outputDiff: true,
        errorType: 'flat',
        errorColor: { red: 255, green: 0, blue: 255 },
        transparency: 0,
    },
    ignore: 'nothing',
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedWorkerScript: string | null = null;
let activeWorkers = 0;
const waitQueue: Array<() => void> = [];

const getMaxDiffConcurrency = (): number =>
    Math.max(1, Number(process.env.SYNGRISI_DIFF_CONCURRENCY) || Math.min(8, Math.max(2, os.availableParallelism())));

const getDiffTimeoutMs = (): number =>
    Math.max(1000, Number(process.env.SYNGRISI_DIFF_TIMEOUT_MS) || 60000);

const getDiffPoolStats = () => ({
    active: activeWorkers,
    queued: waitQueue.length,
    maxConcurrency: getMaxDiffConcurrency(),
});

const acquireDiffSlot = async (): Promise<void> => {
    if (activeWorkers < getMaxDiffConcurrency()) {
        activeWorkers += 1;
        return;
    }
    await new Promise<void>((resolve) => {
        waitQueue.push(resolve);
    });
};

const releaseDiffSlot = (): void => {
    activeWorkers = Math.max(0, activeWorkers - 1);
    while (waitQueue.length > 0 && activeWorkers < getMaxDiffConcurrency()) {
        const next = waitQueue.shift()!;
        activeWorkers += 1;
        next();
    }
};

const resolveWorkerScript = (): string | null => {
    if (cachedWorkerScript) return cachedWorkerScript;

    const candidates = [
        // 1. Local development (relative to original source file)
        path.join(__dirname, 'imageDiffWorker.js'),
        // 2. Bundled mode (after tsup bundles into server.js, __dirname points to dist/server/)
        path.join(__dirname, 'lib', 'comparison', 'imageDiffWorker.js'),
        // 3. Legacy fallback (cwd-based)
        path.join(process.cwd(), 'dist', 'server', 'lib', 'comparison', 'imageDiffWorker.js'),
    ];

    // 4. npm package installation (resolve via package.json)
    try {
        const require = createRequire(import.meta.url);
        const pkgPath = require.resolve('@syngrisi/syngrisi/package.json');
        const pkgDir = path.dirname(pkgPath);
        candidates.push(path.join(pkgDir, 'dist', 'server', 'lib', 'comparison', 'imageDiffWorker.js'));
    } catch {
        // Package not installed as dependency, skip this candidate
    }

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            cachedWorkerScript = candidate;
            return cachedWorkerScript;
        }
    }

    return null;
};

const normalizeOptions = (options: any = {}) => {
    const mergedOutput = { ...DEFAULT_OPTIONS.output, ...(options.output || {}) };
    return {
        ...DEFAULT_OPTIONS,
        ...options,
        output: mergedOutput,
        ignoreRectangles: options.ignoredBoxes,
    };
};

const runDiffInWorker = async (baselineOrigin: Buffer, actualOrigin: Buffer, options: any): Promise<any> => {
    const script = resolveWorkerScript();
    if (!script) throw new Error('Image diff worker script is missing');

    await acquireDiffSlot();
    try {
        return await new Promise<any>((resolve, reject) => {
            let settled = false;

            const worker = new Worker(script, {
                workerData: {
                    baselineOrigin,
                    actualOrigin,
                    options: normalizeOptions(options),
                },
            });

            const timeoutId = setTimeout(() => {
                if (settled) return;
                settled = true;
                void worker.terminate().catch(() => {});
                reject(new Error('Image diff worker timed out'));
            }, getDiffTimeoutMs());

            const settle = (fn: () => void) => {
                if (settled) return;
                settled = true;
                clearTimeout(timeoutId);
                fn();
            };

            worker.on('message', (message: any) => {
                if (!message.ok) {
                    settle(() => reject(new Error(message.error || 'Image diff worker failed')));
                    return;
                }
                const diff = message.result || {};
                if (message.diffBuffer) {
                    const bufferCopy = Buffer.from(message.diffBuffer);
                    diff.getBuffer = () => bufferCopy;
                }
                settle(() => resolve(diff));
            });

            worker.on('error', (err) => {
                settle(() => reject(err));
            });

            worker.on('exit', (code) => {
                if (code !== 0) {
                    settle(() => reject(new Error(`Image diff worker stopped with exit code ${code}`)));
                } else {
                    settle(() => reject(new Error('Image diff worker exited before returning a result')));
                }
            });
        });
    } finally {
        releaseDiffSlot();
    }
};

async function getDiff(baselineOrigin: any, actualOrigin: any, opts: any = {}): Promise<any> {
    const logOpts = {
        scope: 'getDiff',
        itemType: 'image',
        msgType: 'GET_DIFF',
    };
    try {
        const executionTimer = process.hrtime();

        log.debug(`SAMPLE #1: ${process.hrtime(executionTimer).toString()}`, logOpts);
        // Offload CPU-heavy diff work to a worker thread to avoid blocking the event loop.
        const directDiff = await runDiffInWorker(baselineOrigin, actualOrigin, opts);
        log.debug(`SAMPLE #2: ${process.hrtime(executionTimer).toString()}`, logOpts);

        directDiff.executionTotalTime = process.hrtime(executionTimer).toString();

        log.debug(`SAMPLE #3: ${process.hrtime(executionTimer).toString()}`, logOpts);
        log.debug(`the diff is: ${JSON.stringify(directDiff, null, 4)}`, logOpts);

        return directDiff;
    } catch (e: unknown) {
        log.error(errMsg(e), logOpts);
        throw new Error(errMsg(e));
    }
}

export { getDiff, getDiffPoolStats };
