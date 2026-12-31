import { createHash } from 'node:crypto';
import { constants, createWriteStream, existsSync, realpathSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { acquireLocalLock } from './localLock';

const databases = ['settings.sqlite', 'visual.sqlite'];
const media = ['images', 'dom'] as const;
const manifestName = 'manifest.json';
const visualTables = ['vrsapps', 'vrsbaselines', 'vrschecks', 'vrsruns', 'vrssnapshots', 'vrssuites', 'vrstests'];
type Manifest = { version: 1; files: Record<string, string> };

function safeName(name: string): boolean {
    return !!name && name !== '.' && name !== '..' && !/[\\/:\x00-\x1f]/.test(name);
}

async function statIfPresent(path: string) {
    return lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
    });
}

async function requireFile(path: string) {
    if (!(await statIfPresent(path))?.isFile()) throw new Error(`Expected a regular file at ${path}`);
}

async function listMedia(root: string, allowMissingDom = false) {
    const files: string[] = [];
    for (const dir of media) {
        const path = join(root, dir);
        const stat = await statIfPresent(path);
        if (!stat && dir === 'dom' && allowMissingDom) continue;
        if (!stat?.isDirectory()) throw new Error(`Expected a directory at ${path}`);
        for (const entry of await readdir(path, { withFileTypes: true })) {
            if (!entry.isFile() || !safeName(entry.name)) throw new Error(`Unexpected item in ${dir}: ${entry.name}`);
            files.push(`${dir}/${entry.name}`);
        }
    }
    return files.sort();
}

async function copy(source: string, destination: string) {
    const file = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
    await pipeline(file.createReadStream(),
        createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
}

async function copyDatabases(source: string, destination: string) {
    for (const file of databases) {
        await requireFile(join(source, file));
        await copy(join(source, file), join(destination, file));
        // Recover committed WAL data or roll back a hot journal only in the copy.
        for (const suffix of ['-wal', '-journal']) {
            const sidecar = join(source, file + suffix);
            if (!(await statIfPresent(sidecar))) continue;
            await requireFile(sidecar);
            await copy(sidecar, join(destination, file + suffix));
        }
        const db = new DatabaseSync(join(destination, file));
        try {
            const row = db.prepare('PRAGMA journal_mode = DELETE').get();
            if (row?.journal_mode !== 'delete') throw new Error(`Could not consolidate ${file}`);
        } finally {
            db.close();
        }
    }
}

function inspectDatabases(root: string, files: string[]) {
    const references = new Set<string>();
    const invalidReferences: string[] = [];
    for (const file of databases) {
        const db = new DatabaseSync(join(root, file), { readOnly: true });
        try {
            const integrity = db.prepare('PRAGMA integrity_check').all();
            if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
                throw new Error(`SQLite integrity check failed for ${file}`);
            }
            const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
                .all().map(row => row.name);
            const hasDom = file === 'visual.sqlite' && tables.includes('vrsdomsnapshots');
            const expected = file === 'settings.sqlite' ? ['vrsappsettings']
                : hasDom ? [...visualTables, 'vrsdomsnapshots'] : visualTables;
            if (tables.length !== expected.length || expected.some(name => !tables.includes(name))) {
                throw new Error(`Unexpected SQLite tables in ${file}`);
            }
            if (file !== 'visual.sqlite') continue;
            const tablesWithFiles = hasDom ? ([['vrssnapshots', 'images'], ['vrsdomsnapshots', 'dom']] as const)
                : ([['vrssnapshots', 'images']] as const);
            for (const [table, dir] of tablesWithFiles) {
                for (const row of db.prepare(`SELECT _id, filename FROM ${table}`).iterate()) {
                    if (typeof row.filename === 'string' && safeName(row.filename)) {
                        references.add(`${dir}/${row.filename}`);
                    } else {
                        invalidReferences.push(`${table}/${row._id}`);
                    }
                }
            }
        } catch (error) {
            throw new Error(`Cannot verify ${file}: ${(error as Error).message}`, { cause: error });
        } finally {
            db.close();
        }
    }
    const present = new Set(files);
    return {
        missingFiles: [...references].filter(file => !present.has(file)).sort(),
        orphanFiles: files.filter(file => !references.has(file)),
        invalidReferences: invalidReferences.sort(),
    };
}

function requireComplete(report: ReturnType<typeof inspectDatabases>) {
    if (report.missingFiles.length || report.invalidReferences.length) {
        throw new Error(`Snapshot file references are incomplete: ${JSON.stringify(report)}`);
    }
    return report;
}

async function checksum(path: string) {
    const hash = createHash('sha256');
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    for await (const bytes of file.createReadStream()) {
        hash.update(bytes);
    }
    return hash.digest('hex');
}

async function readBackup(root: string) {
    const expected = new Set([...databases, ...media, manifestName]);
    const entries = await readdir(root);
    if (entries.length !== expected.size || entries.some(name => !expected.has(name))) {
        throw new Error('Unexpected backup contents');
    }
    for (const file of [...databases, manifestName]) await requireFile(join(root, file));
    const files = await listMedia(root);
    const paths = [...databases, ...files];
    const manifest: Partial<Manifest> | null = JSON.parse(await readFile(join(root, manifestName), 'utf8'));
    const checksums = manifest?.files;
    if (manifest?.version !== 1 || !checksums || typeof checksums !== 'object' ||
        Object.keys(checksums).length !== paths.length || paths.some(path =>
            !Object.hasOwn(checksums, path) || typeof checksums[path] !== 'string' || !/^[a-f0-9]{64}$/.test(checksums[path]))) {
        throw new Error('Invalid backup manifest');
    }
    return { paths, files, checksums };
}

async function verifyFiles(root: string, paths: string[], checksums: Manifest['files']) {
    for (const path of paths) {
        if (await checksum(join(root, path)) !== checksums[path]) throw new Error(`Checksum mismatch for ${path}`);
    }
}

async function staging<T>(source: string, target: string, populate: (stage: string) => Promise<T>) {
    const absolute = resolve(target);
    const destination = join(await realpath(dirname(absolute)), basename(absolute));
    const fromSource = relative(source, destination);
    if (!fromSource || (!isAbsolute(fromSource) && fromSource !== '..' && !fromSource.startsWith(`..${sep}`))) {
        throw new Error('The destination must be outside the source directory');
    }
    if (await statIfPresent(destination)) throw new Error('The destination already exists');
    const stage = await mkdtemp(join(dirname(destination), `.${basename(destination)}.tmp-`));
    try {
        for (const dir of media) await mkdir(join(stage, dir), { mode: 0o700 });
        const result = await populate(stage);
        // Reserve the name exclusively before publishing the verified directory.
        await mkdir(destination, { mode: 0o700 });
        try {
            await rename(stage, destination);
        } catch (error) {
            await rmdir(destination).catch(() => undefined);
            throw error;
        }
        return result;
    } finally {
        await rm(stage, { recursive: true, force: true });
    }
}

export async function checkLocal(directory: string) {
    const source = await realpath(directory);
    const release = await acquireLocalLock(source);
    try {
        const scratch = await mkdtemp(join(tmpdir(), 'syngrisi-check-'));
        try {
            await copyDatabases(source, scratch);
            return inspectDatabases(scratch, await listMedia(source, true));
        } finally {
            await rm(scratch, { recursive: true, force: true });
        }
    } finally {
        await release();
    }
}

export async function backupLocal(directory: string, target: string) {
    const source = await realpath(directory);
    const release = await acquireLocalLock(source);
    try {
        return await staging(source, target, async stage => {
            await copyDatabases(source, stage);
            const files = await listMedia(source, true);
            for (const file of files) await copy(join(source, file), join(stage, file));
            const report = requireComplete(inspectDatabases(stage, files));
            const manifest: Manifest = { version: 1, files: {} };
            for (const path of [...databases, ...files]) manifest.files[path] = await checksum(join(stage, path));
            await writeFile(join(stage, manifestName), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
            await readBackup(stage);
            return report;
        });
    } finally {
        await release();
    }
}

export async function verifyLocalBackup(directory: string) {
    const root = await realpath(directory);
    const { paths, files, checksums } = await readBackup(root);
    await verifyFiles(root, paths, checksums);
    return requireComplete(inspectDatabases(root, files));
}

export async function restoreLocal(directory: string, target: string) {
    const source = await realpath(directory);
    const { paths, files, checksums } = await readBackup(source);
    return staging(source, target, async stage => {
        for (const path of paths) await copy(join(source, path), join(stage, path));
        await verifyFiles(stage, paths, checksums);
        return requireComplete(inspectDatabases(stage, files));
    });
}

async function run(command: string, source: string, target?: string) {
    if (source && command === 'check' && !target) {
        const report = await checkLocal(source);
        if (Object.values(report).some(items => items.length)) process.exitCode = 2;
        return report;
    }
    if (source && command === 'verify' && !target) return verifyLocalBackup(source);
    if (source && target && command === 'backup') return backupLocal(source, target);
    if (source && target && command === 'restore') return restoreLocal(source, target);
    throw new Error('Usage: localBackup check <local-dir> | backup <local-dir> <new-backup-dir> | verify <backup-dir> | restore <backup-dir> <new-local-dir>');
}

const entry = process.argv[1];
if (entry && existsSync(entry) && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
    const [command, source, target, ...extra] = process.argv.slice(2);
    run(extra.length ? '' : command, source, target).then(report => {
        console.log(JSON.stringify(report, null, 2));
    }).catch((error: Error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
