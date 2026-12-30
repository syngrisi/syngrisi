import { promises as fsp } from 'fs';
import { config } from '@config';
import { Baseline, Check, Snapshot } from '@models';
import log from '../lib/logger';
import type { SnapshotDocument } from '@models/Snapshot.model';
import path from 'path';
import { LogOpts } from '@types';
import { requireVisual } from '../lib/visual';

const logOpts = {
    scope: 'snapshot_helper',
    msgType: 'API',
};

export interface RemoveSnapshotFileDeps {
    SnapshotModel?: typeof Snapshot;
    unlink?: typeof fsp.unlink;
}

type LegacySnapshotModel = {
    find(filter: Record<string, unknown>): Promise<unknown[]>;
};

export const removeSnapshotFile = async (
    snapshot: SnapshotDocument,
    deps: RemoveSnapshotFileDeps = {},
) => {
    const unlink = deps.unlink ?? fsp.unlink;

    if (!snapshot.filename) return;

    const filter = {
        filename: snapshot.filename,
        _id: { $ne: snapshot._id },
    };
    const shared = deps.SnapshotModel
        ? (await (deps.SnapshotModel as unknown as LegacySnapshotModel).find(filter)).length > 0
        : Boolean(await requireVisual().one(Snapshot, filter));
    if (shared) return;

    const imagePath = path.join(config.defaultImagesPath, snapshot.filename);
    log.debug(`removing file: '${imagePath}'`, logOpts, {
        msgType: 'REMOVE',
        itemType: 'file',
    });
    await unlink(imagePath).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
    });
};

const remove = async (id: string) => {
    const logOpts: LogOpts = {
        scope: 'removeSnapshot',
        msgType: 'REMOVE',
        itemType: 'snapshot',
        ref: id,
    };

    if (!id) {
        return;
    }

    const store = requireVisual();
    const baseline = await store.one(Baseline, { snapshootId: id });
    if (baseline) {
        log.debug(`snapshot: '${id}' is related to a baseline, skipping deletion`, logOpts);
        return;
    }

    const check = await store.one(Check, {
        $or: [{ baselineId: id }, { actualSnapshotId: id }, { diffId: id }],
    });
    if (check) return;

    const snapshot = await store.remove(Snapshot, id);
    if (snapshot?.filename) {
        // A rolled-back removal must leave the image available.
        store.afterCommit(() => removeSnapshotFile(snapshot).catch((error) => {
            log.warn(`Cannot remove snapshot file '${snapshot.filename}': ${String(error)}`, logOpts);
        }));
    }
};

export {
    remove,
};
