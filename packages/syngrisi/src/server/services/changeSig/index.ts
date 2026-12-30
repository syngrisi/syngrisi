import path from 'path';
import { promises as fsp } from 'fs';
import { PNG } from 'pngjs';
import { Check, App, Snapshot, type CheckDocument } from '@models';
import { config } from '@config';
import log from '@logger';
import { visual } from '../../lib/visual';
import { changeVectorFromRaw, cosineDistance, SIG_VERSION } from './descriptor';

const scope = 'changeSig';
// Default cosine cutoff for "same change" (high-precision operating point from the PoC).
export const DEFAULT_GATE = 0.32;

type Sig = Omit<NonNullable<CheckDocument['changeSig']>, 'claimedAt'>;
const failedWithDiff = { status: 'failed', diffId: { $exists: true, $ne: null } } as const;

// Snapshot files are stored at defaultImagesPath/<snapshot.filename>. The filename is NOT always
// "<id>.png" (snapshots are de-duplicated by image hash, so a baseline can reuse another
// snapshot's file), so resolve the real filename via the Snapshot document.
async function readRaw(snapshotId: NonNullable<CheckDocument['actualSnapshotId']>) {
    const snap = visual
        ? await visual.one(Snapshot, { _id: snapshotId })
        : await Snapshot.findById(snapshotId).select('filename').exec();
    if (!snap || !snap.filename) throw new Error(`snapshot not found or has no file: ${snapshotId}`);
    const buf = await fsp.readFile(path.join(config.defaultImagesPath, snap.filename));
    const png = PNG.sync.read(buf); // RGBA
    return { data: png.data, width: png.width, height: png.height, channels: 4 };
}

// Record descriptor computation failures so the scheduler can move on to other checks.
export async function computeCheckSig(check: CheckDocument): Promise<Sig> {
    let sig: Sig;
    try {
        if (!check.diffId || !check.actualSnapshotId || !check.baselineId) {
            throw new Error('missing baseline/actual/diff snapshot');
        }
        const [diff, base, act] = await Promise.all([
            readRaw(check.diffId), readRaw(check.baselineId), readRaw(check.actualSnapshotId),
        ]);
        sig = { vector: changeVectorFromRaw(diff, base, act), version: SIG_VERSION, at: new Date(), failed: false };
    } catch (e) {
        log.warn(`changeSig failed for ${check._id}: ${e}`, { scope });
        sig = { vector: [], version: SIG_VERSION, at: new Date(), failed: true };
    }
    if (visual) await visual.patch(Check, check._id, { changeSig: sig });
    else await Check.findByIdAndUpdate(check._id, { $set: { changeSig: sig } }).exec();
    return sig;
}

async function ensureSig(check: CheckDocument): Promise<Sig> {
    if (check.changeSig && check.changeSig.version === SIG_VERSION) return check.changeSig;
    return computeCheckSig(check);
}

// Lease duration for a scheduler claim; computing one descriptor takes seconds, the generous
// TTL only matters when an instance dies mid-compute (the check becomes re-claimable after it).
const CLAIM_TTL_MS = 10 * 60_000;

// Background worker / backfill: failed-with-diff checks missing a current descriptor.
// Each check is claimed atomically (changeSig.claimedAt lease) so several server instances
// polling in parallel don't compute the same descriptor twice; computeCheckSig overwrites the
// whole `changeSig` subdoc, clearing the claim.
export async function findChecksNeedingSig(limit: number): Promise<string[]> {
    const staleBefore = new Date(Date.now() - CLAIM_TTL_MS);
    const store = visual;
    if (store && !store.mongoDatabase()) {
        if (!Number.isSafeInteger(limit) || limit <= 0) return [];
        return store.claimSqliteSignatures(limit, SIG_VERSION, staleBefore);
    }
    const ids: string[] = [];
    for (let i = 0; i < limit; i++) {
        const claimed = await Check.findOneAndUpdate(
            {
                ...failedWithDiff,
                $and: [
                    { $or: [{ changeSig: { $exists: false } }, { 'changeSig.version': { $ne: SIG_VERSION } }] },
                    { $or: [{ 'changeSig.claimedAt': { $exists: false } }, { 'changeSig.claimedAt': { $lt: staleBefore } }] },
                ],
            },
            { $set: { 'changeSig.claimedAt': new Date() } },
            { new: true, projection: { _id: 1 } },
        ).exec();
        if (!claimed) break;
        ids.push(String(claimed._id));
    }
    return ids;
}

export async function computeForId(checkId: string): Promise<Sig> {
    const check = await findCheck(checkId);
    if (!check) throw new Error(`check not found: ${checkId}`);
    return computeCheckSig(check);
}

function findCheck(checkId: string) {
    return visual ? visual.one(Check, { _id: checkId }) : Check.findById(checkId).exec();
}

// One-time backfill over all failed checks lacking a current descriptor.
export async function backfillAll(batch = 200): Promise<number> {
    let total = 0;
    for (;;) {
        const ids = await findChecksNeedingSig(batch);
        if (!ids.length) break;
        for (const id of ids) await computeForId(id);
        total += ids.length;
        log.info(`changeSig backfill: ${total}`, { scope });
    }
    return total;
}

export type SimilarResult = {
    checkId: string; viewport: string; distance: number;
    score: number; // 0..1 similarity (1 = identical change); = max(0, 1 - distance)
    name?: string;
};

// "Find similar checks": rank ALL other failed checks in the SAME run by descriptor distance and
// return the full list (best first) with a 0..1 similarity score. Similarity is NOT limited to
// other resolutions — same-viewport/other-browser candidates are included; only the query check
// itself is excluded. The per-project gate is an optional cutoff (drops clearly-unrelated changes).
export async function findSimilar(checkId: string): Promise<{ results: SimilarResult[]; gate: number }> {
    const query = await findCheck(checkId);
    if (!query) throw new Error(`check not found: ${checkId}`);
    const app = query.app
        ? await (visual ? visual.one(App, { _id: query.app }) : App.findById(query.app).exec())
        : null;
    const gate = typeof app?.changeSimGate === 'number' ? app.changeSimGate : DEFAULT_GATE;

    const qsig = await ensureSig(query);
    if (qsig.failed || !qsig.vector.length) return { results: [], gate };

    const filter = {
        ...failedWithDiff,
        run: query.run ?? null,
        _id: { $ne: query._id },
    };
    const candidates = visual ? await visual.many(Check, filter) : await Check.find(filter).exec();

    const scored: { check: CheckDocument; dist: number }[] = [];
    for (const c of candidates) {
        const sig = await ensureSig(c);
        if (sig.failed || !sig.vector.length) continue;
        const dist = cosineDistance(qsig.vector, sig.vector);
        if (dist > gate) continue; // optional cutoff: above it = almost certainly a different change
        scored.push({ check: c, dist });
    }
    scored.sort((a, b) => a.dist - b.dist); // best (smallest distance) first

    const results: SimilarResult[] = scored.map((s) => ({
        checkId: String(s.check._id),
        viewport: s.check.viewport || '',
        distance: Number(s.dist.toFixed(4)),
        score: Number(Math.max(0, 1 - s.dist).toFixed(3)),
        name: s.check.name,
    }));
    return { results, gate };
}
