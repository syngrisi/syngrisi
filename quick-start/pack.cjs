const { execFileSync } = require('node:child_process')
const { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { version, engines, dependencies, packageManager } = require('./package.json')

const output = join(__dirname, 'dist', `syngrisi-quick-start-${version}.tgz`)
const stage = mkdtempSync(join(tmpdir(), 'syngrisi-pack-'))
try {
    // Preserve relative imports while keeping local runs and dependencies out of the archive.
    const files = [
        'LICENSE', 'scripts/adoption-diagnose.cjs', 'assets/screenshots/checkout-preview.png',
        'quick-start/vendor/drizzle-sqlite.cjs', 'quick-start/vendor/LICENSE.drizzle-orm.txt',
        ...['capture', 'cli', 'demo', 'drizzle-sqlite', 'local', 'migrate', 'open', 'report', 'review', 'sdk', 'url']
            .map(name => `quick-start/${name}.cjs`),
    ]
    for (const file of files) {
        const target = join(stage, file)
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(join(__dirname, '..', file), target)
    }
    chmodSync(join(stage, 'quick-start/cli.cjs'), 0o755)
    const { 'drizzle-orm': _bundledDrizzle, ...runtimeDependencies } = dependencies
    const manifest = {
        name: '@syngrisi/quick-start', version, license: 'MIT',
        description: 'Capture a page, review visual changes and save approved screenshots in Git.',
        repository: { type: 'git', url: 'git+https://github.com/syngrisi/syngrisi.git', directory: 'quick-start' },
        publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' },
        bin: { syngrisi: 'quick-start/cli.cjs' }, engines, dependencies: runtimeDependencies,
    }
    writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
    const [guide] = readFileSync(join(__dirname, 'README.md'), 'utf8').split('## Install from a local archive')
    writeFileSync(join(stage, 'README.md'), guide)
    mkdirSync(dirname(output), { recursive: true })
    execFileSync('corepack', [packageManager, 'pack', '--filename', output], { cwd: stage, stdio: 'inherit' })
} finally {
    rmSync(stage, { recursive: true, force: true })
}
