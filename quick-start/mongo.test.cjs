const assert = require('node:assert/strict')
const { execFileSync, fork } = require('node:child_process')
const { createHash, randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { isAbsolute, join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { test } = require('node:test')
const { chromium } = require('playwright')
const { PlaywrightDriver } = require('@syngrisi/playwright-sdk')
const { startSdkAdapter } = require('./sdk.cjs')

const storage = process.env.SY_TEST_STORAGE ?? 'mongoose'
const serverEntry = process.env.SY_TEST_SERVER_ENTRY

async function startServer(root, cleanup) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('SYNGRISI_')))
    env.SYNGRISI_APP_PORT = '3000'
    if (storage === 'local') {
        env.SYNGRISI_LOCAL_DIR = join(root, 'local-server')
    } else {
        const { MongoMemoryServer } = require('mongodb-memory-server-core')
        const dbPath = join(root, 'mongo')
        const imagePath = join(root, 'images')
        mkdirSync(dbPath)
        mkdirSync(imagePath)
        const db = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbPath } })
        cleanup.unshift(() => db.stop())
        Object.assign(env, {
            SYNGRISI_DB_URI: db.getUri('quick-start'),
            SYNGRISI_AUTH: 'false',
            SYNGRISI_IMAGES_PATH: imagePath + '/',
            SYNGRISI_DISABLE_FIRST_RUN: 'true',
            SYNGRISI_AI_TRIAGE_ENABLED: 'false',
        })
        if (storage === 'mikro-mongo') {
            env.SYNGRISI_TEST_MODE = 'true'
            env.SYNGRISI_VISUAL_DRIVER = storage
        }
    }

    // Allocate a free port on loopback while checking that local mode already binds there.
    const preload = join(root, 'loopback.cjs')
    writeFileSync(preload, `
        const { Server, Socket } = require('node:net')
        const local = Boolean(process.env.SYNGRISI_LOCAL_DIR)
        if (local) {
            Socket.prototype.connect = function () {
                throw Error('Local mode attempted an outbound connection')
            }
        }
        const listen = Server.prototype.listen
        Server.prototype.listen = function (port, ...args) {
            if (String(port) !== process.env.SYNGRISI_APP_PORT) return listen.call(this, port, ...args)
            if (local && args[0] !== '127.0.0.1') throw Error('Local mode must bind to loopback')
            this.once('listening', () => process.send(this.address().port))
            return local ? listen.call(this, 0, ...args) : listen.call(this, 0, '127.0.0.1', ...args)
        }
    `)
    const server = fork(serverEntry ?? require.resolve('@syngrisi/syngrisi'), [], {
        cwd: root,
        env,
        execArgv: ['--require', preload],
        silent: true,
    })
    let output = ''
    for (const stream of [server.stdout, server.stderr]) {
        stream.on('data', chunk => { output = (output + chunk).slice(-12000) })
    }
    const closed = once(server, 'close')
    cleanup.unshift(async () => {
        if (server.exitCode === null && server.signalCode === null) server.kill()
        await closed
    })
    const port = await Promise.race([
        once(server, 'message').then(([port]) => port),
        closed.then(([code]) => { throw Error(`Server exited (${code}): ${output}`) }),
        delay(15000, undefined, { ref: false }).then(() => { throw Error(`Server did not listen: ${output}`) }),
    ])
    return { url: `http://127.0.0.1:${port}/` }
}

function git(cwd, ...args) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
    env.GIT_CONFIG_NOSYSTEM = '1'
    env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
    return execFileSync('git', args, { cwd, env, stdio: 'pipe', encoding: 'utf8' })
}

async function withCheck(page, connection, options, useResult = result => result) {
    const { name, png, identity } = options
    const driver = new PlaywrightDriver({ page, ...connection })
    const started = await driver.startTestSession({ params: {
        test: 'Baseline handoff', run: 'Baseline handoff', runident: randomUUID(), suite: 'Smoke',
        app: identity.app, branch: identity.branch, browserName: identity.browserName, os: identity.os,
    } })
    assert.ok(started._id)
    try {
        const result = await driver.check({ checkName: name, imageBuffer: png, params: {
            viewport: identity.viewport, autoAccept: false,
        } })
        return await useResult(result, driver)
    } finally {
        await driver.stopTestSession()
    }
}

test(`Ten Quick Start Git baselines can be replayed and accepted on a clean ${storage} server`, { timeout: 120_000 }, async t => {
    assert.ok(['local', 'mikro-mongo', 'mongoose'].includes(storage), `Unsupported SY_TEST_STORAGE: ${storage}`)
    if (serverEntry !== undefined) assert.ok(isAbsolute(serverEntry), 'SY_TEST_SERVER_ENTRY must be an absolute path')
    const root = mkdtempSync(join(tmpdir(), 'syngrisi-handoff-'))
    const cleanup = [() => rmSync(root, { recursive: true, force: true })]
    t.after(async () => {
        for (const action of cleanup) await action()
    })
    const source = join(root, 'source')
    const clone = join(root, 'clone')
    mkdirSync(source)
    const browser = await chromium.launch({ headless: true })
    cleanup.unshift(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 320, height: 160 } })
    await page.setContent('<body style="background: white"><h1>Syngrisi</h1></body>')
    await page.evaluate(() => document.fonts.ready)
    await page.locator('h1').evaluate(element => { element.style.visibility = 'hidden' })
    const changed = await page.screenshot()
    await page.locator('h1').evaluate(element => { element.style.visibility = 'visible' })
    const identity = { viewport: '320x160', browserName: 'chromium', os: process.platform, app: 'Demo', branch: 'main' }
    const samples = []
    for (let index = 0; index < 10; index++) {
        const color = index === 0 ? 'white' : `hsl(${index * 36} 65% 80%)`
        await page.evaluate(color => { document.body.style.background = color }, color)
        samples.push({ name: `screen-${index}`, png: await page.screenshot(), identity })
    }

    const seed = await startSdkAdapter({ root: source, seed: true })
    try {
        for (const sample of samples) {
            assert.deepEqual((await withCheck(page, seed, sample)).status, ['new'], sample.name)
        }
    } finally {
        await seed.close()
    }
    const template = join(root, 'git-template')
    mkdirSync(template)
    git(source, 'init', '--quiet', `--template=${template}`)
    git(source, 'add', '.syngrisi')
    git(source, '-c', 'user.name=Syngrisi Smoke', '-c', 'user.email=smoke@example.test',
        '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Approve demo baselines')
    git(root, 'clone', '--quiet', '--no-hardlinks', source, clone)
    assert.equal(existsSync(join(clone, '.syngrisi', 'state.sqlite')), false)
    const manifest = JSON.parse(readFileSync(join(clone, '.syngrisi', 'baselines.json'), 'utf8'))
    assert.equal(manifest.version, 2)
    assert.deepEqual(manifest.baselines.map(entry => entry.name).sort(), samples.map(sample => sample.name))
    assert.equal(new Set(manifest.baselines.map(entry => entry.sha256)).size, samples.length)
    const approved = manifest.baselines.map(entry => {
        assert.deepEqual(entry.sdkIdentity, identity)
        assert.match(entry.sha256, /^[a-f0-9]{64}$/)
        const png = readFileSync(join(clone, '.syngrisi', 'baselines', entry.sha256 + '.png'))
        assert.equal(createHash('sha256').update(png).digest('hex'), entry.sha256)
        return { name: entry.name, png, identity: entry.sdkIdentity }
    })

    const tracked = git(clone, 'ls-files', '-z').split('\0').filter(Boolean)
    assert.deepEqual(tracked.sort(), [
        '.syngrisi/.gitignore', '.syngrisi/baselines.json',
        ...manifest.baselines.map(entry => '.syngrisi/baselines/' + entry.sha256 + '.png'),
    ].sort())

    const cloned = await startSdkAdapter({ root: clone })
    try {
        for (const sample of samples) {
            assert.deepEqual((await withCheck(page, cloned, sample)).status, ['passed'], sample.name)
        }
    } finally {
        await cloned.close()
    }

    const local = await startSdkAdapter({ root: clone })
    cleanup.unshift(() => local.close())
    const server = await startServer(root, cleanup)
    const migrate = (...args) => {
        const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('SYNGRISI_')))
        const output = execFileSync(process.execPath, [join(__dirname, 'syngrisi'), 'migrate', '--url', server.url, ...args],
            { cwd: clone, env, encoding: 'utf8', stdio: 'pipe' })
        return JSON.parse(output).rows
    }
    const countChecks = async () => {
        const response = await fetch(new URL('v1/checks?limit=1', server.url))
        assert.equal(response.status, 200)
        return (await response.json()).totalResults
    }
    const preview = migrate()
    assert.equal(await countChecks(), 0)
    assert.equal(preview.length, approved.length)
    assert.ok(preview.every(row => row.status === 'missing'))
    const imported = new Map(migrate('--apply').map(row => {
        assert.equal(row.status, 'imported')
        assert.ok(row.snapshotId)
        return [row.name, row.snapshotId]
    }))
    assert.ok(migrate('--apply').every(row => row.status === 'identical'))
    assert.equal(await countChecks(), samples.length)
    // A conflict anywhere must block the entire batch, including a missing first row.
    const manifestPath = join(clone, '.syngrisi', 'baselines.json')
    const extra = { ...manifest.baselines[0], name: 'pending-import' }
    const conflict = { ...manifest.baselines[0], sha256: manifest.baselines[1].sha256 }
    writeFileSync(manifestPath, JSON.stringify({ version: 2, baselines: [extra, conflict] }))
    assert.throws(() => migrate('--apply'), error => {
        assert.equal(error.status, 1)
        const plan = JSON.parse(error.stdout)
        assert.equal(plan.blocked, true)
        assert.deepEqual(plan.rows.map(row => row.status), ['missing', 'conflict'])
        return true
    })
    assert.equal(await countChecks(), samples.length)
    writeFileSync(manifestPath, JSON.stringify({ version: 1, baselines: [{ name: extra.name, sha256: extra.sha256 }] }))
    assert.throws(() => migrate(), error => error.status === 2 && error.stderr.includes('Name-only baselines'))
    const scope = ['--app', identity.app, '--branch', identity.branch, '--browser', identity.browserName,
        '--os', identity.os, '--viewport', identity.viewport]
    assert.equal(migrate(...scope)[0].status, 'missing')
    assert.equal(migrate(...scope, '--apply')[0].status, 'imported')
    assert.equal(migrate(...scope)[0].status, 'identical')
    writeFileSync(manifestPath, JSON.stringify(manifest))
    assert.equal(new Set(imported.values()).size, samples.length)
    for (const sample of samples) {
        assert.deepEqual((await withCheck(page, local, sample)).status, ['passed'], sample.name)
        const result = await withCheck(page, server, sample)
        assert.deepEqual([result.status].flat(), ['passed'], sample.name)
        assert.equal(result.baselineId, imported.get(sample.name), sample.name)
    }
    t.diagnostic(`${samples.length}/${samples.length} baselines passed after a Git clone, Quick Start restart and ${storage} replay`)

    const [options] = samples
    const variants = [
        ['same PNG', options, 'passed'],
        ['visible change', { ...options, png: changed }, 'failed'],
        ['restored PNG', options, 'passed'],
        ['name', { ...options, name: 'other screen' }, 'new'],
        ...Object.entries({
            viewport: '640x160', browserName: 'firefox', os: 'other-os', app: 'Other demo', branch: 'feature',
        }).map(([field, value]) => [field, { ...options, identity: { ...options.identity, [field]: value } }, 'new']),
    ]
    for (const [label, input, status] of variants) {
        for (const [target, connection] of [['Quick Start', local], [storage, server]]) {
            const result = await withCheck(page, connection, input)
            assert.deepEqual([result.status].flat(), [status], `${target}: ${label}`)
            if (connection === server && status !== 'new') assert.equal(result.baselineId, imported.get(input.name), label)
        }
        t.diagnostic(`${label}: ${status} on both targets`)
    }
})
