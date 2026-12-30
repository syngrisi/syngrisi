const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const workDir = mkdtempSync(join(tmpdir(), 'syngrisi-storage-'));
const sourceDir = join(workDir, 'source');
const restoreDir = join(workDir, 'restore');
const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==',
    'base64',
);
const gitEnv = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);
gitEnv.GIT_CONFIG_SYSTEM = process.platform === 'win32' ? 'NUL' : '/dev/null';
gitEnv.GIT_CONFIG_GLOBAL = gitEnv.GIT_CONFIG_SYSTEM;

function git(...args) {
    return execFileSync('git', args, { cwd: sourceDir, env: gitEnv });
}

function withDatabase(directory, action) {
    const database = new DatabaseSync(join(directory, 'state.sqlite'));
    try {
        database.exec('CREATE TABLE baseline (id TEXT PRIMARY KEY, image TEXT NOT NULL, approved INTEGER NOT NULL) STRICT');
        action(database);
    } finally {
        database.close();
    }
}

try {
    mkdirSync(sourceDir);
    mkdirSync(restoreDir);
    git('init', '--quiet', '--template=');
    writeFileSync(join(sourceDir, '.gitignore'), '/state.sqlite*\n/runs/\n');
    mkdirSync(join(sourceDir, 'runs'));
    writeFileSync(join(sourceDir, 'runs', 'draft.png'), png);
    writeFileSync(join(sourceDir, 'approved.png'), png);

    withDatabase(sourceDir, (database) => {
        const insert = database.prepare('INSERT INTO baseline VALUES (?, ?, ?)');
        insert.run('approved-1', 'approved.png', 1);
        insert.run('draft-1', 'runs/draft.png', 0);
        const baselines = database.prepare('SELECT * FROM baseline WHERE approved = 1 ORDER BY id').all();
        writeFileSync(join(sourceDir, 'baselines.json'), JSON.stringify({ version: 1, baselines }, null, 2) + '\n');
    });

    git('check-ignore', 'state.sqlite', 'runs/draft.png');
    git('add', '--all');
    const tree = git('write-tree').toString().trim();
    assert.deepEqual(git('ls-tree', '--name-only', tree).toString().trim().split('\n'),
        ['.gitignore', 'approved.png', 'baselines.json']);
    for (const path of ['baselines.json', 'approved.png']) {
        writeFileSync(join(restoreDir, path), git('show', `${tree}:${path}`));
    }

    withDatabase(restoreDir, (database) => {
        const exported = JSON.parse(readFileSync(join(restoreDir, 'baselines.json'), 'utf8'));
        assert.equal(exported.version, 1);
        const insert = database.prepare('INSERT INTO baseline VALUES (?, ?, ?)');
        for (const baseline of exported.baselines) {
            insert.run(baseline.id, baseline.image, baseline.approved);
        }
        const baselines = database.prepare('SELECT * FROM baseline').all();
        assert.deepEqual(baselines.map((baseline) => ({ ...baseline })),
            [{ id: 'approved-1', image: 'approved.png', approved: 1 }]);
        assert.deepEqual(readFileSync(join(restoreDir, baselines[0].image)), png);
    });

    console.log('Storage smoke passed: one approved baseline restored from Git into fresh SQLite.');
} finally {
    rmSync(workDir, { recursive: true, force: true });
}
