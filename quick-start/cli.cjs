#!/usr/bin/env node
const fs = require('node:fs')

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 19)) {
    console.error('Syngrisi Quick Start requires Node.js 22.19 or newer.')
    process.exit(2)
}

const usage = `Usage: syngrisi [demo | status | history | check NAME FILE.png [metadata.json] | approve NAME FILE.png [metadata.json]]
       syngrisi URL [--name NAME] [--viewport WxH] [--no-open]
       syngrisi check URL [--name NAME] [--viewport WxH]
       syngrisi report [ID] | approve-report ID
       syngrisi migrate --url URL [--apply] [--app APP --branch BRANCH --browser BROWSER --os OS --viewport WxH]

Run without arguments to initialize .syngrisi/ in the current directory and run an isolated demo.`

async function captureAndReview(address, flags) {
    let open = true
    const captureArgs = [address]
    for (let index = 0; index < flags.length; index++) {
        const flag = flags[index]
        if (flag === '--no-open') {
            if (!open) throw Error('Expected --no-open at most once')
            open = false
        } else {
            captureArgs.push(flag, flags[++index])
        }
    }
    const { captureUrl } = require('./url.cjs')
    const { check } = require('./local.cjs')
    const review = require('./review.cjs')
    const sample = await captureUrl(captureArgs)
    const result = check(sample)
    review.save(sample, result)
    await review.serve(result.approvalId, open ? require('./open.cjs').openReport : undefined)
}

async function main() {
    const args = process.argv.slice(2)
    const [command, name, image, metadata] = args
    if (args.length === 1 && ['--help', '-h'].includes(command)) {
        console.log(usage)
    } else if (/^https?:\/\//i.test(command)) {
        await captureAndReview(command, args.slice(1))
    } else if (command === 'migrate') {
        await require('./migrate.cjs').run(process.argv.slice(3))
    } else if (args.length === 0 || (command === 'demo' && args.length === 1)) {
        const { history } = require('./local.cjs')
        history()
        console.log('Local storage is ready in .syngrisi/. Demo images and history use a temporary directory.')
        require('./demo.cjs')
    } else if (command === 'status' && args.length === 1) {
        const { status } = require('./local.cjs')
        console.log(JSON.stringify(status(), null, 2))
    } else if (command === 'history' && args.length === 1) {
        const { history } = require('./local.cjs')
        console.log(JSON.stringify(history(), null, 2))
    } else if (command === 'report' && args.length <= 2) {
        await require('./review.cjs').serve(name)
    } else if (command === 'approve-report' && args.length === 2) {
        console.log(JSON.stringify(require('./review.cjs').approve(name), null, 2))
    } else if (command === 'check' || command === 'approve') {
        const { check } = require('./local.cjs')
        let sample
        if (command === 'check' && /^https?:\/\//i.test(name)) {
            sample = await require('./url.cjs').captureUrl(args.slice(1))
        } else {
            if (!name || !image || args.length > 4) throw Error(usage)
            sample = { name, png: fs.readFileSync(image), metadata: metadata ? JSON.parse(fs.readFileSync(metadata, 'utf8')) : {} }
        }
        const result = check({ ...sample, approve: command === 'approve' })
        if (command === 'check') {
            require('./review.cjs').save(sample, result)
            console.error('Open the HTML file or run the launcher with "report" to review this capture locally.')
        }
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
