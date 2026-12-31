import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { MongoClient, ObjectId } from 'mongodb';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const qsRequire = createRequire(path.resolve(repoRoot, 'quick-start/package.json'));
const { PNG } = qsRequire('pngjs');

const entry = path.resolve(process.argv[2] || path.resolve(repoRoot, 'packages/syngrisi/dist/server/server.js'));
const historyCount = Number(process.argv[3] || 10000);
const identHistoryCount = 500;
const testChecksCount = 50;
const timedCount = 20;

function sha512(buf) {
    return createHash('sha512').update(buf).digest('hex');
}

function makePng(seed) {
    const png = new PNG({ width: 24, height: 24 });
    for (let i = 0; i < png.data.length; i += 4) {
        png.data[i] = (seed * 31 + i) & 0xff;
        png.data[i + 1] = (seed * 71 + i * 3) & 0xff;
        png.data[i + 2] = (seed * 131 + i * 7) & 0xff;
        png.data[i + 3] = 255;
    }
    return PNG.sync.write(png);
}

function percentile(values, p) {
    const sorted = [...values].sort((a, b) => a - b);
    if (p === 50 && sorted.length % 2 === 0) {
        const mid = sorted.length / 2;
        return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
    }
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(2));
}

function writePreload(preloadPath) {
    fs.writeFileSync(preloadPath, `
        const { Server } = require('node:net');
        const orig = Server.prototype.listen;
        Server.prototype.listen = function (port, ...args) {
            if (String(port) !== process.env.SYNGRISI_APP_PORT) return orig.call(this, port, ...args);
            this.once('listening', () => process.send && process.send(this.address().port));
            return orig.call(this, 0, '127.0.0.1', ...args);
        };
    `);
}

async function bootServer({ preloadPath, workDir, env }) {
    const child = fork(entry, [], {
        cwd: workDir,
        silent: true,
        execArgv: ['--require', preloadPath],
        env: {
            ...process.env,
            NODE_ENV: 'production',
            SYNGRISI_APP_PORT: '3000',
            SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_DISABLE_LOGS: 'true',
            LOGLEVEL: 'error',
            ...env,
        },
    });
    let output = '';
    for (const s of [child.stdout, child.stderr]) {
        s.on('data', chunk => { output = (output + chunk.toString()).slice(-4000); });
    }
    const closed = once(child, 'close');
    const [port] = await Promise.race([
        once(child, 'message'),
        closed.then(([code]) => { throw new Error(`Server exited (${code}):\n${output}`); }),
        delay(30000).then(() => { throw new Error(`Server start timeout:\n${output}`); }),
    ]);
    return {
        origin: `http://127.0.0.1:${port}`,
        stop: async () => {
            if (child.exitCode === null) child.kill('SIGTERM');
            await closed.catch(() => {});
        },
    };
}

function form(fields, pngBuf, filename = 'shot.png') {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
    if (pngBuf) fd.append('file', new Blob([pngBuf], { type: 'image/png' }), filename);
    return fd;
}

async function apiJson(url, status, init = {}) {
    const res = await fetch(url, init);
    const txt = await res.text();
    assert.equal(res.status, status, `${url} expected ${status}, got ${res.status}: ${txt.slice(0, 300)}`);
    return txt ? JSON.parse(txt) : null;
}

async function benchmarkMongo(tempRoot, preloadPath) {
    const workDir = path.join(tempRoot, 'mongo');
    const imagesDir = path.join(workDir, 'images');
    const tmpDir = path.join(workDir, 'tmp');
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(tmpDir, { recursive: true });

    const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
    const dbUri = mongo.getUri('SyngrisiHotpathBench');
    let server = null;
    let client = null;

    try {
        // Boot once so server initializes collections and declared indexes.
        server = await bootServer({
            preloadPath,
            workDir,
            env: {
                SYNGRISI_DB_URI: dbUri,
                SYNGRISI_IMAGES_PATH: imagesDir + path.sep,
                SYNGRISI_TMP_DIR: tmpDir,
                SYNGRISI_AUTH: 'false',
                SYNGRISI_TEST_MODE: 'true',
                SYNGRISI_DISABLE_FIRST_RUN: 'true',
                SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
                SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
            },
        });

        const basePng = makePng(1);
        const baseHash = sha512(basePng);
        const identFields = {
            app: 'Hotpath Bench App',
            suite: 'Hotpath Suite',
            branch: 'main',
            viewport: '1280x800',
            browser: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'macOS',
        };

        // Create initial session + accepted baseline check via API so files & IDs exist cleanly.
        const seedSession = await apiJson(`${server.origin}/v1/client/startSession`, 200, {
            method: 'POST',
            body: form({ ...identFields, name: 'Hotpath Test', run: 'Seed Run', runident: 'seed-run-1' }),
        });
        const firstCheck = await apiJson(`${server.origin}/v1/client/createCheck`, 200, {
            method: 'POST',
            body: form({
                testid: seedSession._id,
                name: 'Hotpath Checkout',
                appName: identFields.app,
                suitename: identFields.suite,
                branch: identFields.branch,
                viewport: identFields.viewport,
                browserName: identFields.browser,
                browserVersion: identFields.browserVersion,
                browserFullVersion: identFields.browserFullVersion,
                os: identFields.os,
                hashcode: baseHash,
            }, basePng),
        });
        await apiJson(`${server.origin}/v1/checks/${firstCheck._id}/accept`, 200, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ baselineId: firstCheck.actualSnapshotId }),
        });

        client = new MongoClient(dbUri);
        await client.connect();
        const db = client.db('SyngrisiHotpathBench');
        const appDoc = await db.collection('vrsapps').findOne({ name: identFields.app });
        const suiteDoc = await db.collection('vrssuites').findOne({ name: identFields.suite });
        const runDoc = await db.collection('vrsruns').findOne({ ident: 'seed-run-1' });
        const snapDoc = await db.collection('vrssnapshots').findOne({ _id: new ObjectId(firstCheck.actualSnapshotId) });

        // Bulk-insert 10,000 snapshots and 10,000 checks (500 on target ident, 50 on target test).
        const bulkSnaps = [];
        const bulkChecks = [];
        const targetTestId = new ObjectId(seedSession._id);
        const otherTestId = new ObjectId();
        const baseTime = Date.now() - historyCount * 1000;

        for (let i = 0; i < historyCount; i++) {
            const snapId = new ObjectId();
            const isTargetIdent = i >= historyCount - identHistoryCount;
            const isTargetTest = i >= historyCount - testChecksCount;
            bulkSnaps.push({
                _id: snapId,
                name: isTargetIdent ? 'Hotpath Checkout' : `Other Check ${i % 80}`,
                filename: snapDoc.filename,
                imghash: i === historyCount - 1 ? baseHash : randomBytes(64).toString('hex'),
                createdDate: new Date(baseTime + i * 1000),
            });
            bulkChecks.push({
                _id: new ObjectId(),
                name: isTargetIdent ? 'Hotpath Checkout' : `Other Check ${i % 80}`,
                test: isTargetTest ? targetTestId : otherTestId,
                suite: suiteDoc._id,
                app: appDoc._id,
                run: runDoc._id,
                branch: identFields.branch,
                browserName: identFields.browser,
                browserVersion: '125',
                viewport: identFields.viewport,
                os: identFields.os,
                status: [i % 7 === 0 ? 'failed' : 'passed'],
                markedAs: 'accepted',
                baselineId: snapDoc._id,
                actualSnapshotId: snapDoc._id,
                failReasons: [],
                createdDate: new Date(baseTime + i * 1000),
                updatedDate: new Date(baseTime + i * 1000),
            });
        }
        await db.collection('vrssnapshots').insertMany(bulkSnaps, { ordered: false });
        await db.collection('vrschecks').insertMany(bulkChecks, { ordered: false });

        // Measure query plans via explain('executionStats').
        const snapExplain = await db.collection('vrssnapshots')
            .find({ imghash: baseHash })
            .limit(1)
            .explain('executionStats');
        const snapMissExplain = await db.collection('vrssnapshots')
            .find({ imghash: '0'.repeat(128) })
            .limit(1)
            .explain('executionStats');
        const checkByTestExplain = await db.collection('vrschecks')
            .find({ test: targetTestId })
            .explain('executionStats');
        const lastSuccessExplain = await db.collection('vrschecks')
            .find({
                name: 'Hotpath Checkout',
                app: appDoc._id,
                branch: identFields.branch,
                browserName: identFields.browser,
                viewport: identFields.viewport,
                os: identFields.os,
                status: { $in: ['new', 'passed'] },
            })
            .sort({ updatedDate: -1 })
            .limit(1)
            .explain('executionStats');

        // Active benchmark session.
        const benchSession = await apiJson(`${server.origin}/v1/client/startSession`, 200, {
            method: 'POST',
            body: form({ ...identFields, name: 'Hotpath Bench Session', run: 'Bench Run', runident: 'bench-run-1' }),
        });

        const baseCheckFields = {
            testid: benchSession._id,
            name: 'Hotpath Checkout',
            appName: identFields.app,
            suitename: identFields.suite,
            branch: identFields.branch,
            viewport: identFields.viewport,
            browserName: identFields.browser,
            browserVersion: identFields.browserVersion,
            browserFullVersion: identFields.browserFullVersion,
            os: identFields.os,
        };

        // Warm-up (3 hash-hit requests).
        for (let w = 0; w < 3; w++) {
            await apiJson(`${server.origin}/v1/client/createCheck`, 200, {
                method: 'POST',
                body: form({ ...baseCheckFields, hashcode: baseHash }),
            });
        }

        // Series A: 20 timed hash-hit createCheck requests on ident with 500 historical checks.
        const hashHitMs = [];
        for (let i = 0; i < timedCount; i++) {
            const t0 = performance.now();
            const res = await apiJson(`${server.origin}/v1/client/createCheck`, 200, {
                method: 'POST',
                body: form({ ...baseCheckFields, hashcode: baseHash }),
            });
            hashHitMs.push(performance.now() - t0);
            assert.equal(res.status, 'passed');
            assert.ok(res.lastSuccess, 'Expected non-null lastSuccess check id');
        }

        // Series B: 20 multipart upload createCheck requests (unique PNGs) to verify temp upload cleanup.
        const uploadsDir = path.join(tmpDir, 'uploads');
        const uploadMs = [];
        for (let i = 0; i < timedCount; i++) {
            const uniquePng = makePng(1000 + i);
            const t0 = performance.now();
            const res = await apiJson(`${server.origin}/v1/client/createCheck`, 200, {
                method: 'POST',
                body: form({
                    ...baseCheckFields,
                    name: `Hotpath Upload ${i}`,
                    hashcode: sha512(uniquePng),
                }, uniquePng, `upload-${i}.png`),
            });
            uploadMs.push(performance.now() - t0);
            assert.equal(res.status, 'new');
        }

        await apiJson(`${server.origin}/v1/client/stopSession/${benchSession._id}`, 200, {
            method: 'POST',
            body: form({}),
        });

        const leakedTempFiles = fs.existsSync(uploadsDir)
            ? fs.readdirSync(uploadsDir).filter(f => !f.startsWith('.')).length
            : 0;

        return {
            driver: 'mikro-mongo',
            historyCount,
            explainDocsExamined: {
                snapshotByImghash: snapExplain.executionStats.totalDocsExamined,
                snapshotMissByImghash: snapMissExplain.executionStats.totalDocsExamined,
                checksByTest: checkByTestExplain.executionStats.totalDocsExamined,
                lastSuccessByIdent: lastSuccessExplain.executionStats.totalDocsExamined,
            },
            hashHitCreateCheckMs: {
                p50: percentile(hashHitMs, 50),
                p95: percentile(hashHitMs, 95),
            },
            uploadCreateCheckMs: {
                p50: percentile(uploadMs, 50),
                p95: percentile(uploadMs, 95),
            },
            leakedTempFiles,
        };
    } finally {
        await client?.close().catch(() => {});
        await server?.stop().catch(() => {});
        await mongo.stop().catch(() => {});
    }
}

async function benchmarkSqlite(tempRoot, preloadPath) {
    const localDir = path.join(tempRoot, 'sqlite-local');
    fs.mkdirSync(localDir, { recursive: true });
    let server = null;

    try {
        server = await bootServer({
            preloadPath,
            workDir: localDir,
            env: {
                SYNGRISI_LOCAL_DIR: localDir,
            },
        });

        const basePng = makePng(2);
        const baseHash = sha512(basePng);
        const identFields = {
            app: 'Hotpath SQLite App',
            suite: 'Hotpath Suite',
            branch: 'main',
            viewport: '1280x800',
            browser: 'chrome',
            browserVersion: '125',
            browserFullVersion: '125.0.0.0',
            os: 'macOS',
        };

        const seedSession = await apiJson(`${server.origin}/v1/client/startSession`, 200, {
            method: 'POST',
            body: form({ ...identFields, name: 'Hotpath SQLite Test', run: 'Seed Run', runident: 'sqlite-seed-1' }),
        });
        const firstCheck = await apiJson(`${server.origin}/v1/client/createCheck`, 200, {
            method: 'POST',
            body: form({
                testid: seedSession._id,
                name: 'Hotpath Checkout',
                appName: identFields.app,
                suitename: identFields.suite,
                branch: identFields.branch,
                viewport: identFields.viewport,
                browserName: identFields.browser,
                browserVersion: identFields.browserVersion,
                browserFullVersion: identFields.browserFullVersion,
                os: identFields.os,
                hashcode: baseHash,
            }, basePng),
        });
        await apiJson(`${server.origin}/v1/checks/${firstCheck._id}/accept`, 200, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ baselineId: firstCheck.actualSnapshotId }),
        });

        await server.stop();
        server = null;

        // Inspect SQLite query plans on visual.sqlite.
        const sqlitePath = path.join(localDir, 'visual.sqlite');
        const db = new DatabaseSync(sqlitePath);
        let plans;
        try {
            const planFor = (sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(r => r.detail).join(' | ');
            plans = {
                snapshotByImghash: planFor('SELECT _id FROM vrssnapshots WHERE imghash = ? LIMIT 1'),
                checksByTest: planFor('SELECT _id FROM vrschecks WHERE test = ?'),
                lastSuccessByIdent: planFor('SELECT _id FROM vrschecks WHERE name = ? AND app = ? AND branch = ? AND browserName = ? AND viewport = ? AND os = ? ORDER BY updatedDate DESC LIMIT 1'),
            };
        } finally {
            db.close();
        }

        return {
            driver: 'mikro-sqlite',
            queryPlans: plans,
        };
    } finally {
        await server?.stop().catch(() => {});
    }
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-hotpath-bench-'));
const preloadPath = path.join(tempRoot, 'preload.cjs');
writePreload(preloadPath);

try {
    const mongoRes = await benchmarkMongo(tempRoot, preloadPath);
    const sqliteRes = await benchmarkSqlite(tempRoot, preloadPath);
    console.log(JSON.stringify({ entry, mongo: mongoRes, sqlite: sqliteRes }, null, 2));
} finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
}
