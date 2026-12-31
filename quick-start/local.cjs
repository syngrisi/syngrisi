const fs = require('node:fs')
const { join } = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { drizzle, sqliteTable, integer, text, desc } = require('./drizzle-sqlite.cjs')
const { PNG } = require('pngjs')
const { diagnose } = require('../scripts/adoption-diagnose.cjs')

const runs = sqliteTable('runs', {
    id: integer().primaryKey(), name: text().notNull(), status: text().notNull(),
    time: text().notNull(), findings: text({ mode: 'json' }).notNull(),
})
const digest = png => createHash('sha256').update(png).digest('hex')
const ignores = '/state.sqlite*\n/runs/\n/*.tmp\n'
const sdkIdentityFields = ['viewport', 'browserName', 'os', 'app', 'branch']

function atomicWrite(path, data) {
    const temp = path + '.' + randomUUID() + '.tmp'
    fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600 })
    fs.renameSync(temp, path)
}

function directory(path) {
    fs.mkdirSync(path, { recursive: true })
    if (!fs.lstatSync(path).isDirectory()) throw Error('Expected a local directory: ' + path)
}

function withStorage(root, action) {
    const dir = join(root, '.syngrisi')
    directory(dir)
    const ignore = join(dir, '.gitignore')
    try {
        fs.writeFileSync(ignore, ignores, { flag: 'wx' })
    } catch (error) {
        if (error.code !== 'EEXIST') throw error
    }
    const rules = fs.readFileSync(ignore, 'utf8').split(/\r?\n/)
    if (!ignores.trim().split('\n').every(rule => rules.includes(rule))) {
        throw Error('Missing local exclusions in .syngrisi/.gitignore: ' + ignores)
    }
    const file = join(dir, 'state.sqlite')
    const existing = fs.lstatSync(file, { throwIfNoEntry: false })
    if (existing && !existing.isFile()) throw Error('Expected a local SQLite file')
    const db = drizzle(file)
    try {
        db.$client.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL, time TEXT NOT NULL, findings TEXT NOT NULL) STRICT')
        db.$client.exec('BEGIN IMMEDIATE')
        const value = action(dir, db)
        db.$client.exec('COMMIT')
        return value
    } finally {
        db.$client.close()
    }
}

function baselineKey(name, sdkIdentity) {
    if (sdkIdentity === undefined) return JSON.stringify([name])
    const values = sdkIdentityFields.map(field => {
        const value = sdkIdentity?.[field]
        if (typeof value !== 'string' || !value.trim()) throw Error(`Invalid SDK baseline ${field}`)
        return value
    })
    return JSON.stringify([name, ...values])
}

function readManifest(file) {
    if (!fs.existsSync(file)) return { version: 1, baselines: [] }
    if (!fs.lstatSync(file).isFile()) throw Error('Expected a local manifest')
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (![1, 2].includes(data?.version) || !Array.isArray(data.baselines)) throw Error('Unsupported baseline manifest')
    const keys = new Set()
    for (const item of data.baselines) {
        if (typeof item?.name !== 'string' || !item.name.trim() ||
            (data.version === 1 && item.sdkIdentity !== undefined) ||
            typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256)) {
            throw Error('Invalid baseline')
        }
        const key = baselineKey(item.name, item.sdkIdentity)
        if (keys.has(key)) throw Error('Invalid or duplicate baseline')
        keys.add(key)
    }
    return data
}

function decode(png) {
    if (!Buffer.isBuffer(png) || png.length < 24 || png.length > 16000000 ||
        png.readUInt32BE(16) * png.readUInt32BE(20) > 4000000) throw Error('Expected PNG up to 4 MP and 16 MB')
    return PNG.sync.read(png)
}

function check({ root = process.cwd(), name, png, metadata = {}, approve = false, sdkIdentity, expectedBaseline }) {
    if (typeof name !== 'string' || !name.trim() || name.length > 500) throw Error('Expected a check name of 1–500 characters')
    const key = baselineKey(name, sdkIdentity)
    const current = decode(png)
    const fields = ['browserName', 'browserVersion', 'os', 'viewport', 'deviceScaleFactor',
        'locale', 'timezone', 'fonts', 'pendingImages', 'brokenImages', 'fontsReady']
    const capture = Object.fromEntries(fields.filter(k => Object.hasOwn(metadata, k)).map(k => [k, metadata[k]]))
    return withStorage(root, (dir, db) => {
        const file = join(dir, 'baselines.json')
        const { version, baselines } = readManifest(file)
        const previous = baselines.find(item => baselineKey(item.name, item.sdkIdentity) === key)
        if (expectedBaseline !== undefined && (previous?.sha256 || null) !== expectedBaseline) {
            throw Error('The approved baseline changed. Run the comparison again.')
        }
        const images = join(dir, 'baselines')
        directory(images)
        const sha256 = digest(png)
        const findings = previous ? diagnose(previous.metadata, capture) : []
        let status = 'new'
        let baselinePng = null
        if (previous) {
            const source = join(images, previous.sha256 + '.png')
            if (!fs.lstatSync(source).isFile()) throw Error('Expected a local baseline PNG')
            const bytes = fs.readFileSync(source)
            if (digest(bytes) !== previous.sha256) throw Error('Baseline checksum mismatch')
            baselinePng = bytes
            const original = decode(bytes)
            const sameSize = current.width === original.width && current.height === original.height
            if (!sameSize) findings.unshift({ code: 'image-size', message: 'PNG dimensions differ. Compare viewport and device scale.' })
            status = sameSize && original.data.equals(current.data) ? 'passed' : 'failed'
        }
        if (approve === true || (approve === 'initial' && !previous)) {
            const destination = join(images, sha256 + '.png')
            if (!fs.existsSync(destination)) atomicWrite(destination, png)
            if (!fs.lstatSync(destination).isFile() || digest(fs.readFileSync(destination)) !== sha256) {
                throw Error('Invalid baseline file')
            }
            const entries = baselines.filter(item => item !== previous)
            entries.push({ name, sha256, metadata: capture, sdkIdentity })
            entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
            atomicWrite(file, JSON.stringify({ version: sdkIdentity ? 2 : version, baselines: entries }, null, 2) + '\n')
            status = 'approved'
        }
        const row = { name, status, findings, time: new Date().toISOString() }
        db.insert(runs).values(row).run()
        Object.defineProperty(row, 'baselinePng', { value: baselinePng })
        return row
    })
}

function history(root = process.cwd()) {
    return withStorage(root, (_, db) => db.select().from(runs).orderBy(desc(runs.id)).limit(100).all())
}

function status(root = process.cwd(), thresholds = {}) {
    const maxBaselines = thresholds.maxBaselines ?? 50
    const maxGitBytes = thresholds.maxGitBytes ?? (5 * 1024 * 1024)
    const dir = join(root, '.syngrisi')
    const ignoreFile = join(dir, '.gitignore')
    const manifestFile = join(dir, 'baselines.json')
    const imagesDir = join(dir, 'baselines')

    const manifestExists = fs.existsSync(manifestFile)
    const { baselines } = readManifest(manifestFile)
    const manifestBytes = manifestExists ? fs.statSync(manifestFile).size : 0

    const referencedFilenames = [...new Set(baselines.map(item => item.sha256 + '.png'))].sort()
    const referencedSet = new Set(referencedFilenames)
    let referencedPngCount = 0
    let referencedPngBytes = 0
    const existingReferencedFiles = []
    const missingPngFiles = []

    for (const filename of referencedFilenames) {
        const fullPath = join(imagesDir, filename)
        const stat = fs.lstatSync(fullPath, { throwIfNoEntry: false })
        if (stat && stat.isFile()) {
            referencedPngCount++
            referencedPngBytes += stat.size
            existingReferencedFiles.push(`.syngrisi/baselines/${filename}`)
        } else {
            missingPngFiles.push(`.syngrisi/baselines/${filename}`)
        }
    }

    const unreferencedPngFiles = []
    let unreferencedPngBytes = 0
    const imagesStat = fs.lstatSync(imagesDir, { throwIfNoEntry: false })
    if (imagesStat && imagesStat.isDirectory()) {
        for (const entry of fs.readdirSync(imagesDir, { withFileTypes: true })) {
            if (entry.isFile() && entry.name.endsWith('.png') && !referencedSet.has(entry.name)) {
                unreferencedPngFiles.push(`.syngrisi/baselines/${entry.name}`)
                unreferencedPngBytes += fs.statSync(join(imagesDir, entry.name)).size
            }
        }
        unreferencedPngFiles.sort()
    }

    const stageFiles = []
    const hasManifestOrBaselines = baselines.length > 0 || manifestExists
    const ignoreStat = fs.lstatSync(ignoreFile, { throwIfNoEntry: false })
    let ignoreBytes = 0
    if (hasManifestOrBaselines) {
        if (ignoreStat && ignoreStat.isFile()) {
            stageFiles.push('.syngrisi/.gitignore')
            ignoreBytes = ignoreStat.size
        }
        if (manifestExists) {
            stageFiles.push('.syngrisi/baselines.json')
        }
        stageFiles.push(...existingReferencedFiles)
    }

    const totalGitBytes = manifestBytes + referencedPngBytes + ignoreBytes
    const recommendServer = baselines.length >= maxBaselines || totalGitBytes >= maxGitBytes

    return {
        baselineCount: baselines.length,
        referencedPngCount,
        manifestBytes,
        referencedPngBytes,
        totalGitBytes,
        stageFiles,
        unreferencedPngFiles,
        unreferencedPngBytes,
        missingPngFiles,
        recommendServer,
        thresholds: { maxBaselines, maxGitBytes },
    }
}

module.exports = { check, history, status, readManifest, decode, digest, atomicWrite, directory }
