const assert = require('node:assert/strict')
const { once } = require('node:events')
const { createServer } = require('node:http')
const { test } = require('node:test')
const { captureUrl } = require('./url.cjs')

test('validates URL capture arguments before launching a browser', async () => {
    await assert.rejects(captureUrl([]), /absolute HTTP or HTTPS/)
    await assert.rejects(captureUrl(['file:///tmp/index.html']), /absolute HTTP or HTTPS/)
    await assert.rejects(captureUrl(['http://user:secret@localhost']), /^Error: URL credentials are not supported$/)
    await assert.rejects(captureUrl(['http://localhost', '--name']), /one value for --name/)
    await assert.rejects(captureUrl(['http://localhost', '--name', 'a', '--name', 'b']), /one value for --name/)
    await assert.rejects(captureUrl(['http://localhost', '--name', ' ']), /check name/)
    await assert.rejects(captureUrl(['http://localhost', '--viewport', '0x400']), /viewport WxH/)
    await assert.rejects(captureUrl(['http://localhost', '--viewport', '4000x2000']), /viewport WxH/)
})

test('captures a local URL using a stable name and viewport', async t => {
    const server = createServer((request, response) => {
        if (request.url.startsWith('/missing')) {
            response.writeHead(404).end()
            return
        }
        response.writeHead(200, { 'Content-Type': 'text/html' }).end(
            '<!doctype html><title>Fixture</title><h1>Compare this page</h1>',
        )
    })
    t.after(() => new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
    }))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = `http://127.0.0.1:${server.address().port}`

    const first = await captureUrl([`${origin}/private-path?token=secret#ref`, '--viewport', '400x300'])
    const second = await captureUrl([`${origin}/private-path?token=other`, '--viewport', '400x300'])
    assert.match(first.name, /^url-[a-f0-9]{16}-400x300$/)
    assert.equal(second.name, first.name)
    assert.deepEqual(second.png, first.png)
    assert.equal(first.png.readUInt32BE(16), 400)
    assert.equal(first.png.readUInt32BE(20), 300)
    assert.deepEqual(first.metadata.viewport, { width: 400, height: 300 })
    assert.equal(first.metadata.browserName, 'chromium')
    assert.equal(first.metadata.deviceScaleFactor, 1)

    const named = await captureUrl([origin, '--name', 'home'])
    assert.equal(named.name, 'home')
    assert.deepEqual(named.metadata.viewport, { width: 1280, height: 720 })
    await assert.rejects(captureUrl([origin + '/missing?token=secret']), /^Error: URL navigation returned HTTP 404$/)
})
