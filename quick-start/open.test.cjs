const assert = require('node:assert/strict')
const childProcess = require('node:child_process')
const { EventEmitter } = require('node:events')
const test = require('node:test')

test('opens a report with an OS command and falls back to the printed URL', t => {
    const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')
    t.after(() => Object.defineProperty(process, 'platform', originalPlatform))

    const children = []
    const spawn = t.mock.method(childProcess, 'spawn', () => {
        const child = new EventEmitter()
        child.unref = t.mock.fn()
        children.push(child)
        return child
    })
    const warn = t.mock.method(console, 'error', () => {})
    const { openReport } = require('./open.cjs')
    const url = 'http://127.0.0.1:49152/report'
    const commands = [
        ['darwin', 'open', [url]],
        ['linux', 'xdg-open', [url]],
        ['win32', 'rundll32.exe', ['url.dll,FileProtocolHandler', url]],
    ]
    for (const [platform, program, args] of commands) {
        Object.defineProperty(process, 'platform', { value: platform })
        openReport(url)
        assert.deepEqual(spawn.mock.calls.at(-1).arguments, [program, args, { stdio: 'ignore', detached: true }])
        assert.equal(children.at(-1).unref.mock.callCount(), 1)
    }

    children[0].emit('exit', 0)
    assert.equal(warn.mock.callCount(), 0)
    children[1].emit('error', Error('Command unavailable'))
    children[2].emit('exit', 1)
    assert.equal(warn.mock.callCount(), 2)
    assert.match(warn.mock.calls[0].arguments[0], /Open the report URL printed above/)

    Object.defineProperty(process, 'platform', { value: 'unsupported' })
    openReport(url)
    assert.equal(spawn.mock.callCount(), 3)
    assert.equal(warn.mock.callCount(), 3)
})
