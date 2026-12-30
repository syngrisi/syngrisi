import { promises as fsp } from 'fs';
import path from 'path';
import { ObjectId } from 'bson';
import { HttpStatus } from '@utils';
import { Snapshot } from '@models';
import { SnapshotDocument } from '@models/Snapshot.model';
import { ApiError, hashSync } from '@utils';
import { config } from '@config';
import log from '@logger';
import { LogOpts } from '@types';
import { UploadedFile } from 'express-fileupload';
import { ClientSession } from 'mongoose';
import { visual } from '../lib/visual';

export interface CreateSnapshotParameters {
    name: string;
    fileData: Buffer | null;
    hashCode?: string;
}

export interface SnapshotRequestPayload {
    name?: string;
    hashCode?: string;
    files?: { file: UploadedFile };
}

const snapshotExists = async (hash?: string): Promise<SnapshotDocument | null> => {
    if (!hash) return null;
    const filter = { imghash: hash };
    return visual ? visual.one(Snapshot, filter) : Snapshot.findOne(filter);
};

export async function createSnapshot(parameters: CreateSnapshotParameters, session?: ClientSession) {
    const logOpts: LogOpts = {
        scope: 'createSnapshot',
        itemType: 'snapshot',
        msgType: 'CREATE'
    };

    const { name, fileData, hashCode } = parameters;

    const opts: Partial<SnapshotDocument> = { name };

    if (fileData === null) {
        throw new ApiError(HttpStatus.BAD_REQUEST, `cannot create the snapshot, the 'fileData' is not set, name: '${name}'`);
    }


    opts.imghash = hashCode || hashSync(fileData);
    const id = new ObjectId();
    const filename = `${id}.png`;
    const data = { ...opts, _id: id, filename, createdDate: new Date() };
    const imagePath = path.join(config.defaultImagesPath, filename);
    log.debug(`save screenshot for: '${name}' snapshot to: '${imagePath}'`, logOpts);
    let savedSnapshot: SnapshotDocument;
    if (visual) {
        const cleanup = () => fsp.unlink(imagePath).catch((error) => {
            if (error.code !== 'ENOENT') log.warn(`Cannot remove snapshot file '${imagePath}': ${String(error)}`, logOpts);
        });
        try {
            await fsp.writeFile(imagePath, fileData);
            savedSnapshot = await visual.insert(Snapshot, data);
        } catch (error) {
            await cleanup();
            throw error;
        }
        visual.afterRollback(cleanup);
    } else {
        const snapshot = new Snapshot(data);
        await fsp.writeFile(imagePath, fileData);
        savedSnapshot = await snapshot.save({ session });
    }
    log.debug(`snapshot was saved: '${JSON.stringify(savedSnapshot)}'`, { ...logOpts, ...{ ref: String(savedSnapshot._id) } });
    return savedSnapshot;
}

export async function cloneSnapshot(sourceSnapshot: SnapshotDocument, name: string, session?: ClientSession) {
    const { filename } = sourceSnapshot;
    const hashCode = sourceSnapshot.imghash;
    const data = { name, filename, imghash: hashCode };
    return visual ? visual.insert(Snapshot, data) : new Snapshot(data).save({ session });
}

export async function isNeedFiles(
    checkParam: SnapshotRequestPayload,
    logOpts: LogOpts
): Promise<{ needFilesStatus: boolean; snapshotFoundedByHashcode: SnapshotDocument | null; }> {
    const snapshotFoundedByHashcode = await snapshotExists(checkParam.hashCode);

    if (!checkParam.hashCode && !checkParam.files) {
        log.debug('hashCode or files parameters should be present', logOpts);
        return { needFilesStatus: true, snapshotFoundedByHashcode };
    }

    if (!checkParam.files && !snapshotFoundedByHashcode) {
        log.debug(`cannot find the snapshot with hash: '${checkParam.hashCode}'`, logOpts);
        return { needFilesStatus: true, snapshotFoundedByHashcode };
    }
    return { needFilesStatus: false, snapshotFoundedByHashcode };
}

export async function prepareActualSnapshot(
    checkParam: SnapshotRequestPayload,
    snapshotFoundedByHashcode: SnapshotDocument | null,
    logOpts: LogOpts,
    session?: ClientSession
): Promise<SnapshotDocument> {
    let currentSnapshot: SnapshotDocument;
    let fileData = checkParam.files ? checkParam.files.file.data : null;

    if ((!fileData || fileData.length === 0) && checkParam.files?.file.tempFilePath) {
        fileData = await fsp.readFile(checkParam.files.file.tempFilePath);
    }

    if (snapshotFoundedByHashcode) {
        if (!snapshotFoundedByHashcode.filename) {
            throw new Error(`Snapshot filename is missing for hash: ${checkParam.hashCode}`);
        }
        const fullFilename = path.join(config.defaultImagesPath, snapshotFoundedByHashcode.filename);
        await fsp.access(fullFilename).catch(() => {
            throw new Error(`Couldn't find the baseline file: '${fullFilename}'`);
        });

        log.debug(`snapshot with such hashcode: '${checkParam.hashCode}' is already exists, will clone it`, logOpts);

        if (!checkParam.name) throw new ApiError(HttpStatus.BAD_REQUEST, `Cannot prepareActualSnapshot name is empty, hashe: ${checkParam.hashCode}`);
        currentSnapshot = await cloneSnapshot(snapshotFoundedByHashcode, checkParam.name, session);
    } else {
        log.debug(`snapshot with such hashcode: '${checkParam.hashCode}' does not exists, will create it`, logOpts);
        currentSnapshot = await createSnapshot({ name: checkParam.name!, fileData, hashCode: checkParam.hashCode }, session);
    }

    return currentSnapshot;
}

export async function getSnapshotByImgHash(hash?: string): Promise<SnapshotDocument | null> {
    return snapshotExists(hash);
}
