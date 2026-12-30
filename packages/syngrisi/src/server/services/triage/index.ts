/* eslint-disable @typescript-eslint/no-explicit-any */
import { ObjectId } from '@mikro-orm/mongodb';
import { Check, App, Test, Suite } from '@models';
import { accept } from '@services/check.service';
import log from '@lib/logger';
import { env } from '@/server/envConfig';
import { requireVisual, visualWrite } from '../../lib/visual';
import { buildTriageInput } from './analysis.service';
import { buildSystemPrompt, substitutePlaceholders } from './prompt';
import { createProvider } from './factory';
import { getProviderConfig, isTriageEnabled } from './config';
import { shouldAutoAccept } from './policy';
import { shouldRetryTriage, canBackgroundDrain } from './retryPolicy';
import { getVerdictConfig, findVerdict, fallbackVerdict, UNKNOWN_VERDICT, CANCELLED_VERDICT } from './verdicts';
import { TriageVerdictResult, VerdictDef } from './types';

const scope = 'triage';

export async function triageCheck(checkId: string): Promise<Record<string, unknown>> {
    const cfg = await getProviderConfig();
    if (!cfg) throw new Error('triage provider is not configured');

    const store = requireVisual();
    const check: any = await store.one(Check, { _id: checkId });
    if (!check) throw new Error(`check not found: ${checkId}`);
    const app: any = check.app ? await store.one(App, { _id: check.app }) : null;
    const verdicts = getVerdictConfig(app);

    const [test, suite]: [any, any] = await Promise.all([
        check.test ? store.one(Test, { _id: check.test }) : null,
        check.suite ? store.one(Suite, { _id: check.suite }) : null,
    ]);
    let diffPercent = '';
    try {
        const r = check.result ? JSON.parse(check.result) : null;
        if (r && r.misMatchPercentage != null) diffPercent = String(r.misMatchPercentage);
    } catch { /* result is not JSON */ }
    const promptCtx: Record<string, string> = {
        checkName: check.name || '',
        testName: test?.name || '',
        suiteName: suite?.name || '',
        appName: app?.name || '',
        viewport: check.viewport || '',
        browserName: check.browserName || '',
        browserVersion: check.browserVersion || '',
        os: check.os || '',
        branch: check.branch || '',
        diffPercent,
        failReasons: Array.isArray(check.failReasons) ? check.failReasons.join(', ') : '',
        status: Array.isArray(check.status) ? check.status[0] : String(check.status || ''),
        imageFormat: 'png',
        verdicts: verdicts.map((v) => v.key).join(', '),
        createdDate: check.createdDate ? new Date(check.createdDate).toISOString() : '',
    };
    const rawPrompt = (typeof app?.triagePrompt === 'string' && app.triagePrompt.trim()) ? app.triagePrompt.trim() : buildSystemPrompt(verdicts);
    const systemPrompt = substitutePlaceholders(rawPrompt, promptCtx);
    const examples = Array.isArray(app?.triageExamples) ? app.triageExamples : undefined;

    let result: TriageVerdictResult;
    let failed = false;
    const priorAttempts = check.triage?.attempts ?? 0;
    try {
        const input = await buildTriageInput(checkId, verdicts, { systemPrompt, examples });
        if (!input) throw new Error(`check not found: ${checkId}`);
        result = await createProvider(cfg).classify(input);
    } catch (e) {
        log.warn(`triage failed for ${checkId}: ${e}`, { scope });
        const canRetry = shouldRetryTriage(priorAttempts, env.SYNGRISI_AI_TRIAGE_MAX_ATTEMPTS)
            && canBackgroundDrain(await isTriageEnabled(), app?.triageEnabled === true);
        if (canRetry) {
            log.warn(`triage retry queued for ${checkId} (attempt ${priorAttempts + 1}/${env.SYNGRISI_AI_TRIAGE_MAX_ATTEMPTS})`, { scope });
            return requeueCheck(checkId, {
                attempts: priorAttempts + 1,
                failed: false,
                reason: 'triage failed, will retry',
                at: new Date(),
            });
        }
        failed = true;
        const fb = fallbackVerdict(verdicts);
        result = { verdict: fb.key, confidence: 0, reason: 'triage failed', model: cfg.model ?? cfg.type };
    }

    const threshold = typeof app?.triagePolicy?.autoAcceptThreshold === 'number' ? app.triagePolicy.autoAcceptThreshold : 0;
    const belowThreshold = !failed && threshold > 0 && result.confidence < threshold;
    const def = belowThreshold ? UNKNOWN_VERDICT : findVerdict(verdicts, result.verdict);
    const effectiveVerdict = belowThreshold ? UNKNOWN_VERDICT.key : result.verdict;
    const triage: any = {
        verdict: effectiveVerdict,
        rawVerdict: result.verdict,
        confidence: result.confidence,
        reason: result.reason,
        model: result.model,
        at: new Date(),
        failed,
        label: def?.label ?? effectiveVerdict,
        color: def?.color ?? 'gray',
        icon: def?.icon,
    };
    if (failed) triage.attempts = priorAttempts + 1;

    if (!failed && shouldAutoAccept(app?.triagePolicy, result.verdict, result.confidence, verdicts)) {
        try {
            const user: any = { _id: check.creatorId ?? new ObjectId(), username: 'AI Triage' };
            await accept(checkId, '', user);
            triage.autoAccepted = true;
            log.info(`triage auto-accepted ${checkId} (${result.verdict} @ ${result.confidence})`, { scope });
        } catch (e) {
            log.warn(`triage auto-accept failed for ${checkId}: ${e}`, { scope });
        }
    }

    await visualWrite(() => store.patch(Check, checkId, { triage }));
    await updateTestWorstVerdict(check.test, verdicts);
    return triage;
}

export async function cancelCheck(checkId: string): Promise<Record<string, unknown>> {
    const store = requireVisual();
    const check: any = await store.one(Check, { _id: checkId });
    if (!check) throw new Error(`check not found: ${checkId}`);
    const app: any = check.app ? await store.one(App, { _id: check.app }) : null;
    const verdicts = getVerdictConfig(app);
    const def = CANCELLED_VERDICT;
    const triage = {
        verdict: def.key,
        pending: false,
        confidence: 0,
        reason: 'cancelled manually',
        model: '-',
        at: new Date(),
        failed: false,
        label: def.label,
        color: def.color,
        icon: def.icon,
    };
    await visualWrite(() => store.patch(Check, checkId, { triage }));
    await updateTestWorstVerdict(check.test, verdicts);
    return triage;
}

export async function requeueCheck(checkId: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const store = requireVisual();
    const check: any = await store.one(Check, { _id: checkId });
    if (!check) throw new Error(`check not found: ${checkId}`);
    const triage = { pending: true, ...extra };
    await visualWrite(() => store.patch(Check, checkId, { triage }));
    const app: any = check.app ? await store.one(App, { _id: check.app }) : null;
    const verdicts = getVerdictConfig(app);
    await updateTestWorstVerdict(check.test, verdicts);
    import('@lib/schedulers/triageScheduler')
        .then((m) => m.triageScheduler.kick())
        .catch((e) => log.warn(`triage kick failed for check ${checkId}: ${e}`, { scope }));
    return triage;
}

async function updateTestWorstVerdict(testId: unknown, verdicts: VerdictDef[]): Promise<void> {
    if (!testId) return;
    try {
        const severity: Record<string, number> = {};
        for (const v of verdicts) severity[v.key] = v.severity;
        const store = requireVisual();
        const checks: any[] = await store.many(Check, { test: testId }, {}, ['triage']);
        let worst: string | undefined;
        let worstRank = -Infinity;
        for (const c of checks) {
            const v = c?.triage?.verdict;
            const rank = severity[v] ?? 0;
            if (v && rank > worstRank) { worstRank = rank; worst = v; }
        }
        await visualWrite(() => store.patch(Test, testId, { worstTriageVerdict: worst }));
    } catch (e) {
        log.warn(`failed to update test worst verdict for test ${testId}: ${e}`, { scope });
    }
}

const CLAIM_TTL_MS = 10 * 60_000;

export async function findUntriagedCheckIds(limit: number): Promise<string[]> {
    if (!Number.isSafeInteger(limit) || limit <= 0) return [];
    const store = requireVisual();
    const apps = await store.many(App, { triageEnabled: true }, {}, ['_id']);
    const enabledAppIds = apps.map((a) => a._id);
    if (!enabledAppIds.length) return [];
    const now = new Date();
    const staleBefore = new Date(now.getTime() - CLAIM_TTL_MS);
    const db = store.mongoDatabase();
    if (db) {
        const objectIds = enabledAppIds.map((id) => new ObjectId(String(id)));
        const ids: string[] = [];
        for (let i = 0; i < limit; i++) {
            const claimed = await db.collection(Check.collection.name).findOneAndUpdate(
                {
                    status: 'failed',
                    diffId: { $exists: true, $ne: null },
                    'triage.verdict': { $exists: false },
                    app: { $in: objectIds },
                    $or: [
                        { 'triage.claimedAt': { $exists: false } },
                        { 'triage.claimedAt': { $lt: staleBefore } },
                    ],
                },
                { $set: { 'triage.claimedAt': new Date() } },
                { returnDocument: 'after', projection: { _id: 1 } },
            );
            if (!claimed) break;
            ids.push(String(claimed._id));
        }
        return ids;
    }
    const candidates = await store.many(Check, { app: { $in: enabledAppIds.map(String) } }, { _id: 1 });
    const matching = candidates
        .filter((c) => (
            Array.isArray(c.status)
            && c.status.includes('failed')
            && c.diffId != null
            && !c.triage?.verdict
            && (!c.triage?.claimedAt || new Date(c.triage.claimedAt).getTime() < staleBefore.getTime())
        ))
        .slice(0, limit);
    const ids: string[] = [];
    for (const c of matching) {
        await visualWrite(() => store.patch(Check, c._id, {
            triage: { ...(c.triage ?? {}), claimedAt: now },
        }));
        ids.push(String(c._id));
    }
    return ids;
}
