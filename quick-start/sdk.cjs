const { randomBytes, randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { createServer } = require('node:http')
const { check } = require('./local.cjs')

const host = '127.0.0.1'
const keyHeader = 'x-syngrisi-local-key'
const maxBodyBytes = 20 * 1024 * 1024
const startPath = '/v1/client/startSession'
const checkPath = '/v1/client/createCheck'
const stopPath = /^\/v1\/client\/stopSession\/([a-f0-9]{24})$/
const sessionFields = new Set([
    'name', 'run', 'suite', 'runident', 'viewport', 'browser', 'browserVersion', 'os',
    'app', 'tags', 'branch', 'commit',
])
const checkFields = new Set([
    'name', 'testid', 'file', 'hashcode', 'viewport', 'browserName', 'browserVersion',
    'browserFullVersion', 'os', 'appName', 'branch', 'suitename',
])

async function readForm(req, fields) {
    const contentType = req.headers['content-type']
    if (!contentType?.startsWith('multipart/form-data;')) {
        throw new Error('Expected an SDK multipart request')
    }

    const chunks = []
    let size = 0
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > maxBodyBytes) {
            req.resume()
            throw new Error('SDK request exceeds 20 MiB')
        }
        chunks.push(chunk)
    }
    const form = await new Request('http://localhost', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: Buffer.concat(chunks, size),
    }).formData()
    const data = Object.create(null)
    for (const [field, value] of form) {
        if (!fields.has(field)) throw new Error(`Unsupported local SDK field: ${field}`)
        if (Object.hasOwn(data, field)) throw new Error(`Duplicate SDK field: ${field}`)
        if (field !== 'file' && typeof value !== 'string') {
            throw new Error(`Expected text SDK field: ${field}`)
        }
        data[field] = value
    }
    return data
}

async function startSdkAdapter({ root, seed = false }) {
    if (typeof root !== 'string' || !root.trim()) throw new Error('A local project root is required')
    if (typeof seed !== 'boolean') throw new Error('seed must be a boolean')

    const token = randomUUID()
    const sessions = new Map()
    const server = createServer({ requestTimeout: 30_000 }, async (req, res) => {
        function send(code, body) {
            res.writeHead(code, { 'content-type': 'application/json' })
            res.end(JSON.stringify(body))
        }

        if (req.headers.host !== `${host}:${server.address()?.port}` ||
            req.headers.origin || req.headers[keyHeader] !== token) {
            send(403, { error: 'The local SDK adapter requires its private SDK header' })
            return
        }

        const stop = stopPath.exec(req.url)
        if (req.method !== 'POST' || (!stop && req.url !== startPath && req.url !== checkPath)) {
            send(404, { error: 'The local SDK adapter supports only start, check and stop' })
            return
        }

        try {
            if (req.url === startPath) {
                const data = await readForm(req, sessionFields)
                const id = randomBytes(12).toString('hex')
                sessions.set(id, data)
                send(200, { _id: id })
                return
            }

            if (stop) {
                await readForm(req, new Set())
                if (!sessions.delete(stop[1])) throw new Error('Unknown local SDK session')
                send(200, { _id: stop[1] })
                return
            }

            const data = await readForm(req, checkFields)
            const session = sessions.get(data.testid)
            if (!session) throw new Error('Unknown local SDK session')
            if (!data.name?.trim() || data.name.length > 500) throw new Error('Invalid local check name')
            if (!data.file) {
                send(200, { status: 'requiredFileData' })
                return
            }
            if (!(data.file instanceof File)) throw new Error('Expected an SDK PNG upload')
            const png = Buffer.from(await data.file.arrayBuffer())
            if (!sessions.has(data.testid)) throw new Error('Unknown local SDK session')

            const sdkIdentity = {
                viewport: data.viewport || session.viewport,
                browserName: data.browserName || session.browser,
                os: data.os || session.os,
                app: data.appName || session.app,
                branch: data.branch || session.branch,
            }
            if (!/^\d+x\d+$/.test(sdkIdentity.viewport)) throw new Error('Invalid SDK baseline viewport')
            const [width, height] = sdkIdentity.viewport.split('x').map(Number)
            const metadata = {
                browserName: sdkIdentity.browserName,
                browserVersion: data.browserFullVersion || data.browserVersion || session.browserVersion,
                os: sdkIdentity.os,
                viewport: width > 0 && height > 0 ? { width, height } : undefined,
            }
            const result = check({ root, name: data.name, png, metadata, sdkIdentity, approve: seed ? 'initial' : false })
            // A status array prevents the SDK from adding a link to the full server UI.
            send(200, {
                _id: randomBytes(12).toString('hex'),
                name: data.name,
                status: [result.status === 'approved' ? 'new' : result.status],
                findings: result.findings,
            })
        } catch (error) {
            // The SDK preserves application errors from JSON responses with HTTP 200.
            send(200, { error: true, errorMsg: error.message })
        }
    })

    server.listen(0, host)
    await once(server, 'listening')
    return {
        url: `http://${host}:${server.address().port}/`,
        headers: { [keyHeader]: token },
        close: () => new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve())
        }),
    }
}

module.exports = { startSdkAdapter }
