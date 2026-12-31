// Offline evaluation of a Syngrisi synthetic review pack. Keep the answer key outside the pack.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { PNG } = require('pngjs')
const [folder, model, port, output] = process.argv.slice(2)
assert(folder && model && /^\d+$/.test(port) && output, 'Expected pack, model, localhost port, output.jsonl')
const base = 'http://127.0.0.1:' + port + '/api/'
const instructions = 'The first image is the original UI region and the second is the same region after editing. Compare the actual change to the requested scope. Return defect for a different or missing change, non_defect for a matching change, uncertain if unreadable. Scope: '
const labels = ['defect', 'non_defect', 'uncertain']

function regions(id) {
    const images = ['before', 'after'].map(suffix =>
        PNG.sync.read(fs.readFileSync(path.join(folder, 'png', id + '-' + suffix + '.png'))))
    const [{ width, height }, after] = images
    assert(width === after.width && height === after.height)
    let left = width, right = -1, top = height, bottom = -1
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const n = (y * width + x) * 4
        if (images[0].data.readUInt32LE(n) === after.data.readUInt32LE(n)) continue
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
    }
    assert(right >= 0, 'No visible change')
    left = Math.max(0, left - 72)
    top = Math.max(0, top - 60)
    const w = Math.min(width, right + 73) - left
    const h = Math.min(height, bottom + 61) - top
    return images.map(source => {
        const region = new PNG({ width: w, height: h })
        PNG.bitblt(source, region, left, top, w, h, 0, 0)
        return PNG.sync.write(region).toString('base64')
    })
}

async function ask(route, body) {
    const response = await fetch(base + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, ...body }), signal: AbortSignal.timeout(120000),
    })
    if (!response.ok) throw Error(await response.text())
    return response.json()
}

async function main() {
    const pack = fs.readFileSync(path.join(folder, 'index.html'), 'utf8')
    const tasks = [...pack.matchAll(/<article><h2>([a-f0-9-]+)<\/h2><p>Scope: ([^<]+)<\/p><a href="png\/([a-f0-9-]+)-before.png"/g)]
    assert.equal(new Set(tasks.map(t => t[1])).size, 200)
    assert.equal(tasks.length, 200)
    assert((await ask('show', {})).capabilities.includes('vision'))
    const seen = new Set()
    if (fs.existsSync(output)) for (const line of fs.readFileSync(output, 'utf8').split('\n').filter(Boolean)) {
        const row = JSON.parse(line)
        assert(row.model === model && tasks.some(t => t[1] === row.id) && !seen.has(row.id))
        seen.add(row.id)
    }
    const cache = new Map()
    for (const [, id, scope, pair] of tasks) {
        if (seen.has(id)) continue
        if (!cache.has(pair)) cache.set(pair, regions(pair))
        const start = performance.now()
        const reply = await ask('chat', {
            stream: false, think: false, options: { temperature: 0, seed: 42, num_predict: 32 },
            format: { type: 'object', properties: { label: { type: 'string', enum: labels } }, required: ['label'] },
            messages: [{ role: 'user', content: instructions + scope, images: cache.get(pair) }],
        })
        const prediction = JSON.parse(reply.message.content).label
        assert(labels.includes(prediction))
        fs.appendFileSync(output, JSON.stringify({ id, model, prediction, ms: Math.round(performance.now() - start) }) + '\n')
        seen.add(id)
        if (seen.size % 25 === 0) console.log(model, seen.size)
    }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
