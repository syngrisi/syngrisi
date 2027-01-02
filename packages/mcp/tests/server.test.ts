/**
 * Integration test for the built @syngrisi/mcp CLI: spins up a stub HTTP server that
 * fakes the Syngrisi REST endpoints the tools rely on, spawns the compiled `dist/cli.js`
 * as a child process, and drives it via a real MCP client over stdio.
 *
 * Run with: tsx --test tests/server.test.ts (see package.json "test" script).
 * Requires `yarn build` to have produced dist/cli.js first.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http, { type Server } from 'node:http';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// A tiny (4x4 red) valid PNG, used as the stand-in for every snapshot image.
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==';
const TINY_PNG_BUFFER = Buffer.from(TINY_PNG_BASE64, 'base64');

const API_KEY = 'test-api-key';

interface Fixtures {
    run: { id: string; _id: string; name: string; app: string; ident: string; createdDate: string };
    test: { id: string; _id: string; name: string; status: string; run: string };
    check: Record<string, unknown>;
}

const fixtures: Fixtures & {
    baseline: Record<string, unknown>;
    nodomCheck: Record<string, unknown>;
    baselineDom: Record<string, unknown>;
    actualDom: Record<string, unknown>;
} = {
    run: { id: 'run1', _id: 'run1', name: 'nightly', app: 'app1', ident: 'ident-1', createdDate: '2026-01-01T00:00:00.000Z' },
    test: { id: 'test1', _id: 'test1', name: 'homepage test', status: 'Failed', run: 'run1' },
    check: {
        id: 'check1',
        _id: 'check1',
        name: 'homepage',
        test: 'test1',
        suite: 'suite1',
        app: 'app1',
        run: 'run1',
        branch: 'main',
        status: ['failed'],
        browserName: 'chrome',
        browserVersion: '125',
        viewport: '1024x768',
        os: 'macOS',
        failReasons: ['different_images'],
        result: JSON.stringify({ misMatchPercentage: '12.34', rawMisMatchPercentage: 12.34 }),
        baselineId: 'snap-baseline',
        actualSnapshotId: 'snap-actual',
        diffId: 'snap-diff',
    },
    nodomCheck: {
        id: 'nodom',
        _id: 'nodom',
        name: 'legacy-check',
        test: 'test1',
        suite: 'suite1',
        app: 'app1',
        run: 'run1',
        branch: 'main',
        status: ['failed'],
        browserName: 'chrome',
        browserVersion: '125',
        viewport: '1024x768',
        os: 'macOS',
        failReasons: ['different_images'],
        result: JSON.stringify({ misMatchPercentage: '1.00' }),
        baselineId: 'snap-nodom',
        actualSnapshotId: 'snap-actual',
        diffId: 'snap-diff',
    },
    baseline: {
        id: 'base1',
        _id: 'base1',
        snapshootId: 'snap-baseline',
        name: 'homepage',
        app: 'app1',
        branch: 'main',
        browserName: 'chrome',
        browserVersion: '125',
        viewport: '1024x768',
        os: 'macOS',
    },
    baselineDom: {
        tagName: 'body',
        rect: { x: 0, y: 0, width: 1024, height: 768 },
        children: [
            {
                tagName: 'header',
                attributes: { id: 'site-header' },
                rect: { x: 0, y: 0, width: 1024, height: 64 },
                text: 'Welcome',
            },
            {
                tagName: 'button',
                attributes: { id: 'pay-btn' },
                rect: { x: 40, y: 100, width: 120, height: 40 },
                computedStyles: { width: '120px', fontFamily: 'Inter', backgroundColor: 'rgb(0, 120, 255)' },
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
            {
                tagName: 'div',
                attributes: { class: 'card' },
                rect: { x: 40, y: 380, width: 300, height: 80 },
                text: 'Card 3',
            },
        ],
    },
    actualDom: {
        tagName: 'body',
        rect: { x: 0, y: 0, width: 1024, height: 768 },
        children: [
            {
                tagName: 'div',
                attributes: { id: 'promo-banner' },
                rect: { x: 0, y: 0, width: 1024, height: 48 },
                text: 'Spring sale!',
            },
            {
                tagName: 'header',
                attributes: { id: 'site-header' },
                rect: { x: 0, y: 0, width: 1024, height: 64 },
                text: 'Welcome',
            },
            {
                tagName: 'button',
                attributes: { id: 'pay-btn' },
                rect: { x: 40, y: 100, width: 160, height: 40 },
                computedStyles: { width: '160px', fontFamily: 'Roboto', backgroundColor: 'rgb(0, 120, 255)' },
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
            {
                tagName: 'div',
                attributes: { class: 'card' },
                rect: { x: 40, y: 428, width: 300, height: 80 },
                text: 'Card 3',
            },
        ],
    },
};

const snapshots: Record<string, { id: string; _id: string; name: string; filename: string }> = {
    'snap-baseline': { id: 'snap-baseline', _id: 'snap-baseline', name: 'baseline', filename: 'baseline.png' },
    'snap-actual': { id: 'snap-actual', _id: 'snap-actual', name: 'actual', filename: 'actual.png' },
    'snap-diff': { id: 'snap-diff', _id: 'snap-diff', name: 'diff', filename: 'diff.png' },
};

function populatedCheck(populate: string | null) {
    if (!populate) return fixtures.check;
    const fields = populate.split(',');
    const out: Record<string, unknown> = { ...fixtures.check };
    for (const field of fields) {
        const value = out[field];
        if (typeof value === 'string' && snapshots[value]) {
            out[field] = snapshots[value];
        }
    }
    return out;
}

function paginated<T>(results: T[]) {
    return {
        results,
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: results.length,
        timestamp: Date.now(),
    };
}

let receivedAcceptHeaders: http.IncomingHttpHeaders | undefined;
let receivedAcceptBody: unknown;

function startStubServer(): Promise<Server> {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            const url = new URL(req.url || '/', 'http://127.0.0.1');
            const filterRaw = url.searchParams.get('filter');
            const filter = filterRaw ? JSON.parse(filterRaw) : {};
            const populate = url.searchParams.get('populate');

            // Negative-path fixture: force a 500 for a magic run id.
            if (filter.run === 'boom-run' || filter._id === 'boom-run') {
                res.writeHead(500, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'stub induced failure' }));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/runs') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(paginated([fixtures.run])));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/tests') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(paginated([fixtures.test])));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/checks') {
                const checkRecord = filter._id === 'nodom'
                    ? fixtures.nodomCheck
                    : populatedCheck(populate);
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(paginated([checkRecord])));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/baselines') {
                const matching = filter.snapshootId === 'snap-baseline' ? [fixtures.baseline] : [];
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(paginated(matching)));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/checks/check1/dom') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(fixtures.actualDom));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/baselines/base1/dom') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(fixtures.baselineDom));
                return;
            }

            if (req.method === 'GET' && url.pathname === '/v1/checks/nodom/dom') {
                res.writeHead(404, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'DOM not found' }));
                return;
            }

            if (req.method === 'PUT' && url.pathname === '/v1/checks/check1/accept') {
                let body = '';
                req.on('data', (chunk) => { body += chunk; });
                req.on('end', () => {
                    receivedAcceptHeaders = req.headers;
                    receivedAcceptBody = JSON.parse(body);
                    res.writeHead(200, { 'content-type': 'application/json' });
                    res.end(JSON.stringify({ ...fixtures.check, status: ['passed'], markedAs: 'accepted' }));
                });
                return;
            }

            if (req.method === 'GET' && url.pathname.startsWith('/snapshoots/')) {
                res.writeHead(200, { 'content-type': 'image/png' });
                res.end(TINY_PNG_BUFFER);
                return;
            }

            res.writeHead(404, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: `not found: ${url.pathname}` }));
        });
        server.listen(0, '127.0.0.1', () => resolve(server));
    });
}

let stubServer: Server;
let stubUrl: string;
let client: Client;
let transport: StdioClientTransport;

before(async () => {
    stubServer = await startStubServer();
    const address = stubServer.address();
    if (!address || typeof address === 'string') throw new Error('failed to determine stub server address');
    stubUrl = `http://127.0.0.1:${address.port}`;

    const cliPath = path.join(__dirname, '..', 'dist', 'cli.js');
    transport = new StdioClientTransport({
        command: process.execPath,
        args: [cliPath],
        env: { SYNGRISI_URL: stubUrl, SYNGRISI_API_KEY: API_KEY },
    });
    client = new Client({ name: 'test-client', version: '0.0.1' });
    await client.connect(transport);
});

after(async () => {
    await client.close();
    await new Promise<void>((resolve) => stubServer.close(() => resolve()));
});

test('tools/list exposes exactly the seven documented tools', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
        'accept_check',
        'get_check',
        'get_check_images',
        'get_check_rca',
        'get_failed_checks',
        'get_run_status',
        'list_runs',
    ]);
});

test('get_run_status aggregates the latest run', async () => {
    const result = await client.callTool({ name: 'get_run_status', arguments: {} });
    assert.equal(result.isError, undefined);
    const content = result.content as Array<{ type: string; text?: string }>;
    const jsonBlock = content[content.length - 1];
    assert.equal(jsonBlock.type, 'text');
    const data = JSON.parse(jsonBlock.text as string);
    assert.equal(data.runId, 'run1');
    assert.equal(data.total, 1);
    assert.equal(data.failed, 1);
    assert.deepEqual(data.failedCheckNames, ['homepage']);
});

test('get_failed_checks returns the mismatch percentage parsed from result JSON', async () => {
    const result = await client.callTool({ name: 'get_failed_checks', arguments: { runId: 'run1' } });
    assert.equal(result.isError, undefined);
    const content = result.content as Array<{ type: string; text?: string }>;
    const jsonBlock = content[content.length - 1];
    const data = JSON.parse(jsonBlock.text as string);
    assert.equal(data.checks.length, 1);
    assert.equal(data.checks[0].id, 'check1');
    assert.equal(data.checks[0].misMatchPercentage, '12.34');
    assert.deepEqual(data.checks[0].failReasons, ['different_images']);
});

test('get_check_images returns an inline image content block', async () => {
    const result = await client.callTool({ name: 'get_check_images', arguments: { checkId: 'check1', which: 'diff' } });
    assert.equal(result.isError, undefined);
    const content = result.content as Array<{ type: string; data?: string; mimeType?: string }>;
    const imageBlock = content.find((c) => c.type === 'image');
    assert.ok(imageBlock, 'expected an image content block');
    assert.equal(imageBlock?.mimeType, 'image/png');
    assert.equal(imageBlock?.data, TINY_PNG_BASE64);
});

test('accept_check PUTs the accept request with the apikey header and a baselineId', async () => {
    const result = await client.callTool({ name: 'accept_check', arguments: { checkId: 'check1' } });
    assert.equal(result.isError, undefined);
    assert.ok(receivedAcceptHeaders, 'stub server should have received the accept request');
    assert.equal(receivedAcceptHeaders?.apikey, API_KEY);
    assert.equal((receivedAcceptBody as { baselineId?: string })?.baselineId, 'snap-actual');
});

test('a server error surfaces as isError: true, never a thrown exception', async () => {
    const result = await client.callTool({ name: 'get_run_status', arguments: { runId: 'boom-run' } });
    assert.equal(result.isError, true);
    const content = result.content as Array<{ type: string; text?: string }>;
    assert.ok(content[0]?.text?.startsWith('Error:'));
});

test('get_check_rca detects style/geometry mutations, collapses cascading shifts, and emits hints', async () => {
    const result = await client.callTool({ name: 'get_check_rca', arguments: { checkId: 'check1' } });
    assert.equal(result.isError, undefined);
    const content = result.content as Array<{ type: string; text?: string }>;
    const jsonBlock = content[content.length - 1];
    const data = JSON.parse(jsonBlock.text as string);

    assert.deepEqual(data.domAvailable, {
        actual: true,
        baseline: true,
        baselineRecordId: 'base1',
    });
    assert.ok(data.hints.includes('Font family changed in the DOM'));

    assert.ok(
        data.issues.some((i: { type: string; selector: string }) => i.type === 'added' && i.selector.includes('#promo-banner')),
        'expected added #promo-banner issue'
    );
    assert.ok(
        data.issues.some(
            (i: { type: string; selector: string; property?: string; before?: string; after?: string }) =>
                i.type === 'style_changed'
                && i.selector.includes('#pay-btn')
                && i.property === 'width'
                && i.before === '120px'
                && i.after === '160px'
        ),
        'expected #pay-btn width style_changed issue'
    );
    assert.ok(
        data.issues.some(
            (i: { type: string; selector: string; property?: string; before?: string; after?: string }) =>
                i.type === 'style_changed'
                && i.selector.includes('#pay-btn')
                && i.property === 'font-family'
                && i.before === 'Inter'
                && i.after === 'Roboto'
        ),
        'expected #pay-btn font-family style_changed issue'
    );

    const cascade = data.issues.find((i: { type: string }) => i.type === 'cascading_shift');
    assert.ok(cascade, 'expected cascading_shift issue');
    assert.equal(cascade.severity, 'low');
    assert.equal(cascade.count, 3);
    assert.equal(cascade.deltaY, 48);
    assert.equal(cascade.summary, 'Cascading vertical shift: 3 elements moved by +48px');

    const firstLowIdx = data.issues.findIndex((i: { severity: string }) => i.severity === 'low');
    const lastHighOrMediumIdx = data.issues.reduce(
        (acc: number, i: { severity: string }, idx: number) => (i.severity === 'high' || i.severity === 'medium' ? idx : acc),
        -1
    );
    assert.ok(firstLowIdx > lastHighOrMediumIdx, 'expected high/medium issues sorted above low-severity shifts');
});

test('get_check_rca handles missing DOM snapshots gracefully without isError', async () => {
    const result = await client.callTool({ name: 'get_check_rca', arguments: { checkId: 'nodom' } });
    assert.equal(result.isError, undefined);
    const content = result.content as Array<{ type: string; text?: string }>;
    const jsonBlock = content[content.length - 1];
    const data = JSON.parse(jsonBlock.text as string);

    assert.deepEqual(data.domAvailable, {
        actual: false,
        baseline: false,
        baselineRecordId: null,
    });
    assert.equal(data.stats.totalIssues, 0);
});

test('the API key never appears in any tool output', async () => {
    const calls = [
        { name: 'get_run_status', arguments: {} },
        { name: 'get_failed_checks', arguments: { runId: 'run1' } },
        { name: 'get_check', arguments: { checkId: 'check1' } },
        { name: 'get_check_images', arguments: { checkId: 'check1', which: 'diff' } },
        { name: 'get_check_rca', arguments: { checkId: 'check1' } },
    ];
    for (const call of calls) {
        const result = await client.callTool(call);
        const content = result.content as Array<{ type: string; text?: string }>;
        for (const block of content) {
            if (block.type === 'text' && block.text) {
                assert.equal(block.text.includes(API_KEY), false, `leaked API key in ${call.name} output`);
            }
        }
    }
});
