const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { createServer } = require('node:http')
const { mkdtempSync, readdirSync, rmSync } = require('node:fs')
const { once } = require('node:events')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const execFileAsync = promisify(execFile)

const launcher = join(__dirname, 'syngrisi')

function temporaryProject(t) {
    const root = mkdtempSync(join(tmpdir(), 'syngrisi url errors '))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    return root
}

async function run(root, ...args) {
    try {
        const result = await execFileAsync(process.execPath, [launcher, ...args], {
            cwd: root, encoding: 'utf8', timeout: 30000,
        })
        return { status: 0, stdout: result.stdout, stderr: result.stderr }
    } catch (error) {
        return { status: error.code, stdout: error.stdout, stderr: error.stderr }
    }
}

test('URL CLI rejects malformed options and invalid addresses without creating local state', async t => {
    const root = temporaryProject(t)
    const { captureUrl } = require('./url.cjs')
    await assert.rejects(captureUrl(['file:///tmp/page.html']), /absolute HTTP or HTTPS URL/)
    const cases = [
        { args: ['http://'], message: /absolute HTTP or HTTPS URL/ },
        { args: ['http://user:secret@127.0.0.1'], message: /URL credentials are not supported/ },
        { args: ['http://127.0.0.1', '--unknown', 'value'], message: /Expected --name or --viewport/ },
        { args: ['http://127.0.0.1', '--name'], message: /one value for --name/ },
        { args: ['http://127.0.0.1', '--viewport', '0x720'], message: /viewport WxH/ },
        { args: ['http://127.0.0.1', '--viewport', '5000x1000'], message: /viewport WxH/ },
        { args: ['http://127.0.0.1', '--no-open', '--no-open'], message: /at most once/ },
    ]

    for (const { args, message } of cases) {
        const result = await run(root, ...args)
        assert.equal(result.status, 2, `${args.join(' ')}\n${result.stderr}`)
        assert.match(result.stderr, message)
        assert.deepEqual(readdirSync(root), [])
    }
})

test('unreachable URL and HTTP error exit without saving a check or initializing state', async t => {
    const root = temporaryProject(t)
    const server = createServer((_request, response) => response.writeHead(503).end('fixture unavailable'))
    t.after(() => server.listening && new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const failingUrl = `http://127.0.0.1:${server.address().port}/unavailable`

    const httpFailure = await run(root, failingUrl, '--no-open')
    assert.equal(httpFailure.status, 2, httpFailure.stderr)
    assert.match(httpFailure.stderr, /HTTP 503/)
    assert.deepEqual(readdirSync(root), [])

    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    const unreachable = await run(root, failingUrl, '--no-open')
    assert.equal(unreachable.status, 2, unreachable.stderr)
    assert.match(unreachable.stderr, /Could not load the URL/)
    assert.deepEqual(readdirSync(root), [])
})
