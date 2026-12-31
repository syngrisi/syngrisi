#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const VALID_STAGES = new Set([
    'planned',
    'research',
    'implementation',
    'verification',
    'accepted',
    'deferred',
    'merged',
    'retired',
]);

const VALID_VERDICTS = new Set([
    'pending',
    'keep',
    'partial',
    'negative',
    'infra',
]);

const VALID_PRIORITIES = new Set([1, 2, 3]);

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function readJsonFile(filePath, label) {
    let raw;
    try {
        raw = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
        throw new Error(`Failed to read ${label} (${filePath}): ${err.message}`);
    }
    try {
        return JSON.parse(raw);
    } catch (err) {
        throw new Error(`Failed to parse ${label} (${filePath}) as JSON: ${err.message}`);
    }
}

function resolveInsideRepo(repoRoot, relPath, goalId) {
    assert(typeof relPath === 'string' && relPath.trim().length > 0, `Goal #${goalId} has non-string or empty evidence path`);
    assert(!path.isAbsolute(relPath), `Goal #${goalId} evidence path must be repo-relative, got '${relPath}'`);
    const resolved = path.resolve(repoRoot, relPath);
    const relative = path.relative(repoRoot, resolved);
    assert(
        relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative),
        `Goal #${goalId} evidence path escapes repository root: '${relPath}'`
    );
    return resolved;
}

function extractEmbeddedGoalsData(htmlPath) {
    let html;
    try {
        html = fs.readFileSync(htmlPath, 'utf8');
    } catch (err) {
        throw new Error(`Failed to read GOALS.html (${htmlPath}): ${err.message}`);
    }
    const match = html.match(/<script\s+type="application\/json"\s+id="goals-data">([\s\S]*?)<\/script>/);
    assert(match && match[1], 'GOALS.html does not contain an embedded <script type="application/json" id="goals-data"> payload');
    try {
        return JSON.parse(match[1]);
    } catch (err) {
        throw new Error(`Failed to parse embedded #goals-data JSON in GOALS.html: ${err.message}`);
    }
}

function main() {
    const repoRoot = path.resolve(__dirname, '..');
    const statePath = path.join(repoRoot, 'goals', 'state.json');
    const htmlPath = path.join(repoRoot, 'GOALS.html');

    const state = readJsonFile(statePath, 'goals/state.json');

    assert(state && typeof state === 'object' && !Array.isArray(state), 'goals/state.json must be a JSON object');
    assert(state.schema === 1, `Expected state.schema === 1, got ${JSON.stringify(state.schema)}`);
    assert(Array.isArray(state.goals) && state.goals.length > 0, 'goals/state.json must contain a non-empty goals array');
    assert(Number.isInteger(state.revision) && state.revision >= 0, `Invalid state.revision: ${JSON.stringify(state.revision)}`);

    const seenIds = new Set();
    const stateById = new Map();

    for (const goal of state.goals) {
        assert(goal && typeof goal === 'object', 'Each goal entry must be an object');
        assert(Number.isInteger(goal.id) && goal.id > 0, `Goal id must be a positive integer, got ${JSON.stringify(goal.id)}`);
        assert(!seenIds.has(goal.id), `Duplicate goal id: ${goal.id}`);
        seenIds.add(goal.id);
        stateById.set(goal.id, goal);

        assert(typeof goal.title === 'string' && goal.title.trim().length > 0, `Goal #${goal.id} must have a non-empty title`);
        assert(VALID_STAGES.has(goal.stage), `Goal #${goal.id} has invalid stage '${goal.stage}'`);
        assert(VALID_VERDICTS.has(goal.verdict), `Goal #${goal.id} has invalid verdict '${goal.verdict}'`);
        assert(VALID_PRIORITIES.has(goal.priority), `Goal #${goal.id} has invalid priority ${JSON.stringify(goal.priority)}`);

        if (goal.stage === 'accepted') {
            assert(
                goal.verdict === 'keep',
                `Accepted goal #${goal.id} must have verdict === 'keep', got '${goal.verdict}'`
            );
            assert(
                Array.isArray(goal.checks),
                `Accepted goal #${goal.id} must have a checks array`
            );
            for (const [idx, check] of goal.checks.entries()) {
                assert(
                    check && check.done === true,
                    `Accepted goal #${goal.id} check #${idx + 1} is not done (${JSON.stringify(check)})`
                );
            }
        }

        if (goal.evidence !== undefined) {
            assert(Array.isArray(goal.evidence), `Goal #${goal.id} evidence must be an array`);
            for (const evidencePath of goal.evidence) {
                const resolved = resolveInsideRepo(repoRoot, evidencePath, goal.id);
                let stat;
                try {
                    stat = fs.statSync(resolved);
                } catch {
                    throw new Error(`Goal #${goal.id} evidence path does not exist: '${evidencePath}'`);
                }
                assert(stat.isFile(), `Goal #${goal.id} evidence path is not a regular file: '${evidencePath}'`);
            }
        }
    }

    const embedded = extractEmbeddedGoalsData(htmlPath);
    assert(embedded && typeof embedded === 'object', 'Embedded GOALS.html payload must be an object');
    assert(
        embedded.schema === state.schema,
        `GOALS.html schema (${embedded.schema}) does not match goals/state.json schema (${state.schema})`
    );
    assert(
        embedded.revision === state.revision,
        `GOALS.html revision (${embedded.revision}) is out of sync with goals/state.json revision (${state.revision}); re-render GOALS.html`
    );
    if (embedded.seal !== undefined && state.seal !== undefined) {
        assert(
            embedded.seal === state.seal,
            `GOALS.html seal (${embedded.seal}) does not match goals/state.json seal (${state.seal})`
        );
    }
    assert(
        Array.isArray(embedded.goals) && embedded.goals.length === state.goals.length,
        `GOALS.html goal count (${Array.isArray(embedded.goals) ? embedded.goals.length : 'N/A'}) does not match goals/state.json (${state.goals.length})`
    );

    const embeddedById = new Map();
    for (const g of embedded.goals) {
        embeddedById.set(g.id, g);
    }
    for (const [id, goal] of stateById.entries()) {
        const htmlGoal = embeddedById.get(id);
        assert(htmlGoal, `GOALS.html is missing goal #${id}`);
        assert(
            htmlGoal.title === goal.title && htmlGoal.stage === goal.stage && htmlGoal.verdict === goal.verdict && htmlGoal.priority === goal.priority,
            `GOALS.html goal #${id} is out of sync with goals/state.json (expected ${goal.stage}/${goal.verdict}/P${goal.priority}, got ${htmlGoal.stage}/${htmlGoal.verdict}/P${htmlGoal.priority})`
        );
    }

    const homeDir = process.env.HOME || os.homedir();
    const goalsPyPath = homeDir
        ? path.join(homeDir, '.agents', 'skills', 'project-goals', 'scripts', 'goals.py')
        : '';

    let mode = 'portable';
    if (goalsPyPath && fs.existsSync(goalsPyPath)) {
        const out = execFileSync('python3', [goalsPyPath, 'check'], {
            cwd: repoRoot,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const parsed = JSON.parse(out);
        assert(parsed && parsed.ok === true, `goals.py check returned non-ok result: ${out}`);
        mode = 'full';
    }

    process.stdout.write(`${JSON.stringify({
        ok: true,
        goals: state.goals.length,
        revision: state.revision,
        mode,
    }, null, 2)}\n`);
}

try {
    main();
} catch (err) {
    process.stderr.write(`goals-check failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
}
