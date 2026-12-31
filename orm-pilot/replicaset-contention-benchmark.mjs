import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const qsRequire = createRequire(path.resolve(repoRoot, 'quick-start/package.json'));
const { PNG } = qsRequire('pngjs');

const entry = path.resolve(process.argv[2] || path.resolve(repoRoot, 'packages/syngrisi/dist/server/server.js'));
const checksPerWorker = Number(process.argv[3] || 4);

function sha512(buf) {
    return createHash('sha512').update(buf).digest('hex');
}

function makePng(seedA, seedB) {
    const png = new PNG({ width: 32, height: 32 });
    for (let i = 0; i < png.data.length; i += 4) {
        png.data[i] = (seedA * 29 + i) & 0xff;
        png.data[i + 1] = (seedB * 53 + i * 3) & 0xff;
        png.data[i + 2] = ((seedA ^ seedB) * 97 + i * 5) & 0xff;
        png.data[i + 3] = 255;
    }
    return PNG.sync.write(png);
}

function percentile(values, p) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    if (p === 50 && sorted.length % 2 === 0) {
        const mid = sorted.length / 2;
        return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
    }
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(2));
}

function form(fields, pngBuf, filename = 'shot.png') {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    if (pngBuf) fd.append('file', new Blob([pngBuf], { type: 'image/png' }), filename);
    return fd;
}

async function runScenario({ origin, concurrency, sharedRun, tag }) {
    const latencies = [];
    let startSession500 = 0;
    let createCheck500 = 0;
    let stopSession500 = 0;
    let completedChecks = 0;
    const expectedChecks = concurrency * checksPerWorker;

    const workers = Array.from({ length: concurrency }, async (_, w) => {
        const runIdent = sharedRun ? `shared-run-${tag}-${concurrency}` : `sep-run-${tag}-${concurrency}-${w}`;
        const suiteName = sharedRun ? `SharedSuite-${tag}-${concurrency}` : `SepSuite-${tag}-${concurrency}-${w}`;
        const appName = `ReplicaContentionApp-${tag}`;

        const s0 = performance.now();
        const sRes = await fetch(`${origin}/v1/client/startSession`, {
            method: 'POST',
            body: form({
                app: appName,
                suite: suiteName,
                run: `Run-${runIdent}`,
                runident: runIdent,
                name: `WorkerTest-${w}`,
                branch: 'main',
                viewport: '1280x800',
                browser: 'chrome',
                browserVersion: '125',
                browserFullVersion: '125.0.0.0',
                os: 'macOS',
            }),
        });
        latencies.push(performance.now() - s0);
        if (!sRes.ok) {
            startSession500 += 1;
            return;
        }
        const session = await sRes.json();

        for (let c = 0; c < checksPerWorker; c++) {
            // Mix new uploads and diff checks on shared baseline
            const png = makePng(w + 1, c + 10);
            const t0 = performance.now();
            const cRes = await fetch(`${origin}/v1/client/createCheck`, {
                method: 'POST',
                body: form({
                    testid: session._id,
                    name: `Check-${w}-${c}`,
                    appName,
                    suitename: suiteName,
                    branch: 'main',
                    viewport: '1280x800',
                    browserName: 'chrome',
                    browserVersion: '125',
                    browserFullVersion: '125.0.0.0',
                    os: 'macOS',
                    hashcode: sha512(png),
                }, png, `c-${w}-${c}.png`),
            });
            latencies.push(performance.now() - t0);
            if (!cRes.ok) {
                createCheck500 += 1;
            } else {
                const body = await cRes.json();
                assert.ok(['new', 'passed', 'failed'].includes(body.status));
                completedChecks += 1;
            }
        }

        const e0 = performance.now();
        const eRes = await fetch(`${origin}/v1/client/stopSession/${session._id}`, {
            method: 'POST',
            body: form({}),
        });
        latencies.push(performance.now() - e0);
        if (!eRes.ok) stopSession500 += 1;
    });

    await Promise.all(workers);
    return {
        concurrency,
        mode: sharedRun ? 'shared-run-and-suite' : 'separate-run-and-suite',
        expectedChecks,
        completedChecks,
        http500: {
            total: startSession500 + createCheck500 + stopSession500,
            startSession: startSession500,
            createCheck: createCheck500,
            stopSession: stopSession500,
        },
        requestMs: {
            p50: percentile(latencies, 50),
            p95: percentile(latencies, 95),
        },
    };
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-repl-contention-'));
const preloadPath = path.join(tempRoot, 'preload.cjs');
const imagesDir = path.join(tempRoot, 'images');
const tmpDir = path.join(tempRoot, 'tmp');
fs.mkdirSync(imagesDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

fs.writeFileSync(preloadPath, `
    const { Server } = require('node:net');
    const orig = Server.prototype.listen;
    Server.prototype.listen = function (port, ...args) {
        if (String(port) !== process.env.SYNGRISI_APP_PORT) return orig.call(this, port, ...args);
        this.once('listening', () => process.send && process.send(this.address().port));
        return orig.call(this, 0, '127.0.0.1', ...args);
    };
`);

const repl = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
const dbUri = repl.getUri('SyngrisiReplContention');
let child = null;

try {
    child = fork(entry, [], {
        cwd: tempRoot,
        silent: true,
        execArgv: ['--require', preloadPath],
        env: {
            ...process.env,
            NODE_ENV: 'production',
            SYNGRISI_APP_PORT: '3000',
            SYNGRISI_DB_URI: dbUri,
            SYNGRISI_IMAGES_PATH: imagesDir + path.sep,
            SYNGRISI_TMP_DIR: tmpDir,
            SYNGRISI_AUTH: 'false',
            SYNGRISI_TEST_MODE: 'true',
            SYNGRISI_DISABLE_FIRST_RUN: 'true',
            SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
            SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
            SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_DISABLE_LOGS: 'true',
            LOGLEVEL: 'error',
        },
    });
    const closed = once(child, 'close');
    const [port] = await Promise.race([
        once(child, 'message'),
        closed.then(([c]) => { throw new Error(`Server exited ${c}`); }),
        delay(30000).then(() => { throw new Error('Server start timeout'); }),
    ]);
    const origin = `http://127.0.0.1:${port}`;

    // Warm-up single worker
    await runScenario({ origin, concurrency: 1, sharedRun: true, tag: 'warmup' });

    const matrix = [];
    for (const concurrency of [1, 4, 8, 16]) {
        matrix.push(await runScenario({ origin, concurrency, sharedRun: false, tag: 'sep' }));
        matrix.push(await runScenario({ origin, concurrency, sharedRun: true, tag: 'shared' }));
    }

    // Also test same-session concurrent createCheck contention (4 parallel checks inside 1 shared Test!)
    const sRes = await fetch(`${origin}/v1/client/startSession`, {
        method: 'POST',
        body: form({
            app: 'SameTestApp',
            suite: 'SameTestSuite',
            run: 'SameTestRun',
            runident: 'same-test-run-1',
            name: 'SameTestParallelChecks',
            branch: 'main',
            viewport: '1280x800',
            browser: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'macOS',
        }),
    });
    const sameSession = await sRes.json();
    let sameTest500 = 0;
    let sameTestCompleted = 0;
    await Promise.all(Array.from({ length: 8 }, async (_, i) => {
        const png = makePng(90, i + 1);
        const cRes = await fetch(`${origin}/v1/client/createCheck`, {
            method: 'POST',
            body: form({
                testid: sameSession._id,
                name: `SameTestCheck-${i}`,
                appName: 'SameTestApp',
                suitename: 'SameTestSuite',
                branch: 'main',
                viewport: '1280x800',
                browserName: 'chrome',
                browserVersion: '125',
                browserFullVersion: '125.0.0.0',
                os: 'macOS',
                hashcode: sha512(png),
            }, png, `st-${i}.png`),
        });
        if (!cRes.ok) sameTest500 += 1;
        else sameTestCompleted += 1;
    }));
    const probeRes = await fetch(`${origin}/v1/client/createCheck`, {
        method: 'POST',
        body: form({
            testid: sameSession._id,
            name: 'NeedFilesProbeCheck',
            appName: 'SameTestApp',
            suitename: 'SameTestSuite',
            branch: 'main',
            viewport: '1280x800',
            browserName: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'macOS',
            hashcode: sha512(Buffer.from('unknown-needfiles-probe')),
        }),
    });
    assert.equal(probeRes.status, 206);
    const needFiles206ProbeStatus = probeRes.status;
    await fetch(`${origin}/v1/client/stopSession/${sameSession._id}`, { method: 'POST', body: form({}) });

    // Pre-create 16 sessions on one shared App, Suite, and Run, accept 1 shared baseline, then fire 16 parallel checks
    const preseededApp = 'PreseededSharedApp';
    const preseededSuite = 'PreseededSharedSuite';
    const preseededRun = 'PreseededSharedRun';
    const preseededRunIdent = 'preseeded-shared-run-1';
    const preseededSessions = [];
    for (let i = 0; i < 16; i += 1) {
        const psRes = await fetch(`${origin}/v1/client/startSession`, {
            method: 'POST',
            body: form({
                app: preseededApp,
                suite: preseededSuite,
                run: preseededRun,
                runident: preseededRunIdent,
                name: `PreseededWorker-${i}`,
                branch: 'main',
                viewport: '1280x800',
                browser: 'chrome',
                browserVersion: '125',
                browserFullVersion: '125.0.0.0',
                os: 'macOS',
            }),
        });
        assert.equal(psRes.ok, true, `preseeded startSession ${i} failed with ${psRes.status}`);
        preseededSessions.push(await psRes.json());
    }

    const sharedBaselinePng = makePng(200, 1);
    const sharedBaselineHash = sha512(sharedBaselinePng);
    const seedCheckRes = await fetch(`${origin}/v1/client/createCheck`, {
        method: 'POST',
        body: form({
            testid: preseededSessions[0]._id,
            name: 'PreseededSharedBaselineCheck',
            appName: preseededApp,
            suitename: preseededSuite,
            branch: 'main',
            viewport: '1280x800',
            browserName: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'macOS',
            hashcode: sharedBaselineHash,
        }, sharedBaselinePng, 'preseeded-baseline.png'),
    });
    assert.equal(seedCheckRes.ok, true, `seed baseline createCheck failed with ${seedCheckRes.status}`);
    const seedCheckBody = await seedCheckRes.json();
    const seedBaselineSnapId = String(
        seedCheckBody.actualSnapshotId || seedCheckBody.currentSnapshot?._id || seedCheckBody.baselineId,
    );
    const acceptRes = await fetch(`${origin}/v1/checks/${seedCheckBody._id}/accept`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baselineId: seedBaselineSnapId }),
    });
    assert.equal(acceptRes.ok, true, `accept baseline failed with ${acceptRes.status}`);

    let preseeded16Completed = 0;
    let preseeded16Http500 = 0;
    await Promise.all(preseededSessions.map(async (session, i) => {
        const isMatching = i < 8;
        const png = isMatching ? sharedBaselinePng : makePng(210, i + 1);
        const cRes = await fetch(`${origin}/v1/client/createCheck`, {
            method: 'POST',
            body: form({
                testid: session._id,
                name: 'PreseededSharedBaselineCheck',
                appName: preseededApp,
                suitename: preseededSuite,
                branch: 'main',
                viewport: '1280x800',
                browserName: 'chrome',
                browserVersion: '125',
                browserFullVersion: '125.0.0.0',
                os: 'macOS',
                hashcode: sha512(png),
            }, png, `preseeded-${i}.png`),
        });
        if (!cRes.ok) {
            preseeded16Http500 += 1;
        } else {
            const body = await cRes.json();
            assert.ok(['passed', 'failed', 'new'].includes(body.status));
            preseeded16Completed += 1;
        }
    }));
    await Promise.all(preseededSessions.map((session) =>
        fetch(`${origin}/v1/client/stopSession/${session._id}`, { method: 'POST', body: form({}) })));

    const mongoClient = new MongoClient(dbUri);
    let unreferencedImageFiles = [];
    try {
        await mongoClient.connect();
        const db = mongoClient.db('SyngrisiReplContention');
        const referencedFilenames = new Set(
            (await db.collection('vrssnapshots').distinct('filename')).map(String),
        );
        const diskPngFiles = fs.readdirSync(imagesDir).filter((file) => file.endsWith('.png'));
        unreferencedImageFiles = diskPngFiles.filter((file) => !referencedFilenames.has(file));
    } finally {
        await mongoClient.close().catch(() => {});
    }

    console.log(JSON.stringify({
        entry,
        checksPerWorker,
        matrix,
        sameSessionParallel8Checks: {
            expected: 8,
            completed: sameTestCompleted,
            http500: sameTest500,
        },
        needFiles206ProbeStatus,
        preseededSharedRunParallel16Checks: {
            expected: 16,
            completed: preseeded16Completed,
            http500: preseeded16Http500,
        },
        orphanImageFilesAfterContention: unreferencedImageFiles.length,
    }, null, 2));
} finally {
    if (child && child.exitCode === null) child.kill('SIGTERM');
    await delay(200);
    await repl.stop().catch(() => {});
    fs.rmSync(tempRoot, { recursive: true, force: true });
}
