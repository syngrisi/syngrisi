const { parseArgs } = require('node:util')
const { join } = require('node:path')
const { lstatSync, readFileSync } = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const { SyngrisiApi } = require('@syngrisi/core-api')
const { readManifest, decode, digest } = require('./local.cjs')

const sha512 = bytes => createHash('sha512').update(bytes).digest('hex')
const fields = ['app', 'branch', 'browserName', 'os', 'viewport']

function image(entry) {
    const file = join('.syngrisi', 'baselines', entry.sha256 + '.png')
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size > 16000000) throw Error('Expected a local PNG up to 16 MB')
    const png = readFileSync(file)
    if (digest(png) !== entry.sha256) throw Error('Baseline checksum mismatch: ' + entry.name)
    return png
}

function readEntries(options) {
    if (lstatSync('.syngrisi', { throwIfNoEntry: false })?.isDirectory() !== true) throw Error('Expected a local .syngrisi directory')
    const { baselines } = readManifest(join('.syngrisi', 'baselines.json'))
    if (!baselines.length) throw Error('No approved baselines in .syngrisi/baselines.json')
    if (!lstatSync(join('.syngrisi', 'baselines')).isDirectory()) throw Error('Expected a local baselines directory')
    const keys = new Set()
    return baselines.map(entry => {
        const source = entry.sdkIdentity || { ...options, browserName: options.browser }
        const identity = { name: entry.name }
        for (const field of fields) {
            if (!source[field]?.trim()) throw Error('Name-only baselines need --app --branch --browser --os --viewport')
            identity[field] = source[field]
        }
        if (!/^[1-9]\d*x[1-9]\d*$/.test(identity.viewport)) throw Error('Expected a viewport like 1280x720')
        const key = JSON.stringify(identity)
        if (keys.has(key)) throw Error('Duplicate target identity: ' + key)
        keys.add(key)
        const png = image(entry)
        decode(png)
        return { entry, identity, hashCode: sha512(png) }
    })
}

async function inspect(target, headers, item) {
    const url = new URL('v1/client/baselines', target)
    url.search = new URLSearchParams({
        filter: JSON.stringify(item.identity), populate: 'snapshootId', sortBy: 'createdDate:desc', limit: '1',
    })
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw Error('Baseline lookup failed: HTTP ' + response.status)
    const data = await response.json()
    // Syngrisi returns {} when the application has never been created.
    if (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === 0) return 'missing'
    if (!Array.isArray(data?.results)) throw Error('Unexpected baseline response')
    if (!data.results.length && data.totalResults === 0) return 'missing'
    const current = data.results[0]
    return current?.markedAs === 'accepted' && current.snapshootId?.imghash === item.hashCode
        ? 'identical' : 'conflict'
}

async function submit(api, item, runident, lookup) {
    const { identity, entry, hashCode } = item
    const version = String(entry.metadata?.browserVersion || 'unknown')
    const params = { ...identity, suite: 'Quick Start', browserVersion: version.split('.')[0] || version, browserFullVersion: version }
    const png = image(entry)
    const session = await api.startSession({ ...params, browser: identity.browserName, run: 'Baseline import', runident })
    if (!session?._id) throw Error('Cannot start import session')
    try {
        const check = await api.coreCheck(png, { ...params, testId: session._id, hashCode })
        if (!check?._id || !check.actualSnapshotId || [check.status].flat()[0] !== 'new') {
            throw Error('Expected a new check. Inspect the target branch and its fallback before retrying.')
        }
        if (await lookup(item) !== 'missing') throw Error('Target changed during import. No approval sent.')
        const accepted = await api.acceptCheck(check._id, check.actualSnapshotId)
        if (accepted?.markedAs !== 'accepted' || await lookup(item) !== 'identical') {
            throw Error('Could not verify the accepted baseline. Run preview again.')
        }
        return check.actualSnapshotId
    } finally {
        const stopped = await api.stopSession(session._id)
        if (stopped?.error) throw Error('Cannot close import session. Recheck the target before retrying.')
    }
}

async function run(args) {
    const string = { type: 'string' }
    const { values } = parseArgs({ args, options: {
        url: string, apply: { type: 'boolean' }, app: string, branch: string, browser: string, os: string, viewport: string,
    } })
    if (!values.url) throw Error('Specify the Syngrisi server with --url URL')
    const target = new URL(values.url)
    if (target.username || target.password || target.search || target.hash ||
        !['https:', 'http:'].includes(target.protocol)) throw Error('Expected a plain HTTP(S) server URL')
    if (!target.pathname.endsWith('/')) target.pathname += '/'
    const apiKey = process.env.SYNGRISI_API_KEY
    const headers = {}
    if (apiKey) headers.apikey = sha512(apiKey)
    if (process.env.SYNGRISI_AUTH_TOKEN) headers.Authorization = 'Bearer ' + process.env.SYNGRISI_AUTH_TOKEN
    const lookup = item => inspect(target, headers, item)
    const items = readEntries(values)
    const rows = []
    for (const item of items) {
        rows.push({ ...item.identity, sha256: item.entry.sha256, status: await lookup(item) })
    }
    const blocked = rows.some(row => row.status === 'conflict')
    const report = { target: target.href, apply: !!values.apply, blocked, rows }
    if (blocked) process.exitCode = 1
    if (values.apply && !blocked) {
        const api = new SyngrisiApi({ url: target.href, apiKey })
        const runident = randomUUID()
        for (const [index, item] of items.entries()) {
            const row = rows[index]
            if (row.status === 'identical') continue
            if (await lookup(item) !== 'missing') throw Error('Target changed. Run preview again.')
            console.error('Importing ' + JSON.stringify(item.identity))
            row.snapshotId = await submit(api, item, runident, lookup)
            row.status = 'imported'
        }
    }
    console.log(JSON.stringify(report, null, 2))
}

module.exports = { run }
