import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { MongoMemoryServer } from 'mongodb-memory-server-core'

const entryDir = await realpath(resolve(process.argv[2] ?? fileURLToPath(new URL('../packages/syngrisi/dist/tasks', import.meta.url))))
const root = await mkdtemp(join(tmpdir(), 'syngrisi-housekeeping-cli-'))
const offline = join(root, 'offline.cjs')
const visualTasks = [
    ['cli/handle-orphan-files.cli.js', '--execute'],
    ['cli/handle-orphan-snapshots.cli.js', '--execute'],
    ['cli/handle-old-checks.cli.js', '--remove'],
    ['cli/handle-old-baselines.cli.js', '--remove'],
    ['cli/handle-database-consistency.cli.js', '--clean'],
]

await writeFile(offline, `
    require('node:net').Socket.prototype.connect = () => {
        throw new Error('Unexpected network attempt from guarded CLI')
    }
`)

async function run(cwd, command, args = [], variables = {}, rejectNetworking = false) {
    const nodeArgs = rejectNetworking ? ['--require', offline] : []
    const child = spawn(process.execPath, [...nodeArgs, join(entryDir, command), ...args], {
        cwd,
        env: { PATH: process.env.PATH, NODE_ENV: 'test', SYNGRISI_LOG_LEVEL: 'error', ...variables },
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk })
    child.stdin.end()
    const timer = setTimeout(() => child.kill('SIGKILL'), 12000)
    const [status, signal] = await once(child, 'close').finally(() => clearTimeout(timer))
    assert.equal(signal, null, command + '\n' + output)
    return { status, output }
}

async function fixture(directory) {
    await mkdir(join(directory, 'images'), { recursive: true })
    const file = join(directory, 'visual.sqlite')
    const db = new DatabaseSync(file)
    try {
        db.exec("CREATE TABLE vrssnapshots (filename TEXT); INSERT INTO vrssnapshots VALUES ('snapshot.png')")
    } finally {
        db.close()
    }
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAEElEQVR4nGNgGAWjYBTAAAADEAABPywr7AAAAABJRU5ErkJggg==', 'base64')
    await writeFile(join(directory, 'images', 'snapshot.png'), image)
    return { file, image }
}

let mongo
try {
    for (const mode of ['local', 'visual-sqlite', 'settings-sqlite']) {
        const cwd = join(root, mode)
        const data = join(cwd, 'data')
        const { file, image } = await fixture(data)
        const settings = join(data, 'settings.sqlite')
        const db = new DatabaseSync(settings)
        db.close()
        const state = await Promise.all([readFile(file), readFile(settings)])
        const env = mode === 'local' ? { SYNGRISI_LOCAL_DIR: data } : {
            SYNGRISI_IMAGES_PATH: join(data, 'images'),
            SYNGRISI_VISUAL_SQLITE_FILE: file,
            SYNGRISI_SETTINGS_SQLITE_FILE: settings,
        }
        if (mode !== 'local') {
            const driver = mode === 'visual-sqlite' ? 'VISUAL' : 'SETTINGS'
            await writeFile(join(cwd, '.env'), `SYNGRISI_${driver}_DRIVER=mikro-sqlite\n`)
        }
        const originalDir = await readdir(cwd)
        const originalData = await readdir(data)
        if (mode !== 'settings-sqlite') {
            for (const [command, arg] of visualTasks) {
                const result = await run(cwd, command, [arg], env, true)
                assert.equal(result.status, 1, result.output)
                assert.match(result.output, /requires MongoDB visual storage/)
                assert.doesNotMatch(result.output, /Unexpected network attempt|Are you sure/)
            }
            const help = await run(cwd, 'cli/handle-orphan-files.cli.js', ['--help'], env, true)
            assert.equal(help.status, 0, help.output)
            assert.match(help.output, /Usage: handle-orphan-files/)
        }
        for (const command of ['backup.js', 'restore.js']) {
            const result = await run(cwd, command, [], env, true)
            assert.equal(result.status, 1, result.output)
            assert.match(result.output, /require MongoDB visual and settings storage/)
            assert.doesNotMatch(result.output, /Unexpected network attempt|Enter the|Continue\?/)
        }
        assert.deepEqual(await readdir(cwd), originalDir)
        assert.deepEqual(await readdir(data), originalData)
        assert.deepEqual(await readFile(join(data, 'images', 'snapshot.png')), image)
        assert.deepEqual(await Promise.all([readFile(file), readFile(settings)]), state)
    }

    mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
    const cwd = join(root, 'mongo')
    const data = join(cwd, 'data')
    const { file, image } = await fixture(data)
    const env = { SYNGRISI_DB_URI: mongo.getUri('HousekeepingCli'), SYNGRISI_IMAGES_PATH: join(data, 'images') }
    for (const drivers of [{}, { SYNGRISI_VISUAL_DRIVER: 'mikro-mongo' }, { SYNGRISI_SETTINGS_DRIVER: 'mikro-sqlite' }]) {
        const result = await run(cwd, 'cli/handle-orphan-files.cli.js', ['--dry-run'], { ...env, ...drivers })
        assert.equal(result.status, 0, result.output)
        assert.match(result.output, /Orphan files \(not referenced\)\s+\| 1/)
    }
    assert.deepEqual(await readFile(join(data, 'images', 'snapshot.png')), image)
    const logs = await run(cwd, 'cli/remove-old-logs.cli.js', ['--days', '120'], {
        ...env, SYNGRISI_VISUAL_DRIVER: 'mikro-sqlite', SYNGRISI_VISUAL_SQLITE_FILE: file,
    })
    assert.equal(logs.status, 0, logs.output)
    assert.match(logs.output, /count of documents to be removed/)

    await mkdir(join(cwd, 'backups', 'sample'), { recursive: true })
    for (const command of ['backup.js', 'restore.js']) {
        const normal = await run(cwd, command, [], env, true)
        assert.match(normal.output, /Enter the Backup Folder/)
        assert.doesNotMatch(normal.output, /require MongoDB visual and settings storage|Unexpected network attempt/)
    }
    console.log('Housekeeping CLI smoke OK (SQLite guards, untouched files, Mongo tasks and backup prompts)')
} finally {
    await mongo?.stop()
    await rm(root, { recursive: true, force: true })
}
