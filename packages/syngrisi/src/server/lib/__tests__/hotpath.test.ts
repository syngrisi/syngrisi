import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import { visualSchemas } from '../visualSchemas';
import { cleanupUploadedTempFiles } from '../../controllers/client.controller';
import { getDiff, getDiffPoolStats } from '../comparison/comparator';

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

function crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createSolidPng(
    width: number,
    height: number,
    pixelFor: (x: number, y: number) => [number, number, number, number],
): Buffer {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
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
        const rowStart = y * stride;
        raw[rowStart] = 0; // filter: none
        for (let x = 0; x < width; x += 1) {
            const [r, g, b, a] = pixelFor(x, y);
            const offset = rowStart + 1 + x * 4;
            raw[offset] = r;
            raw[offset + 1] = g;
            raw[offset + 2] = b;
            raw[offset + 3] = a;
        }
    }

    const idat = zlib.deflateSync(raw);
    return Buffer.concat([
        signature,
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', idat),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

describe('hotpath optimizations', () => {
    it('visualSchemas defines snapshot_imghash_idx, check_test_idx, and check_ident_updatedDate_idx', () => {
        const snapshot = visualSchemas.find((schema) => schema.name === 'VRSSnapshot');
        assert.ok(snapshot, 'VRSSnapshot schema must exist');
        assert.ok(
            snapshot.indexes.some(
                (idx) => idx.name === 'snapshot_imghash_idx' && idx.properties.length === 1 && idx.properties[0] === 'imghash',
            ),
            'VRSSnapshot must declare snapshot_imghash_idx on [imghash]',
        );

        const check = visualSchemas.find((schema) => schema.name === 'VRSCheck');
        assert.ok(check, 'VRSCheck schema must exist');
        assert.ok(
            check.indexes.some(
                (idx) => idx.name === 'check_test_idx' && idx.properties.length === 1 && idx.properties[0] === 'test',
            ),
            'VRSCheck must declare check_test_idx on [test]',
        );
        assert.ok(
            check.indexes.some(
                (idx) =>
                    idx.name === 'check_ident_updatedDate_idx' &&
                    JSON.stringify(idx.properties) === JSON.stringify([
                        'name', 'app', 'branch', 'browserName', 'viewport', 'os', 'updatedDate',
                    ]),
            ),
            'VRSCheck must declare check_ident_updatedDate_idx on ident + updatedDate',
        );
    });

    it('cleanupUploadedTempFiles removes single and array temp files and ignores ENOENT', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syngrisi-hotpath-upload-'));
        try {
            const singlePath = path.join(tmpDir, 'single.png');
            const arrayPathA = path.join(tmpDir, 'array-a.png');
            const arrayPathB = path.join(tmpDir, 'array-b.png');
            const missingPath = path.join(tmpDir, 'missing.png');

            fs.writeFileSync(singlePath, 'single');
            fs.writeFileSync(arrayPathA, 'a');
            fs.writeFileSync(arrayPathB, 'b');

            await cleanupUploadedTempFiles({
                file: { tempFilePath: singlePath },
                attachments: [
                    { tempFilePath: arrayPathA },
                    { tempFilePath: arrayPathB },
                    { tempFilePath: singlePath },
                ],
                missing: { tempFilePath: missingPath },
                empty: { tempFilePath: '' },
            });

            assert.equal(fs.existsSync(singlePath), false);
            assert.equal(fs.existsSync(arrayPathA), false);
            assert.equal(fs.existsSync(arrayPathB), false);

            await cleanupUploadedTempFiles(undefined);
            await cleanupUploadedTempFiles(null);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('bounds concurrent getDiff worker execution to SYNGRISI_DIFF_CONCURRENCY and drains the queue', async () => {
        const previousConcurrency = process.env.SYNGRISI_DIFF_CONCURRENCY;
        process.env.SYNGRISI_DIFF_CONCURRENCY = '2';

        const pngA = createSolidPng(8, 8, () => [255, 0, 0, 255]);
        const pngB = createSolidPng(8, 8, (_x, y) => (y < 2 ? [0, 0, 255, 255] : [255, 0, 0, 255]));

        let maxActiveObserved = 0;
        let maxQueuedObserved = 0;
        const samplePool = () => {
            const stats = getDiffPoolStats();
            maxActiveObserved = Math.max(maxActiveObserved, stats.active);
            maxQueuedObserved = Math.max(maxQueuedObserved, stats.queued);
            assert.ok(stats.active <= 2, `active workers (${stats.active}) must not exceed maxConcurrency (2)`);
        };

        const poller = setInterval(samplePool, 2);
        try {
            const tasks = Array.from({ length: 6 }, () => getDiff(pngA, pngB));
            // Allow microtasks up to acquireDiffSlot() to settle before polling finishes.
            await Promise.resolve();
            samplePool();

            const results = await Promise.all(tasks);
            assert.equal(results.length, 6);
            for (const diff of results) {
                assert.equal(diff.isSameDimensions, true);
                const mismatch = Number(diff.misMatchPercentage);
                assert.ok(Math.abs(mismatch - 25) < 0.01, `expected ~25% mismatch, got ${diff.misMatchPercentage}`);
            }

            assert.ok(maxActiveObserved <= 2, `observed max active ${maxActiveObserved} > 2`);
            assert.ok(maxQueuedObserved >= 1, `expected queued workers during 6 concurrent diffs, observed ${maxQueuedObserved}`);

            const finalStats = getDiffPoolStats();
            assert.deepEqual(finalStats, { active: 0, queued: 0, maxConcurrency: 2 });
        } finally {
            clearInterval(poller);
            if (previousConcurrency === undefined) {
                delete process.env.SYNGRISI_DIFF_CONCURRENCY;
            } else {
                process.env.SYNGRISI_DIFF_CONCURRENCY = previousConcurrency;
            }
        }
    });
});
