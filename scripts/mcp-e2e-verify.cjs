#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const zlib = require('node:zlib');

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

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
    ihdr[8] = 8;
    ihdr[9] = 6;
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const stride = 1 + width * 4;
    const raw = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y += 1) {
        const rowOffset = y * stride;
        raw[rowOffset] = 0;
        for (let x = 0; x < width; x += 1) {
            const px = rowOffset + 1 + x * 4;
            raw[px] = r;
            raw[px + 1] = g;
            raw[px + 2] = b;
            raw[px + 3] = a;
        }
    }

    return Buffer.concat([
        signature,
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(raw)),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

function sha512(bufOrStr) {
    return crypto.createHash('sha512').update(bufOrStr).digest('hex');
}

function normalizeStatus(status) {
    return [status].flat()[0];
}

function snapshotIdOf(field) {
    if (!field) return undefined;
    return typeof field === 'string' ? field : (field._id || field.id);
}

function buildRequireAnchors(extraDirs = []) {
    const candidates = [];
    if (process.env.NODE_PATH) {
        for (const p of process.env.NODE_PATH.split(path.delimiter).filter(Boolean)) {
            candidates.push(path.join(path.resolve(p), '_anchor.js'));
            candidates.push(path.join(path.dirname(path.resolve(p)), 'package.json'));
        }
    }
    for (const dir of extraDirs) {
        if (dir) {
            candidates.push(path.join(path.resolve(dir), '_anchor.js'));
            candidates.push(path.join(path.resolve(dir), 'package.json'));
        }
    }
    candidates.push(
        path.resolve(__dirname, '..', 'packages', 'mcp', 'package.json'),
        path.resolve(__dirname, '..', 'orm-pilot', 'package.json'),
        path.resolve(__dirname, '..', 'package.json'),
        path.resolve(process.cwd(), 'packages', 'mcp', 'package.json'),
        path.resolve(process.cwd(), 'orm-pilot', 'package.json'),
        path.resolve(process.cwd(), 'package.json'),
        __filename
    );

    const requires = [];
    const seen = new Set();
    for (const anchor of candidates) {
        if (seen.has(anchor)) continue;
        seen.add(anchor);
        try {
            requires.push(createRequire(anchor));
        } catch {
            // Skip invalid anchor
        }
    }
    return requires;
}

function resolvePackagePath(specifier, requires) {
    for (const req of requires) {
        try {
            return req.resolve(specifier);
        } catch {
            // Try next anchor
        }
    }
    throw new Error(`Unable to resolve module '${specifier}'. Ensure dependencies are installed or NODE_PATH is set.`);
}

async function importModule(specifier, requires) {
    const resolved = resolvePackagePath(specifier, requires);
    return import(pathToFileURL(resolved).href);
}

function requireFirst(specifiers, requires) {
    for (const specifier of specifiers) {
        for (const req of requires) {
            try {
                return req(specifier);
            } catch {
                // Try next
            }
        }
    }
    throw new Error(`Unable to require any of [${specifiers.join(', ')}]`);
}

function createListenPreload(preloadPath) {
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
            const res = await fetch(`${origin}/v1/auth/sso/status`);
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

    return { child, origin };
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

async function postForm(url, fields, fileBuffer, headers = {}) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) {
        if (v !== undefined && v !== null) {
            form.append(k, String(v));
        }
    }
    if (fileBuffer) {
        form.append('file', new Blob([new Uint8Array(fileBuffer)], { type: 'image/png' }), 'check.png');
    }
    const res = await fetch(url, { method: 'POST', body: form, headers });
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

async function seedPassAndFailRun({ origin, appName, apiKey, redPng, bluePng }) {
    const authHeaders = apiKey ? { apikey: apiKey } : {};
    const suite = 'mcp-e2e-suite';
    const baseFields = {
        viewport: '16x16',
        browserName: 'chrome',
        browserVersion: '125',
        browserFullVersion: '125.0.0.0',
        os: 'linux',
        app: appName,
        branch: 'main',
    };

    const baselineDomDump = JSON.stringify({
        tagName: 'body',
        rect: { x: 0, y: 0, width: 1280, height: 720 },
        children: [
            {
                tagName: 'button',
                attributes: { id: 'pay-btn' },
                rect: { x: 40, y: 100, width: 120, height: 40 },
                computedStyles: { width: '120px', fontFamily: 'Inter' },
                text: 'Pay now',
            },
            {
                tagName: 'div',
                attributes: { class: 'card' },
                rect: { x: 40, y: 180, width: 300, height: 80 },
                text: 'Card 1',
            },
            {
                tagName: 'div',
                attributes: { class: 'card' },
                rect: { x: 40, y: 280, width: 300, height: 80 },
                text: 'Card 2',
            },
        ],
    });

    const actualFailDomDump = JSON.stringify({
        tagName: 'body',
        rect: { x: 0, y: 0, width: 1280, height: 720 },
        children: [
            {
                tagName: 'div',
                attributes: { id: 'promo-banner' },
                rect: { x: 0, y: 0, width: 1280, height: 48 },
                text: 'Promo',
            },
            {
                tagName: 'button',
                attributes: { id: 'pay-btn' },
                rect: { x: 40, y: 100, width: 160, height: 40 },
                computedStyles: { width: '160px', fontFamily: 'Roboto' },
                text: 'Pay now',
            },
            {
                tagName: 'div',
                attributes: { class: 'card' },
                rect: { x: 40, y: 228, width: 300, height: 80 },
                text: 'Card 1',
            },
            {
                tagName: 'div',
                attributes: { class: 'card' },
                rect: { x: 40, y: 328, width: 300, height: 80 },
                text: 'Card 2',
            },
        ],
    });

    const acceptBaseline = async (checkName, runName, domdump) => {
        const session = await postForm(`${origin}/v1/client/startSession`, {
            run: runName,
            suite,
            runident: crypto.randomUUID(),
            name: checkName,
            viewport: baseFields.viewport,
            browser: baseFields.browserName,
            browserVersion: baseFields.browserVersion,
            os: baseFields.os,
            app: appName,
            branch: baseFields.branch,
        }, null, authHeaders);
        const testId = session.id || session._id;
        assert(testId, `startSession missing testId for ${checkName}`);

        const check = await postForm(`${origin}/v1/client/createCheck`, {
            branch: baseFields.branch,
            appName,
            suitename: suite,
            testid: testId,
            name: checkName,
            viewport: baseFields.viewport,
            browserName: baseFields.browserName,
            browserVersion: baseFields.browserVersion,
            browserFullVersion: baseFields.browserFullVersion,
            os: baseFields.os,
            hashcode: sha512(redPng),
            domdump,
        }, redPng, authHeaders);

        assert(normalizeStatus(check.status) === 'new', `Expected 'new' baseline check for ${checkName}`);
        const checkId = check._id || check.id;
        const baselineId = snapshotIdOf(check.actualSnapshotId) || snapshotIdOf(check.baselineId);

        const acceptRes = await fetch(`${origin}/v1/checks/${checkId}/accept`, {
            method: 'PUT',
            headers: { ...authHeaders, 'content-type': 'application/json' },
            body: JSON.stringify({ baselineId }),
        });
        assert(acceptRes.ok, `accept failed for baseline check ${checkId}: ${acceptRes.status}`);

        await postForm(`${origin}/v1/client/stopSession/${testId}`, {}, null, authHeaders);
    };

    await acceptBaseline('mcp-pass-check', `${appName}-baseline-pass`);
    await acceptBaseline('mcp-fail-check', `${appName}-baseline-fail`, baselineDomDump);

    // Target run with 1 passing test and 1 failing test sharing the same runident.
    const targetRunName = `${appName}-verify-run`;
    const targetRunIdent = crypto.randomUUID();

    const passSession = await postForm(`${origin}/v1/client/startSession`, {
        run: targetRunName,
        suite,
        runident: targetRunIdent,
        name: 'passing-test',
        viewport: baseFields.viewport,
        browser: baseFields.browserName,
        browserVersion: baseFields.browserVersion,
        os: baseFields.os,
        app: appName,
        branch: baseFields.branch,
    }, null, authHeaders);
    const passTestId = passSession.id || passSession._id;
    const runId = passSession.run;
    assert(passTestId && runId, `startSession missing passTestId/runId: ${JSON.stringify(passSession)}`);

    const passCheck = await postForm(`${origin}/v1/client/createCheck`, {
        branch: baseFields.branch,
        appName,
        suitename: suite,
        testid: passTestId,
        name: 'mcp-pass-check',
        viewport: baseFields.viewport,
        browserName: baseFields.browserName,
        browserVersion: baseFields.browserVersion,
        browserFullVersion: baseFields.browserFullVersion,
        os: baseFields.os,
        hashcode: sha512(redPng),
    }, redPng, authHeaders);
    assert(
        normalizeStatus(passCheck.status) === 'passed',
        `Expected passing check status 'passed', got '${normalizeStatus(passCheck.status)}'`
    );
    await postForm(`${origin}/v1/client/stopSession/${passTestId}`, {}, null, authHeaders);

    const failSession = await postForm(`${origin}/v1/client/startSession`, {
        run: targetRunName,
        suite,
        runident: targetRunIdent,
        name: 'failing-test',
        viewport: baseFields.viewport,
        browser: baseFields.browserName,
        browserVersion: baseFields.browserVersion,
        os: baseFields.os,
        app: appName,
        branch: baseFields.branch,
    }, null, authHeaders);
    const failTestId = failSession.id || failSession._id;
    assert(failTestId, `startSession missing failTestId: ${JSON.stringify(failSession)}`);

    const failCheck = await postForm(`${origin}/v1/client/createCheck`, {
        branch: baseFields.branch,
        appName,
        suitename: suite,
        testid: failTestId,
        name: 'mcp-fail-check',
        viewport: baseFields.viewport,
        browserName: baseFields.browserName,
        browserVersion: baseFields.browserVersion,
        browserFullVersion: baseFields.browserFullVersion,
        os: baseFields.os,
        hashcode: sha512(bluePng),
        domdump: actualFailDomDump,
    }, bluePng, authHeaders);
    assert(
        normalizeStatus(failCheck.status) === 'failed',
        `Expected failing check status 'failed', got '${normalizeStatus(failCheck.status)}'`
    );
    await postForm(`${origin}/v1/client/stopSession/${failTestId}`, {}, null, authHeaders);

    return {
        runId,
        targetRunName,
        failingCheckId: failCheck._id || failCheck.id,
    };
}

function assertNoSecretLeak(result, secrets, label) {
    const blocks = Array.isArray(result && result.content) ? result.content : [];
    for (const block of blocks) {
        if (block && block.type === 'text' && typeof block.text === 'string') {
            for (const secret of secrets) {
                if (secret) {
                    assert(!block.text.includes(secret), `[${label}] Secret leaked in MCP text response`);
                }
            }
        }
    }
}

function parseTrailingJson(result, label) {
    assert(result && Array.isArray(result.content) && result.content.length > 0, `[${label}] Empty MCP content`);
    const lastText = [...result.content].reverse().find((b) => b && b.type === 'text');
    assert(lastText && typeof lastText.text === 'string', `[${label}] Missing JSON text block in MCP result`);
    return JSON.parse(lastText.text);
}

async function verifyMcpAgainstInstance({
    modeName,
    origin,
    appName,
    apiKey,
    mcpCliEntry,
    Client,
    StdioClientTransport,
    redPng,
    bluePng,
}) {
    const { runId, targetRunName, failingCheckId } = await seedPassAndFailRun({
        origin,
        appName,
        apiKey,
        redPng,
        bluePng,
    });

    const secrets = apiKey ? [apiKey, sha512(apiKey)] : [];

    const transportEnv = { ...process.env, SYNGRISI_URL: `${origin}/` };
    if (apiKey) {
        transportEnv.SYNGRISI_API_KEY = apiKey;
    } else {
        delete transportEnv.SYNGRISI_API_KEY;
    }

    const transport = new StdioClientTransport({
        command: process.execPath,
        args: [mcpCliEntry],
        env: transportEnv,
    });
    const client = new Client({ name: `mcp-e2e-${modeName}`, version: '0.1.0' });
    await client.connect(transport);

    try {
        // 1. listTools() exposes all 7 exact tools
        const toolsRes = await client.listTools();
        const toolNames = new Set((toolsRes.tools || []).map((t) => t.name));
        const expectedTools = [
            'list_runs',
            'get_run_status',
            'get_failed_checks',
            'get_check',
            'get_check_images',
            'get_check_rca',
            'accept_check',
        ];
        for (const name of expectedTools) {
            assert(toolNames.has(name), `[${modeName}] Missing MCP tool '${name}' in listTools()`);
        }
        assert(toolNames.size === 7, `[${modeName}] Expected 7 tools, got ${toolNames.size}: ${[...toolNames].join(', ')}`);

        // 2. list_runs finds the seeded run by app name
        const runsRes = await client.callTool({ name: 'list_runs', arguments: { app: appName, limit: 10 } });
        assert(runsRes.isError !== true, `[${modeName}] list_runs returned error: ${JSON.stringify(runsRes)}`);
        assertNoSecretLeak(runsRes, secrets, `${modeName}:list_runs`);
        const runsData = parseTrailingJson(runsRes, `${modeName}:list_runs`);
        assert(
            Array.isArray(runsData.runs) && runsData.runs.some((r) => r.id === runId && r.name === targetRunName),
            `[${modeName}] list_runs(app='${appName}') did not include run ${runId} (${targetRunName})`
        );

        // 3. get_run_status reports failed: 1
        const statusRes = await client.callTool({ name: 'get_run_status', arguments: { runId } });
        assert(statusRes.isError !== true, `[${modeName}] get_run_status returned error`);
        assertNoSecretLeak(statusRes, secrets, `${modeName}:get_run_status`);
        const statusData = parseTrailingJson(statusRes, `${modeName}:get_run_status`);
        assert(statusData.failed === 1, `[${modeName}] Expected get_run_status.failed === 1, got ${statusData.failed}`);
        assert(statusData.passed === 1, `[${modeName}] Expected get_run_status.passed === 1, got ${statusData.passed}`);

        // 4. get_failed_checks lists failing check with misMatchPercentage > 0
        const failedRes = await client.callTool({ name: 'get_failed_checks', arguments: { runId, limit: 20 } });
        assert(failedRes.isError !== true, `[${modeName}] get_failed_checks returned error`);
        assertNoSecretLeak(failedRes, secrets, `${modeName}:get_failed_checks`);
        const failedData = parseTrailingJson(failedRes, `${modeName}:get_failed_checks`);
        assert(Array.isArray(failedData.checks) && failedData.checks.length === 1, `[${modeName}] Expected 1 failed check`);
        const failedSummary = failedData.checks[0];
        assert(failedSummary.id === failingCheckId, `[${modeName}] Failing check id mismatch`);
        assert(Number(failedSummary.misMatchPercentage) > 0, `[${modeName}] Expected misMatchPercentage > 0, got ${failedSummary.misMatchPercentage}`);

        // 5a. get_check returns full details for failingCheckId
        const checkRes = await client.callTool({ name: 'get_check', arguments: { checkId: failingCheckId } });
        assert(checkRes.isError !== true, `[${modeName}] get_check returned error`);
        assertNoSecretLeak(checkRes, secrets, `${modeName}:get_check`);
        const checkData = parseTrailingJson(checkRes, `${modeName}:get_check`);
        assert(checkData.id === failingCheckId, `[${modeName}] get_check id mismatch`);
        assert(checkData.images && checkData.images.baseline && checkData.images.actual && checkData.images.diff, `[${modeName}] get_check missing image filenames`);

        // 5b. get_check_images returns valid base64 PNG blocks for 'diff', 'actual', and 'baseline'
        for (const which of ['diff', 'actual', 'baseline']) {
            const imgRes = await client.callTool({ name: 'get_check_images', arguments: { checkId: failingCheckId, which } });
            assert(imgRes.isError !== true, `[${modeName}] get_check_images(which='${which}') returned error`);
            assertNoSecretLeak(imgRes, secrets, `${modeName}:get_check_images:${which}`);
            const imgBlocks = (imgRes.content || []).filter((b) => b && b.type === 'image');
            assert(imgBlocks.length === 1, `[${modeName}] Expected 1 image block for which='${which}', got ${imgBlocks.length}`);
            assert(imgBlocks[0].mimeType === 'image/png', `[${modeName}] Expected mimeType image/png, got ${imgBlocks[0].mimeType}`);
            const pngHeader = Buffer.from(imgBlocks[0].data, 'base64').subarray(0, 8);
            assert(
                pngHeader.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
                `[${modeName}] Image block for which='${which}' is not a valid PNG`
            );
        }

        // 5c. get_check_rca returns deterministic DOM diff & hints
        const rcaRes = await client.callTool({ name: 'get_check_rca', arguments: { checkId: failingCheckId } });
        assert(rcaRes.isError !== true, `[${modeName}] get_check_rca returned error: ${JSON.stringify(rcaRes)}`);
        assertNoSecretLeak(rcaRes, secrets, `${modeName}:get_check_rca`);
        const rcaData = parseTrailingJson(rcaRes, `${modeName}:get_check_rca`);
        assert(
            rcaData.domAvailable && rcaData.domAvailable.actual === true && rcaData.domAvailable.baseline === true,
            `[${modeName}] Expected both actual & baseline DOM snapshots available, got ${JSON.stringify(rcaData.domAvailable)}`
        );
        assert(
            Array.isArray(rcaData.hints) && rcaData.hints.includes('Font family changed in the DOM'),
            `[${modeName}] Expected font-family hint in get_check_rca, got ${JSON.stringify(rcaData.hints)}`
        );
        assert(
            Array.isArray(rcaData.issues)
            && rcaData.issues.some((i) => i.type === 'added' && i.selector && i.selector.includes('#promo-banner'))
            && rcaData.issues.some((i) => i.type === 'style_changed' && i.selector && i.selector.includes('#pay-btn') && i.property === 'font-family')
            && rcaData.issues.some((i) => i.type === 'style_changed' && i.selector && i.selector.includes('#pay-btn') && i.property === 'width')
            && rcaData.issues.some((i) => i.type === 'cascading_shift' && i.count === 2 && i.deltaY === 48),
            `[${modeName}] Unexpected get_check_rca issues: ${JSON.stringify(rcaData.issues)}`
        );

        // 6. Bogus check ID returns isError: true gracefully without crashing stdio server
        const bogusRes = await client.callTool({ name: 'get_check', arguments: { checkId: '000000000000000000000000' } });
        assert(bogusRes.isError === true, `[${modeName}] Expected isError: true for bogus checkId`);
        assertNoSecretLeak(bogusRes, secrets, `${modeName}:bogus`);

        // 7. accept_check accepts the failing check and updates state
        const acceptRes = await client.callTool({ name: 'accept_check', arguments: { checkId: failingCheckId } });
        assert(acceptRes.isError !== true, `[${modeName}] accept_check returned error: ${JSON.stringify(acceptRes)}`);
        assertNoSecretLeak(acceptRes, secrets, `${modeName}:accept_check`);
        const acceptData = parseTrailingJson(acceptRes, `${modeName}:accept_check`);
        assert(acceptData.markedAs === 'accepted', `[${modeName}] Expected accept_check.markedAs === 'accepted', got ${acceptData.markedAs}`);

        // Confirm via MCP get_check + get_failed_checks and HTTP GET
        const postAcceptCheckRes = await client.callTool({ name: 'get_check', arguments: { checkId: failingCheckId } });
        assert(postAcceptCheckRes.isError !== true, `[${modeName}] get_check after accept failed`);
        const postAcceptCheckData = parseTrailingJson(postAcceptCheckRes, `${modeName}:post_accept_get_check`);
        assert(postAcceptCheckData.markedAs === 'accepted', `[${modeName}] Expected get_check.markedAs === 'accepted'`);

        const postFailedRes = await client.callTool({ name: 'get_failed_checks', arguments: { runId, limit: 20 } });
        assert(postFailedRes.isError !== true, `[${modeName}] get_failed_checks after accept failed`);
        const postFailedData = parseTrailingJson(postFailedRes, `${modeName}:post_accept_get_failed_checks`);
        const remainingUnaccepted = (postFailedData.checks || []).filter((c) => c.id === failingCheckId);
        // Check HTTP state directly as well
        const httpAuth = apiKey ? { apikey: apiKey } : {};
        const verifyRes = await fetch(
            `${origin}/v1/checks?filter=${encodeURIComponent(JSON.stringify({ _id: failingCheckId }))}&limit=1`,
            { headers: httpAuth }
        );
        assert(verifyRes.ok, `[${modeName}] HTTP verify check failed (${verifyRes.status})`);
        const verifyJson = await verifyRes.json();
        assert(
            verifyJson.results && verifyJson.results[0] && verifyJson.results[0].markedAs === 'accepted',
            `[${modeName}] HTTP check markedAs is not 'accepted'`
        );

        return { remainingFailedChecksCount: remainingUnaccepted.length };
    } finally {
        await client.close();
    }
}

async function main() {
    const serverEntry = path.resolve(
        process.argv[2]
        || process.env.SYNGRISI_SERVER_ENTRY
        || path.join(__dirname, '..', 'packages', 'syngrisi', 'dist', 'server', 'server.js')
    );
    const mcpCliEntry = path.resolve(
        process.argv[3]
        || process.env.SYNGRISI_MCP_CLI_ENTRY
        || path.join(__dirname, '..', 'packages', 'mcp', 'dist', 'cli.js')
    );

    assert(fs.existsSync(serverEntry), `Compiled Syngrisi server entry not found: ${serverEntry}`);
    assert(fs.existsSync(mcpCliEntry), `Compiled @syngrisi/mcp CLI entry not found: ${mcpCliEntry}`);

    const requires = buildRequireAnchors([
        path.dirname(mcpCliEntry),
        path.resolve(path.dirname(mcpCliEntry), '..'),
        path.resolve(path.dirname(mcpCliEntry), '..', '..', '..'),
        path.dirname(serverEntry),
        path.resolve(path.dirname(serverEntry), '..', '..', '..'),
    ]);

    const { Client } = await importModule('@modelcontextprotocol/sdk/client/index.js', requires);
    const { StdioClientTransport } = await importModule('@modelcontextprotocol/sdk/client/stdio.js', requires);
    const { MongoClient } = requireFirst(['mongodb'], requires);

    const redPng = makeSolidPng(16, 16, [220, 32, 32, 255]);
    const bluePng = makeSolidPng(16, 16, [32, 64, 220, 255]);

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-mcp-e2e-'));
    const preloadPath = path.join(tmpRoot, 'listen-preload.cjs');
    createListenPreload(preloadPath);

    let mongoMemoryServer;
    let activeServer;

    try {
        // --- Mode 1: mikro-mongo with SYNGRISI_AUTH=true ---
        let dbUri = process.env.SYNGRISI_DB_URI;
        if (!dbUri) {
            const { MongoMemoryServer } = requireFirst(['mongodb-memory-server-core', 'mongodb-memory-server'], requires);
            mongoMemoryServer = await MongoMemoryServer.create();
            dbUri = mongoMemoryServer.getUri('SyngrisiMcpE2E');
        }

        const mongoImages = path.join(tmpRoot, 'mongo-images');
        const mongoTmp = path.join(tmpRoot, 'mongo-tmp');
        const mongoJobs = path.join(tmpRoot, 'mongo-jobs');
        fs.mkdirSync(mongoImages, { recursive: true });
        fs.mkdirSync(mongoTmp, { recursive: true });
        fs.mkdirSync(mongoJobs, { recursive: true });

        activeServer = await startServer({
            serverEntry,
            preloadPath,
            envOverrides: {
                SYNGRISI_LOCAL_DIR: undefined,
                SYNGRISI_DB_URI: dbUri,
                SYNGRISI_VISUAL_DRIVER: 'mikro-mongo',
                SYNGRISI_SETTINGS_DRIVER: 'mikro-mongo',
                SYNGRISI_AUTH: 'true',
                SYNGRISI_TEST_MODE: 'true',
                SYNGRISI_DISABLE_FIRST_RUN: 'true',
                SYNGRISI_IMAGES_PATH: mongoImages,
                SYNGRISI_TMP_DIR: mongoTmp,
                SYNGRISI_ADMIN_DATA_JOBS_PATH: mongoJobs,
            },
            label: 'mcp-mikro-mongo-auth',
        });

        // Seed Administrator API key directly in MongoDB (server normalizes raw key via sha512)
        const rawApiKey = `mcp-e2e-api-key-${crypto.randomUUID()}`;
        const mongoClient = new MongoClient(dbUri);
        await mongoClient.connect();
        try {
            const db = mongoClient.db();
            await db.collection('vrsusers').updateOne(
                { username: 'Administrator' },
                {
                    $set: {
                        username: 'Administrator',
                        firstName: 'Admin',
                        lastName: 'User',
                        role: 'admin',
                        provider: 'local',
                        authSource: 'local',
                        apiKey: sha512(rawApiKey),
                        updatedDate: new Date(),
                    },
                    $setOnInsert: {
                        createdDate: new Date(),
                    },
                },
                { upsert: true }
            );
        } finally {
            await mongoClient.close();
        }

        // Verify unauthenticated request is rejected/redirected when SYNGRISI_AUTH=true
        const unauthRes = await fetch(`${activeServer.origin}/v1/runs?limit=1`, { redirect: 'manual' });
        assert(
            [302, 401, 403].includes(unauthRes.status),
            `Expected unauthenticated /v1/runs to be rejected/redirected under SYNGRISI_AUTH=true, got ${unauthRes.status}`
        );

        await verifyMcpAgainstInstance({
            modeName: 'mikro-mongo-auth',
            origin: activeServer.origin,
            appName: `mcp-mongo-app-${crypto.randomUUID().slice(0, 8)}`,
            apiKey: rawApiKey,
            mcpCliEntry,
            Client,
            StdioClientTransport,
            redPng,
            bluePng,
        });

        await stopServer(activeServer.child);
        activeServer = null;

        // --- Mode 2: SYNGRISI_LOCAL_DIR SQLite local mode (SYNGRISI_AUTH=false, zero MongoDB) ---
        const localDir = path.join(tmpRoot, 'local-sqlite');
        const localTmp = path.join(tmpRoot, 'local-tmp');
        const localJobs = path.join(tmpRoot, 'local-jobs');
        fs.mkdirSync(localDir, { recursive: true });
        fs.mkdirSync(localTmp, { recursive: true });
        fs.mkdirSync(localJobs, { recursive: true });

        activeServer = await startServer({
            serverEntry,
            preloadPath,
            envOverrides: {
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
            },
            label: 'mcp-local-sqlite',
        });

        await verifyMcpAgainstInstance({
            modeName: 'local-sqlite',
            origin: activeServer.origin,
            appName: 'mcp-local-app',
            apiKey: undefined,
            mcpCliEntry,
            Client,
            StdioClientTransport,
            redPng,
            bluePng,
        });

        await stopServer(activeServer.child);
        activeServer = null;

        process.stdout.write(`${JSON.stringify({
            ok: true,
            modes: ['mikro-mongo-auth', 'local-sqlite'],
            toolsVerified: 7,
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
    process.stderr.write(`mcp-e2e-verify failed: ${err instanceof Error ? err.stack || err.message : String(err)}\n`);
    process.exit(1);
});
