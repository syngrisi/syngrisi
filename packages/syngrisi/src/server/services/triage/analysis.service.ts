/* eslint-disable @typescript-eslint/no-explicit-any */
import { promises as fsp } from 'fs';
import path from 'path';
import { Check, Snapshot } from '@models';
import { config } from '@config';
import { domSnapshotService } from '@services/dom-snapshot.service';
import log from '@lib/logger';
import { visual } from '../../lib/visual';
import { TriageInput, TriageExample, VerdictDef } from './types';

async function getBase64(filename?: string): Promise<string | null> {
    if (!filename) return null;
    try {
        const filePath = path.join(config.defaultImagesPath, filename);
        return await fsp.readFile(filePath, { encoding: 'base64' });
    } catch {
        return null;
    }
}

// Builds the VLM payload for a check: base64 baseline/actual/diff + meta + optional DOM diff.
// Mirrors GET /ai/analysis/:id so the HTTP endpoint and the triage job share one source of truth.
export async function buildTriageInput(
    checkId: string,
    verdicts: VerdictDef[],
    opts: { systemPrompt?: string; examples?: TriageExample[] } = {},
): Promise<TriageInput | null> {
    const store = visual;
    const check: any = store
        ? await store.one(Check, { _id: checkId })
        : await Check.findById(checkId).populate('actualSnapshotId baselineId diffId');
    if (!check) return null;

    let actualFilename: string | undefined;
    let baselineFilename: string | undefined;
    let diffFilename: string | undefined;
    if (store) {
        const [actualSnapshot, baselineSnapshot, diffSnapshot] = await Promise.all([
            check.actualSnapshotId ? store.one(Snapshot, { _id: check.actualSnapshotId }) : null,
            check.baselineId ? store.one(Snapshot, { _id: check.baselineId }) : null,
            check.diffId ? store.one(Snapshot, { _id: check.diffId }) : null,
        ]);
        actualFilename = actualSnapshot?.filename;
        baselineFilename = baselineSnapshot?.filename;
        diffFilename = diffSnapshot?.filename;
    } else {
        actualFilename = check.actualSnapshotId?.filename;
        baselineFilename = check.baselineId?.filename;
        diffFilename = check.diffId?.filename;
    }

    let domDiff: unknown;
    try {
        const actualDom = await domSnapshotService.getDomSnapshotByCheckId(checkId, 'actual');
        if (actualDom) domDiff = await domSnapshotService.getDomContentBySnapshot(actualDom);
    } catch (e) {
        log.warn(`triage: failed to load DOM diff for ${checkId}: ${e}`, { scope: 'triage.analysis' });
    }

    return {
        name: check.name,
        actualB64: await getBase64(actualFilename),
        baselineB64: await getBase64(baselineFilename),
        diffB64: await getBase64(diffFilename),
        meta: check.meta,
        domDiff,
        verdicts,
        systemPrompt: opts.systemPrompt,
        examples: (opts.examples || []).filter((e) => e && e.image),
    };
}
