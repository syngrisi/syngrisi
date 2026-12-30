const fs = require('node:fs')
const { join } = require('node:path')
const { createServer } = require('node:http')
const { randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { check, atomicWrite, directory, digest, decode, readManifest } = require('./local.cjs')
const { writeReport, renderReport } = require('./report.cjs')

const runs = join('.syngrisi', 'runs')
const latest = join(runs, 'latest')

function save(sample, result) {
    directory(runs)
    const id = randomUUID()
    result.approvalId = id
    const baseline = result.baselinePng ? digest(result.baselinePng) : null
    const data = {
        name: sample.name, metadata: sample.metadata, png: sample.png.toString('base64'),
        sha256: digest(sample.png), baseline, result,
    }
    result.report = writeReport(sample, result)
    atomicWrite(join(runs, id + '.json'), JSON.stringify(data))
    atomicWrite(latest, id)
}

function read(file) {
    if (!fs.lstatSync(file).isFile()) throw Error('Expected a report file')
    return fs.readFileSync(file)
}

function load(id) {
    if (!fs.lstatSync('.syngrisi', { throwIfNoEntry: false })?.isDirectory() ||
        !fs.lstatSync(runs, { throwIfNoEntry: false })?.isDirectory()) {
        throw Error('No reports here. Run syngrisi check first.')
    }
    id ??= read(latest).toString()
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid report ID')
    const { name, metadata, png, sha256, baseline, result } = JSON.parse(read(join(runs, id + '.json')))
    const bytes = Buffer.from(png, 'base64')
    if (digest(bytes) !== sha256 || result.approvalId !== id || result.name !== name) throw Error('Invalid report data')
    decode(bytes)
    let baselinePng = null
    if (baseline !== null) {
        if (!/^[a-f0-9]{64}$/.test(baseline)) throw Error('Invalid reference')
        baselinePng = read(join('.syngrisi', 'baselines', baseline + '.png'))
        if (digest(baselinePng) !== baseline) throw Error('Invalid reference checksum')
    }
    return { sample: { name, metadata, png: bytes }, result: { ...result, baselinePng }, baseline }
}

function approve(id) {
    const { sample, baseline } = load(id)
    return check({ ...sample, approve: true, expectedBaseline: baseline })
}

async function serve(id, onListening) {
    const { sample, result, baseline } = load(id)
    const route = '/' + randomUUID()
    const action = route + '/approve'
    // Saved comparisons are immutable. Another review process may have approved this capture.
    const pending = result.status === 'new' || result.status === 'failed'
    const current = pending && readManifest(join('.syngrisi', 'baselines.json')).baselines
        .find(entry => entry.name === sample.name && !entry.sdkIdentity)
    let approved = Boolean(current && current.sha256 === digest(sample.png))
    if (approved && digest(read(join('.syngrisi', 'baselines', current.sha256 + '.png'))) !== current.sha256) {
        throw Error('Invalid reference checksum')
    }
    let html = renderReport(sample, approved ? { ...result, status: 'approved' } : result, action)
    const server = createServer((req, res) => {
        const host = '127.0.0.1:' + server.address().port
        function send(status, data) {
            res.writeHead(status, {
                'Content-Type': typeof data === 'string' ? 'text/html; charset=utf-8' : 'application/json',
                'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
            })
            res.end(typeof data === 'string' ? data : JSON.stringify(data))
        }
        if (req.headers.host !== host) return send(403, {})
        if (req.method === 'GET' && req.url === route) return send(200, html)
        if (req.method !== 'POST' || req.url !== action) return send(404, {})
        if (req.headers.origin !== 'http://' + host || !req.headers['content-type']?.startsWith('application/json')) {
            return send(403, {})
        }
        if (approved) return send(409, { error: 'Already approved' })
        try {
            const saved = check({ ...sample, approve: true, expectedBaseline: baseline })
            approved = true
            html = renderReport(sample, { ...result, status: 'approved' })
            return send(200, saved)
        } catch (error) {
            return send(409, { error: error.message })
        }
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port + route
    console.log(url)
    console.error('Local report. Stop with Ctrl+C.')
    onListening?.(url)
    return server
}

module.exports = { save, approve, serve }
