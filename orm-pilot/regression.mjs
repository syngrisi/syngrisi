// Exercise the built UI and server with isolated databases. Never inherit a target server.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MongoMemoryServer } from 'mongodb-memory-server-core'

const pilot = dirname(fileURLToPath(import.meta.url))
const quick = resolve(pilot, '../quick-start')
const entry = resolve(process.argv[2] ?? join(pilot, '../packages/syngrisi/dist/server/server.js'))
const server = resolve(dirname(entry), '../..')
const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/^(SYNGRISI_|SY_TEST_|VISUAL_SMOKE_(REPLICA|BROWSER))/.test(name)))
const completed = []

async function run(name, cwd, args, extra = {}) {
    console.log('\n▶ ' + name)
    const child = spawn(process.execPath, args, { cwd, env: { ...environment, ...extra }, stdio: 'inherit' })
    const [code, signal] = await once(child, 'close')
    if (code !== 0) throw Error(name + ' failed (' + (signal ?? code) + ')')
    completed.push(name)
}

for (const file of [entry, join(server, 'mvc/views/react/index2/index.html')]) {
    if (!existsSync(file)) throw Error('Build the server and UI first. Missing ' + file)
}

await run('Two-engine contracts', pilot, ['--import', 'tsx', '--test', '--test-concurrency=1', '*.test.mjs'])
const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
try {
    await run('Server unit tests', server, [fileURLToPath(import.meta.resolve('tsx/cli')), '--test',
        '--test-concurrency=1', 'src/server/**/*.test.ts'], {
        SYNGRISI_USER_DETAILS_TEST_MONGO_URI: mongo.getUri(),
        SYNGRISI_SESSION_TEST_MONGO_URI: mongo.getUri(),
        SYNGRISI_MONGO_STORAGE_TEST_URI: mongo.getUri(),
        SYNGRISI_DB_URI: mongo.getUri('SyngrisiRegressionTest'), SYNGRISI_TEST_MODE: 'true',
    })
} finally {
    await mongo.stop()
}
await run('Settings and restart', pilot, ['server-smoke.mjs', entry])
await run('Review, browser, recovery and cleanup', pilot, ['cycle-smoke.mjs', entry], { VISUAL_SMOKE_BROWSER: '1' })
await run('MongoDB replica set', pilot, ['cycle-smoke.mjs', entry, 'mikro-mongo'], { VISUAL_SMOKE_REPLICA: '1' })
await run('Concurrent visual reads and writes', pilot, ['scale.mjs', entry, '10000', 'both', '1', 'mixed'])
await run('Offline backup and crash recovery', pilot, ['--import', 'tsx', 'backup-smoke.mjs', entry,
    join(dirname(entry), 'lib/localBackup.js')])
await run('Housekeeping and storage boundaries', pilot, ['housekeeping-smoke.mjs', entry])
await run('Quick Start', quick, ['--test', '--test-concurrency=1', 'cli.test.cjs', 'git.test.cjs',
    'open.test.cjs', 'local.test.cjs', 'report.test.cjs', '../scripts/adoption-diagnose.test.cjs'])
await run('Quick Start browser', quick, ['--test', '--test-concurrency=1',
    'capture.test.cjs', 'url.test.cjs', 'url-errors.test.cjs', 'review.test.cjs'])
for (const storage of ['mongoose', 'mikro-mongo', 'local']) {
    await run('Git handoff to ' + storage, quick, ['--test', 'mongo.test.cjs'], {
        SY_TEST_SERVER_ENTRY: entry, SY_TEST_STORAGE: storage,
        NODE_PATH: [join(pilot, 'node_modules'), environment.NODE_PATH].filter(Boolean).join(delimiter),
    })
}
console.log('\nNode ' + process.version + ' passed ' + completed.length + ' groups')
