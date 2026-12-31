const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { PNG } = require('pngjs')

function directoryBytes(target) {
    let total = 0
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        const full = join(target, entry.name)
        if (entry.isDirectory()) total += directoryBytes(full)
        else if (entry.isFile()) total += fs.statSync(full).size
    }
    return total
}

function samplePng() {
    const image = new PNG({ width: 2, height: 2 })
    image.data.fill(255)
    return PNG.sync.write(image)
}

test('packs 0.1.2 without drizzle-orm dependency and executes isolated vendor slice', async t => {
    const repoRoot = join(__dirname, '..')
    execFileSync(process.execPath, [join(__dirname, 'pack.cjs')], { cwd: repoRoot, stdio: 'pipe' })

    const archive = join(__dirname, 'dist', 'syngrisi-quick-start-0.1.2.tgz')
    assert.equal(fs.existsSync(archive), true)

    const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n')
    assert.equal(entries.includes('package/quick-start/drizzle-sqlite.cjs'), true)
    assert.equal(entries.includes('package/quick-start/vendor/drizzle-sqlite.cjs'), true)
    assert.equal(entries.includes('package/quick-start/vendor/LICENSE.drizzle-orm.txt'), true)

    const extractRoot = fs.mkdtempSync(join(tmpdir(), 'syngrisi-pack-bench-'))
    t.after(() => fs.rmSync(extractRoot, { recursive: true, force: true }))
    execFileSync('tar', ['-xzf', archive, '-C', extractRoot], { stdio: 'pipe' })

    const pkgDir = join(extractRoot, 'package')
    assert.equal(fs.existsSync(join(pkgDir, 'node_modules')), false)
    const manifest = JSON.parse(fs.readFileSync(join(pkgDir, 'package.json'), 'utf8'))
    assert.equal(manifest.version, '0.1.2')
    assert.equal(Object.hasOwn(manifest.dependencies, 'drizzle-orm'), false)
    assert.deepEqual(Object.keys(manifest.dependencies).sort(), ['@syngrisi/core-api', 'playwright', 'pngjs'])

    const dbFile = join(extractRoot, 'isolated.sqlite')
    const isolatedScript = `
        const assert = require('node:assert/strict');
        const { drizzle, sqliteTable, integer, text, desc } = require('./quick-start/drizzle-sqlite.cjs');
        const runs = sqliteTable('runs', {
            id: integer().primaryKey(),
            name: text().notNull(),
            status: text().notNull(),
            time: text().notNull(),
            findings: text({ mode: 'json' }).notNull(),
        });
        const db = drizzle(${JSON.stringify(dbFile)});
        db.$client.exec('CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL, time TEXT NOT NULL, findings TEXT NOT NULL) STRICT');
        db.insert(runs).values({ name: 'first', status: 'new', time: '2026-01-01T00:00:00.000Z', findings: [] }).run();
        db.insert(runs).values({ name: 'second', status: 'passed', time: '2026-01-01T00:00:01.000Z', findings: [{ code: 'ok' }] }).run();
        const rows = db.select().from(runs).orderBy(desc(runs.id)).all();
        assert.equal(rows.length, 2);
        assert.deepEqual(rows.map(r => r.name), ['second', 'first']);
        assert.deepEqual(rows[0].findings, [{ code: 'ok' }]);
        db.$client.close();
    `
    execFileSync(process.execPath, ['-e', isolatedScript], {
        cwd: pkgDir,
        env: { ...process.env, NODE_PATH: '' },
        stdio: 'pipe',
    })

    // Backward compatibility: create 0.1.1 state.sqlite using raw node_modules/drizzle-orm, then read/append via 0.1.2 local.cjs
    const compatRoot = fs.mkdtempSync(join(tmpdir(), 'syngrisi-compat-011-'))
    t.after(() => fs.rmSync(compatRoot, { recursive: true, force: true }))
    const syDir = join(compatRoot, '.syngrisi')
    fs.mkdirSync(syDir, { recursive: true })
    fs.writeFileSync(join(syDir, '.gitignore'), '/state.sqlite*\n/runs/\n/*.tmp\n')

    const { drizzle: rawDrizzle } = await import(join(__dirname, 'node_modules', 'drizzle-orm', 'node-sqlite', 'index.js'))
    const { sqliteTable: rawSqliteTable, integer: rawInteger, text: rawText } = await import(join(__dirname, 'node_modules', 'drizzle-orm', 'sqlite-core', 'index.js'))
    const rawRuns = rawSqliteTable('runs', {
        id: rawInteger().primaryKey(),
        name: rawText().notNull(),
        status: rawText().notNull(),
        time: rawText().notNull(),
        findings: rawText({ mode: 'json' }).notNull(),
    })
    const legacyDb = rawDrizzle(join(syDir, 'state.sqlite'))
    legacyDb.$client.exec('CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL, time TEXT NOT NULL, findings TEXT NOT NULL) STRICT')
    legacyDb.insert(rawRuns).values({
        name: 'legacy-011-check',
        status: 'approved',
        time: '2026-01-01T00:00:00.000Z',
        findings: [{ code: 'legacy-note' }],
    }).run()
    legacyDb.$client.close()

    assert.equal(require('./drizzle-sqlite.cjs'), require('./vendor/drizzle-sqlite.cjs'))
    const { check, history } = require('./local.cjs')
    const initialHistory = history(compatRoot)
    assert.equal(initialHistory.length, 1)
    assert.equal(initialHistory[0].name, 'legacy-011-check')
    assert.deepEqual(initialHistory[0].findings, [{ code: 'legacy-note' }])

    const appended = check({ root: compatRoot, name: 'v012-check', png: samplePng(), approve: true })
    assert.equal(appended.status, 'approved')
    const updatedHistory = history(compatRoot)
    assert.equal(updatedHistory.length, 2)
    assert.deepEqual(updatedHistory.map(r => r.name), ['v012-check', 'legacy-011-check'])

    const rawDrizzleDir = join(__dirname, 'node_modules', 'drizzle-orm')
    const rawDrizzlePkg = JSON.parse(fs.readFileSync(join(rawDrizzleDir, 'package.json'), 'utf8'))
    const rawBytes = directoryBytes(rawDrizzleDir)
    const vendorBytes = fs.statSync(join(__dirname, 'vendor', 'drizzle-sqlite.cjs')).size
    const comparison = {
        rawDrizzleNodeModulesKiB: Number((rawBytes / 1024).toFixed(2)),
        rawDrizzlePeerDependenciesCount: Object.keys(rawDrizzlePkg.peerDependencies || {}).length,
        bundledVendorSliceKiB: Number((vendorBytes / 1024).toFixed(2)),
        bundledVendorPeerDependenciesCount: 0,
    }
    console.log(JSON.stringify(comparison))
})
