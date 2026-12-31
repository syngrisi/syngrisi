'use strict';

const assert = require('node:assert/strict');
const { execFileSync, fork } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const zlib = require('node:zlib');

const REPO_ROOT = path.resolve(__dirname, '..');
const ormRequire = createRequire(path.resolve(REPO_ROOT, 'orm-pilot/package.json'));
const quickStartRequire = createRequire(path.resolve(REPO_ROOT, 'quick-start/package.json'));

function resolveDependency(moduleName, preferredRequire) {
    try {
        return preferredRequire(moduleName);
    } catch {
        return require(moduleName);
    }
}

const { MongoMemoryServer } = resolveDependency('mongodb-memory-server-core', ormRequire);
const { MongoClient } = resolveDependency('mongodb', ormRequire);
const { EJSON } = resolveDependency('bson', ormRequire);
const { PNG } = resolveDependency('pngjs', quickStartRequire);

function sha256Hex(buf) {
    return createHash('sha256').update(buf).digest('hex');
}

function sha512Hex(buf) {
    return createHash('sha512').update(buf).digest('hex');
}

function extractTopLevelSection(yamlText, sectionName) {
    const lines = yamlText.split(/\r?\n/);
    const startIdx = lines.findIndex((line) => line.trimEnd() === `${sectionName}:`);
    assert.notEqual(startIdx, -1, `Missing top-level "${sectionName}:" section`);
    const collected = [];
    for (let i = startIdx + 1; i < lines.length; i += 1) {
        const line = lines[i];
        if (line.trim() === '' || line.trim().startsWith('#')) {
            collected.push(line);
            continue;
        }
        if (/^\S/.test(line)) break;
        collected.push(line);
    }
    return collected.join('\n');
}

function extractServiceBlock(servicesSection, serviceName) {
    const lines = servicesSection.split(/\r?\n/);
    const headerPattern = new RegExp(`^  ${serviceName}:\\s*(?:#.*)?$`);
    const startIdx = lines.findIndex((line) => headerPattern.test(line));
    assert.notEqual(startIdx, -1, `Missing service "${serviceName}"`);
    const collected = [];
    for (let i = startIdx + 1; i < lines.length; i += 1) {
        const line = lines[i];
        if (line.trim() === '' || line.trim().startsWith('#')) {
            collected.push(line);
            continue;
        }
        if (/^  [A-Za-z0-9_-]+:\s*(?:#.*)?$/.test(line)) break;
        collected.push(line);
    }
    return collected.join('\n');
}

function verifyStaticComposeIsolation() {
    const basePath = path.resolve(REPO_ROOT, 'packages/syngrisi/docker-compose.yml');
    const isolatedPath = path.resolve(REPO_ROOT, 'packages/syngrisi/docker-compose.isolated.yml');
    assert.ok(fs.existsSync(basePath), `Missing ${basePath}`);
    assert.ok(fs.existsSync(isolatedPath), `Missing ${isolatedPath}`);

    const baseServices = extractTopLevelSection(fs.readFileSync(basePath, 'utf8'), 'services');
    const baseDb = extractServiceBlock(baseServices, 'syngrisi-db');
    assert.equal(/^\s{4}ports:/m.test(baseDb), false, 'Base syngrisi-db must not publish host ports');

    const isolatedText = fs.readFileSync(isolatedPath, 'utf8');
    const isolatedServices = extractTopLevelSection(isolatedText, 'services');
    const isolatedNetworks = extractTopLevelSection(isolatedText, 'networks');

    for (const serviceName of ['syngrisi-app', 'syngrisi-db', 'ollama', 'ollama-pull']) {
        const block = extractServiceBlock(isolatedServices, serviceName);
        assert.match(
            block,
            /^\s{4}container_name:\s*!reset\s+(?:null|""|''|~)\s*(?:#.*)?$/m,
            `${serviceName} must reset container_name with !reset`,
        );
    }

    const isoApp = extractServiceBlock(isolatedServices, 'syngrisi-app');
    assert.match(isoApp, /^\s{4}ports:\s*!override\b/m, 'syngrisi-app must override ports with !override');
    assert.match(
        isoApp,
        /127\.0\.0\.1:\$\{SYNGRISI_DOCKER_PORT:-5000\}:3000/,
        'syngrisi-app must bind strictly to 127.0.0.1:${SYNGRISI_DOCKER_PORT:-5000}:3000',
    );
    assert.match(isoApp, /^\s{6}SYNGRISI_AUTH:\s*"?true"?\s*$/m, 'syngrisi-app must enforce SYNGRISI_AUTH="true"');
    assert.match(isoApp, /^\s{6}SYNGRISI_TEST_MODE:\s*"?false"?\s*$/m, 'syngrisi-app must enforce SYNGRISI_TEST_MODE="false"');
    assert.match(
        isoApp,
        /^\s{6}SYNGRISI_DOCKER_DB_AUTH_ARG:\s*"?--auth"?\s*$/m,
        'syngrisi-app must enforce SYNGRISI_DOCKER_DB_AUTH_ARG="--auth"',
    );
    assert.match(isoApp, /^\s{4}networks:\s*!override\b/m, 'syngrisi-app must declare networks override');
    assert.match(isoApp, /^\s{6}-\s*default\s*$/m, 'syngrisi-app must attach to default network');
    assert.match(isoApp, /^\s{6}-\s*db_internal\s*$/m, 'syngrisi-app must attach to db_internal network');

    const isoDb = extractServiceBlock(isolatedServices, 'syngrisi-db');
    assert.match(isoDb, /^\s{4}ports:\s*!reset\s*\[\]\s*(?:#.*)?$/m, 'syngrisi-db must reset ports to []');
    assert.match(isoDb, /^\s{4}command:\s*!override\s*\[[^\]]*--auth[^\]]*\]/m, 'syngrisi-db must enforce --auth');
    assert.match(isoDb, /^\s{4}networks:\s*!override\b/m, 'syngrisi-db must override networks');
    assert.match(isoDb, /^\s{6}-\s*db_internal\s*$/m, 'syngrisi-db must attach to db_internal');
    assert.equal(/^\s{6}-\s*default\s*$/m.test(isoDb), false, 'syngrisi-db must not attach to default network');

    assert.match(
        isolatedNetworks,
        /^\s{2}db_internal:\s*\n(?:\s{4}.*\n)*?\s{4}internal:\s*true\s*$/m,
        'db_internal network must set internal: true',
    );
}

function makeDeterministicPng(index) {
    const png = new PNG({ width: 16, height: 16 });
    for (let y = 0; y < 16; y += 1) {
        for (let x = 0; x < 16; x += 1) {
            const offset = (y * 16 + x) * 4;
            png.data[offset] = (index * 37 + x * 13 + y * 7) & 0xff;
            png.data[offset + 1] = (index * 73 + x * 5 + y * 19) & 0xff;
            png.data[offset + 2] = (index * 151 + x * 11 + y * 3) & 0xff;
            png.data[offset + 3] = 255;
        }
    }
    const buffer = PNG.sync.write(png);
    return {
        index,
        buffer,
        sha256: sha256Hex(buffer),
        imghash: sha512Hex(buffer),
    };
}

function writeLoopbackPreload(preloadPath) {
    fs.writeFileSync(
        preloadPath,
        [
            "'use strict';",
            "const { Server } = require('node:net');",
            'const origListen = Server.prototype.listen;',
            'Server.prototype.listen = function (port, ...args) {',
            '    if (String(port) !== process.env.SYNGRISI_APP_PORT) {',
            '        return origListen.call(this, port, ...args);',
            '    }',
            "    this.once('listening', () => {",
            '        const addr = this.address();',
            "        if (typeof process.send === 'function') {",
            '            process.send({ port: addr.port, address: addr.address });',
            '        }',
            '    });',
            "    return origListen.call(this, 0, '127.0.0.1', ...args);",
            '};',
            '',
        ].join('\n'),
    );
}

async function startSyngrisiServer({ entry, preloadPath, workDir, dbUri, imagesDir, sessionStoreKey }) {
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(imagesDir, { recursive: true });
    const normalizedImagesDir = imagesDir.endsWith(path.sep) ? imagesDir : `${imagesDir}${path.sep}`;
    const child = fork(entry, [], {
        cwd: workDir,
        silent: true,
        execArgv: ['--require', preloadPath],
        env: {
            PATH: process.env.PATH,
            NODE_ENV: 'production',
            SYNGRISI_APP_PORT: '3000',
            SYNGRISI_HOSTNAME: '127.0.0.1',
            SYNGRISI_DB_URI: dbUri,
            SYNGRISI_IMAGES_PATH: normalizedImagesDir,
            SYNGRISI_DOM_SNAPSHOTS_PATH: normalizedImagesDir,
            SYNGRISI_TMP_DIR: path.join(workDir, 'tmp'),
            SYNGRISI_ADMIN_DATA_JOBS_PATH: path.join(workDir, 'jobs'),
            SYNGRISI_AUTH: 'true',
            SYNGRISI_TEST_MODE: 'false',
            SYNGRISI_DISABLE_FIRST_RUN: 'true',
            SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
            SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
            SYNGRISI_AI_TRIAGE_ENABLED: 'false',
            SYNGRISI_SESSION_STORE_KEY: sessionStoreKey,
            LOGLEVEL: 'error',
        },
    });

    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', (chunk) => {
            output = (output + chunk.toString('utf8')).slice(-4000);
        });
    }

    const closed = once(child, 'close');
    try {
        const [info] = await Promise.race([
            once(child, 'message'),
            closed.then(([code, signal]) => {
                throw new Error(`Syngrisi server exited early (code=${code}, signal=${signal}):\n${output}`);
            }),
            delay(30000, null, { ref: false }).then(() => {
                throw new Error(`Syngrisi server startup timed out:\n${output}`);
            }),
        ]);
        assert.equal(info.address, '127.0.0.1', `Expected server to bind 127.0.0.1, got ${info.address}`);
        assert.ok(Number.isInteger(info.port) && info.port > 0, `Invalid server port: ${info.port}`);
        return {
            child,
            closed,
            port: info.port,
            origin: `http://127.0.0.1:${info.port}`,
            getOutput: () => output,
        };
    } catch (error) {
        await stopSyngrisiServer({ child, closed });
        throw error;
    }
}

async function stopSyngrisiServer(handle) {
    if (!handle || !handle.child) return;
    const { child, closed } = handle;
    if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
    }
    const killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
            child.kill('SIGKILL');
        }
    }, 12000);
    await closed.finally(() => clearTimeout(killTimer));
}

function buildForm(fields) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) {
        body.append(key, String(value));
    }
    return body;
}

async function apiRequest(origin, apiPath, expectedStatus, init = {}, rawApiKey = undefined) {
    const headers = { ...(init.headers || {}) };
    if (rawApiKey !== undefined) {
        headers.apikey = rawApiKey;
    }
    const response = await fetch(`${origin}${apiPath}`, {
        signal: AbortSignal.timeout(15000),
        ...init,
        headers,
    });
    const text = await response.text();
    assert.equal(
        response.status,
        expectedStatus,
        `${apiPath} expected HTTP ${expectedStatus}, got ${response.status}: ${text.slice(0, 500)}`,
    );
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

async function seedAdminUser(dbUri, rawApiKey) {
    const adminSeedPath = path.resolve(REPO_ROOT, 'packages/syngrisi/src/seeds/admin.json');
    const adminSeed = JSON.parse(fs.readFileSync(adminSeedPath, 'utf8'));
    const client = new MongoClient(dbUri);
    await client.connect();
    try {
        await client.db().collection('vrsusers').insertOne({
            username: adminSeed.username,
            role: adminSeed.role,
            firstName: adminSeed.firstName,
            lastName: adminSeed.lastName,
            provider: 'local',
            authSource: 'local',
            salt: adminSeed.salt,
            password: adminSeed.password,
            apiKey: sha512Hex(rawApiKey),
        });
    } finally {
        await client.close();
    }
}

async function assertMongoBoundToLoopback(dbUri) {
    const parsedUrl = new URL(dbUri.replace(/^mongodb:\/\//, 'http://'));
    assert.equal(parsedUrl.hostname, '127.0.0.1', `Expected loopback Mongo URI host, got ${parsedUrl.hostname}`);
    const client = new MongoClient(dbUri);
    await client.connect();
    try {
        const opts = await client.db('admin').command({ getCmdLineOpts: 1 });
        const bindIp = String(opts?.parsed?.net?.bindIp || '127.0.0.1');
        const hosts = bindIp.split(',').map((item) => item.trim()).filter(Boolean);
        assert.ok(hosts.length > 0, 'Expected MongoDB bindIp to be non-empty');
        for (const host of hosts) {
            assert.ok(
                host === '127.0.0.1' || host === 'localhost',
                `Expected MongoDB to bind loopback only, found bindIp="${bindIp}"`,
            );
        }
        return { port: Number(parsedUrl.port), bindIp };
    } finally {
        await client.close();
    }
}

async function seedSourceData(origin, rawApiKey, pngs) {
    const baseIdent = {
        app: 'Restore Verify App',
        suite: 'Restore Verify Suite',
        branch: 'main',
        viewport: '16x16',
        browser: 'chrome',
        browserVersion: '125',
        browserFullVersion: '125.0.6422.142',
        os: 'linux',
    };

    const submitCheck = async (testid, png, index) => {
        const checkName = `Restore Check ${String(index).padStart(3, '0')}`;
        const fields = {
            testid,
            name: checkName,
            appName: baseIdent.app,
            suitename: baseIdent.suite,
            branch: baseIdent.branch,
            viewport: baseIdent.viewport,
            browserName: baseIdent.browser,
            browserVersion: baseIdent.browserVersion,
            browserFullVersion: baseIdent.browserFullVersion,
            os: baseIdent.os,
            hashcode: png.imghash,
        };
        const initialRes = await fetch(`${origin}/v1/client/createCheck`, {
            method: 'POST',
            headers: { apikey: rawApiKey },
            body: buildForm(fields),
            signal: AbortSignal.timeout(15000),
        });
        const initialBody = await initialRes.text();
        if (initialRes.status === 200) {
            return JSON.parse(initialBody);
        }
        assert.equal(
            initialRes.status,
            206,
            `Unexpected createCheck status ${initialRes.status} for ${checkName}: ${initialBody}`,
        );
        const uploadBody = buildForm(fields);
        uploadBody.append('file', new Blob([png.buffer], { type: 'image/png' }), `${checkName}.png`);
        return apiRequest(
            origin,
            '/v1/client/createCheck',
            200,
            { method: 'POST', body: uploadBody },
            rawApiKey,
        );
    };

    for (let runNum = 1; runNum <= 7; runNum += 1) {
        const session = await apiRequest(
            origin,
            '/v1/client/startSession',
            200,
            {
                method: 'POST',
                body: buildForm({
                    ...baseIdent,
                    name: 'Restore Verify Test',
                    run: `Run ${runNum}`,
                    runident: `restore-verify-run-${runNum}`,
                }),
            },
            rawApiKey,
        );
        assert.match(session._id, /^[a-f0-9]{24}$/);

        for (let i = 0; i < pngs.length; i += 1) {
            const created = await submitCheck(session._id, pngs[i], i);
            if (runNum === 1) {
                assert.equal(created.status, 'new', `Run 1 check ${i} should be new`);
                const accepted = await apiRequest(
                    origin,
                    `/v1/checks/${created._id}/accept`,
                    200,
                    {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ baselineId: created.actualSnapshotId }),
                    },
                    rawApiKey,
                );
                assert.equal(accepted.markedAs, 'accepted');
                assert.equal(accepted.isCurrentlyAccepted, true);
            } else {
                assert.equal(created.status, 'passed', `Run ${runNum} check ${i} should pass against baseline`);
            }
        }

        await apiRequest(
            origin,
            `/v1/client/stopSession/${session._id}`,
            200,
            { method: 'POST', body: buildForm({}) },
            rawApiKey,
        );
    }

    const baselinesPage = await apiRequest(
        origin,
        '/v1/baselines?limit=0&populate=snapshootId',
        200,
        {},
        rawApiKey,
    );
    assert.equal(baselinesPage.totalResults, 100, 'Source must contain 100 baselines');
    assert.equal(baselinesPage.results.length, 100, 'Source baselines query must return all 100 baselines');

    const checksPage = await apiRequest(
        origin,
        '/v1/checks?limit=0&populate=actualSnapshotId',
        200,
        {},
        rawApiKey,
    );
    assert.equal(checksPage.totalResults, 700, 'Source must contain 700 checks');
    assert.equal(checksPage.results.length, 700, 'Source checks query must return all 700 checks');

    return {
        baselineIds: baselinesPage.results.map((row) => String(row._id)).sort(),
        checkIds: checksPage.results.map((row) => String(row._id)).sort(),
    };
}

async function dumpMongoToArchive(dbUri, dbArchivePath) {
    const client = new MongoClient(dbUri);
    await client.connect();
    try {
        const db = client.db();
        const infos = await db.listCollections({}, { nameOnly: true }).toArray();
        const collections = [];
        for (const info of infos) {
            if (!info.name || info.name.startsWith('system.')) continue;
            const collection = db.collection(info.name);
            const [documents, indexes] = await Promise.all([
                collection.find({}).toArray(),
                collection.indexes(),
            ]);
            collections.push({
                name: info.name,
                indexes,
                documents,
            });
        }
        const serialized = EJSON.stringify({ database: db.databaseName, collections }, { relaxed: false });
        fs.writeFileSync(dbArchivePath, zlib.gzipSync(Buffer.from(serialized, 'utf8')));
        return collections.map((col) => ({ name: col.name, count: col.documents.length }));
    } finally {
        await client.close();
    }
}

async function restoreMongoFromArchive(dbUri, dbArchivePath) {
    const raw = zlib.gunzipSync(fs.readFileSync(dbArchivePath)).toString('utf8');
    const parsed = EJSON.parse(raw);
    assert.ok(Array.isArray(parsed.collections), 'Backup archive missing collections array');

    const byName = new Map(parsed.collections.map((col) => [col.name, col]));
    assert.equal(byName.get('vrsbaselines')?.documents.length, 100, 'Backup archive must contain 100 baselines');
    assert.equal(byName.get('vrschecks')?.documents.length, 700, 'Backup archive must contain 700 checks');
    assert.equal(byName.get('vrssnapshots')?.documents.length, 700, 'Backup archive must contain 700 snapshot documents');

    const client = new MongoClient(dbUri);
    await client.connect();
    try {
        const db = client.db();
        for (const col of parsed.collections) {
            if (col.documents.length > 0) {
                await db.collection(col.name).insertMany(col.documents, { ordered: true });
            } else {
                await db.createCollection(col.name);
            }
            for (const indexSpec of col.indexes || []) {
                if (!indexSpec || indexSpec.name === '_id_') continue;
                const { key, v, ns, ...options } = indexSpec;
                await db.collection(col.name).createIndex(key, options);
            }
        }
    } finally {
        await client.close();
    }
}

async function main() {
    const serverEntry = path.resolve(
        process.argv[2]
        || process.env.SYNGRISI_SERVER_ENTRY
        || path.resolve(REPO_ROOT, 'packages/syngrisi/dist/server/server.js'),
    );
    assert.ok(fs.existsSync(serverEntry), `Compiled Syngrisi server entrypoint not found: ${serverEntry}`);

    // Step A: Static verification of isolated Compose configuration.
    verifyStaticComposeIsolation();

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-restore-verify-'));
    const preloadPath = path.join(tempRoot, 'loopback-preload.cjs');
    writeLoopbackPreload(preloadPath);

    const pngs = Array.from({ length: 100 }, (_, index) => makeDeterministicPng(index));
    assert.equal(new Set(pngs.map((item) => item.sha256)).size, 100, 'Expected 100 distinct PNG SHA-256 hashes');
    assert.equal(new Set(pngs.map((item) => item.imghash)).size, 100, 'Expected 100 distinct PNG SHA-512 hashes');
    const sha256ByImghash = new Map(pngs.map((item) => [item.imghash, item.sha256]));

    const rawApiKey = randomBytes(24).toString('hex');
    const sessionStoreKey = randomBytes(32).toString('hex');

    let sourceMongo = null;
    let targetMongo = null;
    let sourceServer = null;
    let targetServer = null;

    try {
        // Step B: Boot isolated Source MongoDB + Syngrisi server and seed 100 baselines + 700 checks.
        const sourceDir = path.join(tempRoot, 'source');
        const sourceImagesDir = path.join(sourceDir, 'images');
        fs.mkdirSync(sourceImagesDir, { recursive: true });

        sourceMongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
        const sourceDbUri = sourceMongo.getUri('SyngrisiRestoreSource');
        const sourceMongoInfo = await assertMongoBoundToLoopback(sourceDbUri);
        await seedAdminUser(sourceDbUri, rawApiKey);

        sourceServer = await startSyngrisiServer({
            entry: serverEntry,
            preloadPath,
            workDir: sourceDir,
            dbUri: sourceDbUri,
            imagesDir: sourceImagesDir,
            sessionStoreKey,
        });

        const sourceSnapshot = await seedSourceData(sourceServer.origin, rawApiKey, pngs);
        await stopSyngrisiServer(sourceServer);
        sourceServer = null;

        // Step C: Produce consistent DB + image archives, then destroy Source state.
        const backupDir = path.join(tempRoot, 'backup');
        fs.mkdirSync(backupDir, { recursive: true });
        const dbArchivePath = path.join(backupDir, 'database.ejson.gz');
        const imagesArchivePath = path.join(backupDir, 'images.tar.gz');

        await dumpMongoToArchive(sourceDbUri, dbArchivePath);
        execFileSync('tar', ['-C', sourceImagesDir, '-czf', imagesArchivePath, '.'], {
            env: { ...process.env, COPYFILE_DISABLE: '1' },
        });
        const tarEntries = execFileSync('tar', ['-tzf', imagesArchivePath], { encoding: 'utf8' })
            .split(/\r?\n/)
            .filter((entry) => entry.endsWith('.png'));
        assert.equal(tarEntries.length, 100, `Expected 100 PNGs in images.tar.gz, found ${tarEntries.length}`);

        await sourceMongo.stop();
        sourceMongo = null;
        fs.rmSync(sourceDir, { recursive: true, force: true });

        // Step D: Restore into isolated Target MongoDB + images dir and verify end-to-end.
        const targetDir = path.join(tempRoot, 'target');
        const targetImagesDir = path.join(targetDir, 'images');
        fs.mkdirSync(targetImagesDir, { recursive: true });

        targetMongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
        const targetDbUri = targetMongo.getUri('SyngrisiRestoreTarget');
        const targetMongoInfo = await assertMongoBoundToLoopback(targetDbUri);
        assert.notEqual(
            targetMongoInfo.port,
            sourceMongoInfo.port,
            'Target MongoDB must listen on a different port from Source MongoDB',
        );

        await restoreMongoFromArchive(targetDbUri, dbArchivePath);
        execFileSync('tar', ['-C', targetImagesDir, '-xzf', imagesArchivePath], {
            env: { ...process.env, COPYFILE_DISABLE: '1' },
        });

        targetServer = await startSyngrisiServer({
            entry: serverEntry,
            preloadPath,
            workDir: targetDir,
            dbUri: targetDbUri,
            imagesDir: targetImagesDir,
            sessionStoreKey,
        });

        // 1. Unauthenticated requests must be rejected with 401.
        await apiRequest(targetServer.origin, '/v1/baselines', 401);
        await apiRequest(targetServer.origin, '/v1/client/startSession', 401, {
            method: 'POST',
            body: buildForm({ name: 'UnauthCheck' }),
        });

        // 2. Authenticated baselines & checks readback must match Source IDs exactly.
        const targetBaselines = await apiRequest(
            targetServer.origin,
            '/v1/baselines?limit=0&populate=snapshootId',
            200,
            {},
            rawApiKey,
        );
        assert.equal(targetBaselines.totalResults, 100, 'Target baselines totalResults must be 100');
        assert.equal(targetBaselines.results.length, 100, 'Target baselines count must be 100');
        const targetBaselineIds = targetBaselines.results.map((row) => String(row._id)).sort();
        assert.deepEqual(targetBaselineIds, sourceSnapshot.baselineIds, 'Restored baseline IDs mismatch Source');

        const targetChecks = await apiRequest(
            targetServer.origin,
            '/v1/checks?limit=0&populate=actualSnapshotId',
            200,
            {},
            rawApiKey,
        );
        assert.equal(targetChecks.totalResults, 700, 'Target checks totalResults must be 700');
        assert.equal(targetChecks.results.length, 700, 'Target checks count must be 700');
        const targetCheckIds = targetChecks.results.map((row) => String(row._id)).sort();
        assert.deepEqual(targetCheckIds, sourceSnapshot.checkIds, 'Restored check IDs mismatch Source');

        // 3. Verify every referenced snapshot exists on disk and via HTTP /snapshoots/<filename> with exact SHA-256.
        const referencedSnapshots = new Map();
        for (const baseline of targetBaselines.results) {
            const snap = baseline.snapshootId;
            assert.ok(snap && snap.filename && snap.imghash, `Baseline ${baseline._id} missing populated snapshootId`);
            referencedSnapshots.set(snap.filename, snap.imghash);
        }
        for (const check of targetChecks.results) {
            const snap = check.actualSnapshotId;
            assert.ok(snap && snap.filename && snap.imghash, `Check ${check._id} missing populated actualSnapshotId`);
            referencedSnapshots.set(snap.filename, snap.imghash);
        }
        assert.equal(referencedSnapshots.size, 100, `Expected 100 unique referenced PNGs, got ${referencedSnapshots.size}`);

        let firstUnauthChecked = false;
        for (const [filename, imghash] of referencedSnapshots.entries()) {
            const expectedSha256 = sha256ByImghash.get(imghash);
            assert.ok(expectedSha256, `Snapshot ${filename} imghash not found in Source PNG manifest`);

            const diskPath = path.join(targetImagesDir, filename);
            assert.ok(fs.existsSync(diskPath), `Restored image missing on disk: ${diskPath}`);
            const diskSha256 = sha256Hex(fs.readFileSync(diskPath));
            assert.equal(diskSha256, expectedSha256, `Disk PNG SHA-256 mismatch for ${filename}`);

            if (!firstUnauthChecked) {
                const unauthImgRes = await fetch(`${targetServer.origin}/snapshoots/${encodeURIComponent(filename)}`, {
                    signal: AbortSignal.timeout(10000),
                });
                assert.equal(unauthImgRes.status, 401, 'Unauthenticated snapshot fetch must return 401');
                firstUnauthChecked = true;
            }

            const imgRes = await fetch(`${targetServer.origin}/snapshoots/${encodeURIComponent(filename)}`, {
                headers: { apikey: rawApiKey },
                signal: AbortSignal.timeout(10000),
            });
            assert.equal(imgRes.status, 200, `Authenticated fetch failed for /snapshoots/${filename}`);
            const httpBuffer = Buffer.from(await imgRes.arrayBuffer());
            assert.equal(sha256Hex(httpBuffer), expectedSha256, `HTTP PNG SHA-256 mismatch for ${filename}`);
        }

        console.log(JSON.stringify({
            ok: true,
            composeIsolatedVerified: true,
            baselinesVerified: targetBaselines.totalResults,
            checksVerified: targetChecks.totalResults,
            imagesVerified: referencedSnapshots.size,
            targetMongoPort: targetMongoInfo.port,
            targetMongoBindIp: targetMongoInfo.bindIp,
            targetServerPort: targetServer.port,
        }));
    } finally {
        await Promise.allSettled([
            stopSyngrisiServer(sourceServer),
            stopSyngrisiServer(targetServer),
        ]);
        await Promise.allSettled([
            sourceMongo ? sourceMongo.stop() : Promise.resolve(),
            targetMongo ? targetMongo.stop() : Promise.resolve(),
        ]);
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
