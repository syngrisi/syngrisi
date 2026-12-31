import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

export async function acquireLocalLock(dir: string): Promise<() => Promise<void>> {
    const { DatabaseSync } = await import('node:sqlite');
    const file = join(dir, '.syngrisi-local.lock');
    const existing = await lstat(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
    });
    if (existing && (!existing.isFile() || existing.nlink !== 1)) {
        throw new Error('Expected a regular local directory lock file');
    }
    const db = new DatabaseSync(file);
    try {
        // The operating system releases the transaction lock even after SIGKILL.
        db.exec('BEGIN EXCLUSIVE');
    } catch (error) {
        db.close();
        if ((error as { errcode?: number }).errcode === 5) {
            throw new Error('Local directory is in use. Stop the server and other local tools first.', { cause: error });
        }
        throw error;
    }
    return async () => db.close();
}
