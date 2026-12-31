#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const zlib = require('node:zlib');

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

// Precompute CRC32 table for pure-Node PNG chunk encoding (zero external deps).
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function makeSolidPng(width, height, [r, g, b, a]) {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0; // compression
    ihdr[11] = 0; // filter
    ihdr[12] = 0; // interlace

    const stride = 1 + width * 4;
    const raw = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y += 1) {
        const rowOffset = y * stride;
        raw[rowOffset] = 0; // filter type None
        for (let x = 0; x < width; x += 1) {
            const px = rowOffset + 1 + x * 4;
            raw[px] = r;
            raw[px + 1] = g;
            raw[px + 2] = b;
            raw[px + 3] = a;
        }
    }

    const compressed = zlib.deflateSync(raw);
    return Buffer.concat([
        signature,
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', compressed),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

function sha512(buf) {
    return crypto.createHash('sha512').update(buf).digest('hex');
}

function normalizeStatus(status) {
    return [status].flat()[0];
}

function snapshotIdOf(field) {
    if (!field) return undefined;
    return typeof field === 'string' ? field : (field._id || field.id);
}

function createListenPreload(preloadPath) {
    // Force every server socket to bind on loopback 127.0.0.1 with an ephemeral port
    // and emit a marker line on stdout so the harness can discover the port cleanly.
    const source = `'use strict';
const net = require('net');
const origListen = net.Server.prototype.listen;
net.Server.prototype.listen = function(...args) {
    this.once('listening', () => {
        const addr = this.address();
        if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
            process.stdout.write('SYNGRISI_LISTEN_PORT:' + addr.port + '\\n');
        }
    });
    if (args.length > 0 && typeof args[0] === 'object' && args[0] !== null && !args[0].path) {
        args[0] = { ...args[0], port: 0, host: '127.0.0.1' };
    } else if (typeof args[0] === 'number' || (typeof args[0] === 'string' && /^\\d+$/.test(args[0]))) {
        const rest = args.slice(1);
        if (typeof rest[0] === 'string') {
            args = [0, '127.0.0.1', ...rest.slice(1)];
        } else {
            args = [0, '127.0.0.1', ...rest];
        }
    } else if (args.length === 0 || typeof args[0] === 'function') {
        args = [0, '127.0.0.1', ...args];
    }
    return origListen.apply(this, args);
};
`;
    fs.writeFileSync(preloadPath, source, 'utf8');
}

async function waitForHttpReady(origin, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let lastErr;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`${origin}/v1/runs?limit=1`);
            if (res.status < 500) {
                return;
            }
            lastErr = new Error(`HTTP ${res.status}`);
        } catch (err) {
            lastErr = err;
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Server at ${origin} did not become ready within ${timeoutMs}ms: ${lastErr ? lastErr.message : 'unknown'}`);
}

async function startServer({ serverEntry, preloadPath, envOverrides, label }) {
    const childEnv = { ...process.env };
    // Avoid failing envalid port validation when PORT=0 is inherited from parent environment.
    delete childEnv.PORT;
    delete childEnv.SYNGRISI_APP_PORT;
    for (const [key, val] of Object.entries(envOverrides)) {
        if (val === undefined) {
            delete childEnv[key];
        } else {
            childEnv[key] = val;
        }
    }

    const child = spawn(process.execPath, ['--require', preloadPath, serverEntry], {
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    let logs = '';
    const appendLog = (chunk) => {
        logs += chunk.toString();
        if (logs.length > 16000) {
            logs = logs.slice(-16000);
        }
    };

    const port = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`[${label}] Timed out waiting for server listen port.\nLogs:\n${logs}`));
        }, 20000);

        const onData = (chunk) => {
            appendLog(chunk);
            const match = logs.match(/SYNGRISI_LISTEN_PORT:(\d+)/);
            if (match) {
                clearTimeout(timer);
                resolve(Number(match[1]));
            }
        };

        child.stdout.on('data', onData);
        child.stderr.on('data', appendLog);
        child.once('exit', (code, signal) => {
            clearTimeout(timer);
            reject(new Error(`[${label}] Server exited before listening (code=${code}, signal=${signal}).\nLogs:\n${logs}`));
        });
    });

    child.stdout.on('data', appendLog);
    child.stderr.on('data', appendLog);

    const origin = `http://127.0.0.1:${port}`;
    try {
        await waitForHttpReady(origin, 15000);
    } catch (err) {
        await stopServer(child);
        throw new Error(`[${label}] ${err.message}\nLogs:\n${logs}`);
    }

    return { child, origin, getLogs: () => logs };
}

async function stopServer(child) {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
        return;
    }
    await new Promise((resolve) => {
        const timer = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) {
                child.kill('SIGKILL');
            }
        }, 4000);
        child.once('exit', () => {
            clearTimeout(timer);
            resolve();
        });
        child.kill('SIGTERM');
    });
}

async function postJsonForm(url, fields, fileBuffer) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) {
        if (v !== undefined && v !== null) {
            form.append(k, String(v));
        }
    }
    if (fileBuffer) {
        form.append('file', new Blob([new Uint8Array(fileBuffer)], { type: 'image/png' }), 'check.png');
    }
    const res = await fetch(url, { method: 'POST', body: form });
    const text = await res.text();
    let data;
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = text;
    }
    if (!res.ok) {
        throw new Error(`POST ${url} failed (${res.status}): ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    }
    return data;
}

async function startSession(origin, ident, runName) {
    const session = await postJsonForm(`${origin}/v1/client/startSession`, {
        run: runName,
        suite: ident.suite,
        runident: crypto.randomUUID(),
        name: ident.name,
        viewport: ident.viewport,
        browser: ident.browserName,
        browserVersion: ident.browserVersion,
        os: ident.os,
        app: ident.app,
        branch: ident.branch,
    });
    const testId = session.id || session._id;
    assert(typeof testId === 'string' && testId.length > 0, `startSession missing test id: ${JSON.stringify(session)}`);
    return testId;
}

async function createCheck(origin, ident, testId, pngBuffer) {
    return postJsonForm(`${origin}/v1/client/createCheck`, {
        branch: ident.branch,
        appName: ident.app,
        suitename: ident.suite,
        testid: testId,
        name: ident.name,
        viewport: ident.viewport,
        browserName: ident.browserName,
        browserVersion: ident.browserVersion,
        browserFullVersion: ident.browserFullVersion,
        os: ident.os,
        hashcode: sha512(pngBuffer),
    }, pngBuffer);
}

async function acceptCheck(origin, checkId, baselineId) {
    const res = await fetch(`${origin}/v1/checks/${checkId}/accept`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baselineId }),
    });
    const text = await res.text();
    let data;
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = text;
    }
    if (!res.ok) {
        throw new Error(`PUT /v1/checks/${checkId}/accept failed (${res.status}): ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    }
    return data;
}

async function stopSession(origin, testId) {
    await postJsonForm(`${origin}/v1/client/stopSession/${testId}`, {});
}

async function verifyVisualCycle(origin, ident, baselinePng, defectPng) {
    // 1. startSession
    const testId = await startSession(origin, ident, `${ident.app}-cycle-run`);

    // 2. createCheck with baselinePng -> status === 'new'
    const newCheck = await createCheck(origin, ident, testId, baselinePng);
    const newStatus = normalizeStatus(newCheck.status);
    assert(newStatus === 'new', `Expected initial check status 'new', got '${newStatus}' (${JSON.stringify(newCheck)})`);
    const checkId = newCheck._id || newCheck.id;
    const actualSnapshotId = snapshotIdOf(newCheck.actualSnapshotId) || snapshotIdOf(newCheck.baselineId);
    assert(checkId && actualSnapshotId, `Missing checkId or actualSnapshotId in new check response: ${JSON.stringify(newCheck)}`);

    // 3. accept -> markedAs === 'accepted'
    const accepted = await acceptCheck(origin, checkId, actualSnapshotId);
    assert(accepted.markedAs === 'accepted', `Expected markedAs === 'accepted', got '${accepted.markedAs}'`);

    // 4. createCheck with identical baselinePng -> status === 'passed'
    const passCheck1 = await createCheck(origin, ident, testId, baselinePng);
    assert(
        normalizeStatus(passCheck1.status) === 'passed',
        `Expected identical baseline check to pass, got '${normalizeStatus(passCheck1.status)}'`
    );

    // 5. createCheck with defectPng -> status === 'failed' & failReasons includes 'different_images'
    // Also verify the CI failure-detection contract: [result.status].flat()[0] !== 'passed'.
    const failCheck = await createCheck(origin, ident, testId, defectPng);
    const failStatus = normalizeStatus(failCheck.status);
    assert(failStatus !== 'passed', `Expected defect check status !== 'passed', got '${failStatus}'`);
    assert(failStatus === 'failed', `Expected defect check status === 'failed', got '${failStatus}'`);
    assert(
        Array.isArray(failCheck.failReasons) && failCheck.failReasons.includes('different_images'),
        `Expected failReasons to include 'different_images', got ${JSON.stringify(failCheck.failReasons)}`
    );

    // 6. createCheck with restored baselinePng -> status === 'passed'
    const passCheck2 = await createCheck(origin, ident, testId, baselinePng);
    assert(
        normalizeStatus(passCheck2.status) === 'passed',
        `Expected restored baseline check to pass, got '${normalizeStatus(passCheck2.status)}'`
    );

    // 7. stopSession
    await stopSession(origin, testId);
}

function loadMongoMemoryServer() {
    const ormPilotPkg = path.resolve(__dirname, '..', 'orm-pilot', 'package.json');
    const req = createRequire(fs.existsSync(ormPilotPkg) ? ormPilotPkg : __filename);
    for (const pkgName of ['mongodb-memory-server-core', 'mongodb-memory-server']) {
        try {
            const mod = req(pkgName);
            if (mod && mod.MongoMemoryServer) {
                return mod.MongoMemoryServer;
            }
        } catch {
            // Try next candidate
        }
    }
    throw new Error('Could not resolve mongodb-memory-server-core or mongodb-memory-server; set SYNGRISI_DB_URI to a running MongoDB instance.');
}

async function main() {
    const serverEntry = path.resolve(
        process.argv[2]
        || process.env.SYNGRISI_SERVER_ENTRY
        || path.join(__dirname, '..', 'packages', 'syngrisi', 'dist', 'server', 'server.js')
    );
    assert(fs.existsSync(serverEntry), `Compiled Syngrisi server entry not found: ${serverEntry}`);

    const baselinePng = makeSolidPng(16, 16, [24, 96, 200, 255]);
    const defectPng = makeSolidPng(16, 16, [220, 48, 48, 255]);

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-ci-visual-smoke-'));
    const preloadPath = path.join(tmpRoot, 'listen-preload.cjs');
    createListenPreload(preloadPath);

    let mongoMemoryServer;
    let activeServer;

    try {
        // --- Mode 1: local-sqlite + persistence across restart ---
        const localDir = path.join(tmpRoot, 'local-sqlite');
        const localTmp = path.join(tmpRoot, 'local-tmp');
        const localJobs = path.join(tmpRoot, 'local-jobs');
        fs.mkdirSync(localDir, { recursive: true });
        fs.mkdirSync(localTmp, { recursive: true });
        fs.mkdirSync(localJobs, { recursive: true });

        const localIdent = {
            app: 'ci-smoke-local-app',
            suite: 'ci-smoke-local-suite',
            name: 'ci-smoke-local-check',
            viewport: '16x16',
            browserName: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'linux',
            branch: 'main',
        };

        const localEnv = {
            SYNGRISI_LOCAL_DIR: localDir,
            SYNGRISI_VISUAL_DRIVER: undefined,
            SYNGRISI_SETTINGS_DRIVER: undefined,
            SYNGRISI_VISUAL_SQLITE_FILE: undefined,
            SYNGRISI_SETTINGS_SQLITE_FILE: undefined,
            SYNGRISI_IMAGES_PATH: undefined,
            SYNGRISI_DB_URI: undefined,
            SYNGRISI_AUTH_OVERRIDE: undefined,
            SYNGRISI_AUTH: 'false',
            SYNGRISI_TEST_MODE: 'true',
            SYNGRISI_DISABLE_FIRST_RUN: 'true',
            SYNGRISI_TMP_DIR: localTmp,
            SYNGRISI_ADMIN_DATA_JOBS_PATH: localJobs,
        };

        activeServer = await startServer({
            serverEntry,
            preloadPath,
            envOverrides: localEnv,
            label: 'local-sqlite-run1',
        });
        await verifyVisualCycle(activeServer.origin, localIdent, baselinePng, defectPng);
        await stopServer(activeServer.child);
        activeServer = null;

        // Restart on the SAME SYNGRISI_LOCAL_DIR and verify baseline persists as 'passed'
        activeServer = await startServer({
            serverEntry,
            preloadPath,
            envOverrides: localEnv,
            label: 'local-sqlite-restart',
        });
        const restartTestId = await startSession(activeServer.origin, localIdent, 'ci-smoke-local-restart-run');
        const restartCheck = await createCheck(activeServer.origin, localIdent, restartTestId, baselinePng);
        assert(
            normalizeStatus(restartCheck.status) === 'passed',
            `Expected follow-up check after local-sqlite restart to pass, got '${normalizeStatus(restartCheck.status)}'`
        );
        await stopSession(activeServer.origin, restartTestId);
        await stopServer(activeServer.child);
        activeServer = null;

        // --- Mode 2: mikro-mongo ---
        let dbUri = process.env.SYNGRISI_DB_URI;
        if (!dbUri) {
            const MongoMemoryServer = loadMongoMemoryServer();
            mongoMemoryServer = await MongoMemoryServer.create();
            dbUri = mongoMemoryServer.getUri('SyngrisiCiVisualSmoke');
        }

        const mongoImages = path.join(tmpRoot, 'mongo-images');
        const mongoTmp = path.join(tmpRoot, 'mongo-tmp');
        const mongoJobs = path.join(tmpRoot, 'mongo-jobs');
        fs.mkdirSync(mongoImages, { recursive: true });
        fs.mkdirSync(mongoTmp, { recursive: true });
        fs.mkdirSync(mongoJobs, { recursive: true });

        const uniqueSuffix = crypto.randomUUID().slice(0, 8);
        const mongoIdent = {
            app: `ci-smoke-mongo-app-${uniqueSuffix}`,
            suite: 'ci-smoke-mongo-suite',
            name: `ci-smoke-mongo-check-${uniqueSuffix}`,
            viewport: '16x16',
            browserName: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'linux',
            branch: 'main',
        };

        activeServer = await startServer({
            serverEntry,
            preloadPath,
            envOverrides: {
                SYNGRISI_LOCAL_DIR: undefined,
                SYNGRISI_DB_URI: dbUri,
                SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
                SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
                SYNGRISI_AUTH: 'false',
                SYNGRISI_TEST_MODE: 'true',
                SYNGRISI_DISABLE_FIRST_RUN: 'true',
                SYNGRISI_IMAGES_PATH: mongoImages,
                SYNGRISI_TMP_DIR: mongoTmp,
                SYNGRISI_ADMIN_DATA_JOBS_PATH: mongoJobs,
            },
            label: 'mikro-mongo',
        });
        await verifyVisualCycle(activeServer.origin, mongoIdent, baselinePng, defectPng);
        await stopServer(activeServer.child);
        activeServer = null;

        process.stdout.write(`${JSON.stringify({
            ok: true,
            modes: ['local-sqlite', 'mikro-mongo'],
        })}\n`);
    } finally {
        if (activeServer && activeServer.child) {
            await stopServer(activeServer.child);
        }
        if (mongoMemoryServer) {
            await mongoMemoryServer.stop();
        }
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
}

main().catch((err) => {
    process.stderr.write(`ci-visual-smoke failed: ${err instanceof Error ? err.stack || err.message : String(err)}\n`);
    process.exit(1);
});
