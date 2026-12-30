const fs = require('node:fs')

const usage = `Usage: syngrisi [demo | history | check NAME FILE.png [metadata.json] | approve NAME FILE.png [metadata.json]]
       syngrisi migrate --url URL [--apply] [--app APP --branch BRANCH --browser BROWSER --os OS --viewport WxH]

Run without arguments to initialize .syngrisi/ in the current directory and run an isolated demo.`

async function main() {
    const args = process.argv.slice(2)
    const [command, name, image, metadata] = args
    if (args.length === 1 && ['--help', '-h'].includes(command)) {
        console.log(usage)
    } else if (command === 'migrate') {
        await require('./migrate.cjs').run(process.argv.slice(3))
    } else if (args.length === 0 || (command === 'demo' && args.length === 1)) {
        const { history } = require('./local.cjs')
        history()
        console.log('Local storage is ready in .syngrisi/. Demo images and history use a temporary directory.')
        require('./demo.cjs')
    } else if (command === 'history' && args.length === 1) {
        const { history } = require('./local.cjs')
        console.log(JSON.stringify(history(), null, 2))
    } else if (['check', 'approve'].includes(command) && name && image && args.length <= 4) {
        const { check } = require('./local.cjs')
        const result = check({
            name, png: fs.readFileSync(image), approve: command === 'approve',
            metadata: metadata ? JSON.parse(fs.readFileSync(metadata, 'utf8')) : {},
        })
        console.log(JSON.stringify(result, null, 2))
        if (['new', 'failed'].includes(result.status)) process.exitCode = 1
    } else {
        throw Error(usage)
    }
}

main().catch(error => {
    console.error(error.message)
    process.exitCode = 2
})
