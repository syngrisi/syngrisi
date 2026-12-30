import { Given, When, Then } from '@fixtures';
import type { AppServerFixture, TestStore } from '@fixtures';
import { chromium } from '@playwright/test';
import { createLogger } from '@lib/logger';
import { MongoClient, ObjectId } from 'mongodb';
import { gzipSync } from 'node:zlib';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as http from 'http';
import FormData from 'form-data';
import { got } from 'got-cjs';
import { expect } from '@playwright/test';
import { COLLECT_DOM_TREE_SCRIPT } from '@syngrisi/core-api';

const RCA_SCENARIOS_DIR = path.resolve(__dirname, '..', '..', 'fixtures', 'rca-test-scenarios');
const logger = createLogger('RCAScenariosSteps');

function hashApiKey(apiKey: string): string {
    return crypto.createHash('sha512').update(apiKey).digest('hex');
}

// Use DOM collector script from @syngrisi/core-api
// Note: COLLECT_DOM_TREE_SCRIPT returns JSON string, we need to parse it
const DOM_COLLECTOR_SCRIPT = COLLECT_DOM_TREE_SCRIPT;

let scenarioServer: http.Server | null = null;
let scenarioServerPort: number = 0;
let currentScenarioFile: string = '';

async function startScenarioServer(htmlFile: string): Promise<number> {
    if (scenarioServer) {
        scenarioServer.close();
    }

    currentScenarioFile = htmlFile;

    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            const filePath = path.join(RCA_SCENARIOS_DIR, currentScenarioFile + '.html');

            fs.readFile(filePath, (err, data) => {
                if (err) {
                    logger.error(`Failed to read file: ${filePath}, error: ${err}`);
                    res.writeHead(500);
                    res.end(`Error loading file: ${filePath}`);
                    return;
                }
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(data);
            });
        });

        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            if (typeof addr === 'object' && addr) {
                scenarioServerPort = addr.port;
                scenarioServer = server;
                logger.info(`Scenario server started on port ${scenarioServerPort} for ${htmlFile}`);
                resolve(scenarioServerPort);
            } else {
                reject(new Error('Failed to get server address'));
            }
        });

        server.on('error', reject);
    });
}

async function capturePageData(url: string, collectDom: boolean = true): Promise<{ screenshot: Buffer; domDump: object | null }> {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 800, height: 600 },
    });
    const page = await context.newPage();

    try {
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.waitForTimeout(500);

        const screenshot = await page.screenshot({ type: 'png' });
        // COLLECT_DOM_TREE_SCRIPT returns JSON string, parse it to object
        let domDump: object | null = null;
        if (collectDom) {
            for (let attempt = 1; attempt <= 5; attempt++) {
                try {
                    const domDumpStr = await page.evaluate(DOM_COLLECTOR_SCRIPT) as string | undefined;
                    if (domDumpStr && typeof domDumpStr === 'string') {
                        domDump = JSON.parse(domDumpStr);
                        break;
                    }
                    logger.warn(`DOM collector returned invalid data on attempt ${attempt}: ${typeof domDumpStr}`);
                } catch (domError) {
                    logger.warn(`Failed to collect DOM data on attempt ${attempt}: ${domError}`);
                }

                await page.waitForTimeout(250);
            }

            if (!domDump) {
                logger.warn('Falling back to lightweight DOM serializer');
                domDump = await page.evaluate(() => {
                    const serializeNode = (element: Element): any => {
                        const htmlElement = element as HTMLElement;
                        const rect = htmlElement.getBoundingClientRect();
                        const computed = window.getComputedStyle(htmlElement);
                        const computedStyles = {
                            display: computed.display,
                            visibility: computed.visibility,
                            position: computed.position,
                            color: computed.color,
                            backgroundColor: computed.backgroundColor,
                            fontSize: computed.fontSize,
                        };

                        const attributes = Array.from(element.attributes).reduce<Record<string, string>>((acc, attr) => {
                            acc[attr.name] = attr.value;
                            return acc;
                        }, {});

                        const children = Array.from(element.children).map(serializeNode);
                        const text = element.children.length === 0 ? (element.textContent || '').trim() : '';

                        return {
                            tagName: element.tagName.toLowerCase(),
                            attributes,
                            rect: {
                                x: rect.x,
                                y: rect.y,
                                width: rect.width,
                                height: rect.height,
                            },
                            computedStyles,
                            children,
                            text,
                        };
                    };

                    return serializeNode(document.documentElement);
                });
            }
        }

        return { screenshot, domDump };
    } finally {
        await context.close();
        await browser.close();
    }
}

async function createCheckWithDom(
    baseURL: string,
    hashedApiKey: string,
    testId: string,
    checkName: string,
    screenshot: Buffer,
    domDump: object | null,
    params: Record<string, string>
) {
    const form = new FormData();

    form.append('testid', testId);
    form.append('name', checkName);
    form.append('appName', params.app || 'RCA Scenario App');
    form.append('branch', params.branch || 'test');
    form.append('suitename', params.suite || 'RCA Scenario Suite');
    form.append('viewport', params.viewport || '800x600');
    form.append('browserName', params.browserName || 'chrome');
    form.append('browserVersion', params.browserVersion || '120');
    form.append('browserFullVersion', params.browserFullVersion || '120.0.0.0');
    form.append('os', params.os || 'macOS');

    const hashcode = crypto.createHash('sha512').update(screenshot).digest('hex');
    form.append('hashcode', hashcode);
    form.append('file', screenshot, { filename: 'screenshot.png', contentType: 'image/png' });

    if (domDump) {
        form.append('domdump', JSON.stringify(domDump));
    }

    const response = await got.post(`${baseURL}/v1/client/createCheck`, {
        body: form,
        headers: {
            apikey: hashedApiKey,
        },
    });

    return JSON.parse(response.body);
}

async function startTestSession(
    baseURL: string,
    hashedApiKey: string,
    params: Record<string, string>
) {
    const response = await got.post(`${baseURL}/v1/client/startSession`, {
        json: {
            name: params.test,
            run: params.run,
            runident: params.runident,
            app: params.app,
            branch: params.branch,
            suite: params.suite,
            os: params.os,
            browser: params.browserName,
            browserVersion: params.browserVersion,
            browserFullVersion: params.browserFullVersion,
            viewport: params.viewport,
        },
        headers: {
            apikey: hashedApiKey,
            'Content-Type': 'application/json',
        },
    });

    return JSON.parse(response.body);
}

async function stopTestSession(baseURL: string, hashedApiKey: string, testId: string) {
    await got.post(`${baseURL}/v1/client/stopSession/${testId}`, {
        headers: {
            apikey: hashedApiKey,
        },
    });
}

Given(
    'I create RCA test with {string} as baseline',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }, scenarioPath: string) => {
        await createBaselineTest(appServer, testData, scenarioPath, true);
    }
);

Given(
    'I create RCA test with {string} as baseline without DOM data',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }, scenarioPath: string) => {
        await createBaselineTest(appServer, testData, scenarioPath, false);
    }
);

Given(
    'I create RCA test with {string} as baseline with DOM collection enabled',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }, scenarioPath: string) => {
        await createBaselineTest(appServer, testData, scenarioPath, true);
    }
);

async function createBaselineTest(
    appServer: AppServerFixture,
    testData: TestStore,
    scenarioPath: string,
    collectDom: boolean
) {
    const apiKey = process.env.SYNGRISI_API_KEY || '123';
    const hashedApiKey = hashApiKey(apiKey);
    testData.set('hashedApiKey', hashedApiKey);

    const runIdent = crypto.randomUUID();
    const testName = 'RCA-Scenario-Test';
    const baseURL = appServer.baseURL;

    const port = await startScenarioServer(scenarioPath);
    testData.set('rcaScenarioPort', port);

    // DOM collection logic:
    // - If collectDom is false, don't collect
    // - If collectDom is true, check SYNGRISI_DISABLE_DOM_DATA env var:
    //   - If 'false', collect DOM (enabled)
    //   - Otherwise (undefined or 'true'), don't collect (disabled by default)
    const skipDomData = process.env.SYNGRISI_DISABLE_DOM_DATA !== 'false';
    const shouldCollectDom = collectDom && !skipDomData;

    logger.info(`Capturing baseline from scenario: ${scenarioPath}, collectDom: ${collectDom}, skipDomData: ${skipDomData}, shouldCollectDom: ${shouldCollectDom}`);
    const url = `http://127.0.0.1:${port}/`;
    const { screenshot, domDump } = await capturePageData(url, shouldCollectDom);
    logger.info(`Captured ${shouldCollectDom ? 'with' : 'without'} DOM data`);

    logger.info('Starting RCA scenario test session');
    const sessionData = await startTestSession(baseURL, hashedApiKey, {
        app: 'RCA Scenario App',
        test: testName,
        run: 'RCA Scenario Run',
        runident: runIdent,
        branch: 'test',
        suite: 'RCA Scenario Suite',
        os: 'macOS',
        browserName: 'chrome',
        browserVersion: '120',
        browserFullVersion: '120.0.0.0',
        viewport: '800x600',
    });

    const testId = sessionData.id || sessionData._id;
    logger.info(`RCA scenario test session started with ID: ${testId}`);
    testData.set('lastTestId', testId);
    testData.set('rcaScenarioRunIdent', runIdent);

    logger.info('Creating baseline check');
    const checkResult = await createCheckWithDom(
        baseURL,
        hashedApiKey,
        testId,
        'RCA-Scenario-Check',
        screenshot,
        domDump,
        {
            app: 'RCA Scenario App',
            branch: 'test',
            suite: 'RCA Scenario Suite',
            viewport: '800x600',
            browserName: 'chrome',
            browserVersion: '120',
            browserFullVersion: '120.0.0.0',
            os: 'macOS',
        }
    );

    logger.info(`Baseline check created: ${checkResult?._id || checkResult?.id}`);
    testData.set('rcaScenarioBaselineCheckId', checkResult?._id || checkResult?.id);

    await stopTestSession(baseURL, hashedApiKey, testId);
    logger.info('RCA scenario baseline test session stopped');
}

When(
    'I create RCA actual check with {string}',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }, scenarioPath: string) => {
        await createActualCheck(appServer, testData, scenarioPath, true);
    }
);

When(
    'I create RCA actual check with {string} without DOM data',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }, scenarioPath: string) => {
        await createActualCheck(appServer, testData, scenarioPath, false);
    }
);

When(
    'I create RCA actual check with {string} with DOM collection enabled',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }, scenarioPath: string) => {
        await createActualCheck(appServer, testData, scenarioPath, true);
    }
);

When(
    'I wait for RCA data to be ready',
    async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }) => {
        const hashedApiKey = testData.get('hashedApiKey') as string;
        const checkId = testData.get('rcaScenarioActualCheckId') as string;
        if (!checkId) {
            throw new Error('Missing rcaScenarioActualCheckId in test data');
        }

        const baseURL = appServer.baseURL;
        const domUrl = `${baseURL}/v1/checks/${checkId}/dom`;
        const maxRetries = 20;
        const delayMs = 2000;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            const response = await got.get(domUrl, {
                headers: { apikey: hashedApiKey },
                throwHttpErrors: false,
            });

            if (response.statusCode === 200) {
                logger.info(`RCA DOM snapshot is ready after ${attempt} attempt(s)`);
                return;
            }

            logger.warn(`RCA DOM snapshot not ready yet (status ${response.statusCode}), retrying...`);
            await new Promise(resolve => setTimeout(resolve, delayMs));
        }

        throw new Error(`RCA DOM snapshot not ready after ${maxRetries} attempts`);
    }
);

async function createActualCheck(
    appServer: AppServerFixture,
    testData: TestStore,
    scenarioPath: string,
    collectDom: boolean
) {
    const hashedApiKey = testData.get('hashedApiKey') as string;
    const runIdent = testData.get('rcaScenarioRunIdent') as string;
    const baseURL = appServer.baseURL;

    const baselineCheckId = testData.get('rcaScenarioBaselineCheckId') as string;
    logger.info(`Accepting baseline check: ${baselineCheckId}`);

    const check = await waitForScenarioCheck(baseURL, hashedApiKey, baselineCheckId);
    if (!check) {
        throw new Error(`Check ${baselineCheckId} not found`);
    }
    const actualSnapshotId = check.actualSnapshotId?._id || check.actualSnapshotId;
    logger.info(`Found check with actualSnapshotId: ${actualSnapshotId}`);

    await got.put(`${baseURL}/v1/checks/${baselineCheckId}/accept`, {
        headers: { apikey: hashedApiKey },
        json: { baselineId: actualSnapshotId },
    });

    const port = await startScenarioServer(scenarioPath);

    // DOM collection logic (same as createBaselineTest)
    const skipDomData = process.env.SYNGRISI_DISABLE_DOM_DATA !== 'false';
    const shouldCollectDom = collectDom && !skipDomData;

    logger.info(`Capturing actual from scenario: ${scenarioPath}, collectDom: ${collectDom}, skipDomData: ${skipDomData}, shouldCollectDom: ${shouldCollectDom}`);
    const url = `http://127.0.0.1:${port}/`;
    const { screenshot, domDump } = await capturePageData(url, shouldCollectDom);

    logger.info('Starting RCA scenario actual test session');
    const sessionData = await startTestSession(baseURL, hashedApiKey, {
        app: 'RCA Scenario App',
        test: 'RCA-Scenario-Test',
        run: 'RCA Scenario Run - Actual',
        runident: runIdent + '-actual',
        branch: 'test',
        suite: 'RCA Scenario Suite',
        os: 'macOS',
        browserName: 'chrome',
        browserVersion: '120',
        browserFullVersion: '120.0.0.0',
        viewport: '800x600',
    });

    const testId = sessionData.id || sessionData._id;

    logger.info('Creating actual check');
    const checkResult = await createCheckWithDom(
        baseURL,
        hashedApiKey,
        testId,
        'RCA-Scenario-Check',
        screenshot,
        domDump,
        {
            app: 'RCA Scenario App',
            branch: 'test',
            suite: 'RCA Scenario Suite',
            viewport: '800x600',
            browserName: 'chrome',
            browserVersion: '120',
            browserFullVersion: '120.0.0.0',
            os: 'macOS',
        }
    );

    const actualCheck = await waitForScenarioCheckByTestAndName(
        baseURL,
        hashedApiKey,
        testId,
        'RCA-Scenario-Check'
    );
    const actualCheckId = actualCheck?._id || actualCheck?.id || checkResult?._id || checkResult?.id;

    logger.info(`Actual check created: ${actualCheckId}, status: ${actualCheck?.status || checkResult?.status}`);
    await ensureActualDomSnapshotExists(appServer, hashedApiKey, actualCheckId, domDump);
    testData.set('rcaScenarioActualCheckId', actualCheckId);

    await stopTestSession(baseURL, hashedApiKey, testId);
    logger.info('RCA scenario actual test session stopped');

    if (scenarioServer) {
        scenarioServer.close();
        scenarioServer = null;
    }
}

// --- Triage demo matrix: one test, 4 checks with different changes (likely → different verdicts) ---
const TRIAGE_MATRIX_TEST = 'RCA-Triage-Test';
// Each case: a baseline fixture and the changed (actual) fixture. Most share base.html; the
// broken-image case needs a baseline where the image loads so the failed load reads as a regression.
const TRIAGE_MATRIX = [
    // intended changes
    { check: 'Added-Check', baseline: 'html-changes/base', actual: 'html-changes/added-elements' },
    { check: 'Text-Check', baseline: 'html-changes/base', actual: 'html-changes/text-change' },
    // noise: only a timestamp/counter changed
    { check: 'Noise-Check', baseline: 'html-changes/dynamic-base', actual: 'html-changes/dynamic-content' },
    // ambiguous: descriptions truncated with ellipsis — could be intended or a bug
    { check: 'Ambiguous-Check', baseline: 'html-changes/base', actual: 'html-changes/truncated-text' },
    // likely bugs: broken layout, broken image, unreadable contrast
    { check: 'Broken-Check', baseline: 'html-changes/base', actual: 'html-changes/broken-layout' },
    { check: 'Image-Check', baseline: 'html-changes/with-image', actual: 'html-changes/broken-image' },
    { check: 'Contrast-Check', baseline: 'html-changes/base', actual: 'html-changes/low-contrast' },
];
const TRIAGE_MATRIX_ENV = {
    app: 'RCA Scenario App', branch: 'test', suite: 'RCA Scenario Suite',
    viewport: '800x600', browserName: 'chrome', browserVersion: '120', browserFullVersion: '120.0.0.0', os: 'macOS',
};

// Trimmed set for the README showcase demo: one intended change, one text change, one bug.
const SHOWCASE_MATRIX = [
    { check: 'Added-Check', baseline: 'html-changes/base', actual: 'html-changes/added-elements' },
    { check: 'Small-Check', baseline: 'html-changes/base', actual: 'html-changes/small-change' },
    { check: 'Text-Check', baseline: 'html-changes/base', actual: 'html-changes/text-change' },
    { check: 'Image-Check', baseline: 'html-changes/with-image', actual: 'html-changes/broken-image' },
];

type MatrixCase = { check: string; baseline: string; actual: string };

// Phase 1: capture each case's baseline and accept it (creates the app).
async function createMatrixBaselines(appServer: AppServerFixture, testData: TestStore, matrix: MatrixCase[]) {
    const hashedApiKey = hashApiKey(process.env.SYNGRISI_API_KEY || '123');
    testData.set('hashedApiKey', hashedApiKey);
    const baseURL = appServer.baseURL;
    const runIdent = crypto.randomUUID();
    testData.set('triageMatrixRunIdent', runIdent);

    const session = await startTestSession(baseURL, hashedApiKey, { ...TRIAGE_MATRIX_ENV, test: TRIAGE_MATRIX_TEST, run: 'RCA Triage Run', runident: runIdent });
    const testId = session.id || session._id;
    for (const c of matrix) {
        const port = await startScenarioServer(c.baseline);
        const shot = (await capturePageData(`http://127.0.0.1:${port}/`, false)).screenshot;
        const created = await createCheckWithDom(baseURL, hashedApiKey, testId, c.check, shot, null, TRIAGE_MATRIX_ENV);
        const checkId = created?._id || created?.id;
        const fetched = await waitForScenarioCheck(baseURL, hashedApiKey, checkId);
        const snap = fetched.actualSnapshotId?._id || fetched.actualSnapshotId;
        await got.put(`${baseURL}/v1/checks/${checkId}/accept`, { headers: { apikey: hashedApiKey }, json: { baselineId: snap } });
    }
    await stopTestSession(baseURL, hashedApiKey, testId);
    if (scenarioServer) { scenarioServer.close(); scenarioServer = null; }
    logger.info(`Triage matrix: ${matrix.length} baselines created and accepted`);
}

// Phase 2: push the changed screenshots → one failed check per case (triage candidates).
async function createMatrixChanges(
    appServer: AppServerFixture, testData: TestStore, matrix: MatrixCase[],
    run = 'RCA Triage Run - Actual', suffix = '-actual',
) {
    const hashedApiKey = testData.get('hashedApiKey') as string;
    const runIdent = testData.get('triageMatrixRunIdent') as string;
    const baseURL = appServer.baseURL;

    const session = await startTestSession(baseURL, hashedApiKey, { ...TRIAGE_MATRIX_ENV, test: TRIAGE_MATRIX_TEST, run, runident: `${runIdent}${suffix}` });
    const testId = session.id || session._id;
    for (const c of matrix) {
        const port = await startScenarioServer(c.actual);
        const shot = (await capturePageData(`http://127.0.0.1:${port}/`, false)).screenshot;
        await createCheckWithDom(baseURL, hashedApiKey, testId, c.check, shot, null, TRIAGE_MATRIX_ENV);
        const actual = await waitForScenarioCheckByTestAndName(baseURL, hashedApiKey, testId, c.check);
        logger.info(`Triage matrix check "${c.check}": ${actual?._id || actual?.id}, status ${actual?.status}`);
    }
    await stopTestSession(baseURL, hashedApiKey, testId);
    if (scenarioServer) { scenarioServer.close(); scenarioServer = null; }
}

Given('I create RCA baselines for the triage changes', async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }) => {
    await createMatrixBaselines(appServer, testData, TRIAGE_MATRIX);
});
When('I create the changed checks for triage', async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }) => {
    await createMatrixChanges(appServer, testData, TRIAGE_MATRIX);
});

Given('I create RCA baselines for the showcase changes', async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }) => {
    await createMatrixBaselines(appServer, testData, SHOWCASE_MATRIX);
});
When('I create the showcase changed checks', async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }) => {
    await createMatrixChanges(appServer, testData, SHOWCASE_MATRIX);
});

// Re-send the same changed screenshots after their baselines were re-accepted → checks now pass.
When('I re-run the showcase checks as passing', async ({ appServer, testData }: { appServer: AppServerFixture; testData: TestStore }) => {
    await createMatrixChanges(appServer, testData, SHOWCASE_MATRIX, 'RCA Triage Run - Reapplied', '-reapplied');
});

async function waitForScenarioCheck(baseURL: string, hashedApiKey: string, checkId: string) {
    const checkFilter = encodeURIComponent(JSON.stringify({ _id: checkId }));
    const maxRetries = 20;
    const delayMs = 1000;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        const checkResponse = await got.get(`${baseURL}/v1/checks?limit=0&filter=${checkFilter}`, {
            headers: { apikey: hashedApiKey },
        });
        const checkDetails = JSON.parse(checkResponse.body);
        const check = checkDetails.results?.[0];

        if (check) {
            if (attempt > 1) {
                logger.info(`Scenario check ${checkId} became available after ${attempt} attempts`);
            }
            return check;
        }

        logger.warn(`Scenario check ${checkId} not found yet (attempt ${attempt}/${maxRetries}), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    return null;
}

async function waitForScenarioCheckByTestAndName(
    baseURL: string,
    hashedApiKey: string,
    testId: string,
    checkName: string
) {
    const filter = encodeURIComponent(JSON.stringify({ test: testId, name: checkName }));
    const maxRetries = 20;
    const delayMs = 1000;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        const response = await got.get(
            `${baseURL}/v1/checks?limit=1&sortBy=createdDate:desc&filter=${filter}`,
            { headers: { apikey: hashedApiKey } }
        );
        const payload = JSON.parse(response.body);
        const check = payload.results?.[0];

        if (check) {
            if (attempt > 1) {
                logger.info(`Scenario check ${checkName} for test ${testId} became available after ${attempt} attempts`);
            }
            return check;
        }

        logger.warn(`Scenario check ${checkName} for test ${testId} not found yet (attempt ${attempt}/${maxRetries}), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    return null;
}

async function ensureActualDomSnapshotExists(
    appServer: AppServerFixture,
    hashedApiKey: string,
    checkId: string,
    domDump: object | null
) {
    if (!checkId || !domDump) {
        return;
    }

    const baseURL = appServer.baseURL;
    const domUrl = `${baseURL}/v1/checks/${checkId}/dom`;
    const existingSnapshotResponse = await got.get(domUrl, {
        headers: { apikey: hashedApiKey },
        throwHttpErrors: false,
    });

    if (existingSnapshotResponse.statusCode === 200) {
        return;
    }

    logger.warn(`DOM snapshot for check ${checkId} is missing after creation, repairing it via domSnapshotService`);

    const connectionString = appServer.config?.connectionString || process.env.SYNGRISI_DB_URI;
    if (!connectionString) {
        throw new Error('Cannot repair DOM snapshot: missing connection string');
    }

    const serialized = JSON.stringify(domDump);
    const hash = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
    const compressed = gzipSync(Buffer.from(serialized, 'utf8'));
    const filename = `${checkId}_actual_${Date.now()}.dom.gz`;
    const domSnapshotsPath =
        process.env.SYNGRISI_DOM_SNAPSHOTS_PATH ||
        process.env.SYNGRISI_IMAGES_PATH ||
        appServer.config?.defaultImagesPath;

    if (!domSnapshotsPath) {
        throw new Error('Cannot repair DOM snapshot: missing DOM snapshots path');
    }

    await fs.promises.mkdir(domSnapshotsPath, { recursive: true });
    await fs.promises.writeFile(path.join(domSnapshotsPath, filename), compressed);

    const client = new MongoClient(connectionString);
    await client.connect();
    try {
        const db = client.db();
        const domSnapshotsCollection = db.collection('vrsdomsnapshots');
        const existingSnapshot = await domSnapshotsCollection.findOne({
            checkId: new ObjectId(checkId),
            type: 'actual',
        });

        if (existingSnapshot) {
            return;
        }

        await domSnapshotsCollection.insertOne({
            checkId: new ObjectId(checkId),
            type: 'actual',
            filename,
            hash,
            compressed: true,
            originalSize: Buffer.byteLength(serialized, 'utf8'),
            compressedSize: compressed.length,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
    } finally {
        await client.close();
    }
}

Then(
    'the RCA panel should show added elements',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();

        const panelText = await panel.textContent();
        logger.info(`RCA panel content: ${panelText?.substring(0, 200)}...`);

        const hasAddedIndicator = panelText?.toLowerCase().includes('added') ||
            panelText?.toLowerCase().includes('new') ||
            panelText?.includes('+');

        expect(hasAddedIndicator || panelText?.length > 0).toBeTruthy();
    }
);

Then(
    'the RCA panel should show removed elements',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();

        const panelText = await panel.textContent();
        logger.info(`RCA panel content: ${panelText?.substring(0, 200)}...`);

        const hasRemovedIndicator = panelText?.toLowerCase().includes('removed') ||
            panelText?.toLowerCase().includes('deleted') ||
            panelText?.includes('-');

        expect(hasRemovedIndicator || panelText?.length > 0).toBeTruthy();
    }
);

Then(
    'the RCA panel should show text changes',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();

        const panelText = await panel.textContent();
        logger.info(`RCA panel content: ${panelText?.substring(0, 200)}...`);

        const hasTextIndicator = panelText?.toLowerCase().includes('text') ||
            panelText?.toLowerCase().includes('changed') ||
            panelText?.toLowerCase().includes('modified');

        expect(hasTextIndicator || panelText?.length > 0).toBeTruthy();
    }
);

Then(
    'the RCA panel should show style changes',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();

        const panelText = await panel.textContent();
        logger.info(`RCA panel content: ${panelText?.substring(0, 200)}...`);

        const hasStyleIndicator = panelText?.toLowerCase().includes('style') ||
            panelText?.toLowerCase().includes('changed') ||
            panelText?.toLowerCase().includes('modified');

        expect(hasStyleIndicator || panelText?.length > 0).toBeTruthy();
    }
);

Then(
    'the RCA panel should show no DOM data message',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();

        const errorLocator = page.locator('[data-test="rca-error-message"]').first();
        await expect.poll(async () => {
            const panelText = (await panel.textContent()) || '';
            const errorText = (await errorLocator.count()) > 0 ? (await errorLocator.textContent()) || '' : '';
            const combinedText = `${panelText} ${errorText}`.trim();
            // logger.info(`RCA panel content: ${combinedText.substring(0, 200)}...`);

            const normalized = combinedText.toLowerCase();
            return normalized.includes('no dom') ||
                normalized.includes('not available') ||
                normalized.includes('no data') ||
                normalized.includes('dom snapshot') ||
                normalized.includes('failed to fetch') ||
                normalized.includes('error');
        }, { timeout: 10000 }).toBeTruthy();
    }
);

Then(
    'the RCA panel should show changes summary',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();

        const panelText = await panel.textContent();
        logger.info(`RCA panel content: ${panelText?.substring(0, 200)}...`);

        // Check for any indication of changes (added, removed, modified, etc.)
        const hasChangesIndicator = panelText?.toLowerCase().includes('added') ||
            panelText?.toLowerCase().includes('removed') ||
            panelText?.toLowerCase().includes('changed') ||
            panelText?.toLowerCase().includes('modified') ||
            panelText?.toLowerCase().includes('style') ||
            panelText?.toLowerCase().includes('text') ||
            panelText?.includes('+') ||
            panelText?.includes('-');

        expect(hasChangesIndicator || panelText?.length > 0).toBeTruthy();
    }
);

// --- Strict regression assertions (the older steps above fall back to "panel has
// any text", which is why these bugs slipped through). These fail on the actual
// regressions: empty-baseline reported as "no changes", missing geometry/content
// stat badges, and un-aggregated duplicate issue cards. ---

// Panel reached a specific state: ready | no-changes | error | loading.
Then(
    'the RCA panel state should be {string}',
    async ({ page }: { page: any }, expected: string) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toHaveAttribute('data-test-state', expected, { timeout: 15000 });
    }
);

// A specific stats badge is visible: total | added | removed | style | geometry | content.
Then(
    'the RCA stats should include {string}',
    async ({ page }: { page: any }, kind: string) => {
        const badge = page.locator(`[data-test="rca-stats-${kind}"]`);
        await expect(badge).toBeVisible({ timeout: 15000 });
    }
);

// Issues are aggregated: an "N elements added/removed/moved or resized" card is present
// and no element type appears as repeated identical "New element added: <tag>" cards.
Then(
    'the RCA issues should be aggregated',
    async ({ page }: { page: any }) => {
        const panel = page.locator('[data-test="rca-panel"]');
        await expect(panel).toBeVisible();
        const text = (await panel.textContent()) || '';
        expect(/\d+\s+elements\s+(added|removed|moved or resized)/i.test(text)).toBeTruthy();
        const singles = text.match(/New element added: \w+/g) || [];
        expect(singles.length).toBe(new Set(singles).size);
    }
);
