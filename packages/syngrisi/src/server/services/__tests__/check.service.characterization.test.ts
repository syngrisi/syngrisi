import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObjectId } from '@mikro-orm/mongodb';

const tmpDir = mkdtempSync(join(tmpdir(), 'syngrisi-check-char-'));
const savedEnv = {
    SYNGRISI_LOCAL_DIR: process.env.SYNGRISI_LOCAL_DIR,
    SYNGRISI_TEST_MODE: process.env.SYNGRISI_TEST_MODE,
    SYNGRISI_VISUAL_DRIVER: process.env.SYNGRISI_VISUAL_DRIVER,
    SYNGRISI_VISUAL_SQLITE_FILE: process.env.SYNGRISI_VISUAL_SQLITE_FILE,
    SYNGRISI_DISABLE_LOGS: process.env.SYNGRISI_DISABLE_LOGS,
};

process.env.SYNGRISI_LOCAL_DIR = '';
process.env.SYNGRISI_TEST_MODE = 'true';
process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-sqlite';
process.env.SYNGRISI_VISUAL_SQLITE_FILE = join(tmpDir, 'visual.sqlite');
process.env.SYNGRISI_DISABLE_LOGS = 'true';

let visualModule: typeof import('@lib/visual');
let enrichChecksWithCurrentAcceptance: typeof import('../check.service')['enrichChecksWithCurrentAcceptance'];

before(async () => {
    visualModule = await import('@lib/visual');
    ({ enrichChecksWithCurrentAcceptance } = await import('../check.service'));
    await visualModule.openVisual('');
});

after(async () => {
    try {
        await visualModule?.visual?.close();
    } finally {
        for (const [key, value] of Object.entries(savedEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        rmSync(tmpDir, { recursive: true, force: true });
    }
});

const appId = new ObjectId().toHexString();
const checkId = new ObjectId().toHexString();
const snap1 = new ObjectId().toHexString();
const snap2 = new ObjectId().toHexString();
const snap3 = new ObjectId().toHexString();

const identFields = {
    name: 'check-name',
    viewport: '1280x720',
    browserName: 'chromium',
    os: 'darwin',
    app: appId,
    branch: 'main',
};

const makeCheck = (overrides: Record<string, unknown>) => ({
    _id: checkId,
    ...identFields,
    ...overrides,
});

test('enrichChecksWithCurrentAcceptance: accepted + actualSnapshotId matches own baselineId -> currently accepted', async () => {
    const check = makeCheck({
        markedAs: 'accepted',
        actualSnapshotId: snap1,
        baselineId: snap1,
    });

    const [result] = await enrichChecksWithCurrentAcceptance([check]);

    assert.equal(result.isCurrentlyAccepted, true);
    assert.equal(result.wasAcceptedEarlier, false);
});

test('enrichChecksWithCurrentAcceptance: accepted + actualSnapshotId differs from known baselineId -> was accepted earlier', async () => {
    const check = makeCheck({
        markedAs: 'accepted',
        actualSnapshotId: snap2,
        baselineId: snap1,
    });

    const [result] = await enrichChecksWithCurrentAcceptance([check]);

    assert.equal(result.isCurrentlyAccepted, false);
    assert.equal(result.wasAcceptedEarlier, true);
});

test('enrichChecksWithCurrentAcceptance: accepted + no baseline anywhere -> neither flag set', async () => {
    const check = makeCheck({
        markedAs: 'accepted',
        actualSnapshotId: snap3,
    });

    const [result] = await enrichChecksWithCurrentAcceptance([check]);

    assert.equal(result.isCurrentlyAccepted, false);
    assert.equal(result.wasAcceptedEarlier, false);
});

test('enrichChecksWithCurrentAcceptance: markedAs not "accepted" -> both flags false regardless of baseline match', async () => {
    const check = makeCheck({
        markedAs: 'pending',
        actualSnapshotId: snap1,
        baselineId: snap1,
    });

    const [result] = await enrichChecksWithCurrentAcceptance([check]);

    assert.equal(result.isCurrentlyAccepted, false);
    assert.equal(result.wasAcceptedEarlier, false);
});

test('enrichChecksWithCurrentAcceptance: empty input returns empty array', async () => {
    const result = await enrichChecksWithCurrentAcceptance([]);
    assert.deepEqual(result, []);
});
