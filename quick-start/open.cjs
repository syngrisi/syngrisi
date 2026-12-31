const { spawn } = require('node:child_process')

function openReport(url) {
    const commands = {
        darwin: ['open', url],
        linux: ['xdg-open', url],
        win32: ['rundll32.exe', 'url.dll,FileProtocolHandler', url],
    }
    const warn = () => console.error('Could not open a browser. Open the report URL printed above.')
    const command = commands[process.platform]
    if (!command) {
        warn()
        return
    }
    const [program, ...args] = command
    const child = spawn(program, args, { stdio: 'ignore', detached: true })
    child.once('error', warn)
    child.once('exit', code => {
        if (code !== 0) warn()
    })
    child.unref()
}

module.exports = { openReport }
