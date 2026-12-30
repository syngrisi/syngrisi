const fs = require('node:fs')
const { check, history } = require('./local.cjs')

try {
    const [command, name, image, metadata, ...extra] = process.argv.slice(2)
    if (command === 'history' && !name) {
        console.log(JSON.stringify(history(), null, 2))
    } else if (['check', 'approve'].includes(command) && name && image && !extra.length) {
        const result = check({
            name, png: fs.readFileSync(image), approve: command === 'approve',
            metadata: metadata ? JSON.parse(fs.readFileSync(metadata, 'utf8')) : {},
        })
        console.log(JSON.stringify(result, null, 2))
        if (['new', 'failed'].includes(result.status)) process.exitCode = 1
    } else {
        throw Error('Usage: node cli.cjs <check|approve> NAME FILE.png [metadata.json] or node cli.cjs history')
    }
} catch (error) {
    console.error(error.message)
    process.exitCode = 2
}
